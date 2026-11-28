#!/usr/bin/env python3
"""Cel Animator v3 — asset prep.

Normalisasi aset ke 1920x1080, potong tokoh jadi PNG transparan (rembg,
fallback: flood-fill color-key + feather), dan crop part mulut/mata dari
gambar varian (anchor dari muse.visual_grounding, skala 0-1000 -> px).

Output: assets/prepared/*.png + anchors.json
"""
import json
import os
import sys
from collections import deque

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "assets")
PREP = os.path.join(ASSETS, "prepared")
os.makedirs(PREP, exist_ok=True)

W, H = 1920, 1080
CHAR_W, CHAR_H = 1920, 1280  # ukuran asli gambar tokoh

# Anchor dari visual grounding (skala 0-1000 pada gambar tokoh 1920x1280)
MOUTH_BBOX_1000 = (471, 377, 534, 409)
EYE_L_BBOX_1000 = (431, 280, 476, 313)
EYE_R_BBOX_1000 = (521, 266, 567, 301)


def s1000_to_px(box, w=CHAR_W, h=CHAR_H):
    x0, y0, x1, y1 = box
    return (int(x0 / 1000 * w), int(y0 / 1000 * h),
            int(x1 / 1000 * w), int(y1 / 1000 * h))


def pad_box(box, pad):
    x0, y0, x1, y1 = box
    return (max(0, x0 - pad), max(0, y0 - pad),
            min(CHAR_W, x1 + pad), min(CHAR_H, y1 + pad))


def feathered_ellipse_mask(size, feather=6):
    """Mask alpha berbentuk elips dengan tepi feathered."""
    mask = Image.new("L", size, 0)
    d = ImageDraw.Draw(mask)
    d.ellipse([0, 0, size[0] - 1, size[1] - 1], fill=255)
    return mask.filter(ImageFilter.GaussianBlur(feather))


def crop_part(src_path, box, out_path, feather=6):
    img = Image.open(src_path).convert("RGBA")
    crop = img.crop(box)
    mask = feathered_ellipse_mask(crop.size, feather)
    crop.putalpha(mask)
    crop.save(out_path)
    return out_path


def floodfill_key(img):
    """Fallback kalau rembg tidak ada: hapus background krem via flood-fill
    dari tepi + feather. Mengembalikan RGBA."""
    img = img.convert("RGBA")
    arr = np.asarray(img).astype(np.int16)
    h, w, _ = arr.shape
    # warna latar: median piksel tepi
    edge = np.concatenate([arr[0, :, :3], arr[-1, :, :3],
                           arr[:, 0, :3], arr[:, -1, :3]])
    bg = np.median(edge, axis=0)
    dist = np.abs(arr[:, :, :3] - bg).sum(axis=2)
    # flood fill dari semua piksel tepi yang mirip latar
    seen = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if dist[y, x] < 45 and not seen[y, x]:
                seen[y, x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if dist[y, x] < 45 and not seen[y, x]:
                seen[y, x] = True
                q.append((x, y))
    while q:
        x, y = q.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny, nx]:
                if dist[ny, nx] < 45:
                    seen[ny, nx] = True
                    q.append((nx, ny))
    alpha = np.where(seen, 0, 255).astype(np.uint8)
    # feather tepi alpha
    a_img = Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(2))
    out = img.copy()
    out.putalpha(a_img)
    return out


def cutout_character(src_path, out_path):
    """Potong tokoh jadi PNG transparan.

    Model default rembg 2.x (bria-rmbg, 1 GB) bikin OOM di VM 6 GB, jadi
    pakai model ringan u2netp + gambar diperkecil dulu, lalu mask-nya
    di-upscale kembali ke ukuran asli supaya koordinat anchor tetap cocok.
    """
    try:
        from rembg import remove, new_session
        img = Image.open(src_path).convert("RGB")
        small = img.copy()
        if small.width > 1280:
            small = small.resize(
                (1280, int(small.height * 1280 / small.width)),
                Image.LANCZOS)
        session = new_session("u2netp")
        mask = remove(small, session=session, only_mask=True,
                      alpha_matting=False)
        mask = mask.resize(img.size, Image.LANCZOS)
        mask = mask.filter(ImageFilter.GaussianBlur(1.5))
        out = img.copy()
        out.putalpha(mask)
        out.save(out_path)
        print("rembg cutout OK (u2netp):", out_path)
        return "rembg-u2netp"
    except Exception as e:
        print(f"rembg gagal ({e}) -> fallback flood-fill color-key")
        img = Image.open(src_path)
        out = floodfill_key(img)
        out.save(out_path)
        print("flood-fill cutout OK:", out_path)
        return "floodfill"


def main():
    # 1. Background -> 1920x1080
    for name in ("bg-warung-siang", "bg-warung-malam"):
        src = next(f for f in os.listdir(ASSETS) if name in f and f.endswith(".png"))
        img = Image.open(os.path.join(ASSETS, src)).convert("RGB")
        img = img.resize((W, H), Image.LANCZOS)
        img.save(os.path.join(PREP, f"{name}.png"))
        print("bg:", name, "->", (W, H))

    # 2. Tokoh -> PNG transparan (ukuran asli 1920x1280 dipertahankan,
    #    composer yang me-resize/posisi sesuai scene.json)
    base = next(f for f in os.listdir(ASSETS)
                if "char-sari-base" in f and f.endswith(".png"))
    method = cutout_character(os.path.join(ASSETS, base),
                              os.path.join(PREP, "char-sari.png"))

    # 2b. Crop tokoh ke bounding box orangnya (dari alpha channel) supaya
    #     composer bisa scale by-height tanpa mengubah aspek rasio.
    char = Image.open(os.path.join(PREP, "char-sari.png"))
    alpha = char.split()[-1]
    bbox = alpha.getbbox()
    pad = 10
    crop_box = (max(0, bbox[0] - pad), max(0, bbox[1] - pad),
                min(char.width, bbox[2] + pad),
                min(char.height, bbox[3] + pad))
    char.crop(crop_box).save(os.path.join(PREP, "char-sari.png"))
    print("char crop box (kanvas asli):", crop_box,
          "-> ukuran baru:", char.crop(crop_box).size)

    # 3. Part mulut/mata (crop dari gambar varian, mask elips feathered)
    mouth_box = pad_box(s1000_to_px(MOUTH_BBOX_1000), 18)
    eye_l_box = pad_box(s1000_to_px(EYE_L_BBOX_1000), 12)
    eye_r_box = pad_box(s1000_to_px(EYE_R_BBOX_1000), 12)

    half = next(f for f in os.listdir(ASSETS)
                if "char-sari-mouth-half" in f and f.endswith(".png"))
    open_ = next(f for f in os.listdir(ASSETS)
                 if "char-sari-mouth-open" in f and f.endswith(".png"))
    closed = next(f for f in os.listdir(ASSETS)
                  if "char-sari-eyes-closed" in f and f.endswith(".png"))
    crop_part(os.path.join(ASSETS, half), mouth_box,
              os.path.join(PREP, "mouth_half.png"))
    crop_part(os.path.join(ASSETS, open_), mouth_box,
              os.path.join(PREP, "mouth_open.png"))
    crop_part(os.path.join(ASSETS, closed), eye_l_box,
              os.path.join(PREP, "eye_closed_L.png"))
    crop_part(os.path.join(ASSETS, closed), eye_r_box,
              os.path.join(PREP, "eye_closed_R.png"))
    print("parts: mouth_half, mouth_open, eye_closed_L, eye_closed_R")

    # 4. Contact sheet untuk verifikasi visual
    parts = ["mouth_half.png", "mouth_open.png",
             "eye_closed_L.png", "eye_closed_R.png"]
    thumbs = []
    for p in parts:
        im = Image.open(os.path.join(PREP, p)).convert("RGBA")
        bg = Image.new("RGBA", im.size, (240, 230, 210, 255))
        bg.alpha_composite(im)
        thumbs.append(bg.convert("RGB"))
    cw = max(t.width for t in thumbs)
    ch = sum(t.height for t in thumbs) + 30 * len(thumbs)
    sheet = Image.new("RGB", (cw, ch), (255, 255, 255))
    y = 0
    for t in thumbs:
        sheet.paste(t, (0, y))
        y += t.height + 30
    sheet.save(os.path.join(PREP, "contact_parts.png"))
    print("contact sheet:", os.path.join(PREP, "contact_parts.png"))

    # 5. Anchor (koordinat lokal kanvas tokoh 1920x1280)
    def center(box):
        return {"x": (box[0] + box[2]) // 2, "y": (box[1] + box[3]) // 2}
    anchors = {
        "char_canvas": [CHAR_W, CHAR_H],
        "crop_box": list(crop_box),  # posisi crop di kanvas asli 1920x1280
        "mouth": {"box": list(mouth_box), "center": center(mouth_box)},
        "eye_L": {"box": list(eye_l_box), "center": center(eye_l_box)},
        "eye_R": {"box": list(eye_r_box), "center": center(eye_r_box)},
        "cutout_method": method,
    }
    with open(os.path.join(PREP, "anchors.json"), "w") as f:
        json.dump(anchors, f, indent=2)
    print("anchors:", json.dumps(anchors))


if __name__ == "__main__":
    main()
