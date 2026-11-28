import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { generateImage, imageModelName, openaiKeyConfigured, OpenAIError, type GenerateKind } from "@/lib/openai";
import { REPO_ROOT } from "@/lib/fsx";

const KINDS: GenerateKind[] = ["background", "actor", "asset"];

export async function GET() {
  return Response.json({ key_configured: openaiKeyConfigured(), image_model: imageModelName() });
}

export async function POST(req: NextRequest) {
  let body: { kind?: string; prompt?: string };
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
    return Response.json({ file: rel, url: `/api/files/${rel}`, size: png.length });
  } catch (e) {
    if (e instanceof OpenAIError) {
      return Response.json({ error: e.message }, { status: e.status === 503 ? 503 : 502 });
    }
    return Response.json({ error: "Generate gagal (error tidak dikenal)" }, { status: 500 });
  }
}
