#!/usr/bin/env python3
"""Seed pose kanonis Budi & Anto ke assets/library/library.json.

TANPA generate gambar baru — hanya memetakan cel yang SUDAH ADA (gambar
per shot barbershop) ke pose ala Manzai (lihat src/lib/poses.ts).
Satu pose = satu cel (file + anchor wajah dari layer sumbernya).

Entri `missing: true` = belum ada gambar khusus pose itu; `file` adalah
cel fallback terdekat yang dipakai sementara, `prompt` adalah prompt
untuk generate gambar khususnya lewat Generator studio nanti.

Jalankan dari root repo:  python3 scripts/seed_poses.py
(Idempotent: upsert berdasarkan kunci, entri lain tidak disentuh.)
"""
import json
import os
from datetime import datetime, timezone

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "library", "library.json")
NOW = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

STYLE = "Gaya anime 2D, satu tokoh full-body dari kepala sampai kaki, latar polos satu warna terang, tanpa orang lain, tanpa teks."

# (key, tokoh, pose, file staged, layer sumber, dedicated?, prompt bila missing)
POSES = [
    # --- Budi: key = duduk di kursi tangan di dagu (shot2) ---
    ("c_budi_key", "budi", "key", "assets/stage/actor-mwzvu3c3.png", "shot2-budi", True, None),
    ("c_budi_delight", "budi", "delight", "assets/stage/actor-mwzw91p7.png", "shot5-budi", False,
     f"Budi, pemuda kaos biru celana jeans, berdiri, senyum lebar gembira, kedua tangan terangkat sedikit. {STYLE}"),
    ("c_budi_hmm", "budi", "hmm", "assets/stage/actor-mwzvu3c3.png", "shot2-budi", True, None),
    ("c_budi_point", "budi", "point", "assets/stage/actor-mwzw673w.png", "shot4-budi", False,
     f"Budi, pemuda kaos biru celana jeans, berdiri, menunjuk ke depan dengan telunjuk kanan, badan sedikit condong, ekspresi yakin. {STYLE}"),
    ("c_budi_turn", "budi", "turn", "assets/stage/actor-mwzw1xly.png", "shot3-budi", False,
     f"Budi, pemuda kaos biru celana jeans, berbalik badan setengah membelakangi kamera, menoleh ke belakang. {STYLE}"),
    ("c_budi_tsk", "budi", "tsk", "assets/stage/actor-mwzw673w.png", "shot4-budi", True, None),
    ("c_budi_deadpan", "budi", "deadpan", "assets/stage/actor-mwzw91p7.png", "shot5-budi", True, None),
    ("c_budi_shock", "budi", "shock", "assets/stage/actor-mwzw1xly.png", "shot3-budi", True, None),
    # --- Anto: key = berdiri tangan di pinggang (shot4) ---
    ("c_anto_key", "anto", "key", "assets/stage/actor-mwzw762y.png", "shot4-anto", True, None),
    ("c_anto_delight", "anto", "delight", "assets/stage/actor-mwzvxgqc.png", "shot2-anto", True, None),
    ("c_anto_hmm", "anto", "hmm", "assets/stage/actor-mwzw762y.png", "shot4-anto", True, None),
    ("c_anto_point", "anto", "point", "assets/stage/actor-mwzw3syw.png", "shot3-anto", True, None),
    ("c_anto_turn", "anto", "turn", "assets/stage/actor-mwzw9ywo.png", "shot5-anto", False,
     f"Anto, pria dewasa kemeja polo merah celana abu-abu, berbalik badan setengah membelakangi kamera, menoleh ke belakang. {STYLE}"),
    ("c_anto_tsk", "anto", "tsk", "assets/stage/actor-mwzw762y.png", "shot4-anto", True, None),
    ("c_anto_deadpan", "anto", "deadpan", "assets/stage/actor-mwzw9ywo.png", "shot5-anto", True, None),
    ("c_anto_shock", "anto", "shock", "assets/stage/actor-mwzw762y.png", "shot4-anto", False,
     f"Anto, pria dewasa kemeja polo merah celana abu-abu, kaget, mata membelalak, mulut terbuka sedikit, satu tangan terangkat. {STYLE}"),
]


def main():
    with open(OUT) as f:
        manifest = json.load(f)
    by_key = {e["key"]: e for e in manifest["entries"]}
    added, updated = 0, 0
    for key, char, pose, rel, layer, dedicated, prompt in POSES:
        p = os.path.join(ROOT, rel)
        if not os.path.exists(p):
            print(f"  LEWAT (tidak ada): {rel}")
            continue
        im = Image.open(p)
        e = {
            "key": key,
            "kind": "character",
            "file": rel,
            "width": im.width,
            "height": im.height,
            "source": "seed",
            "created_at": NOW,
            "character": char,
            "pose": pose,
            "variant": "base",
            "source_layer": layer,
            "dedicated": dedicated,
        }
        if not dedicated:
            e["missing"] = True
            e["prompt"] = prompt
        if key in by_key:
            by_key[key].update(e)
            updated += 1
        else:
            manifest["entries"].append(e)
            added += 1
    manifest["updated_at"] = NOW
    with open(OUT, "w") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"Seed pose selesai: +{added} baru, {updated} diperbarui -> {OUT}")
    print(f"Total entri library: {len(manifest['entries'])}")
    print("Missing (perlu di-generate):")
    for e in manifest["entries"]:
        if e.get("missing"):
            print(f"  {e['key']} (fallback: {e['file']})")


if __name__ == "__main__":
    main()
