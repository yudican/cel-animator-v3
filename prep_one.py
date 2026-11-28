#!/usr/bin/env python3
"""Cel Animator v3 — potong SATU gambar tokoh jadi PNG transparan.

Dipakai API route /api/prep: setelah OpenAI men-generate gambar tokoh,
script ini memotongnya (rembg u2netp, fallback flood-fill) lalu crop ke
bounding box orangnya — sama seperti langkah 2 prep_assets.py, tapi
untuk satu file arbitrer, bukan file demo yang hardcode.

  python3 prep_one.py --src assets/gen-actor-123.png \
      --out assets/prepared/gen-actor-123.png

Output JSON ke stdout: {out, crop_box, size, method}.
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from PIL import Image  # noqa: E402
from prep_assets import cutout_character  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    method = cutout_character(args.src, args.out)

    char = Image.open(args.out)
    alpha = char.split()[-1]
    bbox = alpha.getbbox()
    if bbox is None:
        print(json.dumps({"error": "tidak ada piksel tidak transparan — gambar mungkin kosong"}))
        sys.exit(1)
    pad = 10
    crop_box = (max(0, bbox[0] - pad), max(0, bbox[1] - pad),
                min(char.width, bbox[2] + pad),
                min(char.height, bbox[3] + pad))
    cropped = char.crop(crop_box)
    cropped.save(args.out)
    print(json.dumps({"out": args.out, "crop_box": list(crop_box),
                      "size": list(cropped.size), "method": method}))


if __name__ == "__main__":
    main()
