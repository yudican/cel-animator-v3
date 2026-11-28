import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { REPO_ROOT, safeJoin } from "@/lib/fsx";

const run = promisify(execFile);

/**
 * Upload audio + daftar segmen dialog -> timesheet dari amplitudo
 * (lipsync.py, logika yang sama dengan make_timesheet.py).
 * FormData: audio (file mp3/wav), dialogue (JSON string),
 * mouth_speakers (csv, default: semua speaker kecuali "narator"),
 * out_scene (path scene, mis. "scenes/x/scene.json" — audio disimpan
 * di folder scene itu sebagai audio.mp3).
 */
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "body harus form-data" }, { status: 400 });
  const audio = form.get("audio");
  const dialogueRaw = form.get("dialogue");
  const outScene = String(form.get("out_scene") ?? "");
  if (!(audio instanceof File)) return Response.json({ error: "file audio wajib diunggah (mp3/wav)" }, { status: 400 });
  if (!/\.(mp3|wav|m4a|ogg)$/i.test(audio.name)) {
    return Response.json({ error: "audio harus mp3/wav/m4a/ogg" }, { status: 400 });
  }
  let dialogue: { speaker: string; start: number; end: number; text: string }[];
  try {
    dialogue = JSON.parse(String(dialogueRaw ?? "[]")) as typeof dialogue;
    if (!Array.isArray(dialogue) || dialogue.length === 0) throw new Error("kosong");
  } catch {
    return Response.json({ error: "dialogue harus JSON array segmen (speaker/start/end/text)" }, { status: 400 });
  }
  const mouthSpeakers =
    String(form.get("mouth_speakers") ?? "") ||
    [...new Set(dialogue.map((d) => d.speaker))].filter((s) => s.toLowerCase() !== "narator").join(",");

  // Simpan audio: ke folder scene bila diminta, kalau tidak ke demo/
  let audioRel: string;
  if (outScene && /^scenes\/[a-z0-9-]+\/scene\.json$/.test(outScene)) {
    const dir = path.dirname(safeJoin(outScene)!);
    fs.mkdirSync(dir, { recursive: true });
    audioRel = `${path.dirname(outScene)}/audio.mp3`;
  } else {
    audioRel = "demo/audio_upload.mp3";
  }
  const audioAbs = safeJoin(audioRel)!;
  fs.writeFileSync(audioAbs, Buffer.from(await audio.arrayBuffer()));

  const outTmp = `/tmp/lipsync-${Date.now()}.json`;
  try {
    const { stdout } = await run(
      "python3",
      [
        path.join(REPO_ROOT, "lipsync.py"),
        "--audio",
        audioAbs,
        "--dialogue",
        JSON.stringify(dialogue),
        "--mouth-speakers",
        mouthSpeakers,
        "--out",
        outTmp,
      ],
      { cwd: REPO_ROOT, timeout: 5 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 },
    );
    const result = JSON.parse(fs.readFileSync(outTmp, "utf-8")) as Record<string, unknown>;
    fs.unlinkSync(outTmp);
    return Response.json({ ...result, audio: audioRel, log: stdout.trim().split("\n").pop() ?? "" });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: `Lip-sync gagal: ${msg.slice(0, 500)}` }, { status: 500 });
  }
}
