#!/usr/bin/env python3
"""Cel Animator v3 — gambar part mulut/mata untuk aktor hasil generate.

Model base "Studio Cel Dialog": gambar dasar aktor WAJIB bermulut tutup
(diperbaiki di cutout via close_mouth.py bila aslinya terbuka); varian
mulut/mata adalah LAPISAN TERPISAH di atasnya — bukan tempelan persegi
(tempelan persegi terlihat tepinya, sudah dibuktikan).

  python3 make_face_parts.py --anchors /tmp/anchors_stage.json --images assets/stage

Input: gambar panggung 1280x720 + anchor kotak (mulut, mata L/R) dalam
koordinat kanvas. Output per aktor (di assets/prepared/parts/):
  <stem>-mouth-half.png    (mulut=1: setengah buka, bentuk mulut saja)
  <stem>-mouth-open.png    (mulut=2: buka lebar, gigi + lidah)
  <stem>-eye-L-closed.png  (kedip: elips kulit bentuk mata + garis bulu)
  <stem>-eye-R-closed.png
Tidak ada mouth-closed: gambar dasar sudah bermulut tutup, jadi mulut=0
tidak menempel apa-apa (seperti demo: mouth_parts['0'] = None).
Part digambar 2x ukuran kotak (detail terjaga saat di-scale ke kotak).
"""
import argparse
import json
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
PREP = os.path.join(HERE, "assets", "prepared")
PARTS = os.path.join(PREP, "parts")
SCALE = 2  # part digambar 2x kotak anchor


def _skin_mask(a, R, G, B):
    return ((a > 200) & (R > 170) & (R > G + 8) & (G > B + 3)
            & ((R - G) < 75) & ((G - B) < 55))


def sample_skin(im, face_box):
    """Median warna kulit di region wajah (fallback bila tetangga kosong)."""
    arr = np.asarray(im.convert("RGB")).astype(np.int16)
    alpha = np.asarray(im.split()[-1])
    x0, y0, x1, y1 = [max(0, v) for v in face_box]
    x1, y1 = min(arr.shape[1], x1), min(arr.shape[0], y1)
    region = arr[y0:y1, x0:x1]
    a = alpha[y0:y1, x0:x1]
    skin = _skin_mask(a, region[..., 0], region[..., 1], region[..., 2])
    if int(skin.sum()) >= 200:
        return tuple(int(np.median(region[..., c][skin])) for c in range(3))
    op = a > 200
    if int(op.sum()) == 0:
        return (245, 210, 185)
    return tuple(int(np.median(region[..., c][op])) for c in range(3))


def _strip_median(arr, alpha, box):
    """Median warna kulit di satu strip (x0,y0,x1,y1). None bila kurang."""
    x0, y0, x1, y1 = box
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(arr.shape[1], x1), min(arr.shape[0], y1)
    if x1 <= x0 or y1 <= y0:
        return None
    reg = arr[y0:y1, x0:x1]
    a = alpha[y0:y1, x0:x1]
    skin = _skin_mask(a, reg[..., 0], reg[..., 1], reg[..., 2])
    if int(skin.sum()) < 25:
        return None
    return np.array([np.median(reg[..., c][skin]) for c in range(3)], dtype=float)


def _bezier(p0, p1, p2, n=24):
    pts = []
    for i in range(n + 1):
        t = i / n
        x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t ** 2 * p2[0]
        y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t ** 2 * p2[1]
        pts.append((x, y))
    return pts


def draw_mouth_half(d, w, h):
    """Mulut setengah buka: bentuk gelap + selip gigi tipis di atas.
    Bentuk mulai dari ATAS kotak (garis bibir) dan membuka ke bawah
    (rahang turun) — bukan di tengah kotak. Lebar 0.62w supaya menutup
    garis bibir dasar (0.24w-0.76w)."""
    mw, mh = w * 0.62, h * 0.55
    x0, y0 = (w - mw) / 2, h * 0.05
    d.rounded_rectangle([int(x0), int(y0), int(x0 + mw), int(y0 + mh)],
                        radius=int(mh * 0.5),
                        fill=(94, 26, 26, 255), outline=(61, 15, 15, 255),
                        width=max(1, h // 32))
    d.rounded_rectangle([int(x0 + mw * 0.08), int(y0 + mh * 0.05),
                         int(x0 + mw * 0.92), int(y0 + mh * 0.34)],
                        radius=int(mh * 0.14), fill=(250, 250, 245, 255))
    d.line(_bezier((w * 0.30, h * 0.80), (w * 0.5, h * 0.85), (w * 0.70, h * 0.80)),
           fill=(125, 59, 52, 255), width=max(2, h // 16), joint="curve")


def draw_mouth_open(d, w, h):
    """Mulut buka lebar: gigi atas, rongga gelap, lidah merah muda.
    Bentuk mulai dari ATAS kotak (garis bibir) dan membuka ke bawah
    (rahang turun). Lebar 0.72w supaya menutup garis bibir dasar."""
    mw, mh = w * 0.72, h * 0.90
    x0, y0 = (w - mw) / 2, h * 0.02
    d.rounded_rectangle([int(x0), int(y0), int(x0 + mw), int(y0 + mh)],
                        radius=int(mh * 0.45),
                        fill=(110, 27, 27, 255), outline=(61, 15, 15, 255),
                        width=max(1, h // 28))
    d.rounded_rectangle([int(x0 + mw * 0.06), int(y0 + mh * 0.04),
                         int(x0 + mw * 0.94), int(y0 + mh * 0.26)],
                        radius=int(mh * 0.10), fill=(252, 252, 246, 255))
    d.line([(x0 + mw * 0.06, y0 + mh * 0.26), (x0 + mw * 0.94, y0 + mh * 0.26)],
           fill=(200, 200, 190, 255), width=max(1, h // 44))
    d.ellipse([x0 + mw * 0.18, y0 + mh * 0.55, x0 + mw * 0.82, y0 + mh * 0.95],
              fill=(229, 143, 143, 255))
    d.ellipse([x0 + mw * 0.32, y0 + mh * 0.60, x0 + mw * 0.68, y0 + mh * 0.80],
              fill=(240, 170, 170, 255))


def draw_eye_closed(d, w, h, outer_left):
    """Garis mata tertutup: lengkung tipis di tengah kotak + 2 bulu kecil
    di ujung luar. Garis harus tipis — tebal berlebihan terlihat seperti
    alis/cat wajah. Garis di 0.68h, tempat kedua kelopak bertemu
    (tengah iris — kotak mata hasil grounding hanya membungkus iris
    lalu diperluas ke atas, jadi iris ada di sepertiga bawah kotak)."""
    lw = max(2, h // 16)
    y = h * 0.68
    d.line(_bezier((w * 0.20, y - h * 0.06), (w * 0.5, y + h * 0.10),
                   (w * 0.80, y - h * 0.06)), fill=(42, 26, 18, 255),
           width=lw, joint="curve")
    ox = w * 0.16 if outer_left else w * 0.84
    dx = -1 if outer_left else 1
    for i, ln in enumerate([0.14, 0.18]):
        x1 = ox + dx * i * w * 0.04
        d.line([(x1, y - h * 0.04),
                (x1 + dx * w * 0.07, y - h * 0.04 + h * ln)],
               fill=(42, 26, 18, 255), width=max(1, lw - 1))


def almond_patch(im, box, size, tone=0.97):
    """Elips kulit bentuk mata (bukan persegi) untuk menutup mata terbuka
    saat kedip. Gradasi vertikal dari strip atas/bawah kotak (bayangan
    alis -> pipi). `size` = ukuran part (2x kotak)."""
    arr = np.asarray(im.convert("RGB")).astype(np.int16)
    alpha = np.asarray(im.split()[-1])
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    top = _strip_median(arr, alpha, (x0, max(0, y0 - 14), x1, y0))
    bottom = _strip_median(arr, alpha, (x0, y1, x1, min(arr.shape[0], y1 + 14)))
    glob = np.array(sample_skin(im, [max(0, x0 - 30), max(0, y0 - 30),
                                     min(arr.shape[1], x1 + 30),
                                     min(arr.shape[0], y1 + 30)]), dtype=float)
    top = top if top is not None else (bottom if bottom is not None else glob)
    bottom = bottom if bottom is not None else (top if top is not None else glob)
    pw, ph = size
    ys = np.linspace(0, 1, ph)[:, None, None]
    grad = (top[None, None, :] * (1 - ys) + bottom[None, None, :] * ys)
    grad = np.broadcast_to(grad, (ph, pw, 3)).copy()
    grad = (grad * tone).clip(0, 255).astype(np.uint8)
    grad_img = Image.fromarray(grad, "RGB")
    mask = Image.new("L", (pw, ph), 0)
    d = ImageDraw.Draw(mask)
    # elips mata: tengah (0.5w, 0.65h), lebar 0.88w, tinggi 0.54h —
    # menutup seluruh iris (iris ada di sepertiga bawah kotak)
    d.ellipse([pw * 0.06, ph * 0.38, pw * 0.94, ph * 0.92], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(max(1, pw // 20)))
    out = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
    out.paste(grad_img, (0, 0), mask)
    return out


def make_parts(image_path, anchors, stem):
    """Part untuk satu gambar panggung (1280x720) + anchor kanvas.
    Mulut: bentuk saja di atas transparan (dasar sudah mulut tutup).
    Mata: elips kulit + garis bulu. Tanpa mouth-closed."""
    im = Image.open(image_path).convert("RGBA")
    boxes = {k: anchors[k] for k in ("mouth", "eye_L", "eye_R")}
    os.makedirs(PARTS, exist_ok=True)
    out = {}
    for name, box, draw in [
        ("mouth-half", boxes["mouth"], draw_mouth_half),
        ("mouth-open", boxes["mouth"], draw_mouth_open),
    ]:
        w, h = (box[2] - box[0]) * SCALE, (box[3] - box[1]) * SCALE
        part = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(part)
        draw(d, w, h)
        path = os.path.join(PARTS, f"{stem}-{name}.png")
        part.save(path)
        out[name] = path
    for name, box, outer_left in [
        ("eye-L-closed", boxes["eye_L"], True),
        ("eye-R-closed", boxes["eye_R"], False),
    ]:
        w, h = (box[2] - box[0]) * SCALE, (box[3] - box[1]) * SCALE
        part = almond_patch(im, box, (w, h), tone=0.97)
        d = ImageDraw.Draw(part)
        draw_eye_closed(d, w, h, outer_left)
        path = os.path.join(PARTS, f"{stem}-{name}.png")
        part.save(path)
        out[name] = path
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--anchors", required=True)
    ap.add_argument("--images", default=os.path.join(HERE, "assets", "stage"))
    args = ap.parse_args()
    anchors = json.load(open(args.anchors))
    for fn, a in anchors.items():
        img = os.path.join(args.images, fn)
        if not os.path.exists(img):
            print("SKIP (tidak ada):", fn)
            continue
        stem = fn.replace(".png", "")
        out = make_parts(img, a, stem)
        print(fn)
        for k, v in out.items():
            print("   ", k, "->", os.path.relpath(v, HERE))


if __name__ == "__main__":
    main()
