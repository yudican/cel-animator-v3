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
    for i in range(n_frames):
        t = i / fps
        zoom = 1.0 + 0.06 * (t / total) if total else 1.0
        pan_x = -20 * (t / total) if total else 0
        breath = 3.0 * math.sin(2 * math.pi * t / 2.2)
        timesheet.append({
            "frame": i, "t": round(t, 3),
            "mouth": int(mouth[i]),
            "eyes_closed": i in blink_frames,
            "cam": {"zoom": round(zoom, 4), "pan_x": round(pan_x, 1),
                    "pan_y": 0},
            "breath_y": round(breath, 1),
        })

    out = {"duration": total, "frames": n_frames,
           "dialogue": dialogue, "subtitles": subs, "timesheet": timesheet}
    with open(args.out, "w") as f:
        json.dump(out, f, indent=2)
    print(f"lipsync: {n_frames} frame, {total:.2f}s, "
          f"mulut buka={(mouth == 2).sum()} setengah={(mouth == 1).sum()}")


if __name__ == "__main__":
    main()
