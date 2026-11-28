// Client OpenAI server-side. Key HANYA dibaca dari env OPENAI_API_KEY —
// tidak pernah di-hardcode, tidak pernah ditulis ke file/log, dan tidak
// pernah dikirim ke browser. Bila env kosong, pemanggil mendapat error
// yang jelas (UI menampilkan instruksi pengaturan key).
import { classifyPose, heldFrame, IB_FRAMES, isPoseId, type PoseId } from "@/lib/poses";
import type { DialogueSegment, TimesheetFrame } from "@/lib/scene";

const API_BASE = "https://api.openai.com/v1";

export function openaiKeyConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

export class OpenAIError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function openaiFetch(path: string, body: unknown): Promise<unknown> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    throw new OpenAIError(503, "OPENAI_API_KEY belum diatur di server");
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    throw new OpenAIError(502, `Tidak bisa menghubungi api.openai.com: ${e instanceof Error ? e.message : e}`);
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // respons bukan JSON: pakai teks mentah sebagai pesan
  }
  if (!res.ok) {
    const err = (data.error as Record<string, unknown> | undefined)?.message;
    throw new OpenAIError(res.status, typeof err === "string" ? err : `OpenAI error HTTP ${res.status}`);
  }
  return data;
}

export type GenerateKind = "background" | "actor" | "asset";

/** Model image generation. Default gpt-image-1.5 — kunci yang terdaftar
 *  saat ini TIDAK punya gpt-image-1 ("The model 'gpt-image-1' does not
 *  exist"), jadi jangan kembalikan default ke gpt-image-1 tanpa mengetes
 *  dulu. Bisa di-override lewat env OPENAI_IMAGE_MODEL. */
export function imageModelName(): string {
  return process.env.OPENAI_IMAGE_MODEL || "gpt-image-1.5";
}

const SIZE_BY_KIND: Record<GenerateKind, "1536x1024" | "1024x1536" | "1024x1024"> = {
  background: "1536x1024",
  actor: "1024x1536",
  asset: "1024x1024",
};

const STYLE_SUFFIX: Record<GenerateKind, string> = {
  background:
    "Gaya anime 2D, latar tanpa orang sama sekali, tanpa tokoh, tanpa teks, pemandangan utuh.",
  actor:
    "Gaya anime 2D, SATU tokoh saja full-body dari kepala sampai kaki, latar polos satu warna terang, tanpa orang lain, tanpa teks, tanpa properti besar.",
  asset:
    "Gaya anime 2D, satu objek/properti saja di tengah, latar polos satu warna terang, tanpa orang, tanpa teks.",
};

/** Penutup gaya yang sama dipakai Agen Penjaga Karakter saat menyusun
 *  prompt pose (supaya prompt generate dan prompt edit tidak melenceng). */
export const ACTOR_STYLE_SUFFIX = STYLE_SUFFIX.actor;

/** Generate gambar lewat model image yang terkonfigurasi. Mengembalikan PNG sebagai Buffer. */
export async function generateImage(kind: GenerateKind, prompt: string): Promise<Buffer> {
  const data = (await openaiFetch("/images/generations", {
    model: imageModelName(),
    prompt: `${prompt.trim()}\n\n${STYLE_SUFFIX[kind]}`,
    size: SIZE_BY_KIND[kind],
    n: 1,
  })) as { data?: { b64_json?: string }[] };
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) throw new OpenAIError(502, "OpenAI tidak mengembalikan gambar");
  return Buffer.from(b64, "base64");
}

/** Edit gambar dasar (image-to-image) lewat /images/edits — dipakai Agen
 *  Penjaga Karakter supaya pose baru digambar dari gambar dasar tokoh
 *  yang sama (wajah/baju tidak berubah), bukan dari nol. `base` = buffer
 *  PNG gambar dasar. Mengembalikan PNG sebagai Buffer. */
export async function generateImageEdit(base: Buffer, prompt: string): Promise<Buffer> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    throw new OpenAIError(503, "OPENAI_API_KEY belum diatur di server");
  }
  const form = new FormData();
  form.append("model", imageModelName());
  form.append("image", new Blob([new Uint8Array(base)], { type: "image/png" }), "base.png");
  form.append("prompt", prompt.trim());
  form.append("size", "1024x1536");
  form.append("n", "1");
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/images/edits`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
    });
  } catch (e) {
    throw new OpenAIError(502, `Tidak bisa menghubungi api.openai.com: ${e instanceof Error ? e.message : e}`);
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // respons bukan JSON: pakai teks mentah sebagai pesan
  }
  if (!res.ok) {
    const err = (data.error as Record<string, unknown> | undefined)?.message;
    throw new OpenAIError(res.status, typeof err === "string" ? err : `OpenAI error HTTP ${res.status}`);
  }
  const b64 = (data as { data?: { b64_json?: string }[] }).data?.[0]?.b64_json;
  if (!b64) throw new OpenAIError(502, "OpenAI tidak mengembalikan gambar");
  return Buffer.from(b64, "base64");
}

const POSE_LLM_SYSTEM = `Kamu memilih SATU pose untuk satu kalimat dialog animasi cel gaya anime.
Pilih dari daftar ini saja: key (dasar/netral), delight (senang), hmm (berpikir), point (menunjuk), turn (berbalik), tsk (tsukkomi/menyanggah kesal), deadpan (datar/pasrah), shock (kaget).
Kembalikan SATU objek JSON saja, tanpa penjelasan: {"pose": "<salah satu di atas>"}`;

/** Penengah LLM untuk kalimat yang klasifikasi aturannya tidak yakin
 *  (jatuh ke pose default "key"). Mengembalikan pose dari gpt-4.1, atau
 *  "key" bila jawaban tidak valid. Dipakai Agen Perencana Pose. */
export async function classifyPoseLLM(text: string, instruction?: string): Promise<PoseId> {
  const data = (await openaiFetch("/chat/completions", {
    model: "gpt-4.1",
    messages: [
      { role: "system", content: POSE_LLM_SYSTEM },
      {
        role: "user",
        content:
          `Kalimat: ${text.trim()}` +
          (instruction?.trim() ? `\nArahan tambahan dari pengguna (ikuti bila relevan dengan pose): ${instruction.trim()}` : ""),
      },
    ],
    response_format: { type: "json_object" },
  })) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content ?? "";
  try {
    const parsed = JSON.parse(content) as { pose?: unknown };
    if (isPoseId(parsed.pose)) return parsed.pose;
  } catch {
    // jatuh ke default di bawah
  }
  return "key";
}

const REVIEW_SYSTEM = `Kamu penilai (reviewer) gambar cel animasi gaya anime. Diberi GAMBAR DASAR tokoh dan GAMBAR HASIL (pose baru tokoh yang sama).
Nilai dengan jujur dan kembalikan SATU objek JSON saja, tanpa penjelasan:
{"pass": true/false, "score": <0-100>, "reason": "<satu kalimat Bahasa Indonesia>"}
LOLOS bila: tokohnya sama (wajah, rambut, baju, warna), pose sesuai deskripsi, satu tokoh full-body, latar polos terang.
TIDAK LOLOS bila: wajah/baju berubah jelas, pose salah, ada orang lain, ada teks, atau gambar rusak.
Score: 80+ lolos, 60-79 ragu (tetap tidak lolos bila ada yang salah fatal), <60 tidak lolos.`;

/** Review visual hasil generate dengan gpt-4.1 (vision): bandingkan
 *  gambar hasil dengan gambar dasar + deskripsi pose. Dipakai Agen
 *  Penilai. `candidateB64`/`baseB64` = PNG sebagai base64 (tanpa prefix
 *  data:). Mengembalikan {pass, score, reason}. */
export async function reviewImageVision(
  candidateB64: string,
  baseB64: string | null,
  context: string,
): Promise<{ pass: boolean; score: number; reason: string }> {
  const content: unknown[] = [
    { type: "text", text: `Konteks: ${context}\n\nNilai GAMBAR HASIL terhadap GAMBAR DASAR (bila ada) dan konteks di atas.` },
  ];
  if (baseB64) {
    content.push({ type: "image_url", image_url: { url: `data:image/png;base64,${baseB64}` } });
  }
  content.push({ type: "image_url", image_url: { url: `data:image/png;base64,${candidateB64}` } });
  const data = (await openaiFetch("/chat/completions", {
    model: "gpt-4.1",
    messages: [
      { role: "system", content: REVIEW_SYSTEM },
      { role: "user", content },
    ],
    response_format: { type: "json_object" },
  })) as { choices?: { message?: { content?: string } }[] };
  const raw = data.choices?.[0]?.message?.content ?? "";
  try {
    const parsed = JSON.parse(raw) as { pass?: unknown; score?: unknown; reason?: unknown };
    if (typeof parsed.pass !== "boolean" || typeof parsed.score !== "number") {
      throw new Error("format review tidak valid");
    }
    return {
      pass: parsed.pass,
      score: Math.max(0, Math.min(100, Math.round(parsed.score))),
      reason: typeof parsed.reason === "string" && parsed.reason.trim() ? parsed.reason.trim() : "tanpa alasan",
    };
  } catch {
    return { pass: false, score: 0, reason: "Hasil review visual tidak bisa dibaca (bukan JSON valid)" };
  }
}

const TIMESHEET_SYSTEM = `Kamu menulis timing dialog dan subtitle untuk animasi cel (gaya anime, lip-sync) dalam JSON.
Aturan KERAS — ikuti persis, jangan tambah field lain di luar yang diminta:

FORMAT OUTPUT (satu objek JSON saja, tanpa markdown, tanpa penjelasan):
{
  "duration": <detik, angka>,
  "dialogue": [{"speaker": "narator" | "<nama tokoh>", "start": <detik>, "end": <detik>, "text": "..."}],
  "subtitles": [{"start": <detik>, "end": <detik>, "text": "..."}]
}

- dialogue: pecah naskah per pembicara. Baris "NARATOR: ..." jadi speaker "narator", baris "NAMA: ..." jadi speaker nama itu (huruf kecil). start/end dalam detik, berurutan, tanpa tumpang tindih, mulai dari 0,3. Estimasi durasi bicara ~2,5 kata/detik.
- subtitles: pecah setiap dialogue jadi potongan <=55 karakter, start/end mengikuti dialogue asalnya.
- duration: total detik = end dialogue terakhir + 0,3.
- JANGAN menulis timesheet per frame — frame timesheet dihitung di kode. Hanya kembalikan duration, dialogue, dan subtitles.`;

export interface TimesheetResult {
  duration: number;
  frames: number;
  dialogue: DialogueSegment[];
  subtitles: { start: number; end: number; text: string }[];
  timesheet: TimesheetFrame[];
}

const MOUTH_PATTERN: (0 | 1 | 2)[] = [2, 1, 2, 2, 1]; // variasi mulut selama bicara

/** Pose tiap tokoh pada detik t, dari segmen dialog: pembicara memakai
 *  pose hasil klasifikasi kalimatnya (atau seg.pose bila sudah ada),
 *  pendengar memakai "key". */
function posesAtTime(dialogue: DialogueSegment[], t: number): Record<string, PoseId> {
  const out: Record<string, PoseId> = {};
  for (const d of dialogue) {
    const s = d.speaker.toLowerCase();
    if (s !== "narator" && !(s in out)) out[s] = "key";
  }
  const seg = dialogue.find((d) => t >= d.start && t < d.end);
  if (seg) {
    const s = seg.speaker.toLowerCase();
    if (s !== "narator") out[s] = seg.pose ?? classifyPose(seg.text);
  }
  return out;
}

/** Bangun array timesheet per frame SECARA DETERMINISTIK dari timing
 *  dialogue (tanpa memanggil LLM lagi). Aturan yang dulu ditulis LLM
 *  per frame kini dihitung di sini — inilah yang membuat timesheet 30
 *  detik tidak lagi butuh output JSON raksasa (dan tidak lagi timeout
 *  di Cloudflare ~100 detik):
 *  - mouth 1/2 HANYA saat tokoh bicara (speaker bukan "narator"), 0 saat
 *    narator bicara atau jeda antar segmen; 1 dan 2 divariasikan pola tetap.
 *  - eyes_closed true 3 frame berturut-turut tiap 84 frame (~3,5 dtk).
 *  - breath_y sinus +-3 px, periode 2,2 detik.
 *  - cam default zoom pelan 1.0 -> 1.06 + pan_x 0 -> -20 sepanjang scene;
 *    bila cameraShots diisi, cam ditimpa dari rencana kamera (applyCameraPlan).
 *  - POSE (ala Manzai): tiap segmen dialog memberi satu pose ke
 *    pembicaranya (klasifikasi isi kalimat), pendengar = "key";
 *    disimpan per frame di `poses` supaya preview dan render membaca
 *    sumber yang sama.
 *  - IN-BETWEEN: 4 frame pertama segmen baru yang pose tokohnya berubah
 *    ditandai `ib` (pose asal + progress) — renderer memakai fallback
 *    transform (settle) kecuali file ib ada di library.
 *  - ON-TWOS: mulut, kedip, dan pose dihitung dari frame genap ke bawah
 *    (heldFrame) — tiap gambar unik ditahan 2 frame, 12 gambar/detik;
 *    cam + napas tetap per frame (transform, bukan gambar). */
export function buildTimesheetFrames(
  dialogue: DialogueSegment[],
  duration: number,
  fps = 24,
  cameraShots?: CameraShot[],
): TimesheetFrame[] {
  const frames = Math.max(1, Math.ceil(duration * fps));
  const out: TimesheetFrame[] = [];
  for (let frame = 0; frame < frames; frame++) {
    const t = Math.round((frame / fps) * 1000) / 1000;
    // Gambar (mulut/kedip/pose) dihitung dari frame genap — on-twos.
    const held = heldFrame(frame);
    const ht = Math.round((held / fps) * 1000) / 1000;
    const seg = dialogue.find((d) => ht >= d.start && ht < d.end);
    let mouth: 0 | 1 | 2 = 0;
    if (seg && seg.speaker.toLowerCase() !== "narator") {
      mouth = MOUTH_PATTERN[held % MOUTH_PATTERN.length];
    }
    const eyes_closed = held % 84 >= 40 && held % 84 <= 42;
    const breath_y = Math.round(3 * Math.sin((2 * Math.PI * t) / 2.2) * 10) / 10;
    const p = frames > 1 ? frame / (frames - 1) : 0;
    const cam = {
      zoom: Math.round((1 + 0.06 * p) * 1000) / 1000,
      pan_x: Math.round(-20 * p),
      pan_y: 0,
    };
    const poses = posesAtTime(dialogue, ht);
    // In-between: pose tokoh berubah di awal segmen ini?
    const ib: Record<string, { from: PoseId; p: number }> = {};
    if (seg) {
      const idx = dialogue.indexOf(seg);
      const segStartFrame = Math.ceil(seg.start * fps);
      if (idx > 0 && frame >= segStartFrame && frame < segStartFrame + IB_FRAMES) {
        const prevPoses = posesAtTime(dialogue, Math.max(0, seg.start - 0.01));
        for (const s of Object.keys(poses)) {
          const prev = prevPoses[s] ?? "key";
          if (prev !== poses[s]) {
            ib[s] = { from: prev, p: Math.min(1, (frame - segStartFrame) / IB_FRAMES) };
          }
        }
      }
    }
    out.push({
      frame,
      t,
      mouth,
      eyes_closed,
      cam,
      breath_y,
      poses,
      ...(Object.keys(ib).length > 0 ? { ib } : {}),
    });
  }
  return cameraShots ? applyCameraPlan(out, cameraShots) : out;
}

/** Minta gpt-4.1 menulis timing dialogue + subtitle dari naskah (JSON
 *  ringkas saja), lalu bangun timesheet per frame secara deterministik
 *  di kode. Bila cameraShots diisi, nilai cam per frame ditimpa dari
 *  rencana kamera tiap shot (lihat applyCameraPlan). */
export async function generateTimesheet(script: string, fps = 24, cameraShots?: CameraShot[]): Promise<TimesheetResult> {
  const data = (await openaiFetch("/chat/completions", {
    model: "gpt-4.1",
    messages: [
      { role: "system", content: TIMESHEET_SYSTEM },
      {
        role: "user",
        content: `fps: ${fps}\n\nNaskah (format "NARATOR: ..." / "NAMA TOKOH: ..."):\n${script.trim()}`,
      },
    ],
    response_format: { type: "json_object" },
  })) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content ?? "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new OpenAIError(502, "OpenAI mengembalikan timesheet yang bukan JSON valid");
  }
  const r = parsed as Partial<TimesheetResult>;
  if (!Array.isArray(r.dialogue) || r.dialogue.length === 0) {
    throw new OpenAIError(502, "Timesheet dari OpenAI tidak lengkap (dialogue kosong)");
  }
  for (const d of r.dialogue) {
    if (
      typeof d.speaker !== "string" ||
      typeof d.start !== "number" ||
      typeof d.end !== "number" ||
      typeof d.text !== "string" ||
      d.end <= d.start
    ) {
      throw new OpenAIError(502, "Entri dialogue dari OpenAI tidak sesuai format");
    }
  }
  if (!Array.isArray(r.subtitles)) {
    throw new OpenAIError(502, "Timesheet dari OpenAI tidak lengkap (subtitles hilang)");
  }
  for (const s of r.subtitles) {
    if (typeof s.start !== "number" || typeof s.end !== "number" || typeof s.text !== "string") {
      throw new OpenAIError(502, "Entri subtitle dari OpenAI tidak sesuai format");
    }
  }
  const lastEnd = Math.max(...r.dialogue.map((d) => d.end));
  const duration =
    typeof r.duration === "number" && Number.isFinite(r.duration) && r.duration > 0
      ? Math.max(r.duration, lastEnd + 0.3)
      : lastEnd + 0.3;
  // Pose per segmen dialog (pembicara dari klasifikasi kalimatnya) —
  // disimpan di dialogue supaya preview/render yang membaca scene lama
  // pun bisa menurunkan pose tanpa menghitung ulang.
  const dialogue: DialogueSegment[] = (r.dialogue as DialogueSegment[]).map((d) => ({
    ...d,
    pose: d.speaker.toLowerCase() === "narator" ? undefined : d.pose ?? classifyPose(d.text),
  }));
  const timesheet = buildTimesheetFrames(dialogue, duration, fps, cameraShots);
  return {
    duration: Math.round(duration * 1000) / 1000,
    frames: timesheet.length,
    dialogue,
    subtitles: r.subtitles,
    timesheet,
  };
}

// ---------------------------------------------------------------------------
// Agent Editor: rencana shot dari naskah
// ---------------------------------------------------------------------------

export type CameraAngle = "wide" | "medium" | "close-up";
export type CameraMovement = "static" | "zoom-in" | "zoom-out" | "pan-left" | "pan-right";

export interface CameraShot {
  start: number;
  end: number;
  angle: CameraAngle;
  movement: CameraMovement;
}

export interface PlanActor {
  name: string;
  description: string;
  image_prompt: string;
}

export interface PlanAsset {
  name: string;
  image_prompt: string;
}

export interface PlanShot {
  title: string;
  setting: string;
  start: number;
  end: number;
  background_prompt: string;
  actors: PlanActor[];
  assets: PlanAsset[];
  camera: { angle: CameraAngle; movement: CameraMovement };
  dialogue: { speaker: string; start: number; end: number; text: string }[];
}

export interface ShotPlan {
  title: string;
  shots: PlanShot[];
}

const ZOOM_BY_ANGLE: Record<CameraAngle, number> = {
  wide: 1.0,
  medium: 1.18,
  "close-up": 1.4,
};

/** Timpa nilai cam tiap frame dari rencana kamera shot (deterministik,
 *  tanpa memanggil model lagi). Frame di luar semua shot dibiarkan apa adanya. */
export function applyCameraPlan(
  timesheet: TimesheetFrame[],
  shots: CameraShot[],
): TimesheetFrame[] {
  return timesheet.map((f) => {
    const shot = shots.find((s) => f.t >= s.start && f.t < s.end);
    if (!shot) return f;
    const span = Math.max(0.01, shot.end - shot.start);
    const p = Math.min(1, Math.max(0, (f.t - shot.start) / span));
    const base = ZOOM_BY_ANGLE[shot.angle];
    let zoom = base;
    let pan_x = 0;
    switch (shot.movement) {
      case "zoom-in":
        zoom = base * (1 + 0.15 * p);
        break;
      case "zoom-out":
        zoom = base * (1.15 - 0.15 * p);
        break;
      case "pan-left":
        pan_x = Math.round(-40 * p);
        break;
      case "pan-right":
        pan_x = Math.round(40 * p);
        break;
      default:
        break;
    }
    return { ...f, cam: { zoom: Math.round(zoom * 1000) / 1000, pan_x, pan_y: 0 } };
  });
}

const PLAN_SYSTEM = `Kamu adalah agent editor animasi cel gaya anime. Dari naskah, buat RENCANA SHOT dalam JSON — bukan video, bukan gambar, hanya rencana.

FORMAT OUTPUT (satu objek JSON saja, tanpa markdown, tanpa penjelasan):
{
  "title": "<judul scene, pendek, mis. 'Warung Kopi Pagi'>",
  "shots": [
    {
      "title": "Shot 1 — <nama singkat>",
      "setting": "<lokasi + waktu, mis. 'Warung kopi pinggir jalan, pagi hari'>",
      "start": <detik mulai shot, angka>,
      "end": <detik selesai shot, angka>,
      "background_prompt": "<deskripsi latar TANPA orang untuk digambar AI, detail, gaya anime 2D>",
      "actors": [{"name": "<nama kecil, mis. 'sari'>", "description": "<penampilan tokoh>", "image_prompt": "<deskripsi tokoh full-body untuk digambar AI>"}],
      "assets": [{"name": "<nama kecil, mis. 'kucing'>", "image_prompt": "<deskripsi satu objek untuk digambar AI>"}],
      "camera": {"angle": "wide" | "medium" | "close-up", "movement": "static" | "zoom-in" | "zoom-out" | "pan-left" | "pan-right"},
      "dialogue": [{"speaker": "narator" | "<nama tokoh kecil>", "start": <detik>, "end": <detik>, "text": "<kalimat persis dari naskah>"}]
    }
  ]
}

ATURAN:
- Pecah naskah jadi 1-6 shot. Satu shot = satu lokasi/waktu atau satu pergantian fokus yang jelas. Shot berurutan, tidak tumpang tindih, shot pertama mulai 0,3, shot terakhir berakhir = akhir naskah.
- Estimasi durasi bicara ~2,5 kata/detik; narasi dan dialog bergantian sesuai urutan naskah. "NARATOR: ..." jadi speaker "narator"; "NAMA: ..." jadi speaker nama itu huruf kecil.
- background_prompt: SELALU tanpa orang, gaya anime 2D, cukup detail untuk digambar ulang konsisten antar shot (sebut lokasi yang sama bila shot-nya sama).
- actors: tokoh yang TAMPIL di shot itu saja. image_prompt: SATU tokoh full-body, penampilan konsisten antar shot (sebut ciri yang sama: rambut, baju, warna).
- assets: hanya prop yang benar-benar disebut/dibutuhkan di shot itu (boleh kosong []). Jangan masukkan tokoh sebagai aset.
- camera: pilih angle sesuai isi shot — wide untuk suasana/lokasi, medium untuk dialog dua tokoh, close-up untuk emosi/reaksi penting. movement: zoom-in untuk penekanan, zoom-out untuk membuka suasana, pan untuk mengikuti gerak, static bila tidak perlu gerak.
- dialogue: salin kalimat dari naskah, jangan mengarang kalimat baru; potong kalimat panjang jadi beberapa segmen bila perlu.
- JSON harus valid. Jangan tambah field lain.`;

/** Validasi rencana shot (pure — bisa dites tanpa key). */
export function validateShotPlan(input: unknown): { ok: true; plan: ShotPlan } | { ok: false; error: string } {
  if (!input || typeof input !== "object") return { ok: false, error: "rencana harus objek JSON" };
  const p = input as Partial<ShotPlan>;
  if (typeof p.title !== "string" || !p.title.trim()) return { ok: false, error: "rencana.title wajib diisi" };
  if (!Array.isArray(p.shots) || p.shots.length === 0) return { ok: false, error: "rencana.shots kosong" };
  if (p.shots.length > 8) return { ok: false, error: "maksimal 8 shot per rencana" };
  const ANGLES: CameraAngle[] = ["wide", "medium", "close-up"];
  const MOVES: CameraMovement[] = ["static", "zoom-in", "zoom-out", "pan-left", "pan-right"];
  for (let i = 0; i < p.shots.length; i++) {
    const s = p.shots[i] as Partial<PlanShot>;
    const tag = `shot ${i + 1}`;
    if (typeof s.title !== "string" || !s.title.trim()) return { ok: false, error: `${tag}: title wajib diisi` };
    if (typeof s.background_prompt !== "string" || s.background_prompt.trim().length < 5)
      return { ok: false, error: `${tag}: background_prompt wajib diisi` };
    if (typeof s.start !== "number" || typeof s.end !== "number" || s.end <= s.start)
      return { ok: false, error: `${tag}: start/end tidak valid` };
    if (!s.camera || !ANGLES.includes(s.camera.angle) || !MOVES.includes(s.camera.movement))
      return { ok: false, error: `${tag}: camera.angle/movement tidak valid` };
    if (!Array.isArray(s.actors)) return { ok: false, error: `${tag}: actors wajib array` };
    for (const a of s.actors as Partial<PlanActor>[]) {
      if (typeof a?.name !== "string" || !a.name.trim() || typeof a?.image_prompt !== "string" || !a.image_prompt.trim())
        return { ok: false, error: `${tag}: actor wajib punya name + image_prompt` };
    }
    if (!Array.isArray(s.assets)) return { ok: false, error: `${tag}: assets wajib array` };
    for (const a of s.assets as Partial<PlanAsset>[]) {
      if (typeof a?.name !== "string" || !a.name.trim() || typeof a?.image_prompt !== "string" || !a.image_prompt.trim())
        return { ok: false, error: `${tag}: asset wajib punya name + image_prompt` };
    }
    if (!Array.isArray(s.dialogue)) return { ok: false, error: `${tag}: dialogue wajib array` };
    for (const d of s.dialogue as Partial<PlanShot["dialogue"][number]>[]) {
      if (typeof d?.speaker !== "string" || !d.speaker.trim() || typeof d?.text !== "string" || !d.text.trim())
        return { ok: false, error: `${tag}: dialogue wajib punya speaker + text` };
    }
  }
  return { ok: true, plan: p as ShotPlan };
}

/** Minta gpt-4.1 membuat rencana shot dari naskah. */
export async function generateShotPlan(script: string): Promise<ShotPlan> {
  const data = (await openaiFetch("/chat/completions", {
    model: "gpt-4.1",
    messages: [
      { role: "system", content: PLAN_SYSTEM },
      { role: "user", content: `Naskah (format "NARATOR: ..." / "NAMA TOKOH: ..."):\n${script.trim()}` },
    ],
    response_format: { type: "json_object" },
  })) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content ?? "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new OpenAIError(502, "OpenAI mengembalikan rencana yang bukan JSON valid");
  }
  const v = validateShotPlan(parsed);
  if (!v.ok) throw new OpenAIError(502, `Rencana dari OpenAI tidak valid: ${v.error}`);
  return v.plan;
}
