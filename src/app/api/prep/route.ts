import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { REPO_ROOT, safeJoin } from "@/lib/fsx";

const run = promisify(execFile);

// Timeout pemotongan: rembg mengunduh model u2netp saat pertama kali
// (~5 MB) lalu inference; beri waktu 5 menit.
const TIMEOUT_MS = 5 * 60 * 1000;

/** Potong gambar tokoh jadi PNG transparan (rembg, fallback flood-fill). */
export async function POST(req: NextRequest) {
  let body: { src?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "body harus JSON" }, { status: 400 });
  }
  const src = (body.src ?? "").trim();
  if (!src.startsWith("assets/") || !src.match(/\.(png|jpe?g|webp)$/i)) {
    return Response.json({ error: "src harus file gambar di assets/" }, { status: 400 });
  }
  const srcAbs = safeJoin(src);
  if (!srcAbs || !fs.existsSync(srcAbs)) {
    return Response.json({ error: `file tidak ditemukan: ${src}` }, { status: 404 });
  }
  const base = path.basename(src).replace(/\.[^.]+$/, "");
  const outRel = `assets/prepared/${base}-cutout.png`;
  const outAbs = safeJoin(outRel)!;
  try {
    const { stdout } = await run(
      "python3",
      [path.join(REPO_ROOT, "prep_one.py"), "--src", srcAbs, "--out", outAbs],
      { cwd: REPO_ROOT, timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 },
    );
    const last = stdout.trim().split("\n").pop() ?? "";
    const info = JSON.parse(last) as { error?: string; crop_box?: number[]; size?: number[]; method?: string };
    if (info.error) return Response.json({ error: info.error }, { status: 422 });
    return Response.json({ file: outRel, url: `/api/files/${outRel}`, crop_box: info.crop_box, size: info.size, method: info.method });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: `Prep gagal: ${msg.slice(0, 500)}` }, { status: 500 });
  }
}
