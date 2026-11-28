#!/usr/bin/env python3
"""Terapkan motion engine Manzai ke scene yang sudah ada (tanpa generate
ulang gambar): tambah peta pose, pose per segmen dialog, pose + jendela
in-between per frame, dan kuantisasi mulut/kedip ke on-twos.

  python3 scripts/apply_poses.py scenes/barbershop-sore-hari/scene.json

Peta pose (tokoh -> pose -> layer sumber yang file + anchor wajahnya
dipakai sebagai cel pose itu) ditulis di file ini per scene — untuk
scene baru, peta dibuat Agent Editor dari layer hasil generate.
"""
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

from poses import classify_pose, held_frame, IB_FRAMES  # noqa: E402

# Peta pose barbershop — dari gambar yang SUDAH ADA (lihat contact sheet
# di laporan: tiap gambar shot adalah pose yang berbeda):
#   Budi shot2 = duduk di kursi, tangan di dagu, penuh harap (key)
#   Budi shot3 = berdiri, tangan di kepala, kaget (shock)
#   Budi shot4 = berdiri, tangan terangkat, protes (tsk/point)
#   Budi shot5 = berdiri tegak, senyum tenang (deadpan/delight)
#   Anto shot2 = bersandar di kursi, senyum lebar (delight)
#   Anto shot3 = memegang cermin ke depan (point)
#   Anto shot4 = berdiri, tangan di pinggang, santai (key)
#   Anto shot5 = berdiri, netral (deadpan)
POSE_MAP = {
    "budi": {
        "key": "shot2-budi",
        "delight": "shot5-budi",
        "hmm": "shot2-budi",
        "point": "shot4-budi",
        "turn": "shot3-budi",
        "tsk": "shot4-budi",
        "deadpan": "shot5-budi",
        "shock": "shot3-budi",
    },
    "anto": {
        "key": "shot4-anto",
        "delight": "shot2-anto",
        "hmm": "shot4-anto",
        "point": "shot3-anto",
        "turn": "shot5-anto",
        "tsk": "shot4-anto",
        "deadpan": "shot5-anto",
        "shock": "shot4-anto",  # fallback ke key — belum ada cel kaget Anto
    },
}


def poses_at(dialogue, speakers, t):
    out = {s: "key" for s in speakers}
    for seg in dialogue:
        if seg["start"] <= t < seg["end"]:
            s = str(seg["speaker"]).lower()
            if s != "narator" and seg.get("pose"):
                out[s] = seg["pose"]
            break
    return out


def main():
    path = sys.argv[1]
    with open(path) as f:
        scene = json.load(f)
    fps = scene["fps"]
    dialogue = scene["dialogue"]
    speakers = []
    for seg in dialogue:
        s = str(seg["speaker"]).lower()
        if s != "narator" and s not in speakers:
            speakers.append(s)

    # 1. Pose per segmen dialog.
    for seg in dialogue:
        s = str(seg["speaker"]).lower()
        if s == "narator":
            seg.pop("pose", None)
        else:
            seg["pose"] = classify_pose(seg.get("text", ""))

    # 2. Peta pose -> layer sumber.
    scene["poses"] = {k: dict(v) for k, v in POSE_MAP.items() if k in speakers}

    # 3. Per frame: poses + ib + kuantisasi mulut/kedip ke on-twos.
    ts = scene["timesheet"]
    n_ib_frames = 0
    for i, fr in enumerate(ts):
        held = held_frame(i)
        ht = held / fps
        # mulut + kedip dari frame genap (gambar unik ditahan 2 frame)
        fr["mouth"] = ts[held]["mouth"]
        fr["eyes_closed"] = ts[held]["eyes_closed"]
        poses = poses_at(dialogue, speakers, ht)
        fr["poses"] = poses
        # In-between: 4 frame pertama segmen baru yang pose-nya berubah.
        # (Hapus dulu ib lama supaya re-run tidak meninggalkan sisa.)
        fr.pop("ib", None)
        ib = {}
        for j, seg in enumerate(dialogue):
            seg_start = math.ceil(seg["start"] * fps)
            if j > 0 and seg_start <= i < seg_start + IB_FRAMES:
                prev = poses_at(dialogue, speakers, max(0.0, seg["start"] - 0.01))
                for s in speakers:
                    if prev.get(s, "key") != poses.get(s, "key"):
                        ib[s] = {"from": prev.get(s, "key"),
                                 "p": round(min(1.0, (i - seg_start) / IB_FRAMES), 3)}
        if ib:
            fr["ib"] = ib
            n_ib_frames += 1

    scene["version"] = 4
    with open(path, "w") as f:
        json.dump(scene, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"{path}: {len(ts)} frame, {len(dialogue)} segmen dialog")
    for seg in dialogue:
        print(f"  {seg['start']:5.1f}-{seg['end']:5.1f} {seg['speaker']:<8} "
              f"pose={seg.get('pose') or '-':<8} {seg['text'][:60]}")
    print(f"frame dengan ib: {n_ib_frames}")
    print("pose per tokoh:", {s: sorted({fr['poses'][s] for fr in ts}) for s in speakers})


if __name__ == "__main__":
    main()
