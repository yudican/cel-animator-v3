import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { REPO_ROOT, safeJoin } from "@/lib/fsx";

const run = promisify(execFile);
const TIMEOUT_MS = 5 * 60 * 1000;
const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED_MIME = ["image/png", "image/jpeg", "image/webp"];

type Category = "background" | "actor" | "asset";

/** Cek apakah gambar punya alpha transparan yang berarti (PNG tokoh). */
async function hasAlpha(abs: string): Promise<boolean> {
  const { stdout } = await run(
    "python3",
    ["-c",
     "import sys; from PIL import Image; im = Image.open(sys.argv[1]); " +
     "a = im.split()[-1] if im.mode in ('RGBA','LA') or (im.mode=='P' and 'transparency' in im.info) else None; " +
     "print('yes' if (a is not None and a.getextrema()[0] < 250 and sum(1 for p in a.getdata() if p < 128) > 1000) else 'no')",
     abs],
    { cwd: REPO_ROOT, timeout: 60 * 1000, maxBuffer: 1024 * 1024 },
  );
  return stdout.trim() === "yes";
}

/**
 * Unggah aset sendiri (aturan base "Studio Cel Dialog"): background,
 * aktor PNG transparan, atau aset. File mentah disimpan di
 * assets/uploads/, lalu dinormalisasi ke panggung 16:9 1280x720
 * (assets/stage/) seperti aset hasil generate.
 *
 * Aktor/aset yang gambarnya tidak transparan dipotong dulu via
 * /api/prep (rembg); kalau pemotongan gagal, request GAGAL — gambar
 * mentah tidak pernah dipakai sebagai aktor (itu bug shot 2).
 * Penyimpanan di server (bukan browser-local seperti di dokumen) —
 * browser-local adalah iterasi berikutnya.
 */
export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "body harus multipart/form-data" }, { status: 400 });
  }
  const file = form.get("file");
  const category = (form.get("category") ?? "").toString() as Category;
  if (!(file instanceof File)) {
    return Response.json({ error: "field 'file' wajib berisi gambar" }, { status: 400 });
  }
  if (category !== "background" && category !== "actor" && category !== "asset") {
    return Response.json({ error: "category harus background | actor | asset" }, { status: 400 });
  }
  if (!ALLOWED_MIME.includes(file.type)) {
    return Response.json({ error: "file harus PNG, JPEG, atau WebP" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ error: "file maksimal 20 MB" }, { status: 400 });
  }
  const uploadsDir = safeJoin("assets/uploads")!;
  fs.mkdirSync(uploadsDir, { recursive: true });
  const safeName = path.basename(file.name).replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+/, "") || "upload";
  const rawRel = `assets/uploads/${Date.now()}-${safeName}`;
  const rawAbs = safeJoin(rawRel)!;
  fs.writeFileSync(rawAbs, Buffer.from(await file.arrayBuffer()));

  try {
    let stageSrc = rawAbs;
    let stageSrcRel = rawRel;
    if (category !== "background") {
      // Aktor/aset WAJIB transparan. Kalau tidak, potong dulu (rembg).
      const transparent = await hasAlpha(rawAbs).catch(() => false);
      if (!transparent) {
        const base = path.basename(rawRel).replace(/\.[^.]+$/, "");
        const cutRel = `assets/prepared/${base}-cutout.png`;
        const cutAbs = safeJoin(cutRel)!;
        const { stdout } = await run(
          "python3",
          [path.join(REPO_ROOT, "prep_one.py"), "--src", rawAbs, "--out", cutAbs],
          { cwd: REPO_ROOT, timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 },
        );
        const info = JSON.parse((stdout.trim().split("\n").pop() ?? "") || "{}") as { error?: string };
        if (info.error) {
          return Response.json({ error: `Pemotongan gagal (${info.error}) — gambar tidak bisa dipakai sebagai ${category}. Coba PNG transparan.` }, { status: 422 });
        }
        stageSrc = cutAbs;
        stageSrcRel = cutRel;
      }
    }
    // Normalisasi ke panggung 1280x720.
    const base = path.basename(stageSrcRel).replace(/\.[^.]+$/, "");
    const outRel = `assets/stage/${category === "background" ? "bg" : category}-${base}.png`;
    const outAbs = safeJoin(outRel)!;
    const args = [path.join(REPO_ROOT, "stage_one.py"), "--src", stageSrc, "--role", category, "--out", outAbs];
    if (category === "actor") {
      const slot = form.get("slot");
      args.push("--slot", slot === "left" || slot === "right" ? slot : "center");
    }
    if (category === "asset") {
      const rect = form.get("rect");
      if (typeof rect === "string" && /^\d+,\d+,\d+,\d+$/.test(rect)) args.push("--rect", rect);
    }
    const { stdout } = await run("python3", args, { cwd: REPO_ROOT, timeout: 2 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 });
    const info = JSON.parse((stdout.trim().split("\n").pop() ?? "") || "{}") as { error?: string; placement?: unknown };
    if (info.error) return Response.json({ error: info.error }, { status: 422 });
    return Response.json({ file: outRel, url: `/api/files/${outRel}`, raw: rawRel, placement: info.placement });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: `Upload gagal: ${msg.slice(0, 500)}` }, { status: 500 });
  }
}
