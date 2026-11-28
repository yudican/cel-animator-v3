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

from PIL import Image, ImageDraw, ImageEnhance, ImageFont

W, H = 1920, 1080


def shift_hue(img, deg):
    """Geser hue (derajat) pada gambar RGBA; alpha dipertahankan.
    Dipakai panel 'Warna pakaian' per aktor (layer.hue)."""
    if not deg:
        return img
    r, g, b, a = img.split()
    rgb = Image.merge("RGB", (r, g, b)).convert("HSV")
    h, s, v = rgb.split()
    shift = int(round((deg % 360) / 360 * 255))
    h = h.point(lambda x: (x + shift) % 256)
    rgb2 = Image.merge("HSV", (h, s, v)).convert("RGB")
    r2, g2, b2 = rgb2.split()
    return Image.merge("RGBA", (r2, g2, b2, a))


def apply_grade(img, grade):
    """Grading shooting (scene.grade): brightness + color pada tokoh
    supaya warnanya menyesuaikan latar. Mengembalikan gambar baru."""
    if not grade:
        return img
    b = grade.get("brightness", 1.0)
    c = grade.get("color", 1.0)
    if b and b != 1.0:
        img = ImageEnhance.Brightness(img).enhance(b)
    if c and c != 1.0:
        img = ImageEnhance.Color(img).enhance(c)
    return img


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


def speaker_at(dialogue, t):
    """Pembicara pada detik t (huruf kecil); None bila narator/jeda."""
    for d in dialogue or []:
        if d["start"] <= t < d["end"]:
            s = str(d["speaker"]).lower()
            return None if s == "narator" else s
    return None


def actor_mouth(layer, dialogue, ts):
    """Nilai mulut (0/1/2) untuk SATU layer aktor: hanya pembicara yang
    mulutnya mengikuti timesheet; aktor lain tertutup. Layer tanpa
    speaker (scene lama/demo) memakai nilai timesheet apa adanya."""
    sp = layer.get("speaker")
    if not sp:
        return ts["mouth"]
    cur = speaker_at(dialogue, ts["t"])
    return ts["mouth"] if cur is not None and cur == str(sp).lower() else 0


def _layer_phase(layer_id):
    h = 0
    for ch in str(layer_id):
        h = (h * 31 + ord(ch)) % 1000
    return h


def actor_motion(layer_id, t, speaking):
    """Micro-motion deterministik per aktor (cerminan scene.ts):
    sway horizontal + tilt kecil + pulse halus saat bicara. Fase unik
    per layer (hash id) supaya tiap aktor bergerak tidak sinkron."""
    h = _layer_phase(layer_id)
    p1 = (h % 100) / 100 * 2 * math.pi
    p2 = ((h >> 3) % 100) / 100 * 2 * math.pi
    p3 = ((h >> 6) % 100) / 100 * 2 * math.pi
    amp = 1.6 if speaking else 1.0
    return {
        "sway_x": 2.0 * amp * math.sin(2 * math.pi * t / 3.7 + p1),
        "tilt": 0.6 * amp * math.sin(2 * math.pi * t / 5.3 + p2),
        "pulse": 1 + 0.006 * math.sin(2 * math.pi * t / 0.45 + p3) if speaking else 1,
    }


def legacy_face(scene):
    """Part level-scene (demo char-sari) diubah ke format per-layer:
    kotak anchor kanvas asli -> koordinat lokal cutout (kurangi crop_box).
    Dipakai hanya bila scene punya satu aktor (demo)."""
    anchors = scene.get("anchors") or {}
    if not anchors.get("crop_box"):
        return None
    ox, oy = anchors["crop_box"][0], anchors["crop_box"][1]

    def shift(box):
        return [box[0] - ox, box[1] - oy, box[2] - ox, box[3] - oy]

    mp = scene.get("mouth_parts") or {}
    ep = scene.get("eye_parts") or {}
    return {
        "mouth": {"box": shift(anchors["mouth"]["box"])},
        "eye_L": {"box": shift(anchors["eye_L"]["box"])},
        "eye_R": {"box": shift(anchors["eye_R"]["box"])},
        "mouth_closed": mp.get("0"),
        "mouth_half": mp.get("1"),
        "mouth_open": mp.get("2"),
        "eye_L_closed": ep.get("closed_L"),
        "eye_R_closed": ep.get("closed_R"),
    }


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

    def render_actor(self, l, ts, t, grade):
        """Satu layer aktor -> gambar RGBA siap tempel (sudah termasuk part
        mulut/mata + micro-motion). Mengembalikan (gambar, x, y)."""
        char_img = self.img(l["file"])  # sudah crop ke bbox orang
        char_img = apply_grade(char_img, grade)
        actor_hue = l.get("hue") or 0
        if actor_hue:
            char_img = shift_hue(char_img, actor_hue)
        speaking = False
        if l.get("speaker"):
            speaking = speaker_at(self.scene.get("dialogue"), t) == str(l["speaker"]).lower()
        else:
            speaking = ts["mouth"] > 0
        motion = actor_motion(l["id"], t, speaking)
        scale = (l["h"] / char_img.height) * motion["pulse"]
        cw, chh = int(char_img.width * scale), int(char_img.height * scale)
        canvas = Image.new("RGBA", (cw, chh), (0, 0, 0, 0))
        canvas.alpha_composite(char_img.resize((cw, chh), Image.LANCZOS), (0, 0))

        # --- part mulut/mata per aktor (layer.face, atau legacy scene) ---
        face = l.get("face")
        if face is None:
            n_actors = sum(1 for x in self.scene["layers"]
                           if x.get("category") == "actor" or x.get("id") == "sari")
            if n_actors <= 1:
                face = legacy_face(self.scene)
        if face:
            def place_part(part_rel, box):
                if not part_rel:
                    return
                part = self.img(part_rel)
                part = apply_grade(part, grade)
                if actor_hue:
                    part = shift_hue(part, actor_hue)
                pw = int((box[2] - box[0]) * scale)
                ph = int((box[3] - box[1]) * scale)
                if pw <= 0 or ph <= 0:
                    return
                px = int(box[0] * scale)
                py = int(box[1] * scale)
                canvas.alpha_composite(
                    part.resize((pw, ph), Image.LANCZOS), (px, py))

            mouth_val = actor_mouth(l, self.scene.get("dialogue"), ts)
            part_key = {0: "mouth_closed", 1: "mouth_half", 2: "mouth_open"}[mouth_val]
            place_part(face.get(part_key), face["mouth"]["box"])
            if ts["eyes_closed"]:
                place_part(face.get("eye_L_closed"), face["eye_L"]["box"])
                place_part(face.get("eye_R_closed"), face["eye_R"]["box"])

        # --- micro-motion: tilt (putar di sekitar pusat) + sway + napas ---
        # Kaki tetap menapak: posisi y dihitung dari bawah (l["h"] - chh).
        if abs(motion["tilt"]) > 0.02:
            canvas = canvas.rotate(motion["tilt"], resample=Image.BICUBIC,
                                   center=(cw / 2, chh / 2))
        cx = l["x"] + (l["w"] - cw) // 2 + int(motion["sway_x"])
        cy = int(l["y"] + (l["h"] - chh) + ts["breath_y"])
        return canvas, cx, cy

    def render_frame(self, i):
        sc = self.scene
        ts = sc["timesheet"][i]
        t = i / self.fps
        frame = Image.new("RGBA", (W, H), (0, 0, 0, 255))

        # Layer terlihat saja, urut z. Kategori dari field `category`
        # (scene baru) atau fallback id lama ("bg"/"sari"). Layer dengan
        # show_from/show_to (dari Agent Editor) hanya tampil selama
        # rentang shot-nya.
        def layer_visible(l):
            if not l.get("visible", True):
                return False
            sf = l.get("show_from")
            st = l.get("show_to")
            if sf is not None and t < sf:
                return False
            if st is not None and t >= st:
                return False
            return True

        layers = [l for l in sc["layers"] if layer_visible(l)]
        layers.sort(key=lambda l: l.get("z", 0))
        grade = sc.get("grade") or {}

        def is_bg(l):
            return l.get("category") == "background" or l["id"] == "bg"

        def is_actor(l):
            return l.get("category") == "actor" or l["id"] == "sari"

        for l in layers:
            if is_bg(l):
                # background full-bleed (abaikan x/y/w/h layer)
                bg_file = l["file"]
                if self.variant and l.get("variant"):
                    bg_file = l["variant"]
                bg = self.img(bg_file).resize((W, H), Image.LANCZOS)
                frame.alpha_composite(bg)
            elif is_actor(l):
                # karakter: fit by-height, part mulut/mata + micro-motion
                # (lihat render_actor); posisi dari scene.json.
                actor_img, cx, cy = self.render_actor(l, ts, t, grade)
                frame.alpha_composite(actor_img, (cx, cy))
            else:
                # aset/prop: gambar di rect-nya apa adanya (hue bila ada).
                im = self.img(l["file"])
                if l.get("hue"):
                    im = shift_hue(im, l["hue"])
                frame.alpha_composite(
                    im.resize((int(l["w"]), int(l["h"])), Image.LANCZOS),
                    (int(l["x"]), int(l["y"])))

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
