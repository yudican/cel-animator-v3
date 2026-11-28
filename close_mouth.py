#!/usr/bin/env python3
"""Cel Animator v3 — tutup mulut di gambar dasar aktor (base = mulut tutup).

Aturan base "Studio Cel Dialog": gambar dasar karakter WAJIB bermulut
tutup; varian mulut (setengah/buka) adalah lapisan terpisah di atasnya.
Aktor hasil generate yang mulutnya terbuka (kaget/berteriak) harus
diperbaiki DI GAMBAR DASARNYA — bukan ditutup tempelan persegi per frame
(tempelan persegi terlihat tepinya).

Cara: di dalam kotak mulut, deteksi piksel "bukaan mulut" (bukan kulit:
rongga gelap + gigi putih + garis bibir) lalu isi dengan rona kulit
setempat — interpolasi horizontal per baris dari kulit di kiri/kanan
bukaan pada baris yang sama (jadi gradasi vertikal wajah terjaga),
dengan tepi 1px yang dilembutkan. Terakhir gambar garis bibir tertutup.

  python3 close_mouth.py --cutout assets/prepared/gen-actor-X-cutout.png \
      --mouth 268,200,355,285 [--out ...] [--dry-run]

Bila --out tidak diisi, cutout ditimpa di tempat (file mentah
assets/gen-actor-*.png tetap ada, jadi cutout bisa dibuat ulang).
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))


def _skin_mask(a, R, G, B):
    return ((a > 200) & (R > 170) & (R > G + 8) & (G > B + 3)
            & ((R - G) < 75) & ((G - B) < 55))


def _bezier(p0, p1, p2, n=24):
    pts = []
    for i in range(n + 1):
        t = i / n
        x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t ** 2 * p2[0]
        y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t ** 2 * p2[1]
        pts.append((x, y))
    return pts


def close_mouth(im, box):
    """Tutup mulut di kotak box. Mengembalikan (gambar_baru, n_piksel_diisi).

    Langkah: (1) deteksi bukaan mulut (piksel bukan-kulit di kotak);
    (2) perluas ~6px — halo bayangan bibir di sekeliling bukaan ikut
    diisi, kalau tidak ia tertinggal sebagai garis tepi tempelan;
    (3) isi datar per baris dari median kulit di luar isian pada baris
    yang sama (jendela 3 baris, median meredam outlier); (4) blur kuat
    supaya gradasi setempat (bayangan hidung/dagu) ikut terbawa;
    (5) blend Poisson: nilai tepi dipatok ke kulit asli, gradasi blur
    dipertahankan — batas isian menjadi tak terlihat.
    """
    arr = np.asarray(im.convert("RGB")).astype(np.float64)
    alpha = np.asarray(im.split()[-1])
    x0, y0, x1, y1 = [int(v) for v in box]
    w, h = x1 - x0, y1 - y0
    mx0, mx1 = max(0, x0 - 12), min(arr.shape[1], x1 + 12)
    reg = arr[y0:y1, mx0:mx1]
    a = alpha[y0:y1, mx0:mx1]
    skin = _skin_mask(a, reg[..., 0], reg[..., 1], reg[..., 2])
    ox = x0 - mx0  # offset kotak di dalam region
    # (1) bukaan = piksel di kotak yang bukan kulit & tidak transparan
    opening = np.zeros((h, w), dtype=bool)
    for yy in range(h):
        for xx in range(w):
            gx = ox + xx
            opening[yy, xx] = a[yy, gx] > 200 and not skin[yy, gx]
    if not opening.any():
        return im.convert("RGBA"), 0
    # (2) perluas 6px (halo bayangan bibir ikut diisi)
    dil = Image.fromarray((opening * 255).astype(np.uint8), "L")
    fill = np.asarray(dil.filter(ImageFilter.MaxFilter(13))) > 0
    # (3) isi datar: gradasi VERTIKAL (bukan horizontal). Rona area mulut
    # ditentukan bayangan hidung di atas -> dagu di bawah; kulit pipi di
    # kiri/kanan lebih terang dan membuat isian tampak tempelan bila
    # dipakai sebagai acuan. Jadi tone = interpolasi vertikal antara
    # median kulit strip atas (tepat di atas isian) dan strip bawah.
    def strip_tone(r0, r1):
        r0, r1 = max(0, r0), min(arr.shape[0], r1)
        if r1 <= r0:
            return None
        a_s = alpha[r0:r1, x0:x1]
        rgb = arr[r0:r1, x0:x1]
        m = _skin_mask(a_s, rgb[..., 0], rgb[..., 1], rgb[..., 2])
        if not m.any():
            return None
        return np.median(rgb[m], axis=0)
    top_tone = strip_tone(y0 - 14, y0)
    bot_tone = strip_tone(y1, y1 + 14)
    if top_tone is None and bot_tone is None:
        top_tone = bot_tone = np.array([235.0, 200.0, 175.0])
    if top_tone is None:
        top_tone = bot_tone
    if bot_tone is None:
        bot_tone = top_tone
    for yy in range(h):
        if not fill[yy].any():
            continue
        fy = yy / max(1, h - 1)
        tone = top_tone * (1 - fy) + bot_tone * fy
        idx = np.where(fill[yy])[0]
        for xx in idx:
            arr[y0 + yy, x0 + xx] = tone
    n_filled = int(fill.sum())
    # (4) blur kuat -> gradasi setempat ikut terbawa
    flat_img = Image.fromarray(arr.astype(np.uint8), "RGB")
    pad = 40
    bx0, by0 = max(0, x0 - pad), max(0, y0 - pad)
    bx1, by1 = min(arr.shape[1], x1 + pad), min(arr.shape[0], y1 + pad)
    blurred = flat_img.crop((bx0, by0, bx1, by1)).filter(ImageFilter.GaussianBlur(15))
    barr = np.asarray(blurred).astype(np.float64)
    for yy in range(h):
        for xx in range(w):
            if fill[yy, xx]:
                arr[y0 + yy, x0 + xx] = barr[yy + y0 - by0, xx + x0 - bx0]
    # (5) blend Laplace (harmonic): rona isian = interpolasi halus dari
    # kulit di SEMUA tepi (atas/bawah/kiri/kanan) — menangkap gradasi
    # vertikal (bayangan hidung->dagu) MAUPUN horizontal (bayangan sisi
    # wajah). Panduan gradasi dari isian datar justru melawan (isiannya
    # rata horizontal), jadi laplacian panduan dibuat NOL: f = rata-rata
    # 4 tetangga, tetangga di luar isian = kulit asli. Iterasi Jacobi.
    g = arr[y0:y1, x0:x1].copy()  # nilai awal (isian blur)
    f = arr[y0:y1, x0:x1].copy()
    orig_box = np.asarray(im.convert("RGB")).astype(np.float64)[y0:y1, x0:x1]
    f[~fill] = orig_box[~fill]
    for _ in range(800):
        up, down = np.roll(f, 1, axis=0), np.roll(f, -1, axis=0)
        left, right = np.roll(f, 1, axis=1), np.roll(f, -1, axis=1)
        up[0, :] = f[0, :]
        down[-1, :] = f[-1, :]
        left[:, 0] = f[:, 0]
        right[:, -1] = f[:, -1]
        f_new = 0.25 * (up + down + left + right)
        f_new[~fill] = orig_box[~fill]
        delta = np.abs(f_new[fill] - f[fill]).max() if fill.any() else 0
        f = f_new
        if delta < 0.02:
            break
    arr[y0:y1, x0:x1] = np.clip(f, 0, 255)
    box_mask = Image.fromarray((fill * 255).astype(np.uint8), "L")
    box_mask = box_mask.filter(ImageFilter.GaussianBlur(1))
    mask = Image.new("L", im.size, 0)
    mask.paste(box_mask, (x0, y0))
    orig = im.convert("RGBA")
    filled_img = Image.fromarray(arr.astype(np.uint8), "RGB").convert("RGBA")
    out = Image.composite(filled_img, orig, mask)
    # garis bibir tertutup (lengkung tipis saja)
    d = ImageDraw.Draw(out)
    lw = max(2, h // 11)
    y = y0 + h * 0.52
    d.line(_bezier((x0 + w * 0.24, y - h * 0.04),
                   (x0 + w * 0.5, y + h * 0.10),
                   (x0 + w * 0.76, y - h * 0.04)),
           fill=(125, 59, 52, 255), width=lw, joint="curve")
    return out, n_filled


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cutout", required=True)
    ap.add_argument("--mouth", required=True,
                    help="kotak mulut x0,y0,x1,y1 (koordinat cutout)")
    ap.add_argument("--out", default=None)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    box = [int(v) for v in args.mouth.split(",")]
    im = Image.open(args.cutout).convert("RGBA")
    out, n = close_mouth(im, box)
    print(f"{args.cutout}: {n} piksel bukaan mulut diisi kulit")
    if args.dry_run:
        return
    dest = args.out or args.cutout
    out.save(dest)
    print("tersimpan:", dest)


if __name__ == "__main__":
    main()
