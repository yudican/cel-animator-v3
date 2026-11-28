#!/usr/bin/env python3
"""Normalisasi SET barbershop ke panggung 1280x720 (aturan base Studio Cel
Dialog) + transformasi anchor wajah ke koordinat kanvas.

  python3 stage_barbershop.py

Output:
  assets/stage/bg-*.png, actor-*.png, asset-*.png (1280x720)
  /tmp/anchors_stage.json (kotak mulut/mata dalam koordinat kanvas)
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
STAGE = os.path.join(HERE, "assets", "stage")
os.makedirs(STAGE, exist_ok=True)

BGS = ["mwzvshrx", "mwzvtcb9", "mwzw19qi", "mwzw5hwb", "mwzw8f0y"]
# (stem cutout, slot) — Budi kiri, Anto kanan
ACTORS = [
    ("mwzvu3c3", "left"), ("mwzvxgqc", "right"),
    ("mwzw1xly", "left"), ("mwzw3syw", "right"),
    ("mwzw673w", "left"), ("mwzw762y", "right"),
    ("mwzw91p7", "left"), ("mwzw9ywo", "right"),
]
ASSETS = ["mwzw4ko8", "mwzwaoe0"]


def run_stage(src, role, out, extra=None):
    cmd = [sys.executable, os.path.join(HERE, "stage_one.py"),
           "--src", src, "--role", role, "--out", out] + (extra or [])
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"stage_one gagal {src}: {r.stderr.strip()}")
    return json.loads(r.stdout.strip())


def main():
    anchors = json.load(open("/tmp/anchors_work.json"))
    stage_anchors = {}
    for stem in BGS:
        r = run_stage(f"assets/gen-background-{stem}.png", "background",
                      f"{STAGE}/bg-{stem}.png")
        print("bg", stem, "->", r["placement"])
    for stem, slot in ACTORS:
        cutout = f"gen-actor-{stem}-cutout.png"
        r = run_stage(f"assets/prepared/{cutout}", "actor",
                      f"{STAGE}/actor-{stem}.png", ["--slot", slot])
        pl = r["placement"]
        # transformasi kotak anchor ke koordinat kanvas
        a = anchors[cutout]
        def tr(box):
            return [round(box[0] * pl["scale"] + pl["x"]),
                    round(box[1] * pl["scale"] + pl["y"]),
                    round(box[2] * pl["scale"] + pl["x"]),
                    round(box[3] * pl["scale"] + pl["y"])]
        stage_anchors[f"actor-{stem}.png"] = {
            "size": [1280, 720],
            "mouth": tr(a["mouth"]),
            "eye_L": tr(a["eye_L"]),
            "eye_R": tr(a["eye_R"]),
        }
        print("actor", stem, slot, "->", pl, "| mouth kanvas:", stage_anchors[f"actor-{stem}.png"]["mouth"])
    for stem in ASSETS:
        r = run_stage(f"assets/prepared/gen-asset-{stem}-cutout.png", "asset",
                      f"{STAGE}/asset-{stem}.png",
                      ["--rect", "560,227,160,267"])
        print("asset", stem, "->", r["placement"])
    json.dump(stage_anchors, open("/tmp/anchors_stage.json", "w"), indent=1)
    print("anchor kanvas tersimpan: /tmp/anchors_stage.json")


if __name__ == "__main__":
    main()
