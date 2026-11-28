#!/usr/bin/env python3
"""Cel Animator v3 — normalisasi gambar ke panggung 16:9 1280x720.

Aturan base "Studio Cel Dialog": SEMUA gambar satu rasio 16:9 dan satu
ukuran (1280x720) agar posisinya pas. Skrip ini mengubah satu gambar
menjadi file panggung 1280x720:

  background: cover-resize (isi penuh 1280x720, crop tengah bila perlu).
  actor:      cutout transparan diskala ke tinggi --height (default 600),
              kaki di garis lantai y=720, posisi horizontal di slot
              (left: x 120-560, right: x 720-1160, center: tengah).
              Skala dihitung dari bbox alpha (bukan ukuran file) supaya
              posisi kaki & skala tokoh konsisten antar shot.
  asset:      cutout diskala agar muat di --rect (x,y,w,h, koordinat
              1280x720), posisi tengah rect.

Output stdout: satu baris JSON {"out", "role", "placement": {x, y,
scale, w, h}} — (x,y) = kiri-atas gambar sumber di kanvas, scale =
faktor resize. Dipakai pemanggil untuk mentransformasi kotak anchor
wajah ke koordinat kanvas: baru = lama*scale + (x, y).

  python3 stage_one.py --src assets/gen-background-X.png \
      --role background --out assets/stage/bg-X.png
  python3 stage_one.py --src assets/prepared/gen-actor-Y-cutout.png \
      --role actor --slot left --out assets/stage/actor-Y.png
  python3 stage_one.py --src assets/prepared/gen-asset-Z-cutout.png \
      --role asset --rect 560,227,160,267 --out assets/stage/asset-Z.png
"""
import argparse
import json
import os

from PIL import Image

W, H = 1280, 720


def _alpha_bbox(im):
    a = im.split()[-1]
    return a.getbbox()  # (x0,y0,x1,y1) piksel alpha>0, atau None


def stage_background(im):
    """Cover-resize ke 1280x720 (crop tengah)."""
    im = im.convert("RGB")
    sw, sh = im.size
    scale = max(W / sw, H / sh)
    nw, nh = int(sw * scale + 0.5), int(sh * scale + 0.5)
    im = im.resize((nw, nh), Image.LANCZOS)
    x0, y0 = (nw - W) // 2, (nh - H) // 2
    return im.crop((x0, y0, x0 + W, y0 + H)), {"x": 0, "y": 0, "scale": scale, "w": W, "h": H}


def stage_actor(im, slot="center", height=600):
    """Cutout -> kanvas 1280x720 transparan. Kaki (bawah bbox alpha) di
    y=720, tinggi bbox = `height`, x di tengah slot."""
    im = im.convert("RGBA")
    bbox = _alpha_bbox(im)
    if bbox is None:
        raise ValueError("gambar tidak punya piksel tak-transparan")
    bx0, by0, bx1, by1 = bbox
    bw, bh = bx1 - bx0, by1 - by0
    scale = height / bh
    nw, nh = int(im.width * scale + 0.5), int(im.height * scale + 0.5)
    placed = im.resize((nw, nh), Image.LANCZOS)
    # bbox setelah scale (relatif ke kiri-atas gambar yang diskala)
    sbx0, sby1 = int(bx0 * scale + 0.5), int(by1 * scale + 0.5)
    # slot horizontal (koordinat kanvas)
    slots = {"left": (120, 560), "right": (720, 1160), "center": (0, 1280)}
    sx0, sx1 = slots.get(slot, (0, 1280))
    # pusat bbox harus di tengah slot
    cx = (sx0 + sx1) // 2
    px = cx - (sbx0 + int(bw * scale + 0.5) // 2)
    py = H - sby1  # bawah bbox di y=720
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    canvas.alpha_composite(placed, (px, py))
    return canvas, {"x": px, "y": py, "scale": scale, "w": nw, "h": nh}


def stage_asset(im, rect):
    """Cutout -> kanvas 1280x720, muat di rect (x,y,w,h), posisi tengah."""
    im = im.convert("RGBA")
    x, y, rw, rh = [int(v) for v in rect.split(",")]
    bbox = _alpha_bbox(im)
    if bbox is None:
        raise ValueError("gambar tidak punya piksel tak-transparan")
    bx0, by0, bx1, by1 = bbox
    bw, bh = bx1 - bx0, by1 - by0
    scale = min(rw / bw, rh / bh)
    nw, nh = int(im.width * scale + 0.5), int(im.height * scale + 0.5)
    placed = im.resize((nw, nh), Image.LANCZOS)
    sbx0, sby0 = int(bx0 * scale + 0.5), int(by0 * scale + 0.5)
    sbw, sbh = int(bw * scale + 0.5), int(bh * scale + 0.5)
    px = x + (rw - sbw) // 2 - sbx0
    py = y + (rh - sbh) // 2 - sby0
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    canvas.alpha_composite(placed, (px, py))
    return canvas, {"x": px, "y": py, "scale": scale, "w": nw, "h": nh}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--role", required=True, choices=["background", "actor", "asset"])
    ap.add_argument("--out", required=True)
    ap.add_argument("--slot", default="center", choices=["left", "right", "center"])
    ap.add_argument("--height", type=int, default=600)
    ap.add_argument("--rect", default="560,227,160,267")
    args = ap.parse_args()
    im = Image.open(args.src)
    if args.role == "background":
        canvas, pl = stage_background(im)
    elif args.role == "actor":
        canvas, pl = stage_actor(im, slot=args.slot, height=args.height)
    else:
        canvas, pl = stage_asset(im, rect=args.rect)
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    canvas.save(args.out)
    print(json.dumps({"out": args.out, "role": args.role, "placement": pl}))


if __name__ == "__main__":
    main()
