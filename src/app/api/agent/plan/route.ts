// Agent Editor: naskah -> rencana shot (gpt-4.1). Key hanya dari env.
import { NextRequest } from "next/server";
import { generateShotPlan, imageModelName, openaiKeyConfigured, OpenAIError } from "@/lib/openai";

export async function GET() {
  return Response.json({ key_configured: openaiKeyConfigured(), image_model: imageModelName() });
}

export async function POST(req: NextRequest) {
  let body: { script?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "body harus JSON" }, { status: 400 });
  }
  const script = (body.script ?? "").trim();
  if (script.length < 10) {
    return Response.json({ error: "naskah terlalu pendek (minimal 10 karakter)" }, { status: 400 });
  }
  if (!openaiKeyConfigured()) {
    return Response.json(
      { error: "OPENAI_API_KEY belum diatur di server. Atur di panel Semapod → deployment cel-animator-v3 → ENV, lalu restart deployment." },
      { status: 503 },
    );
  }
  try {
    const plan = await generateShotPlan(script);
    return Response.json(plan);
  } catch (e) {
    if (e instanceof OpenAIError) {
      return Response.json({ error: e.message }, { status: e.status === 503 ? 503 : 502 });
    }
    return Response.json({ error: "Buat rencana gagal (error tidak dikenal)" }, { status: 500 });
  }
}
