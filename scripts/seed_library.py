#!/usr/bin/env python3
"""Seed assets/library/library.json dari aset yang sudah ada di repo.

TANPA generate gambar baru — hanya memetakan file yang sudah ada ke kunci
pola Manzai (lihat src/lib/library.ts):
  plate_<lokasi>_<waktu>, c_<tokoh>_<pose>[__m_half|__m_open|__blink],
  h_..., prop_<nama>.

Pemetaan identitas tokoh -> file diambil dari scenes/barbershop-sore-hari/
scene.json (layer shotN-<nama> memakai assets/stage/actor-<id>.png).
Jalankan dari root repo:  python3 scripts/seed_library.py
"""
import json
import os
import sys
from datetime import datetime, timezone

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "library", "library.json")
NOW = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

entries = []


def add(key, kind, rel, source="seed", **meta):
    p = os.path.join(ROOT, rel)
    if not os.path.exists(p):
        print(f"  LEWAT (tidak ada): {rel}")
        return
    im = Image.open(p)
    e = {
        "key": key,
        "kind": kind,
        "file": rel,
        "width": im.width,
        "height": im.height,
        "source": source,
        "created_at": NOW,
    }
    e.update({k: v for k, v in meta.items() if v is not None})
    entries.append(e)


# --- Plate: latar kosong tanpa tokoh (warung demo + barbershop) ---
for waktu in ("siang", "sore", "malam", "hujan"):
    add(f"plate_warung_{waktu}", "plate", f"assets/prepared/bg-warung-{waktu}.png",
        location="warung", time=waktu)
for shot, f in [
    (1, "bg-mwzvshrx"), (2, "bg-mwzvtcb9"), (3, "bg-mwzw19qi"),
    (4, "bg-mwzw5hwb"), (5, "bg-mwzw8f0y"),
]:
    add(f"plate_barbershop_sore_shot{shot}", "plate", f"assets/stage/{f}.png",
        location="barbershop", time="sore", name=f"shot{shot}")

# --- Tokoh barbershop: cutout transparan (bisa dipakai di latar apa pun)
#     + versi staged full-frame 1280x720 (posisi dibake) + part mulut/mata.
#     Identitas dari scene.json: mwzvu3c3=budi s2, mwzvxgqc=anto s2,
#     mwzw1xly=budi s3, mwzw3syw=anto s3, mwzw673w=budi s4, mwzw762y=anto s4,
#     mwzw91p7=budi s5, mwzw9ywo=anto s5.
actors = [
    ("budi", 2, "mwzvu3c3"), ("anto", 2, "mwzvxgqc"),
    ("budi", 3, "mwzw1xly"), ("anto", 3, "mwzw3syw"),
    ("budi", 4, "mwzw673w"), ("anto", 4, "mwzw762y"),
    ("budi", 5, "mwzw91p7"), ("anto", 5, "mwzw9ywo"),
]
for name, shot, aid in actors:
    add(f"c_{name}_key_shot{shot}", "character",
        f"assets/prepared/gen-actor-{aid}-cutout.png",
        character=name, pose="key", variant="base")
    add(f"c_{name}_key_shot{shot}_staged", "character",
        f"assets/stage/actor-{aid}.png",
        character=name, pose="key", variant="base")
    add(f"c_{name}_key_shot{shot}__m_half", "character",
        f"assets/prepared/parts/actor-{aid}-mouth-half.png",
        character=name, pose="key", variant="m_half")
    add(f"c_{name}_key_shot{shot}__m_open", "character",
        f"assets/prepared/parts/actor-{aid}-mouth-open.png",
        character=name, pose="key", variant="m_open")
    add(f"c_{name}_key_shot{shot}__blink", "character",
        f"assets/prepared/parts/actor-{aid}-eye-L-closed.png",
        character=name, pose="key", variant="blink")

# --- Tokoh demo: Sari (cutout + part mulut generik) ---
add("c_sari_key", "character", "assets/prepared/char-sari.png",
    character="sari", pose="key", variant="base")
add("c_sari_key__m_half", "character", "assets/prepared/mouth_half.png",
    character="sari", pose="key", variant="m_half")
add("c_sari_key__m_open", "character", "assets/prepared/mouth_open.png",
    character="sari", pose="key", variant="m_open")

# --- Properti ---
add("prop_kucing_oranye", "prop", "assets/prepared/prop-kucing-oranye.png",
    name="kucing-oranye")
add("prop_cermin_shot3", "prop", "assets/stage/asset-mwzw4ko8.png",
    name="cermin")
add("prop_cermin_shot5", "prop", "assets/stage/asset-mwzwaoe0.png",
    name="cermin")

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w") as f:
    json.dump({"version": 1, "updated_at": NOW, "entries": entries}, f, indent=2)
    f.write("\n")

kinds = {}
for e in entries:
    kinds[e["kind"]] = kinds.get(e["kind"], 0) + 1
print(f"Seed selesai: {len(entries)} entri -> {OUT}")
print(f"  per kind: {kinds}")
print(f"  total ukuran file terdaftar: {sum(os.path.getsize(os.path.join(ROOT, e['file'])) for e in entries)/1e6:.1f} MB")
