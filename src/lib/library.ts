// Asset Library — manifest aset yang bisa dipakai ulang tanpa generate
// baru (hemat GPT Image). Pola kunci mengikuti bedah Manzai
// (~/workspace/manzai-analysis/BEDAH.md):
//   c_<tokoh>_<pose>[__m_half|__m_open|__blink]  — cel tokoh utuh
//   ib_<kode>_<33|67>                            — in-between
//   h_<tokoh>_<pose>                             — lapisan pakaian saja
//   plate_<lokasi>_<waktu>                       — latar kosong tanpa tokoh
//   prop_<nama>                                   — properti
// Aturan: SEBELUM memanggil OpenAI, cek lookup(key); kalau hit, pakai
// file yang ada dan JANGAN panggil API. Hasil generate baru didaftarkan
// lewat register() supaya generate berikutnya memakainya ulang.
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT, safeJoin } from "@/lib/fsx";

export type LibraryKind = "character" | "plate" | "prop";

export interface LibraryEntry {
  key: string;
  kind: LibraryKind;
  file: string; // path relatif repo, mis. assets/stage/bg-....png
  character?: string;
  pose?: string;
  variant?: string;
  location?: string;
  time?: string;
  name?: string;
  width: number;
  height: number;
  source: "seed" | "generated" | "upload";
  created_at: string;
  /** Layer scene asal cel ini (mis. "shot3-budi") — file + anchor wajah
   *  pose diambil dari layer itu. */
  source_layer?: string;
  /** true bila gambar ini memang digambar sebagai pose tersebut; false
   *  bila hanya cel terdekat yang dipakai sementara (lihat missing). */
  dedicated?: boolean;
  /** true = belum ada gambar khusus pose ini; `file` adalah cel fallback
   *  terdekat yang dipakai sementara. Daftar ini yang harus di-generate
   *  lewat Generator studio (prompt di bawah). */
  missing?: boolean;
  /** Prompt generate gambar khusus pose ini (dipakai bila missing). */
  prompt?: string;
}

export interface LibraryManifest {
  version: 1;
  updated_at: string;
  entries: LibraryEntry[];
}

export const LIBRARY_PATH = "assets/library/library.json";

export function loadLibrary(): LibraryManifest {
  const abs = safeJoin(LIBRARY_PATH);
  if (!abs || !fs.existsSync(abs)) return { version: 1, updated_at: new Date().toISOString(), entries: [] };
  try {
    const j = JSON.parse(fs.readFileSync(abs, "utf-8")) as LibraryManifest;
    if (!Array.isArray(j.entries)) return { version: 1, updated_at: new Date().toISOString(), entries: [] };
    return j;
  } catch {
    return { version: 1, updated_at: new Date().toISOString(), entries: [] };
  }
}

export function saveLibrary(m: LibraryManifest): void {
  const abs = safeJoin(LIBRARY_PATH);
  if (!abs) throw new Error("path library tidak valid");
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const out: LibraryManifest = { ...m, updated_at: new Date().toISOString() };
  fs.writeFileSync(abs, JSON.stringify(out, null, 2) + "\n");
}

/** Cari entri berdasarkan kunci; undefined bila belum ada (=> generate). */
export function lookupLibrary(key: string): LibraryEntry | undefined {
  const m = loadLibrary();
  return m.entries.find((e) => e.key === key);
}

/** Daftarkan / perbarui satu entri (upsert berdasarkan kunci). */
export function registerLibrary(entry: LibraryEntry): LibraryManifest {
  const m = loadLibrary();
  const i = m.entries.findIndex((e) => e.key === entry.key);
  if (i >= 0) m.entries[i] = entry;
  else m.entries.push(entry);
  saveLibrary(m);
  return m;
}

/** Dimensi PNG dari buffer (baca IHDR) — cukup untuk gambar hasil generate. */
export function pngSize(buf: Buffer): { width: number; height: number } {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  return { width: 0, height: 0 };
}

export function libraryRelPath(): string {
  return LIBRARY_PATH;
}

export function libraryFileExists(rel: string): boolean {
  const abs = safeJoin(rel);
  return Boolean(abs && fs.existsSync(abs));
}
