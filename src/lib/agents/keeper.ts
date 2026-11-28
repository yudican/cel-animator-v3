// Agen Penjaga Karakter — langkah kedua orkestrator.
// Tugas: jaga identitas tokoh supaya pose baru tidak mengubah wajah/baju.
// Caranya: (1) pegang gambar dasar tiap tokoh (cel pose "key" di library),
// (2) susun prompt generate SELALU sebagai EDIT dari gambar dasar itu
// (image-to-image), bukan text-to-image dari nol, (3) tempel penutup
// gaya baku supaya hasilnya satu gaya dengan aset yang sudah ada.
//
// Prompt yang sudah tercatat di library.json (5 pose missing) dipakai
// sebagai data awal — Penjaga hanya menambahkan instruksi edit + penutup
// gaya, tidak menulis ulang deskripsi tokohnya.
import { ACTOR_STYLE_SUFFIX } from "@/lib/openai";
import { libraryFileExists, lookupLibrary } from "@/lib/library";
import { POSE_LABELS, type PoseId } from "@/lib/poses";
import { poseLibraryKey } from "@/lib/agents/planner";

/** Aksi tubuh per pose (dipakai bila tidak ada prompt tercatat). */
export const POSE_ACTION: Record<PoseId, string> = {
  key: "berdiri tegak santai, ekspresi netral, tangan di samping badan",
  delight: "senyum lebar gembira, kedua tangan terangkat sedikit",
  hmm: "berpikir, satu tangan di dagu, alis sedikit berkerut",
  point: "menunjuk ke depan dengan telunjuk kanan, badan sedikit condong, ekspresi yakin",
  turn: "berbalik badan setengah membelakangi kamera, menoleh ke belakang",
  tsk: "menyanggah dengan kesal, satu tangan terangkat, mulut sedikit terbuka",
  deadpan: "wajah datar pasrah, senyum tipis, badan tegak santai",
  shock: "kaget, mata membelalak, mulut terbuka sedikit, satu tangan terangkat",
};

/** Deskripsi tokoh yang sudah dikenal (dari prompt tercatat di library).
 *  Tokoh baru yang belum dikenal: deskripsi diambil dari prompt tercatat
 *  bila ada, sonst hanya nama — mode edit dari gambar dasar tetap menjaga
 *  identitasnya. */
export const KNOWN_CHARACTERS: Record<string, string> = {
  budi: "Budi, pemuda kaos biru celana jeans",
  anto: "Anto, pria dewasa kemeja polo merah celana abu-abu",
};

export function characterDescription(character: string): string {
  const c = character.toLowerCase();
  return KNOWN_CHARACTERS[c] ?? `tokoh bernama ${character}`;
}

/** Gambar dasar tokoh (cel pose "key") — file referensi untuk mode edit.
 *  Null bila belum ada (generator jatuh ke text-to-image). */
export function characterBase(character: string): { file: string } | null {
  const hit = lookupLibrary(poseLibraryKey(character, "key"));
  if (hit && libraryFileExists(hit.file)) return { file: hit.file };
  return null;
}

/** Susun prompt generate satu pose. `storedPrompt` = prompt yang sudah
 *  tercatat di library (dipakai apa adanya sebagai isi). Bila tidak ada,
 *  prompt disusun dari deskripsi tokoh + aksi pose + penutup gaya baku.
 *  `extraInstruction` = arahan tambahan pengguna — ditempel di akhir
 *  prompt generate, setelah penutup gaya baku. */
export function buildPosePrompt(
  character: string,
  pose: PoseId,
  storedPrompt?: string,
  extraInstruction?: string,
): string {
  const action = POSE_ACTION[pose];
  const label = POSE_LABELS[pose];
  const body = storedPrompt?.trim()
    ? storedPrompt.trim()
    : `${characterDescription(character)}, ${action}. ${ACTOR_STYLE_SUFFIX}`;
  const base =
    `Edit gambar referensi ini menjadi pose ${label} (tokoh yang sama — wajah, rambut, dan baju TIDAK BOLEH berubah). ` +
    body;
  return extraInstruction?.trim() ? `${base}\n\nArahan tambahan: ${extraInstruction.trim()}` : base;
}

/** Penutup gaya baku (dipakai ulang di tempat lain bila perlu). */
export function keeperStyleSuffix(): string {
  return ACTOR_STYLE_SUFFIX;
}
