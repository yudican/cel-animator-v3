import { NextRequest } from "next/server";
import { generateTimesheet, openaiKeyConfigured, OpenAIError, type CameraShot } from "@/lib/openai";

export async function POST(req: NextRequest) {
  let body: { script?: string; fps?: number; shots?: CameraShot[] };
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
  // Rencana kamera (dari Agent Editor) bersifat opsional; bila ada,
  // nilai cam per frame ditimpa dari shot itu (validasi ringan saja).
  const shots = Array.isArray(body.shots)
    ? (body.shots.filter(
        (s) =>
          s &&
          typeof s.start === "number" &&
          typeof s.end === "number" &&
          s.end > s.start &&
          ["wide", "medium", "close-up"].includes(s.angle) &&
          ["static", "zoom-in", "zoom-out", "pan-left", "pan-right"].includes(s.movement),
      ) as CameraShot[])
    : undefined;
  try {
    const result = await generateTimesheet(script, body.fps ?? 24, shots);
    return Response.json(result);
  } catch (e) {
    if (e instanceof OpenAIError) {
      return Response.json({ error: e.message }, { status: e.status === 503 ? 503 : 502 });
    }
    return Response.json({ error: "Generate timesheet gagal (error tidak dikenal)" }, { status: 500 });
  }
}
