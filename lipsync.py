#!/usr/bin/env python3
"""Cel Animator v3 — lip-sync dari audio.

Bangun timesheet + subtitle + dialogue dari SATU file audio dan daftar
segmen dialog. Logika amplitudo sama dengan make_timesheet.py:
RMS per frame (24 fps) -> mulut 0=tutup / 1=setengah / 2=buka
(threshold 0.02/0.07, median filter 3 frame); mulut hanya bergerak saat
pembicara yang ada di --mouth-speakers bicara; kedip tiap ~3,5 detik.

  python3 lipsync.py --audio demo/audio_full.mp3 \
      --dialogue '[{"speaker":"sari","start":6.17,"end":13.22,"text":"..."}]' \
      --mouth-speakers sari --fps 24 --out /tmp/timesheet.json

Output JSON: {duration, frames, dialogue, subtitles, timesheet}.
"""
import argparse
import json
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from make_timesheet import median3, rms_per_frame, split_subtitle, wav_of, read_wav  # noqa: E402
from poses import classify_pose, held_frame, IB_FRAMES  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--audio", required=True)
    ap.add_argument("--dialogue", required=True,
                    help="JSON array: [{speaker, start, end, text}]")
    ap.add_argument("--mouth-speakers", default="",
                    help="pembicara yang mulutnya bergerak, pisah koma")
    ap.add_argument("--fps", type=int, default=24)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    dialogue = json.loads(args.dialogue)
    mouth_speakers = {s.strip() for s in args.mouth_speakers.split(",") if s.strip()}
    fps = args.fps

    wav_path, sr = wav_of(args.audio)
    samples, _ = read_wav(wav_path)
    # wav 16k hanya file kerja sementara — hapus lagi
    try:
        os.remove(wav_path)
    except OSError:
        pass
    total = len(samples) / sr
    n_frames = int(math.ceil(total * fps))
    total = n_frames / fps

    rms = rms_per_frame(samples, sr, fps, total)
    mouth = np.where(rms < 0.02, 0, np.where(rms < 0.07, 1, 2)).astype(int)
    mouth = median3(mouth)
    # Mulut hanya bergerak di segmen pembicara yang dipilih
    moving = [False] * n_frames
    for seg in dialogue:
        if seg["speaker"] in mouth_speakers:
            for i in range(n_frames):
                t = i / fps
                if seg["start"] <= t < seg["end"]:
                    moving[i] = True
    for i in range(n_frames):
        if not moving[i]:
            mouth[i] = 0

    blink_frames = set()
    t = 2.0
    while t < total - 0.5:
        f0 = int(t * fps)
        blink_frames.update([f0, f0 + 1, f0 + 2])
        t += 3.5

    subs = []
    for seg in dialogue:
        parts = split_subtitle(seg["text"])
        dur = seg["end"] - seg["start"]
        per = dur / len(parts)
        for j, p in enumerate(parts):
            subs.append({"start": round(seg["start"] + j * per, 2),
                         "end": round(seg["start"] + (j + 1) * per, 2),
                         "text": p})

    timesheet = []
    # Pose per segmen (ala Manzai): pembicara dari klasifikasi kalimat,
    # pendengar = key. Disimpan per segmen di dialogue + per frame di poses.
    speakers = []
    for seg in dialogue:
        s = str(seg["speaker"]).lower()
        if s != "narator" and s not in speakers:
            speakers.append(s)
    seg_poses = []
    for seg in dialogue:
        s = str(seg["speaker"]).lower()
        seg["pose"] = None if s == "narator" else classify_pose(seg.get("text", ""))
        seg_poses.append(seg["pose"])

    def poses_at(t):
        out = {s: "key" for s in speakers}
        for seg in dialogue:
            if seg["start"] <= t < seg["end"]:
                s = str(seg["speaker"]).lower()
                if s != "narator" and seg.get("pose"):
                    out[s] = seg["pose"]
                break
        return out

    def poses_before(t):
        # Pose tiap tokoh sesaat SEBELUM detik t (untuk deteksi pergantian).
        return poses_at(max(0.0, t - 0.01))

    # On-twos: mulut ditahan 2 frame (gambar unik dari frame genap).
    mouth_held = mouth.copy()
    for i in range(n_frames):
        mouth_held[i] = mouth[held_frame(i)]

    for i in range(n_frames):
        t = i / fps
        held = held_frame(i)
        ht = held / fps
        zoom = 1.0 + 0.06 * (t / total) if total else 1.0
        pan_x = -20 * (t / total) if total else 0
        breath = 3.0 * math.sin(2 * math.pi * t / 2.2)
        poses = poses_at(ht)
        # In-between: 4 frame pertama segmen baru yang pose tokohnya berubah.
        ib = {}
        for j, seg in enumerate(dialogue):
            seg_start = int(math.ceil(seg["start"] * fps))
            if j > 0 and seg_start <= i < seg_start + IB_FRAMES:
                prev = poses_before(seg["start"])
                for s in speakers:
                    if prev.get(s, "key") != poses.get(s, "key"):
                        ib[s] = {"from": prev.get(s, "key"),
                                 "p": min(1.0, (i - seg_start) / IB_FRAMES)}
        fr = {
            "frame": i, "t": round(t, 3),
            "mouth": int(mouth_held[i]),
            "eyes_closed": held in blink_frames,
            "cam": {"zoom": round(zoom, 4), "pan_x": round(pan_x, 1),
                    "pan_y": 0},
            "breath_y": round(breath, 1),
            "poses": poses,
        }
        if ib:
            fr["ib"] = ib
        timesheet.append(fr)

    out = {"duration": total, "frames": n_frames,
           "dialogue": dialogue, "subtitles": subs, "timesheet": timesheet}
    with open(args.out, "w") as f:
        json.dump(out, f, indent=2)
    print(f"lipsync: {n_frames} frame, {total:.2f}s, "
          f"mulut buka={(mouth == 2).sum()} setengah={(mouth == 1).sum()}")


if __name__ == "__main__":
    main()
