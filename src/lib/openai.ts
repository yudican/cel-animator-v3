// Client OpenAI server-side. Key HANYA dibaca dari env OPENAI_API_KEY —
// tidak pernah di-hardcode, tidak pernah ditulis ke file/log, dan tidak
// pernah dikirim ke browser. Bila env kosong, pemanggil mendapat error
// yang jelas (UI menampilkan instruksi pengaturan key).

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

/** Generate gambar lewat gpt-image-1. Mengembalikan PNG sebagai Buffer. */
export async function generateImage(kind: GenerateKind, prompt: string): Promise<Buffer> {
  const data = (await openaiFetch("/images/generations", {
    model: "gpt-image-1",
    prompt: `${prompt.trim()}\n\n${STYLE_SUFFIX[kind]}`,
    size: SIZE_BY_KIND[kind],
    n: 1,
  })) as { data?: { b64_json?: string }[] };
  const b64 = data.data?.[0]?.b64_json;
  if (!b64) throw new OpenAIError(502, "OpenAI tidak mengembalikan gambar");
  return Buffer.from(b64, "base64");
}

const TIMESHEET_SYSTEM = `Kamu menulis timesheet animasi cel (gaya anime, lip-sync) dalam JSON.
Aturan KERAS — ikuti persis, jangan tambah field lain di luar yang diminta:

FORMAT OUTPUT (satu objek JSON saja, tanpa markdown, tanpa penjelasan):
{
  "duration": <detik, angka>,
  "frames": <jumlah frame, integer>,
  "dialogue": [{"speaker": "narator" | "<nama tokoh>", "start": <detik>, "end": <detik>, "text": "..."}],
  "subtitles": [{"start": <detik>, "end": <detik>, "text": "..."}],
  "timesheet": [{"frame": 0, "t": 0.0, "mouth": 0, "eyes_closed": false, "cam": {"zoom": 1.0, "pan_x": 0, "pan_y": 0}, "breath_y": 0.0}, ...]
}

- fps SELALU 24. frames = ceil(duration * 24). timesheet berisi SATU entri per frame, frame berurutan 0..frames-1, t = frame/24 (3 desimal).
- mouth: 0=tutup, 1=setengah, 2=buka. Mulut HANYA bergerak (1/2) saat tokoh bicara (speaker bukan "narator"); saat narator bicara atau jeda, mouth=0. Variasikan 1 dan 2 selama bicara, jangan terpaku satu nilai. Di jeda antar kalimat (>=0,3 detik tanpa suara), mouth=0.
- eyes_closed: true selama 3 frame berturut-turut tiap ~3,5 detik (kedip), false selebihnya.
- cam: zoom naik pelan 1.0 -> 1.06 sepanjang scene; pan_x 0 -> -20 pelan; pan_y 0.
- breath_y: sinus halus +-3 px, periode 2,2 detik: breath_y = round(3*sin(2*pi*t/2.2), 1).
- dialogue: pecah naskah per pembicara. Baris "NARATOR: ..." jadi speaker "narator", baris "NAMA: ..." jadi speaker nama itu (huruf kecil). start/end dalam detik, berurutan, tanpa tumpang tindih, mulai dari 0,3 dan akhiri 0,3 sebelum duration. Estimasi durasi bicara ~2,5 kata/detik.
- subtitles: pecah setiap dialogue jadi potongan <=55 karakter, start/end mengikuti dialogue asalnya.
- duration: total detik = end dialogue terakhir + 0,3.`;

export interface TimesheetResult {
  duration: number;
  frames: number;
  dialogue: { speaker: string; start: number; end: number; text: string }[];
  subtitles: { start: number; end: number; text: string }[];
  timesheet: {
    frame: number;
    t: number;
    mouth: 0 | 1 | 2;
    eyes_closed: boolean;
    cam: { zoom: number; pan_x: number; pan_y: number };
    breath_y: number;
  }[];
}

/** Minta gpt-4.1 menulis timesheet dari naskah. Validasi bentuk dasar. */
export async function generateTimesheet(script: string, fps = 24): Promise<TimesheetResult> {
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
  if (!Array.isArray(r.timesheet) || r.timesheet.length === 0) {
    throw new OpenAIError(502, "Timesheet dari OpenAI kosong");
  }
  if (!Array.isArray(r.subtitles) || !Array.isArray(r.dialogue)) {
    throw new OpenAIError(502, "Timesheet dari OpenAI tidak lengkap (subtitles/dialogue hilang)");
  }
  for (const f of r.timesheet) {
    if (typeof f.frame !== "number" || ![0, 1, 2].includes(f.mouth) || typeof f.eyes_closed !== "boolean") {
      throw new OpenAIError(502, "Entri timesheet dari OpenAI tidak sesuai format");
    }
  }
  return {
    duration: r.duration ?? r.timesheet[r.timesheet.length - 1].t + 1 / fps,
    frames: r.timesheet.length,
    dialogue: r.dialogue,
    subtitles: r.subtitles,
    timesheet: r.timesheet,
  };
}
