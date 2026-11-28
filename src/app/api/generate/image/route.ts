import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { generateImage, imageModelName, openaiKeyConfigured, OpenAIError, type GenerateKind } from "@/lib/openai";
import { REPO_ROOT } from "@/lib/fsx";
import { lookupLibrary, pngSize, registerLibrary, libraryFileExists, type LibraryKind } from "@/lib/library";

const KINDS: GenerateKind[] = ["background", "actor", "asset"];

export async function GET() {
  return Response.json({ key_configured: openaiKeyConfigured(), image_model: imageModelName() });
}

export async function POST(req: NextRequest) {
  let body: { kind?: string; prompt?: string; libraryKey?: string; library?: { kind?: string; character?: string; pose?: string; variant?: string; location?: string; time?: string; name?: string } };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "body harus JSON" }, { status: 400 });
  }
  const kind = body.kind as GenerateKind;
  const prompt = (body.prompt ?? "").trim();
  if (!KINDS.includes(kind)) {
    return Response.json({ error: "kind harus background, actor, atau asset" }, { status: 400 });
  }
  if (prompt.length < 3) {
    return Response.json({ error: "prompt terlalu pendek" }, { status: 400 });
  }
  // HEMAT GPT IMAGE: cek Asset Library dulu — kalau kunci sudah ada dan
  // filenya masih di repo, pakai file itu dan JANGAN panggil OpenAI.
  const libraryKey = (body.libraryKey ?? "").trim();
  if (libraryKey) {
    const hit = lookupLibrary(libraryKey);
    if (hit && libraryFileExists(hit.file)) {
      return Response.json({ file: hit.file, url: `/api/files/${hit.file}`, reused: true, libraryKey });
    }
  }
  if (!openaiKeyConfigured()) {
    return Response.json(
      { error: "OPENAI_API_KEY belum diatur di server. Atur di panel Semapod → deployment cel-animator-v3 → ENV, lalu restart deployment." },
      { status: 503 },
    );
  }
  try {
    const png = await generateImage(kind, prompt);
    const stamp = Date.now().toString(36);
    const fname = `gen-${kind}-${stamp}.png`;
    const rel = `assets/${fname}`;
    fs.writeFileSync(path.join(REPO_ROOT, rel), png);
    // Daftarkan hasil generate ke library supaya generate berikutnya
    // dengan kunci yang sama memakai file ini (tanpa panggil API lagi).
    if (libraryKey) {
      const meta = body.library ?? {};
      const libKind = (meta.kind === "plate" || meta.kind === "character" || meta.kind === "prop" ? meta.kind : kind === "background" ? "plate" : kind === "actor" ? "character" : "prop") as LibraryKind;
      const size = pngSize(png);
      try {
        registerLibrary({
          key: libraryKey,
          kind: libKind,
          file: rel,
          character: meta.character,
          pose: meta.pose,
          variant: meta.variant,
          location: meta.location,
          time: meta.time,
          name: meta.name,
          width: size.width,
          height: size.height,
          source: "generated",
          created_at: new Date().toISOString(),
        });
      } catch {
        // Gagal daftar ke library bukan alasan gagalkan generate.
      }
    }
    return Response.json({ file: rel, url: `/api/files/${rel}`, size: png.length, reused: false, libraryKey: libraryKey || undefined });
  } catch (e) {
    if (e instanceof OpenAIError) {
      return Response.json({ error: e.message }, { status: e.status === 503 ? 503 : 502 });
    }
    return Response.json({ error: "Generate gagal (error tidak dikenal)" }, { status: 500 });
  }
}
