import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { REPO_ROOT, safeJoin } from "@/lib/fsx";

const run = promisify(execFile);
const TIMEOUT_MS = 2 * 60 * 1000;

type Role = "background" | "actor" | "asset";

/**
 * Normalisasi satu gambar ke panggung 16:9 1280x720 (aturan base
 * "Studio Cel Dialog"). Menerima file yang sudah ada di assets/ —
 * biasanya hasil /api/prep (cutout) atau /api/upload — lalu menjalankan
 * stage_one.py dan mengembalikan path file panggung + placement
 * (posisi gambar sumber di kanvas, dipakai untuk mentransformasi
 * kotak anchor wajah ke koordinat kanvas).
 */
export async function POST(req: NextRequest) {
  let body: { src?: string; role?: Role; slot?: string; height?: number; rect?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "body harus JSON" }, { status: 400 });
  }
  const src = (body.src ?? "").trim();
  const role = body.role as Role;
  if (!src.startsWith("assets/") || !src.match(/\.(png|jpe?g|webp)$/i)) {
    return Response.json({ error: "src harus file gambar di assets/" }, { status: 400 });
  }
  if (role !== "background" && role !== "actor" && role !== "asset") {
    return Response.json({ error: "role harus background | actor | asset" }, { status: 400 });
  }
  const srcAbs = safeJoin(src);
  if (!srcAbs || !fs.existsSync(srcAbs)) {
    return Response.json({ error: `file tidak ditemukan: ${src}` }, { status: 404 });
  }
  const base = path.basename(src).replace(/\.[^.]+$/, "");
  const outRel = `assets/stage/${role === "background" ? "bg" : role}-${base}.png`;
  const outAbs = safeJoin(outRel)!;
  const args = [
    path.join(REPO_ROOT, "stage_one.py"),
    "--src", srcAbs, "--role", role, "--out", outAbs,
  ];
  if (role === "actor") {
    const slot = body.slot === "left" || body.slot === "right" ? body.slot : "center";
    args.push("--slot", slot);
    const h = Number(body.height);
    if (Number.isFinite(h) && h > 0) args.push("--height", String(Math.round(h)));
  }
  if (role === "asset" && typeof body.rect === "string" && /^\d+,\d+,\d+,\d+$/.test(body.rect)) {
    args.push("--rect", body.rect);
  }
  try {
    const { stdout } = await run("python3", args, { cwd: REPO_ROOT, timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
    const last = stdout.trim().split("\n").pop() ?? "";
    const info = JSON.parse(last) as { error?: string; placement?: { x: number; y: number; scale: number; w: number; h: number } };
    if (info.error) return Response.json({ error: info.error }, { status: 422 });
    return Response.json({ file: outRel, url: `/api/files/${outRel}`, placement: info.placement });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: `Stage gagal: ${msg.slice(0, 500)}` }, { status: 500 });
  }
}
