// Agen Penilai (QA) — verification gate orkestrator.
// Tugas: periksa tiap hasil generate SEBELUM masuk library/timesheet.
// Dua lapis, jujur soal batasnya:
//   (a) Cek deterministik (selalu jalan, tanpa key): file ada, PNG valid,
//       ukuran wajar, dimensi terbaca, bukan duplikat file lain di library.
//       Tidak ada kanal alpha = PERINGATAN (bukan gagal): gambar hasil
//       generate memang perlu prep/rembg sebelum dipakai sebagai cel.
//   (b) Review visual dengan gpt-4.1 (vision): bandingkan hasil dengan
//       gambar dasar + deskripsi pose. HANYA jalan bila key tersedia;
//       tanpa key, visual dicatat "dilewati" dan hasil deterministik yang
//       menentukan lolos/tidak. Tidak pernah pura-pura menilai visual.
import crypto from "node:crypto";
import fs from "node:fs";
import { openaiKeyConfigured, reviewImageVision } from "@/lib/openai";
import { loadLibrary, pngSize } from "@/lib/library";
import { safeJoin } from "@/lib/fsx";
import type { PoseJobItem, PoseReview } from "@/lib/agents/types";

const MIN_BYTES = 5000;

function sha256(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

/** Cek deterministik satu file PNG hasil generate. */
export function deterministicChecks(
  rel: string,
): { passed: boolean; reason: string; warnings: string[]; width: number; height: number } {
  const warnings: string[] = [];
  const abs = safeJoin(rel);
  if (!abs || !fs.existsSync(abs)) {
    return { passed: false, reason: `file tidak ditemukan: ${rel}`, warnings, width: 0, height: 0 };
  }
  const buf = fs.readFileSync(abs);
  if (buf.length < MIN_BYTES) {
    return { passed: false, reason: `file terlalu kecil (${buf.length} byte) — kemungkinan rusak`, warnings, width: 0, height: 0 };
  }
  if (buf.readUInt32BE(0) !== 0x89504e47) {
    return { passed: false, reason: "file bukan PNG valid", warnings, width: 0, height: 0 };
  }
  const { width, height } = pngSize(buf);
  if (width <= 0 || height <= 0) {
    return { passed: false, reason: "dimensi PNG tidak terbaca", warnings, width, height };
  }
  // Kanal alpha (byte color type IHDR, offset 25): 6 = RGBA, 4 = gray+alpha.
  const colorType = buf.length > 25 ? buf[25] : -1;
  if (colorType !== 6 && colorType !== 4) {
    warnings.push("tidak ada kanal alpha — perlu prep (rembg) sebelum dipakai sebagai cel transparan");
  }
  if (height <= width) {
    warnings.push(`dimensi ${width}x${height} bukan potret — cel aktor idealnya potret (1024x1536)`);
  }
  // Duplikat: hash sama dengan file lain di library = generate mengulang.
  const hash = sha256(buf);
  for (const e of loadLibrary().entries) {
    if (e.file === rel) continue;
    const otherAbs = safeJoin(e.file);
    if (!otherAbs || !fs.existsSync(otherAbs)) continue;
    try {
      if (sha256(fs.readFileSync(otherAbs)) === hash) {
        return { passed: false, reason: `duplikat dari ${e.key} — gambar sama persis dengan yang sudah ada`, warnings, width, height };
      }
    } catch {
      // abaikan file yang tidak bisa dibaca
    }
  }
  return { passed: true, reason: "cek deterministik lolos", warnings, width, height };
}

/** Review penuh satu item pose yang sudah di-generate. */
export async function reviewPoseImage(item: PoseJobItem): Promise<PoseReview> {
  if (!item.file) {
    return { passed: false, visual: "gagal", score: null, reason: "tidak ada file untuk direview", warnings: [] };
  }
  const det = deterministicChecks(item.file);
  if (!det.passed) {
    return { passed: false, visual: "gagal", score: null, reason: det.reason, warnings: det.warnings };
  }
  if (!openaiKeyConfigured()) {
    return {
      passed: true,
      visual: "dilewati",
      score: null,
      reason: "Review visual dilewati — tanpa OPENAI_API_KEY di VM ini; hanya cek deterministik yang jalan.",
      warnings: det.warnings,
    };
  }
  const abs = safeJoin(item.file);
  const baseAbs = item.baseFile ? safeJoin(item.baseFile) : null;
  if (!abs) {
    return { passed: false, visual: "gagal", score: null, reason: "path file tidak valid", warnings: det.warnings };
  }
  try {
    const candidateB64 = fs.readFileSync(abs).toString("base64");
    const baseB64 = baseAbs && fs.existsSync(baseAbs) ? fs.readFileSync(baseAbs).toString("base64") : null;
    const v = await reviewImageVision(
      candidateB64,
      baseB64,
      `Tokoh ${item.character}, pose ${item.poseLabel}. Prompt: ${item.prompt}`,
    );
    return {
      passed: v.pass,
      visual: v.pass ? "lolos" : "gagal",
      score: v.score,
      reason: v.reason,
      warnings: det.warnings,
    };
  } catch (e) {
    return {
      passed: false,
      visual: "gagal",
      score: null,
      reason: `Review visual gagal: ${e instanceof Error ? e.message : e}`,
      warnings: det.warnings,
    };
  }
}
