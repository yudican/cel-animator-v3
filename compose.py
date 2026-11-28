#!/usr/bin/env python3
"""Cel Animator v3 — composer.

Baca scene.json, render frame demi frame dengan PIL (tumpuk layer,
pasang part mulut/mata di anchor, kamera zoom/pan + napas), lalu ffmpeg
gabung jadi mp4 1920x1080 + audio.

  python3 compose.py --scene demo/scene.json --frames frames \
      --out demo/demo.mp4 [--variant malam]

--variant malam: layer bg diganti file variant-nya (re-render bukti konsep).
Frame yang sudah valid di-skip (bisa jalan via nohup / resume).
"""
import argparse
import json
import math
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

W, H = 1920, 1080


def load_font(size):
    for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
              "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def ff(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(f"{' '.join(cmd)}\n{r.stderr[-800:]}")
    return r


class Composer:
    def __init__(self, scene_path, variant=None):
        self.root = os.path.dirname(os.path.abspath(__file__))
        with open(scene_path) as f:
            self.scene = json.load(f)
        self.fps = self.scene["fps"]
        self.variant = variant
        self.cache = {}

    def path(self, rel):
        return os.path.join(self.root, rel)

    def img(self, rel):
        if rel not in self.cache:
            self.cache[rel] = Image.open(self.path(rel)).convert("RGBA")
        return self.cache[rel]

    def render_frame(self, i):
        sc = self.scene
        ts = sc["timesheet"][i]
        frame = Image.new("RGBA", (W, H), (0, 0, 0, 255))

        # --- background (full-bleed, z=0) ---
        bg_layer = next(l for l in sc["layers"] if l["id"] == "bg")
        bg_file = bg_layer["file"]
        if self.variant and bg_layer.get("variant"):
            bg_file = bg_layer["variant"]
        bg = self.img(bg_file).resize((W, H), Image.LANCZOS)
        frame.alpha_composite(bg)

        # --- karakter (z=1), scale by-height, posisi dari scene.json ---
        ch = next(l for l in sc["layers"] if l["id"] == "sari")
        char_img = self.img(ch["file"])  # sudah crop ke bbox orang
        scale = ch["h"] / char_img.height
        cw, chh = int(char_img.width * scale), int(char_img.height * scale)
        cx = ch["x"] + (ch["w"] - cw) // 2
        cy = int(ch["y"] + ts["breath_y"])
        char_r = char_img.resize((cw, chh), Image.LANCZOS)
        frame.alpha_composite(char_r, (cx, cy))

        # --- part mulut/mata: koordinat anchor kanvas asli -> lokal crop -> layar ---
        anchors = sc["anchors"]
        ox, oy = anchors["crop_box"][0], anchors["crop_box"][1]

        def place_part(part_rel, box):
            part = self.img(part_rel)
            pw, ph = int(part.width * scale), int(part.height * scale)
            px = cx + int((box[0] - ox) * scale)
            py = cy + int((box[1] - oy) * scale)
            frame.alpha_composite(part.resize((pw, ph), Image.LANCZOS),
                                  (px, py))

        mouth_state = str(ts["mouth"])
        mouth_file = sc["mouth_parts"].get(mouth_state)
        if mouth_file:
            place_part(mouth_file, anchors["mouth"]["box"])
        if ts["eyes_closed"]:
            place_part(sc["eye_parts"]["closed_L"], anchors["eye_L"]["box"])
            place_part(sc["eye_parts"]["closed_R"], anchors["eye_R"]["box"])

        # --- kamera: zoom + pan (crop lalu resize kembali) ---
        cam = ts["cam"]
        z = cam["zoom"]
        cw2, ch2 = int(W / z), int(H / z)
        x0 = max(0, min(W - cw2, (W - cw2) // 2 + int(cam["pan_x"])))
        y0 = max(0, min(H - ch2, (H - ch2) // 2 + int(cam["pan_y"])))
        frame = frame.crop((x0, y0, x0 + cw2, y0 + ch2))
        frame = frame.resize((W, H), Image.LANCZOS)

        # --- subtitle ---
        frame = self.draw_subtitle(frame, i)
        return frame.convert("RGB")

    def draw_subtitle(self, frame, i):
        t = i / self.fps
        sub = next((s for s in self.scene["subtitles"]
                    if s["start"] <= t < s["end"]), None)
        if not sub:
            return frame
        d = ImageDraw.Draw(frame)
        font = load_font(44)
        text = sub["text"]
        bbox = d.textbbox((0, 0), text, font=font, stroke_width=2)
        tw = bbox[2] - bbox[0]
        x = (W - tw) // 2
        y = H - 110
        d.text((x, y), text, font=font, fill=(255, 255, 255),
               stroke_width=2, stroke_fill=(0, 0, 0))
        return frame

    def run(self, frames_dir, out_path, audio=None):
        os.makedirs(frames_dir, exist_ok=True)
        n = self.scene["frames"]
        done = 0
        for i in range(n):
            fp = os.path.join(frames_dir, f"frame_{i:04d}.jpg")
            if os.path.exists(fp) and os.path.getsize(fp) > 10000:
                done += 1
                continue
            self.render_frame(i).save(fp, quality=92)
            done += 1
            if done % 48 == 0 or done == n:
                print(f"frame {done}/{n}", flush=True)
        print(f"frames: {done}/{n} di {frames_dir}")

        cmd = ["ffmpeg", "-y", "-v", "error",
               "-framerate", str(self.fps),
               "-i", os.path.join(frames_dir, "frame_%04d.jpg")]
        if audio and os.path.exists(audio):
            cmd += ["-i", audio, "-c:v", "libx264", "-pix_fmt", "yuv420p",
                    "-crf", "23", "-c:a", "aac", "-shortest", out_path]
        else:
            cmd += ["-c:v", "libx264", "-pix_fmt", "yuv420p",
                    "-crf", "23", out_path]
        ff(cmd)
        print("SELESAI:", out_path)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scene", required=True)
    ap.add_argument("--frames", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--audio", default=None)
    ap.add_argument("--variant", default=None,
                    help="nama varian, mis. 'malam' untuk ganti background")
    args = ap.parse_args()
    c = Composer(args.scene, variant=args.variant)
    c.run(args.frames, args.out, args.audio)


if __name__ == "__main__":
    main()
