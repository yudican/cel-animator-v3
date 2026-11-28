#!/usr/bin/env python3
"""Cel Animator v3 — timesheet builder.

Bangun scene.json + audio gabungan dari 2 file suara (narasi + dialog).
Lip-sync dari AMPLITUDO audio per frame (24 fps), bukan alignment:
  RMS per frame -> mulut 0=tutup, 1=setengah, 2=buka (median filter 3 frame).
Kedip berkala, kamera zoom/pan pelan, napas halus (sin), subtitle.

Timeline: lead | narasi | gap | dialog | tail.
Output: demo/scene.json, demo/audio_full.mp3, demo/audio_full.wav
"""
import json
import math
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
DEMO = os.path.join(HERE, "demo")
FPS = 24

LEAD = 0.30
GAP = 0.30
TAIL = 0.30

NARASI_TEXT = "Pagi itu, di warung kopi pinggir jalan, Sari membuka warungnya seperti biasa."
DIALOG_TEXT = ("Selamat datang di warung kopi Sari! Kopinya baru diseduh, masih panas. "
               "Silakan duduk dulu, ya.")

# Aturan layout (terdokumentasi, dipakai AI + editor):
# - latar full-bleed 1920x1080 (z 0)
# - tokoh di sepertiga bawah, tengah-kanan frame, tinggi ~85% frame
CHAR_LAYOUT = {"x": 1120, "y": 180, "w": 660, "h": 900, "z": 1}


def ff(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"{' '.join(cmd)}\n{r.stderr[-500:]}")
    return r


def wav_of(mp3_path, sr=16000):
    wav = mp3_path.replace(".mp3", "_16k.wav")
    ff(["ffmpeg", "-y", "-v", "error", "-i", mp3_path,
        "-ac", "1", "-ar", str(sr), wav])
    return wav, sr


def read_wav(wav_path):
    import wave
    with wave.open(wav_path, "rb") as w:
        n = w.getnframes()
        raw = w.readframes(n)
        sr = w.getframerate()
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0, sr


def rms_per_frame(samples, sr, fps, total_dur):
    n_frames = int(math.ceil(total_dur * fps))
    out = np.zeros(n_frames)
    per = sr / fps
    for i in range(n_frames):
        a = int(i * per)
        b = int(min(len(samples), (i + 1) * per))
        if b > a:
            seg = samples[a:b]
            out[i] = float(np.sqrt(np.mean(seg ** 2)))
    return out


def median3(arr):
    out = arr.copy()
    for i in range(1, len(arr) - 1):
        out[i] = sorted(arr[i - 1:i + 2])[1]
    return out


def split_subtitle(text, max_chars=55):
    """Pecah jadi max 2 baris pendek untuk subtitle 1 baris bawah."""
    if len(text) <= max_chars:
        return [text]
    words = text.split()
    mid = len(words) // 2
    return [" ".join(words[:mid]), " ".join(words[mid:])]


def main():
    nar_wav, sr = wav_of(os.path.join(DEMO, "narasi.mp3"))
    dlg_wav, _ = wav_of(os.path.join(DEMO, "dialog.mp3"))
    nar, _ = read_wav(nar_wav)
    dlg, _ = read_wav(dlg_wav)
    nar_dur = len(nar) / sr
    dlg_dur = len(dlg) / sr
    total = LEAD + nar_dur + GAP + dlg_dur + TAIL
    n_frames = int(math.ceil(total * FPS))
    total = n_frames / FPS  # bulatkan ke frame

    # Audio gabungan (untuk mux akhir): silence + narasi + gap + dialog + tail
    ff(["ffmpeg", "-y", "-v", "error",
        "-f", "lavfi", "-t", str(LEAD), "-i", "anullsrc=r=44100:cl=stereo",
        "-i", os.path.join(DEMO, "narasi.mp3"),
        "-f", "lavfi", "-t", str(GAP), "-i", "anullsrc=r=44100:cl=stereo",
        "-i", os.path.join(DEMO, "dialog.mp3"),
        "-f", "lavfi", "-t", str(TAIL), "-i", "anullsrc=r=44100:cl=stereo",
        "-filter_complex",
        "[0][1][2][3][4]concat=n=5:v=0:a=1[out]",
        "-map", "[out]", os.path.join(DEMO, "audio_full.mp3")])
    ff(["ffmpeg", "-y", "-v", "error", "-i",
        os.path.join(DEMO, "audio_full.mp3"),
        "-ac", "1", "-ar", "16000", os.path.join(DEMO, "audio_full.wav")])

    full, _ = read_wav(os.path.join(DEMO, "audio_full.wav"))
    rms = rms_per_frame(full, sr, FPS, total)
    # Threshold amplitudo (tuned dari level Gemini TTS, mean ~-22 dB):
    #   <0.02 tutup, 0.02-0.07 setengah, >0.07 buka
    mouth = np.where(rms < 0.02, 0, np.where(rms < 0.07, 1, 2)).astype(int)
    mouth = median3(mouth)
    # Saat narasi (bukan dialog tokoh), mulut tokoh tetap tertutup
    nar_end = LEAD + nar_dur
    dlg_start = nar_end + GAP
    for i in range(n_frames):
        t = i / FPS
        if t < dlg_start:
            mouth[i] = 0

    # Kedip: tiap ~3,5 detik, mata tertutup 3 frame
    blink_frames = set()
    t = 2.0
    while t < total - 0.5:
        f0 = int(t * FPS)
        blink_frames.update([f0, f0 + 1, f0 + 2])
        t += 3.5

    # Subtitle (pecah per kalimat, maks 55 karakter)
    subs = []
    for text, start, dur in ((NARASI_TEXT, LEAD, nar_dur),
                             (DIALOG_TEXT, dlg_start, dlg_dur)):
        parts = split_subtitle(text)
        per = dur / len(parts)
        for j, p in enumerate(parts):
            subs.append({"start": round(start + j * per, 2),
                         "end": round(start + (j + 1) * per, 2),
                         "text": p})

    timesheet = []
    for i in range(n_frames):
        t = i / FPS
        zoom = 1.0 + 0.06 * (t / total)          # zoom pelan 1.00 -> 1.06
        pan_x = -20 * (t / total)                # geser kiri halus 0 -> -20px
        breath = 3.0 * math.sin(2 * math.pi * t / 2.2)  # napas +-3px
        timesheet.append({
            "frame": i, "t": round(t, 3),
            "mouth": int(mouth[i]),
            "eyes_closed": i in blink_frames,
            "cam": {"zoom": round(zoom, 4), "pan_x": round(pan_x, 1),
                    "pan_y": 0},
            "breath_y": round(breath, 1),
        })

    anchors = json.load(open(os.path.join(HERE, "assets", "prepared",
                                          "anchors.json")))
    scene = {
        "name": "warung-kopi-sari",
        "version": 3,
        "fps": FPS,
        "width": 1920, "height": 1080,
        "duration": total,
        "frames": n_frames,
        "audio": "audio_full.mp3",
        "layout_rule": ("background full-bleed z=0; karakter di sepertiga "
                        "bawah, tengah-kanan frame, tinggi ~85% frame"),
        "layers": [
            {"id": "bg", "file": "assets/prepared/bg-warung-siang.png",
             "x": 0, "y": 0, "w": 1920, "h": 1080, "z": 0,
             "variant": "assets/prepared/bg-warung-malam.png"},
            {"id": "sari", "file": "assets/prepared/char-sari.png",
             "x": CHAR_LAYOUT["x"], "y": CHAR_LAYOUT["y"],
             "w": CHAR_LAYOUT["w"], "h": CHAR_LAYOUT["h"], "z": 1},
        ],
        "anchors": anchors,
        "mouth_parts": {
            "0": None,
            "1": "assets/prepared/mouth_half.png",
            "2": "assets/prepared/mouth_open.png",
        },
        "eye_parts": {
            "closed_L": "assets/prepared/eye_closed_L.png",
            "closed_R": "assets/prepared/eye_closed_R.png",
        },
        "dialogue": [
            {"speaker": "narator", "start": LEAD, "end": nar_end,
             "text": NARASI_TEXT},
            {"speaker": "sari", "start": dlg_start,
             "end": dlg_start + dlg_dur, "text": DIALOG_TEXT},
        ],
        "subtitles": subs,
        "timesheet": timesheet,
    }
    with open(os.path.join(DEMO, "scene.json"), "w") as f:
        json.dump(scene, f, indent=2)
    print(f"scene.json: {n_frames} frame, {total:.2f}s "
          f"(narasi {nar_dur:.2f}s + dialog {dlg_dur:.2f}s)")
    print(f"mulut: tutup={(mouth == 0).sum()} setengah={(mouth == 1).sum()} "
          f"buka={(mouth == 2).sum()}, kedip {len(blink_frames)} frame")


if __name__ == "__main__":
    main()
