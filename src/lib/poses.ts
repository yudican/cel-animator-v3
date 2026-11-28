// Pose ala Manzai — satu pose per segmen dialog.
// Sumber konsep: ~/workspace/manzai-analysis/BEDAH.md (POSE map di
// index.html "漫才セル編集室": key/dasar, delight/senang, hmm/berpikir,
// point/menunjuk, turn/berbalik, tsk/tsukkomi, deadpan/datar).
// Ditambah "shock" (kaget) karena cel-nya ada di barbershop (Budi
// tangan di kepala) dan kalimat kaget ("Loh, Mas!") adalah momen kunci.
//
// Aturan main:
// - Pose dipilih dari ISI/EMOSI kalimat (classifyPose, deterministik,
//   tanpa LLM) — jadi timesheet baru maupun lama selalu konsisten.
// - Satu pose = satu cel (file + anchor wajah). Varian mulut/kedip
//   TIDAK mengubah pose — mereka part di atas cel pose itu.
// - In-between TIDAK digambar di sini: transisi pose memakai fallback
//   transform (settle) di renderer, kecuali file ib_<char>_<dari>_<ke>_33
//   / _67 sudah ada di library — nama itu yang dicari resolver.
// - File ini PURE (tanpa import) supaya logikanya bisa dicerminkan
//   1:1 di poses.py untuk compose.py / lipsync.py. Bila mengubah aturan
//   klasifikasi di sini, ubah juga di poses.py.

export type PoseId =
  | "key"
  | "delight"
  | "hmm"
  | "point"
  | "turn"
  | "tsk"
  | "deadpan"
  | "shock";

export const POSE_LIST: PoseId[] = [
  "key",
  "delight",
  "hmm",
  "point",
  "turn",
  "tsk",
  "deadpan",
  "shock",
];

export const POSE_LABELS: Record<PoseId, string> = {
  key: "Dasar",
  delight: "Senang",
  hmm: "Berpikir",
  point: "Menunjuk",
  turn: "Berbalik",
  tsk: "Tsukkomi",
  deadpan: "Datar",
  shock: "Kaget",
};

/** Singkatan untuk track "Gambar" di TimesheetCanvas. */
export const POSE_SHORT: Record<PoseId, string> = {
  key: "KEY",
  delight: "SEN",
  hmm: "HM",
  point: "TJK",
  turn: "BLK",
  tsk: "TSK",
  deadpan: "DTR",
  shock: "KGT",
};

/** Warna track per pose (TimesheetCanvas). */
export const POSE_COLORS: Record<PoseId, string> = {
  key: "#3b82f6",
  delight: "#eab308",
  hmm: "#a855f7",
  point: "#22c55e",
  turn: "#f97316",
  tsk: "#ef4444",
  deadpan: "#71717a",
  shock: "#ec4899",
};

const SHOCK_RE = /\b(loh|astaga|aduh|waduh|hah|ya ampun|masyaallah|kok bisa)\b/i;
const TSK_RE = /\b(lah|ih|ngaco|bukan|salah|ngawur|kesel|payah)\b/i;
const DELIGHT_RE = /\b(haha|hehe|wkwk|senang|senyum|asyik|mantap|bagus|hebat|gitu dong|pas banget)\b/i;
const HMM_RE = /\b(hmm|ehm|gimana|kenapa|bagaimana|kok|mikir|pikir|bingung|ragu|apa ya)\b/i;
const POINT_RE = /\b(lihat|tunjuk|nih|tuh|sana|sini)\b|yang (ini|itu)\b/i;
const TURN_RE = /\b(balik|balek|tengok|belakang|putar|muter)\b/i;
const DEADPAN_LONG_RE = /^\s*(ya sudah|ya udah|oh)\b/i;
const DEADPAN_SHORT_RE = /^\s*(oke|ok|baik|siap|hm)\b/i;

/** Pose untuk SATU kalimat dialog. Urutan aturan penting: kaget dulu
 *  (loh/astaga), lalu tsukkomi (lah/bukan), senang, berpikir, menunjuk,
 *  berbalik, datar, terakhir default dasar. */
export function classifyPose(text: string): PoseId {
  const t = (text ?? "").trim();
  if (!t) return "key";
  if (SHOCK_RE.test(t)) return "shock";
  if (TSK_RE.test(t)) return "tsk";
  if (DELIGHT_RE.test(t)) return "delight";
  if (HMM_RE.test(t)) return "hmm";
  if (POINT_RE.test(t)) return "point";
  if (TURN_RE.test(t)) return "turn";
  // Datar: "ya sudah/oh" di awal kalimat (pasrah, sepanjang apa pun),
  // atau "oke/siap/baik" — tapi hanya bila kalimatnya pendek (<=25
  // karakter); "Siap. Artis Korea, ya? Saya hafal." bukan datar.
  if (DEADPAN_LONG_RE.test(t)) return "deadpan";
  if (t.length <= 25 && DEADPAN_SHORT_RE.test(t)) return "deadpan";
  return "key";
}

export function isPoseId(v: unknown): v is PoseId {
  return typeof v === "string" && (POSE_LIST as string[]).includes(v);
}

/** Klasifikasi + tingkat keyakinan. "key" dari aturan default (tidak ada
 *  kata kunci yang cocok) berarti TIDAK yakin — LLM boleh jadi penengah
 *  bila tersedia; "key" yang yakin tidak pernah terjadi lewat jalur ini
 *  karena aturan default adalah satu-satunya jalan ke "key". */
export function classifyPoseDetailed(text: string): { pose: PoseId; confident: boolean } {
  const pose = classifyPose(text);
  return { pose, confident: pose !== "key" };
}

/** Nama file in-between yang dicari di library saat pose berubah dari
 *  `from` ke `to` (pola Manzai: ib_<kode>_<33|67>). `char` = nama tokoh
 *  huruf kecil. Dua file (33 dan 67) dipakai bergantian selama jendela
 *  transisi; bila tidak ada, renderer memakai fallback transform. */
export function inBetweenKeys(
  char: string,
  from: PoseId,
  to: PoseId,
): { key33: string; key67: string } {
  const c = char.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return {
    key33: `ib_${c}_${from}_${to}_33`,
    key67: `ib_${c}_${from}_${to}_67`,
  };
}

/** Jendela transisi (in-between) dalam frame saat pose berganti.
 *  4 frame = 2 gambar unik di on-twos. */
export const IB_FRAMES = 4;

/** Hold on-twos ala Manzai: tiap gambar unik ditahan 2 frame
 *  (12 gambar unik/detik). Frame gambar = frame genap ke bawah. */
export function heldFrame(frame: number): number {
  return frame - (frame % 2);
}
