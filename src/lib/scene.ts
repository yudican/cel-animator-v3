// Tipe scene — mengikuti format scene.json v3 yang sudah ada (demo/scene.json).
// Field `category` dan `visible` di layer adalah tambahan baru (opsional,
// scene lama tetap valid): category mengelompokkan layer di panel studio,
// visible=false menyembunyikan layer di preview dan render.

export type LayerCategory = "background" | "asset" | "actor";

export interface SceneLayer {
  id: string;
  file: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  category?: LayerCategory;
  visible?: boolean;
  variant?: string;
  /** Geser hue warna layer (derajat, 0–360; 0 = asli). Dipakai panel
   *  "Warna pakaian" per aktor; diterapkan di preview (CSS filter) dan
   *  render (PIL HSV shift). */
  hue?: number;
  /** Rentang tampil layer dalam detik (opsional, dari Agent Editor:
   *  layer hanya tampil selama shot-nya). Tanpa field ini layer selalu
   *  tampil. */
  show_from?: number;
  show_to?: number;
}

export interface SceneAnchors {
  char_canvas: [number, number];
  crop_box: [number, number, number, number];
  mouth: { box: [number, number, number, number]; center: { x: number; y: number } };
  eye_L: { box: [number, number, number, number]; center: { x: number; y: number } };
  eye_R: { box: [number, number, number, number]; center: { x: number; y: number } };
  cutout_method?: string;
}

export interface TimesheetFrame {
  frame: number;
  t: number;
  mouth: 0 | 1 | 2;
  eyes_closed: boolean;
  cam: { zoom: number; pan_x: number; pan_y: number };
  breath_y: number;
}

export interface Scene {
  name: string;
  version?: number;
  fps: number;
  width: number;
  height: number;
  duration: number;
  frames: number;
  audio?: string;
  layout_rule?: string;
  /** Grading "shooting" scene: penyesuaian warna tokoh ke latar
   *  (brightness/color, 1.0 = asli). Dipilih panel Background per latar;
   *  diterapkan di preview (CSS filter) dan render (PIL ImageEnhance). */
  grade?: { brightness: number; color: number };
  layers: SceneLayer[];
  anchors?: SceneAnchors;
  mouth_parts?: Record<string, string | null>;
  eye_parts?: { closed_L: string; closed_R: string };
  dialogue: { speaker: string; start: number; end: number; text: string }[];
  subtitles: { start: number; end: number; text: string }[];
  timesheet: TimesheetFrame[];
  // Path relatif scene di repo (diisi server, bukan bagian dari file).
  _path?: string;
}

/** Kategori layer: pakai field category bila ada, fallback dari id lama. */
export function categoryOf(l: SceneLayer): LayerCategory {
  if (l.category) return l.category;
  if (l.id === "bg") return "background";
  if (l.id === "sari") return "actor";
  return "asset";
}

export function isVisible(l: SceneLayer): boolean {
  return l.visible !== false;
}

/** Apakah layer tampil pada detik t (rentang show_from/show_to bila ada). */
export function layerVisibleAt(l: SceneLayer, t: number): boolean {
  if (!isVisible(l)) return false;
  if (typeof l.show_from === "number" && t < l.show_from) return false;
  if (typeof l.show_to === "number" && t >= l.show_to) return false;
  return true;
}

/** Daftar pembicara unik dari dialogue, sesuai urutan kemunculan. */
export function speakersOf(scene: Scene): string[] {
  const out: string[] = [];
  for (const d of scene.dialogue) {
    const s = d.speaker.toLowerCase();
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

/** Layer aktor utama scene (untuk lip-sync / breath / part mulut). */
export function actorLayer(scene: Scene): SceneLayer | undefined {
  return (
    scene.layers.find((l) => categoryOf(l) === "actor" && isVisible(l)) ??
    scene.layers.find((l) => l.id === "sari")
  );
}

export function backgroundLayer(scene: Scene): SceneLayer | undefined {
  return (
    scene.layers.find((l) => categoryOf(l) === "background" && isVisible(l)) ??
    scene.layers.find((l) => l.id === "bg")
  );
}

export const CATEGORY_LABEL: Record<LayerCategory, string> = {
  background: "Background",
  asset: "Aset",
  actor: "Aktor",
};

/** Template scene kosong (tanpa audio/timesheet; durasi 0). */
export function blankScene(name: string): Scene {
  return {
    name,
    version: 3,
    fps: 24,
    width: 1920,
    height: 1080,
    duration: 0,
    frames: 0,
    layers: [],
    dialogue: [],
    subtitles: [],
    timesheet: [],
  };
}

export function validateScene(input: unknown): { ok: true; scene: Scene } | { ok: false; error: string } {
  if (!input || typeof input !== "object") return { ok: false, error: "scene harus objek JSON" };
  const s = input as Partial<Scene>;
  if (typeof s.name !== "string" || !s.name.trim()) return { ok: false, error: "scene.name wajib diisi" };
  if (typeof s.fps !== "number" || s.fps <= 0) return { ok: false, error: "scene.fps wajib angka > 0" };
  if (!Array.isArray(s.layers)) return { ok: false, error: "scene.layers wajib array" };
  for (const l of s.layers) {
    if (typeof l.id !== "string" || typeof l.file !== "string") {
      return { ok: false, error: "setiap layer wajib punya id dan file" };
    }
    for (const k of ["x", "y", "w", "h", "z"] as const) {
      if (typeof l[k] !== "number" || Number.isNaN(l[k])) {
        return { ok: false, error: `layer ${l.id}: ${k} wajib angka` };
      }
    }
  }
  if (!Array.isArray(s.timesheet)) return { ok: false, error: "scene.timesheet wajib array" };
  if (!Array.isArray(s.dialogue)) return { ok: false, error: "scene.dialogue wajib array" };
  if (!Array.isArray(s.subtitles)) return { ok: false, error: "scene.subtitles wajib array" };
  const scene = s as Scene;
  scene.frames = scene.timesheet.length;
  if (scene.frames > 0) scene.duration = scene.timesheet[scene.timesheet.length - 1].t + 1 / scene.fps;
  return { ok: true, scene };
}
