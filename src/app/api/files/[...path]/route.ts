// Menyajikan file repo (assets/, demo/, renders/, scenes/) dengan
// proteksi traversal — pengganti file statis server.py lama.
import fs from "node:fs";
import { NextRequest } from "next/server";
import { isAllowedRel, safeJoin } from "@/lib/fsx";

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  mp4: "video/mp4",
  json: "application/json",
  html: "text/html",
};

export async function GET(_req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const rel = decodeURIComponent(path.join("/"));
  if (!isAllowedRel(rel)) {
    return Response.json({ error: "path tidak diizinkan" }, { status: 403 });
  }
  const abs = safeJoin(rel);
  if (!abs || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    return Response.json({ error: "tidak ditemukan" }, { status: 404 });
  }
  const ext = abs.split(".").pop()?.toLowerCase() ?? "";
  const buf = fs.readFileSync(abs);
  return new Response(buf as unknown as BodyInit, {
    headers: {
      "Content-Type": MIME[ext] ?? "application/octet-stream",
      "Content-Length": String(buf.length),
      "Cache-Control": "public, max-age=3600",
      ...(ext === "mp4" ? { "Content-Disposition": `inline; filename="${abs.split("/").pop()}"` } : {}),
    },
  });
}
