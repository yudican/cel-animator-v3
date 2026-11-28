# Cel Animator v3 — "Sel Animasi yang Ditulis sebagai Kode"

Generasi ketiga pipeline animasi 2D kami (v1 = mouth-flap Jimat Bajakan,
v2 = mulut sinkron alignment + napas). Konsep yang ditiru: postingan
@nakazakifam di X — **video anime TANPA AI video generator**: satu gambar
dipisah jadi layer, timesheet mengendalikan tiap frame, program menumpuk
layer, ffmpeg merangkai jadi video.

> Tidak ada `media.generate_video` di sini — justru itu yang dihindari
> konsep ini. AI hanya membuat aset (gambar) + menentukan posisi layer;
> gerakannya 100% terprogram dan deterministik.

## Cara kerja

```
aset AI (gambar) ──► prep ──► timesheet ──► compose.py ──► mp4
  bg, tokoh, part     rembg      lip-sync dari     render frame
  mulut/mata,         potong      amplitudo audio   demi frame (PIL)
  varian bg           tokoh       + kedip + kamera  + ffmpeg
                      transparan  + napas + subtitle
```

1. **Aset (AI yang buat + AI yang menentukan posisi).** Untuk satu scene,
   AI gambar menghasilkan: background tanpa tokoh, tokoh saja, part mulut
   (setengah/buka penuh), mata tertutup (kedip), dan varian background.
   Posisi layer ditentukan AI lewat `visual_grounding` (anchor mulut/mata)
   + aturan layout yang didokumentasikan di `make_timesheet.py`:
   latar full-bleed z=0; tokoh di sepertiga bawah, tengah-kanan frame,
   tinggi ~85% frame.
2. **Timesheet (`demo/scene.json`).** Per frame (24 fps): bentuk mulut
   (0 tutup / 1 setengah / 2 buka), mata buka/tutup, kamera (zoom/pan),
   napas, subtitle. Lip-sync dari **amplitudo audio per frame** (RMS,
   threshold 0.02/0.07, median filter 3 frame) — bukan alignment.
   Suara: Gemini TTS (Rasalgethi), karena kuota ElevenLabs habis.
3. **Composer (`compose.py`).** PIL menumpuk layer sesuai posisi/scale,
   memasang part mulut/mata di anchor, menerapkan kamera + napas, menggambar
   subtitle, lalu ffmpeg menggabung jadi mp4 1920x1080 + audio.
   Frame yang sudah valid di-skip — bisa jalan via nohup / resume.
4. **Studio (Next.js + Ant Design, `src/`).** Pengganti `editor.html`
   lama: stage canvas 16:9 (klik layer, drag geser, resize handle,
   scrub timeline + strip warna bentuk mulut), daftar layer
   Background / Aset / Aktor, panel properti, Generator OpenAI,
   Naskah → Timesheet, Audio + lip-sync, dan Render.

## Studio (Next.js)

```bash
npm install
npm run dev      # http://localhost:3000
npm run build && npm run start   # produksi, PORT env (default 3000)
```

Halaman utama `/` adalah studio; `/health` mengembalikan `{"status":"ok"}`.

### Halaman / panel

- **Layer** — daftar layer dikelompokkan Background / Aset / Aktor:
  tampil/sembunyi, naik/turun z, hapus, tambah dari `assets/prepared/`.
  Drag di canvas untuk geser, handle pojok kanan-bawah untuk resize
  (tahan Shift = proporsional), edit angka x/y/w/h/z di panel properti.
- **Generate** — prompt → gambar lewat OpenAI `gpt-image-1`:
  Background (1536×1024, tanpa orang), Aktor (1024×1536, full-body,
  latar polos — lalu dipotong transparan otomatis via rembg),
  Aset (1024×1024). Hasil masuk `assets/` dan bisa langsung jadi layer.
- **Naskah** — tempel naskah (`NARATOR: ...` / `NAMA: ...`), gpt-4.1
  menulis timesheet JSON (mouth/eyes/cam/breath/subtitles) mengikuti
  format scene.json yang ada. Terapkan → simpan.
- **Audio** — upload audio + segmen dialog (speaker/start/end) →
  `lipsync.py` menghitung timesheet dari amplitudo (logika yang sama
  dengan `make_timesheet.py`). TTS tetap Gemini — tidak ada TTS baru.
- **Render** — jalankan `compose.py` di background (1 job dalam satu
  waktu), polling status + log, unduh mp4 hasil.

### API routes

- `GET /api/scenes`, `POST /api/scenes` (buat/duplikasi),
  `GET/PUT/DELETE /api/scenes/[name]` — scene di `demo/scene.json`
  dan `scenes/<slug>/scene.json`.
- `GET /api/assets` — daftar `assets/prepared/` + `assets/`.
- `GET /api/files/<path>` — file `assets/`, `demo/`, `renders/`,
  `scenes/` (proteksi traversal).
- `POST /api/generate/image` — `{kind, prompt}` → gpt-image-1.
- `POST /api/generate/timesheet` — `{script}` → gpt-4.1.
- `POST /api/prep` — `{src}` → potong tokoh transparan (rembg).
- `POST /api/lipsync` — form-data audio + dialogue → timesheet.
- `GET/POST /api/render`, `GET /api/render/[id]` — job render.

### OpenAI API key (WAJIB untuk Generator)

Key **tidak ada di repo dan tidak boleh di-hardcode**. App membaca
`OPENAI_API_KEY` dari env (process.env). Bila kosong, panel Generator
menampilkan peringatan yang jelas.

**Di deployment Semapod:** panel Semapod → deployment `cel-animator-v3`
→ tab ENV → tambah `OPENAI_API_KEY` = key OpenAI kamu → restart
deployment. Key tidak pernah tampil di halaman mana pun, tidak pernah
ditulis ke file/log.

## Struktur folder

```
cel-animator-v3/
  src/                     Next.js App Router + Ant Design
    app/                   halaman studio + /health + /api/*
    components/            StageCanvas, LayerPanel, PropertiesPanel,
                           GeneratorPanel, ScriptPanel, AudioPanel,
                           RenderPanel
    lib/                   scene.ts (tipe + validasi), fsx.ts,
                           openai.ts, jobs.ts
  compose.py               render frame (PIL) + ffmpeg
  prep_assets.py           prep aset demo (rembg + part + anchor)
  prep_one.py              potong SATU tokoh (dipakai /api/prep)
  make_timesheet.py        timesheet demo dari 2 file suara
  lipsync.py               timesheet dari 1 audio + dialog
  assets/                  gambar mentah hasil AI (bg, tokoh, varian)
  assets/prepared/         bg 1920x1080, tokoh PNG transparan (crop bbox),
                           part mulut/mata, anchors.json, contact_parts.png
  demo/                    narasi.mp3, dialog.mp3, audio_full.mp3,
                           scene.json, demo.mp4, demo_malam.mp4
  scenes/                  scene buatan user (scene.json + audio)
  renders/                 hasil render (mp4 + frame + jobs.json)
  frames/  frames_variant/ frame JPG hasil render (skip jika sudah valid)
```

## Cara pakai (pipeline Python, tetap jalan)

```bash
cd ~/workspace/cel-animator-v3
# 1. Siapkan aset (taruh gambar AI di assets/, lalu:)
.venv/bin/python3 prep_assets.py
# 2. Buat suara (Gemini TTS) + timesheet + audio gabungan:
.venv/bin/python3 make_timesheet.py
# 3. Render (nohup, bisa di-resume):
OMP_NUM_THREADS=2 nohup .venv/bin/python3 compose.py \
  --scene demo/scene.json --frames frames \
  --out demo/demo.mp4 --audio demo/audio_full.mp3 > compose.log 2>&1 &
```

## Cara tambah scene baru

1. Generate aset scene baru (bg, tokoh, part mulut/mata) — bisa dari
   panel Generate di studio, atau taruh gambar AI di `assets/`.
2. Untuk tokoh baru: panel Generate → "Potong transparan & jadikan
   layer" (rembg di server). Catatan: aktor baru tampil **tanpa part
   mulut/mata** — lip-sync butuh anchor wajah, dan baru scene demo
   yang punya anchor + part. Napas + kamera tetap jalan.
3. Buat timesheet: panel Naskah (gpt-4.1) atau panel Audio (upload
   audio + dialog → lip-sync amplitudo).
4. Render dari panel Render — atau CLI:
   `python3 compose.py --scene scenes/<slug>/scene.json ...`.

## Cara re-render varian (bukti keunggulan konsep)

Timesheet yang sama, aset diganti — tanpa membuat ulang video:

```bash
python3 compose.py --scene demo/scene.json \
  --frames frames_variant --out demo/demo_malam.mp4 \
  --audio demo/audio_full.mp3 --variant malam
```

`--variant malam` menukar layer `bg` dengan file `variant`-nya
(`bg-warung-malam.png`). Demo: `demo/demo.mp4` (siang) vs
`demo/demo_malam.mp4` (malam) — tokoh, lip-sync, kamera, subtitle sama
persis, hanya latar yang berubah.

## Format scene.json (ringkas)

```json
{
  "name": "warung-kopi-sari", "fps": 24, "width": 1920, "height": 1080,
  "duration": 13.54, "frames": 325, "audio": "audio_full.mp3",
  "layers": [
    {"id": "bg", "file": "assets/prepared/bg-warung-siang.png",
     "x": 0, "y": 0, "w": 1920, "h": 1080, "z": 0, "category": "background",
     "variant": "assets/prepared/bg-warung-malam.png"},
    {"id": "sari", "file": "assets/prepared/char-sari.png",
     "x": 1120, "y": 180, "w": 660, "h": 900, "z": 1, "category": "actor"}
  ],
  "anchors": {"crop_box": [446, 29, 1468, 1280],
              "mouth": {"box": [...], "center": {"x": 964, "y": 502}}, ...},
  "mouth_parts": {"0": null, "1": "assets/prepared/mouth_half.png",
                  "2": "assets/prepared/mouth_open.png"},
  "eye_parts": {"closed_L": "...", "closed_R": "..."},
  "dialogue": [{"speaker": "sari", "start": 6.17, "end": 13.22, "text": "..."}],
  "subtitles": [{"start": 0.3, "end": 3.1, "text": "..."}],
  "timesheet": [{"frame": 0, "t": 0.0, "mouth": 0, "eyes_closed": false,
                 "cam": {"zoom": 1.0, "pan_x": 0, "pan_y": 0},
                 "breath_y": 0.0}]
}
```

Field `category` ("background" | "asset" | "actor") dan `visible`
di layer adalah tambahan baru (opsional — scene lama tetap valid,
fallback dari id: `bg` → background, `sari` → actor).
Koordinat anchor dalam kanvas asli tokoh (1920x1280); `crop_box` adalah
posisi crop tokoh di kanvas itu. Composer menghitung posisi part dari
anchor + crop + scale otomatis.

## Batasan (jujur)

- **Gerakan terbatas dan terprogram** — lip-sync, kedip, zoom/pan pelan,
  napas. Bukan gerakan tubuh bebas; kesannya "wayang kertas + lip-sync",
  bukan animasi penuh seperti image-to-video.
- **Satu pose per tokoh.** Mau pose lain (tangan terangkat, menoleh) =
  aset tokoh baru + anchor baru.
- **Lip-sync dari amplitudo**, bukan fonem: mulut buka/tutup mengikuti
  keras-pelan suara, bukan bentuk bibir per huruf. Di jeda antar kata yang
  pendek, mulut bisa tetap terbuka sesaat.
- **Part mulut/mata ditempel di atas gambar dasar**: kalau varian edit AI
  menggeser wajah walau 1–2 px, tempelan bisa sedikit meleset. Crop part
  memakai mask elips feathered untuk menyamarkan tepi.
- **rembg model default (bria-rmbg, 1 GB) bikin OOM di VM 6 GB.**
  Tool ini pakai model ringan `u2netp` + gambar diperkecil dulu ke 1280px;
  kualitas potong sedikit di bawah model besar. Fallback bila rembg gagal
  total: flood-fill color-key (hanya bagus untuk latar polos). Efek
  samping yang terlihat: di latar gelap (varian malam) ada halo terang
  tipis di tepi rambut — sisa mask hasil upscale; di latar terang tidak
  terlihat.
- **Render CPU murni**: 325 frame 1080p ≈ 2 menit di VM ini; scene
  panjang (menit) butuh waktu proporsional.
- **Suara Gemini TTS** (Rasalgethi) — satu suara untuk narator + tokoh di
  demo ini; untuk multi-tokoh, generate per tokoh dengan voice berbeda.
- **Scene + render buatan user tersimpan di disk container** (`scenes/`,
  `renders/`). Redeploy tanpa volume akan menghapusnya — scene demo
  aman karena ada di repo. Backup scene penting dengan mengunduh
  scene.json-nya (atau commit ke repo).

## Demo yang sudah jadi (terverifikasi)

- `demo/demo.mp4` — 13,52 dtk, 1920x1080, 5,4 MB. Warung kopi siang,
  tokoh Sari, narasi + dialog Bahasa Indonesia, lip-sync + kedip + zoom
  pelan + subtitle. Dicek visual frame 1/7/12 dtk.
- `demo/demo_malam.mp4` — varian re-render timesheet sama, latar malam.

## Deploy (Semapod) — Next.js + Python

Dockerfile multi-stage: build Next.js (Node 20) → runtime berisi Node 20
+ Python 3.12 + ffmpeg + pillow/numpy/rembg. `CMD ["node", "server.js"]`
(Next.js standalone), PORT 8080, health check `/health`.

Deployment Semapod `cel-animator-v3` di node-02 (server publik pribadi):
**https://studiov3.klipnode.id** — domain dipasang di deployment;
DNS klipnode.id diatur manual di Cloudflare (CNAME ke tunnel node-02).

```bash
# Lokal:
npm install && npm run build && PORT=8080 npm run start
```

- `GET /` → studio; `GET /health` → `{"status": "ok"}`
- `GET /api/files/assets/...`, `/demo/...`, `/renders/...`,
  `/scenes/...` → file statis
- `POST /api/render` `{"scene": "demo/scene.json", "variant": null|"malam"}`
  → `202 {"job_id", "status": "running", "output": "/renders/<id>.mp4"}`;
  render jalan di background (1 job dalam satu waktu).
- `GET /api/render/<job_id>` → status + log + `/renders/<job>.mp4`
  bila selesai. `GET /api/render` → daftar job.

Runtime butuh **ffmpeg + pillow + numpy + rembg** (lihat `Dockerfile`).
**rembg TIDAK perlu saat build aset demo** — pemotongan aset demo sudah
selesai di `prep_assets.py` saat build aset; container hanya me-render
scene yang sudah ada + memotong tokoh baru dari panel Generate.
Scene baru (aset + timesheet baru) dibuat di studio, lalu push ke repo
bila ingin permanen — auto-deploy branch `main` akan men-deploy ulang.
