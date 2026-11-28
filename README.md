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
aset AI (gambar) ──► prep_assets.py ──► make_timesheet.py ──► compose.py ──► mp4
  bg, tokoh, part        potong tokoh      lip-sync dari        render frame
  mulut/mata,            (rembg), crop     amplitudo audio      demi frame (PIL)
  varian bg              part, anchor      + kedip + kamera     + ffmpeg
                         mulut/mata        + napas + subtitle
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
4. **Editor (`editor.html`).** Buka dari folder proyek ini. Preview scene
   di canvas, scrub timeline (lihat lip-sync + kedip per frame), klik layer
   untuk memilih, **drag untuk menggeser**, handle pojok kanan-bawah untuk
   resize (tahan Shift = proporsional), edit angka x/y/w/h/z di panel,
   naik/turun z-order, hapus layer, lalu **ekspor scene.json**.

## Struktur folder

```
cel-animator-v3/
  assets/                  gambar mentah hasil AI (bg, tokoh, varian)
  assets/prepared/         bg 1920x1080, tokoh PNG transparan (crop bbox),
                           part mulut/mata, anchors.json, contact_parts.png
  demo/                    narasi.mp3, dialog.mp3, audio_full.mp3,
                           scene.json, demo.mp4, demo_malam.mp4
  frames/  frames_variant/ frame JPG hasil render (skip jika sudah valid)
  prep_assets.py  make_timesheet.py  compose.py  editor.html
  .venv/                   venv Python (rembg, PIL, numpy)
```

## Cara pakai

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

1. Generate aset scene baru (bg, tokoh, part mulut/mata) ke `assets/`.
2. Jalankan `prep_assets.py` (sesuaikan nama file di script bila perlu).
3. Buat suara dialog dengan Gemini TTS, lalu buat `scene.json` baru —
   paling mudah: duplikasi `demo/scene.json`, ganti `layers`, `anchors`,
   `dialogue`, `subtitles`, dan jalankan ulang `make_timesheet.py`
   (atau tulis timesheet sendiri mengikuti format di bawah).
4. Render dengan `compose.py --scene <scene-baru>.json`.

## Cara re-render varian (bukti keunggulan konsep)

Timesheet yang sama, aset diganti — tanpa membuat ulang video:

```bash
.venv/bin/python3 compose.py --scene demo/scene.json \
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
     "x": 0, "y": 0, "w": 1920, "h": 1080, "z": 0,
     "variant": "assets/prepared/bg-warung-malam.png"},
    {"id": "sari", "file": "assets/prepared/char-sari.png",
     "x": 1120, "y": 180, "w": 660, "h": 900, "z": 1}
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

## Demo yang sudah jadi (terverifikasi)

- `demo/demo.mp4` — 13,52 dtk, 1920x1080, 5,4 MB. Warung kopi siang,
  tokoh Sari, narasi + dialog Bahasa Indonesia, lip-sync + kedip + zoom
  pelan + subtitle. Dicek visual frame 1/7/12 dtk.
- `demo/demo_malam.mp4` — varian re-render timesheet sama, latar malam.

## Deploy (Semapod) — server web

`server.py` (Python stdlib saja) menyajikan editor + aset + demo dan
endpoint render. Jalan sebagai deployment Semapod di
**https://studiov3.klipnode.id** (domain dipasang di deployment;
DNS klipnode.id diatur manual yudi di Cloudflare — A record ke IP node
tempat deployment jalan, lihat `semapod_get_deployment`).

```bash
python3 server.py          # PORT env, default 8080
```

- `GET /` → redirect ke `/editor.html`
- `GET /health` → `{"status": "ok"}` (health check Semapod)
- `GET /assets/...`, `/demo/...`, `/renders/...` → file statis
- `POST /api/render` `{"scene": "demo/scene.json", "variant": null|"malam"}`
  → `202 {"job_id", "status": "running"}`; render jalan di background
  (1 job dalam satu waktu).
- `GET /api/render/<job_id>` → status + log + `/renders/<job>.mp4`
  bila selesai. `GET /api/render` → daftar job.

Runtime butuh **ffmpeg + pillow + numpy** (lihat `Dockerfile`).
**rembg TIDAK perlu di image runtime** — pemotongan aset sudah selesai
di `prep_assets.py` saat build aset; container hanya me-render scene
yang sudah ada. Scene baru (aset + timesheet baru) dibuat di lokal,
lalu push ke repo — auto-deploy branch `main` akan men-deploy ulang.
