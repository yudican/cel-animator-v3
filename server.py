#!/usr/bin/env python3
"""Cel Animator v3 — web server (Python stdlib only).

Menyajikan editor.html + aset statis + demo, dan endpoint render yang
menjalankan compose.py untuk scene yang sudah ada.

  GET  /                  -> redirect ke /editor.html
  GET  /health            -> {"status": "ok"}  (health check Semapod)
  GET  /editor.html       -> editor layer
  GET  /assets/...        -> aset gambar (bg, tokoh, part)
  GET  /demo/...          -> scene.json, audio, demo.mp4
  GET  /renders/...       -> hasil render dari /api/render
  POST /api/render        -> {"scene": "demo/scene.json", "variant": null|"malam"}
                             mulai render di background, kembalikan job_id
  GET  /api/render/<id>   -> status job + log + output bila selesai

Render dibatasi 1 job dalam satu waktu (CPU container kecil).
"""
import json
import mimetypes
import os
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = int(os.environ.get("PORT", "8080"))

# Prefix path statis yang boleh disajikan (selain file di root).
STATIC_PREFIXES = ("assets/", "demo/", "renders/")
STATIC_FILES = {"editor.html", "README.md", "favicon.ico"}
BLOCKED = (".venv", ".git", "frames", "frames_variant", "__pycache__")

ALLOWED_SCENES = {"demo/scene.json"}
ALLOWED_VARIANTS = {None, "malam"}

jobs = {}
jobs_lock = threading.Lock()
render_lock = threading.Lock()


def safe_join(base, rel):
    """Gabung path tanpa boleh keluar dari base (cegah .. traversal)."""
    p = os.path.normpath(os.path.join(base, rel))
    if p != base and not p.startswith(base + os.sep):
        return None
    return p


def is_blocked(rel):
    parts = rel.split(os.sep)
    return any(p in BLOCKED or p.startswith(".") for p in parts if p)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    # ---------- helpers ----------
    def log_message(self, fmt, *args):
        print(f"[{time.strftime('%H:%M:%S')}] {self.address_string()} {fmt % args}",
              flush=True)

    def send_json(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path):
        ctype, _ = mimetypes.guess_type(path)
        try:
            size = os.path.getsize(path)
            self.send_response(200)
            self.send_header("Content-Type", ctype or "application/octet-stream")
            self.send_header("Content-Length", str(size))
            self.send_header("Cache-Control", "public, max-age=3600")
            self.end_headers()
            with open(path, "rb") as f:
                while True:
                    chunk = f.read(65536)
                    if not chunk:
                        break
                    self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    # ---------- routes ----------
    def do_GET(self):
        u = urlparse(unquote(self.path))
        path = u.path

        if path == "/":
            self.send_response(302)
            self.send_header("Location", "/editor.html")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if path == "/health":
            self.send_json(200, {"status": "ok"})
            return
        if path.startswith("/api/render/"):
            job_id = path[len("/api/render/"):]
            with jobs_lock:
                job = jobs.get(job_id)
            if not job:
                self.send_json(404, {"error": "job tidak ditemukan"})
                return
            with jobs_lock:
                out = dict(job)
            out["log"] = "\n".join(out.pop("log_lines", [])[-40:])
            self.send_json(200, out)
            return
        if path == "/api/render":
            with jobs_lock:
                items = [{"job_id": j["job_id"], "status": j["status"],
                          "output": j.get("output")}
                         for j in jobs.values()]
            self.send_json(200, {"jobs": items})
            return

        # --- file statis ---
        rel = path.lstrip("/")
        if not rel:
            rel = "editor.html"
        if is_blocked(rel):
            self.send_json(403, {"error": "forbidden"})
            return
        allowed = (rel in STATIC_FILES
                   or rel.startswith(STATIC_PREFIXES))
        if not allowed:
            self.send_json(404, {"error": "tidak ditemukan"})
            return
        fp = safe_join(ROOT, rel)
        if not fp or not os.path.isfile(fp):
            self.send_json(404, {"error": "tidak ditemukan"})
            return
        self.send_file(fp)

    def do_HEAD(self):
        if urlparse(self.path).path == "/health":
            body = b'{"status": "ok"}'
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
        else:
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()

    def do_POST(self):
        u = urlparse(unquote(self.path))
        if u.path != "/api/render":
            self.send_json(404, {"error": "tidak ditemukan"})
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            length = 0
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            self.send_json(400, {"error": "body harus JSON"})
            return
        scene = body.get("scene", "demo/scene.json")
        variant = body.get("variant")
        if scene not in ALLOWED_SCENES:
            self.send_json(400, {"error": f"scene tidak diizinkan: {scene}"})
            return
        if variant not in ALLOWED_VARIANTS:
            self.send_json(400, {"error": f"variant tidak diizinkan: {variant}"})
            return
        if not render_lock.acquire(blocking=False):
            self.send_json(409, {"error": "render lain sedang jalan, coba lagi nanti"})
            return
        job_id = uuid.uuid4().hex[:12]
        suffix = f"-{variant}" if variant else ""
        out_rel = f"renders/{job_id}{suffix}.mp4"
        with jobs_lock:
            jobs[job_id] = {"job_id": job_id, "status": "running",
                            "scene": scene, "variant": variant,
                            "output": None, "log_lines": []}
        t = threading.Thread(target=run_render, args=(job_id, scene, variant,
                                                      out_rel), daemon=True)
        t.start()
        self.send_json(202, {"job_id": job_id, "status": "running",
                             "output": f"/{out_rel}"})


def run_render(job_id, scene, variant, out_rel):
    """Jalankan compose.py di thread background; catat log ke jobs[job_id]."""
    frames_dir = os.path.join(ROOT, "renders", f"frames-{job_id}")
    out_path = os.path.join(ROOT, out_rel)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    scene_abs = safe_join(ROOT, scene)
    audio = safe_join(ROOT, "demo/audio_full.mp3")
    cmd = ["python3", os.path.join(ROOT, "compose.py"),
           "--scene", scene_abs, "--frames", frames_dir,
           "--out", out_path, "--audio", audio]
    if variant:
        cmd += ["--variant", variant]
    env = dict(os.environ, OMP_NUM_THREADS="2")
    try:
        p = subprocess.Popen(cmd, cwd=ROOT, env=env,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             text=True)
        lines = []
        for line in p.stdout:
            line = line.rstrip()
            lines.append(line)
            with jobs_lock:
                jobs[job_id]["log_lines"] = lines[-200:]
            print(f"[render {job_id}] {line}", flush=True)
        p.wait()
        ok = p.returncode == 0 and os.path.exists(out_path)
        status = "done" if ok else "failed"
    except Exception as e:  # noqa: BLE001 - laporkan apa adanya ke job
        with jobs_lock:
            jobs[job_id]["log_lines"].append(f"ERROR: {e}")
        status = "failed"
    finally:
        render_lock.release()
    with jobs_lock:
        jobs[job_id]["status"] = status
        if status == "done":
            jobs[job_id]["output"] = f"/{out_rel}"
    print(f"[render {job_id}] {status}", flush=True)


def main():
    os.makedirs(os.path.join(ROOT, "renders"), exist_ok=True)
    srv = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    print(f"Cel Animator v3 server jalan di port {PORT}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
