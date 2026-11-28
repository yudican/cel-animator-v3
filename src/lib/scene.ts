// Tipe scene — mengikuti format scene.json v3 yang sudah ada (demo/scene.json).
// Field `category` dan `visible` di layer adalah tambahan baru (opsional,
// scene lama tetap valid): category mengelompokkan layer di panel studio,
// visible=false menyembunyikan layer di preview dan render.
import { classifyPose, heldFrame, POSE_LIST, type PoseId } from "@/lib/poses";

export type LayerCategory = "background" | "asset" | "actor";

export interface LayerFace {
  /** Kotak mulut/mata dalam piksel gambar layer (cutout). */
  mouth: { box: [number, number, number, number] };
  eye_L: { box: [number, number, number, number] };
  eye_R: { box: [number, number, number, number] };
  /** Path part (relatif repo). mouth_closed null = tidak ada part untuk
   *  mulut tertutup (gambar dasar sudah bermulut tertutup, seperti demo). */
  mouth_closed?: string | null;
  mouth_half: string;
  mouth_open: string;
  eye_L_closed: string;
  eye_R_closed: string;
}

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
  /** Nama pembicara layer aktor ini (huruf kecil, mis. "budi") — dipakai
   *  untuk menentukan mulut per aktor: hanya pembicara yang mulutnya
   *  bergerak mengikuti timesheet, aktor lain mulutnya tertutup. */
  speaker?: string;
  /** Anchor wajah + part mulut/mata aktor ini (per layer, karena tiap
   *  shot memakai gambar aktor yang berbeda). Tanpa field ini, aktor
   *  tidak bisa bicara/kedip (fallback: part level-scene untuk demo). */
  face?: LayerFace;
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
  /** Pose per tokoh pada frame ini (nama pembicara huruf kecil -> pose),
   *  ala Manzai: satu pose per segmen dialog. Dihitung deterministik di
   *  buildTimesheetFrames / lipsync.py / scripts/apply_poses.py. Bila
   *  tidak ada (scene lama), pose diturunkan dari dialogue saat dipakai. */
  poses?: Record<string, PoseId>;
  /** Jendela in-between saat pose tokoh berganti: tokoh -> {pose asal,
   *  progress 0..1 selama IB_FRAMES}. Renderer memakai ini untuk
   *  fallback transform (settle); bila file ib ada, ib_file dipakai. */
  ib?: Record<string, { from: PoseId; p: number }>;
  /** File gambar in-between dari library (bila ada), dipakai ganti
   *  transform. Kosong = tidak ada file ib, pakai fallback transform. */
  ib_file?: string | null;
}

export interface DialogueSegment {
  speaker: string;
  start: number;
  end: number;
  text: string;
  /** Pose pembicara di segmen ini (dari klasifikasi isi kalimat).
   *  Pendengar tidak punya pose di sini — mereka memakai "key". */
  pose?: PoseId;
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
  /** Peta pose -> cel sumber per tokoh (nama tokoh huruf kecil):
   *  poses[budi][shock] = "shot3-budi" artinya pose kaget Budi memakai
   *  file + anchor wajah dari layer "shot3-budi". Satu pose = satu cel;
   *  offset tiap pose tetap karena cel digambar di rect layer yang sama.
   *  Pose yang tidak ada di peta memakai file+face layer itu sendiri. */
  poses?: Record<string, Partial<Record<PoseId, string>>>;
  dialogue: DialogueSegment[];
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

/** Face per-layer dari anchor level-scene (demo char-sari): kotak anchor
 *  kanvas asli -> koordinat lokal cutout (kurangi crop_box). Dipakai
 *  hanya bila scene punya satu aktor (demo). */
export function legacyFace(scene: Scene): LayerFace | undefined {
  const a = scene.anchors;
  if (!a?.crop_box) return undefined;
  const nActors = scene.layers.filter((l) => categoryOf(l) === "actor").length;
  if (nActors > 1) return undefined;
  const ox = a.crop_box[0];
  const oy = a.crop_box[1];
  const shift = (b: [number, number, number, number]): [number, number, number, number] => [
    b[0] - ox, b[1] - oy, b[2] - ox, b[3] - oy,
  ];
  return {
    mouth: { box: shift(a.mouth.box) },
    eye_L: { box: shift(a.eye_L.box) },
    eye_R: { box: shift(a.eye_R.box) },
    mouth_closed: scene.mouth_parts?.["0"] ?? null,
    mouth_half: scene.mouth_parts?.["1"] ?? "",
    mouth_open: scene.mouth_parts?.["2"] ?? "",
    eye_L_closed: scene.eye_parts?.closed_L ?? "",
    eye_R_closed: scene.eye_parts?.closed_R ?? "",
  };
}

/** Pembicara pada detik t (huruf kecil), dari dialogue. null bila tidak
 *  ada yang bicara (narator atau jeda) — narator tidak punya aktor, jadi
 *  semua mulut tertutup saat narator bicara. */
export function speakerAt(scene: Scene, t: number): string | null {
  const d = scene.dialogue.find((seg) => seg.start <= t && t < seg.end);
  if (!d) return null;
  const s = d.speaker.toLowerCase();
  return s === "narator" ? null : s;
}

/** Nilai mulut (0/1/2) untuk SATU layer aktor pada frame ini: hanya
 *  aktor yang sedang bicara yang mulutnya mengikuti timesheet; aktor
 *  lain mulutnya tertutup. Layer tanpa speaker (scene lama/demo) memakai
 *  nilai timesheet apa adanya. */
export function actorMouth(
  scene: Scene,
  layer: SceneLayer,
  ts: TimesheetFrame,
): 0 | 1 | 2 {
  if (!layer.speaker) return ts.mouth;
  const sp = speakerAt(scene, ts.t);
  return sp !== null && sp === layer.speaker.toLowerCase() ? ts.mouth : 0;
}

/** Pose satu tokoh pada detik t. Sumber: timesheet frame (hold on-twos)
 *  bila ada field poses; bila tidak ada (scene lama), diturunkan dari
 *  segmen dialog saat itu — pembicara dari klasifikasi kalimatnya,
 *  pendengar/narator = "key". */
export function poseAt(scene: Scene, t: number, speaker: string): PoseId {
  const s = speaker.toLowerCase();
  const frame = scene.timesheet[Math.min(scene.timesheet.length - 1, Math.max(0, heldFrame(Math.floor(t * scene.fps))))];
  if (frame?.poses && s in frame.poses) return frame.poses[s];
  const seg = scene.dialogue.find((d) => d.start <= t && t < d.end);
  if (seg && seg.speaker.toLowerCase() === s) return seg.pose ?? classifyPose(seg.text);
  return "key";
}

/** Peta pose semua tokoh pada detik t (dipakai TimesheetCanvas). */
export function poseMapAt(scene: Scene, t: number): Record<string, PoseId> {
  const out: Record<string, PoseId> = {};
  for (const s of speakersOf(scene)) {
    if (s === "narator") continue;
    out[s] = poseAt(scene, t, s);
  }
  return out;
}

/** Cel (file + anchor wajah) yang dipakai satu layer aktor pada frame
 *  ini: pose dari timesheet/dialogue, diresolusi lewat scene.poses ke
 *  layer sumber. Null = tidak ada pemetaan, pakai file+face layer
 *  sendiri. Anchor wajah ikut bersama file sumber — inilah yang membuat
 *  ganti pose tidak menggeser mulut/mata. */
export function poseCelFor(
  scene: Scene,
  layer: SceneLayer,
  ts: TimesheetFrame,
): { file: string; face: LayerFace | undefined } | null {
  if (!layer.speaker) return null;
  const sp = layer.speaker.toLowerCase();
  const pose = ts.poses?.[sp] ?? poseAt(scene, ts.t, sp);
  const sourceId = scene.poses?.[sp]?.[pose];
  if (!sourceId || sourceId === layer.id) return null;
  const src = scene.layers.find((l) => l.id === sourceId);
  if (!src) return null;
  return { file: src.file, face: src.face ?? legacyFace(scene) };
}

/** Info in-between untuk satu layer aktor pada frame ini (bila pose-nya
 *  sedang berganti): {pose asal, progress 0..1}. Null bila tidak ada. */
export function ibFor(
  layer: SceneLayer,
  ts: TimesheetFrame,
): { from: PoseId; p: number } | null {
  if (!layer.speaker) return null;
  return ts.ib?.[layer.speaker.toLowerCase()] ?? null;
}

/** Micro-motion deterministik per aktor (bukan bob napas seragam):
 *  - breath: napas dari timesheet (dipakai apa adanya sebagai basis)
 *  - sway_x: geser horizontal halus, fase unik per layer
 *  - tilt: miring kecil kepala-badan, fase unik per layer
 *  - speaking: aktor yang bicara bergerak sedikit lebih hidup
 *  Semua sinus dengan periode berbeda + fase dari hash id layer, supaya
 *  tiap aktor bergerak tidak sinkron dan tidak mekanis. */
export function actorMotion(
  layerId: string,
  t: number,
  speaking: boolean,
): { sway_x: number; tilt: number; pulse: number } {
  let h = 0;
  for (let i = 0; i < layerId.length; i++) h = (h * 31 + layerId.charCodeAt(i)) % 1000;
  const p1 = (h % 100) / 100 * Math.PI * 2;
  const p2 = ((h >> 3) % 100) / 100 * Math.PI * 2;
  const p3 = ((h >> 6) % 100) / 100 * Math.PI * 2;
  const amp = speaking ? 1.6 : 1.0;
  return {
    sway_x: 2.0 * amp * Math.sin((2 * Math.PI * t) / 3.7 + p1),
    tilt: 0.6 * amp * Math.sin((2 * Math.PI * t) / 5.3 + p2),
    pulse: speaking ? 1 + 0.006 * Math.sin((2 * Math.PI * t) / 0.45 + p3) : 1,
  };
}

export const CATEGORY_LABEL: Record<LayerCategory, string> = {
  background: "Background",
  asset: "Aset",
  actor: "Aktor",
};

/** Waktu yang dipakai untuk visibilitas layer (show_from/show_to):
 *  di ekor scene, shot terakhir sering berakhir (show_to) SEBELUM frame
 *  terakhir timesheet (mis. barbershop: shot5 show_to=30, timesheet
 *  sampai 31,08 dtk) — tanpa jepit ini semua layer hilang dan layar
 *  jadi HITAM di ~1 detik terakhir. Dijepit ke setengah frame sebelum
 *  ujung shot terakhir, supaya frame terakhir tetap menampilkan shot
 *  terakhir (aktor diam, mulut tertutup) — bukan hitam. */
export function visibleTime(scene: Scene, t: number): number {
  let maxTo = 0;
  for (const l of scene.layers) {
    if (typeof l.show_to === "number" && l.show_to > maxTo) maxTo = l.show_to;
  }
  if (maxTo <= 0) return t;
  return Math.min(t, maxTo - 1 / (2 * scene.fps));
}

/** Peta pose -> cel sumber per tokoh (dipakai applyAgentPlan di studio
 *  dan sceneFromAgentJob di endpoint /api/agent/apply — satu sumber,
 *  bukan dua salinan logika): tiap pose tokoh memakai file + anchor
 *  wajah dari layer shot yang dialognya pertama kali menunjukkan pose
 *  itu; pose yang belum muncul memakai layer pertama (key). */
export function buildPosesMap(
  layers: SceneLayer[],
  dialogue: DialogueSegment[],
): Record<string, Partial<Record<PoseId, string>>> {
  const posesMap: Record<string, Partial<Record<PoseId, string>>> = {};
  for (const l of layers) {
    if (categoryOf(l) !== "actor" || !l.speaker) continue;
    const sp = l.speaker.toLowerCase();
    posesMap[sp] ??= {};
    posesMap[sp].key ??= l.id;
    const from = l.show_from ?? 0;
    const to = l.show_to ?? Number.POSITIVE_INFINITY;
    for (const d of dialogue) {
      if (d.speaker.toLowerCase() !== sp || d.start < from || d.start >= to) continue;
      const p = d.pose ?? classifyPose(d.text);
      posesMap[sp][p] ??= l.id;
    }
  }
  for (const sp of Object.keys(posesMap)) {
    const keyLayer = posesMap[sp].key;
    if (!keyLayer) continue;
    for (const p of POSE_LIST) posesMap[sp][p] ??= keyLayer;
  }
  return posesMap;
}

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
