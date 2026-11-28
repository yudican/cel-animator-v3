// Agen Generator — langkah ketiga orkestrator.
// Tugas: eksekusi SATU generate pose ke gpt-image-1.5, lalu daftarkan
// hasilnya ke library. Aturan hemat yang sama seperti route generate:
// cek library dulu — kalau sudah ada, pakai file itu dan JANGAN panggil
// OpenAI. Satu pose = satu panggilan. Bila gambar dasar tersedia,
// dipakai mode EDIT (image-to-image); bila tidak, text-to-image.
// Dry-run: tidak memanggil apa pun, hanya mencatat yang akan dilakukan.
import fs from "node:fs";
import path from "node:path";
import { generateImage, generateImageEdit, openaiKeyConfigured, OpenAIError } from "@/lib/openai";
import { libraryFileExists, lookupLibrary, pngSize, registerLibrary } from "@/lib/library";
import { REPO_ROOT, safeJoin } from "@/lib/fsx";
import type { PoseJobItem } from "@/lib/agents/types";

export interface GenerateOutcome {
  item: PoseJobItem;
  /** true bila file berasal dari library (tanpa panggilan API). */
  reused: boolean;
}

/** Generate satu pose. Mengembalikan item yang sudah diperbarui statusnya.
 *  TIDAK pernah melempar untuk kegagalan generate — kegagalan dicatat di
 *  item.error supaya orkestrator bisa retry / lanjut ke pose lain. */
export async function generatePoseItem(
  item: PoseJobItem,
  opts: { dryRun: boolean },
): Promise<GenerateOutcome> {
  const done = (patch: Partial<PoseJobItem>): GenerateOutcome => ({
    item: { ...item, ...patch },
    reused: Boolean(patch.reused),
  });
  if (opts.dryRun) {
    return done({
      status: "skipped",
      error: "dry-run: generate dilewati (tanpa OPENAI_API_KEY di VM ini)",
    });
  }
  // 1. Cek library dulu — hemat: jangan panggil OpenAI kalau sudah ada.
  const hit = lookupLibrary(item.key);
  if (hit && !hit.missing && libraryFileExists(hit.file)) {
    return done({ status: "reuse", file: hit.file, reused: true });
  }
  if (!openaiKeyConfigured()) {
    return done({
      status: "failed",
      error: "OPENAI_API_KEY belum diatur di server. Atur di panel Semapod → deployment cel-animator-v3 → ENV, lalu restart deployment.",
    });
  }
  // 2. Generate: mode edit bila gambar dasar ada, sonst text-to-image.
  let png: Buffer;
  try {
    const baseAbs = item.baseFile ? safeJoin(item.baseFile) : null;
    if (baseAbs && fs.existsSync(baseAbs)) {
      const baseBuf = fs.readFileSync(baseAbs);
      png = await generateImageEdit(baseBuf, item.prompt);
    } else {
      png = await generateImage("actor", item.prompt);
    }
  } catch (e) {
    const msg = e instanceof OpenAIError ? e.message : e instanceof Error ? e.message : "Generate gagal";
    return done({ status: "failed", error: msg });
  }
  // 3. Simpan + daftarkan ke library (upsert: menimpa entri missing).
  const stamp = Date.now().toString(36);
  const rel = `assets/gen-actor-${stamp}.png`;
  try {
    fs.writeFileSync(path.join(REPO_ROOT, rel), png);
    const size = pngSize(png);
    registerLibrary({
      key: item.key,
      kind: "character",
      file: rel,
      character: item.character,
      pose: item.pose,
      width: size.width,
      height: size.height,
      source: "generated",
      created_at: new Date().toISOString(),
      dedicated: true,
    });
  } catch (e) {
    return done({ status: "failed", error: `Gagal menyimpan hasil generate: ${e instanceof Error ? e.message : e}` });
  }
  return done({ status: "generated", file: rel, reused: false });
}
