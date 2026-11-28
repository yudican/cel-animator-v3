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
   lama, tampilannya meniru artefak "漫才セル編集室" (demo interaktif
   @nakazakifam): tema gelap + aksen kuning, preview 16:9 dengan label
   layer mengambang + subtitle besar, tombol putar kuning, timecode
   MM:SS:FF @ 24 fps, timesheet 6 track (suara/mulut/gambar per tokoh),
   panel Layer (mata + slider "Urai layer" → tampilan 3D terurai),
   Background (4 thumbnail, grading shooting ke tokoh), per-Aktor
   (Ukuran / Warna pakaian hue / Posisi), Material (ketuk kartu untuk
   tambah layer), dan catatan kaki kredit teknis.
5. **Agent Editor (tab utama, FITUR BARU — tidak ada di contoh).**
   Tempel naskah → gpt-4.1 membuat rencana shot (latar, aktor, aset,
   angle + gerakan kamera, dialog + timing) yang bisa dibaca/diedit →
   agent men-generate semua gambar (latar per shot, aktor full-body
   lalu dipotong transparan otomatis, aset per shot) → gpt-4.1 menulis
   timesheet dengan nilai kamera mengikuti rencana shot → hasilnya jadi
   scene baru (scene demo tidak diubah). Layer tiap shot hanya tampil
   selama rentang shot-nya (`show_from`/`show_to`).

## Studio (Next.js)

```bash
npm install
npm run dev      # http://localhost:3000
npm run build && npm run start   # produksi, PORT env (default 3000)
```

Halaman utama `/` adalah studio; `/health` mengembalikan `{"status":"ok"}`.

### Halaman / panel

- **Agent Editor** (tab utama) — naskah → rencana shot (bisa diedit:
  prompt latar/tokoh/aset, angle + gerakan kamera, waktu shot) →
  generate semua aset → timesheet (kamera mengikuti rencana) →
  scene baru. Tanpa key OpenAI, panel menampilkan peringatan 503 yang
  jelas.
- **Preview + transport + timesheet** — stage canvas 16:9 (klik layer,
  drag geser, resize handle, label kuning saat terurai/hover/terpilih);
  tombol kuning "▶ Putar", "🔊 Putar dengan suara" (audio scene
  disinkronkan ke frame), timecode MM:SS:FF, checkbox Subtitle;
  timesheet 6 track (Suara/Mulut/Gambar × 2 pembicara, waveform dari
  audio asli bila ada, playhead merah, klik/drag untuk scrub).
- **Layer** — daftar layer (atas = paling depan): tampil/sembunyi
  (baris meredup + mata tercoret), naik/turun z, hapus, tambah dari
  `assets/prepared/`, slider "Urai layer" 0–1 (tampilan 3D terurai,
  drag di canvas untuk memutar).
- **Background** — 4 thumbnail latar (siang/sore/hujan/malam), yang aktif
  berbingkai kuning; ganti latar juga menerapkan grading shooting ke
  tokoh (brightness/color, tersimpan di `scene.grade`, ikut ter-render).
- **Aktor** (satu panel per aktor) — slider Ukuran %, Warna pakaian
  (hue 0–360°, tersimpan di `layer.hue`, ikut ter-render), Posisi
  horizontal. Semua live di preview.
- **Material** — kartu aset (mis. kucing oranye): ketuk untuk tambah
  sebagai layer paling atas; tombol "Hapus semua <nama>" bila sudah
  ditambah.
- **Properti Layer** — edit angka x/y/w/h/z, kategori, tampil, file.
- **Kembali ke keadaan awal** — kembalikan latar/ukuran/hue/posisi/
  urai + hapus aset tambahan (timecode TIDAK direset).
- **Generate** — prompt → gambar lewat OpenAI (model default
  `gpt-image-1.5`, bisa di-override env `OPENAI_IMAGE_MODEL`):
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
- `POST /api/generate/image` — `{kind, prompt}` → model gambar yang
  terkonfigurasi. `GET` → `{key_configured, image_model}`.
- `POST /api/generate/timesheet` — `{script, shots?}` → gpt-4.1; bila
  `shots` (rencana kamera) diisi, nilai cam per frame ditimpa dari shot.
- `POST /api/agent/plan` — `{script}` → gpt-4.1 menulis rencana shot
  JSON (validasi `validateShotPlan`). `GET` → `{key_configured, image_model}`.
- `POST /api/prep` — `{src}` → potong tokoh transparan (rembg).
- `POST /api/lipsync` — form-data audio + dialogue → timesheet.
- `GET/POST /api/render`, `GET /api/render/[id]` — job render.

### OpenAI API key (WAJIB untuk Generator + Agent Editor)

Key **tidak ada di repo dan tidak boleh di-hardcode**. App membaca
`OPENAI_API_KEY` dari env (process.env). Bila kosong, panel Generator
dan Agent Editor menampilkan peringatan yang jelas (API mengembalikan
503 dengan instruksi yang sama).

Model gambar default adalah `gpt-image-1.5` — kunci yang terdaftar
saat ini TIDAK punya `gpt-image-1` ("The model 'gpt-image-1' does not
exist", terverifikasi 28 Nov 2026). Jangan kembalikan default ke
`gpt-image-1` tanpa mengetes dulu; bila key lain dipakai, override
lewat env `OPENAI_IMAGE_MODEL`.

**Di deployment Semapod:** panel Semapod → deployment `cel-animator-v3`
→ tab ENV → tambah `OPENAI_API_KEY` = key OpenAI kamu → restart
deployment. Key tidak pernah tampil di halaman mana pun, tidak pernah
ditulis ke file/log.

## Struktur folder

```
cel-animator-v3/
  src/                     Next.js App Router + Ant Design
    app/                   halaman studio + /health + /api/*
    components/            StageCanvas, TransportBar, TimesheetCanvas,
                           LayerPanel, BackgroundPanel, ActorPanel,
                           MaterialPanel, PropertiesPanel, GeneratorPanel,
                           ScriptPanel, AudioPanel, RenderPanel,
                           AgentEditorPanel
    lib/                   scene.ts (tipe + validasi), fsx.ts,
                           openai.ts (generate + rencana shot + kamera),
                           jobs.ts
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
Tambahan opsional lainnya (tidak merusak format lama): `hue` di layer
(geser hue 0–360°), `show_from`/`show_to` di layer (rentang tampil
dalam detik, dari Agent Editor), dan `grade` di scene
(`{brightness, color}` — grading shooting tokoh ke latar).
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
- **Agent Editor: satu set layer per adegan, bukan satu gambar per shot.**
  Tiap shot memakai latar + aktor + asetnya sendiri (layer dengan
  rentang tampil), tapi pose tokoh tetap satu per aktor dan part
  mulut/mata hanya ada untuk tokoh demo — aktor baru dari agent tampil
  tanpa lip-sync mulut (napas + kamera tetap jalan). Timing shot dari
  rencana adalah estimasi (~2,5 kata/detik); timesheet ditulis ulang
  dari naskah sehingga waktunya bisa sedikit bergeser dari rencana.
- **Audio scene demo diperbaiki 28 Nov 2026:** field `audio` di
  `demo/scene.json` tadinya `"audio_full.mp3"` (tidak ada di root repo)
  sehingga render lama kemungkinan tanpa suara — sekarang
  `"demo/audio_full.mp3"`; render demo via API terverifikasi berisi
  audio AAC + video H.264.

## Demo yang sudah jadi (terverifikasi)

- `demo/demo.mp4` — 13,52 dtk, 1920x1080, 5,4 MB. Warung kopi siang,
  tokoh Sari, narasi + dialog Bahasa Indonesia, lip-sync + kedip + zoom
  pelan + subtitle. Dicek visual frame 1/7/12 dtk.
- `demo/demo_malam.mp4` — varian re-render timesheet sama, latar malam.
- Latar demo kini 4 varian (siang/sore/hujan/malam, semua digambar
  gpt-image-1.5) + material kucing oranye transparan
  (`assets/prepared/prop-kucing-oranye.png`, potong rembg) untuk panel
  Material.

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
