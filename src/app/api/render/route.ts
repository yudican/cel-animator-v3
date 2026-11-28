import { NextRequest } from "next/server";
import { getJob, isRenderBusy, listJobs, publicJob, startRender } from "@/lib/jobs";
import { readSceneJson, safeJoin } from "@/lib/fsx";
import { randomUUID } from "node:crypto";

export async function GET() {
  return Response.json({ jobs: listJobs().map(publicJob) });
}

export async function POST(req: NextRequest) {
  let body: { scene?: string; variant?: string | null };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "body harus JSON" }, { status: 400 });
  }
  const sceneRel = (body.scene ?? "demo/scene.json").trim();
  if (!/^(demo\/scene\.json|scenes\/[a-z0-9-]+\/scene\.json)$/.test(sceneRel)) {
    return Response.json({ error: `scene tidak diizinkan: ${sceneRel}` }, { status: 400 });
  }
  const variant = body.variant ?? null;
  if (variant !== null && variant !== "malam") {
    return Response.json({ error: `variant tidak diizinkan: ${variant}` }, { status: 400 });
  }
  const scene = readSceneJson(sceneRel) as { audio?: string } | null;
  if (!scene) return Response.json({ error: "scene tidak ditemukan" }, { status: 404 });
  if (isRenderBusy()) {
    return Response.json({ error: "render lain sedang jalan, coba lagi nanti" }, { status: 409 });
  }
  const jobId = randomUUID().slice(0, 12);
  const suffix = variant ? `-${variant}` : "";
  const outRel = `renders/${jobId}${suffix}.mp4`;
  const audioAbs = scene.audio ? safeJoin(scene.audio) : null;
  const job = startRender({
    job_id: jobId,
    sceneRel,
    sceneAbs: safeJoin(sceneRel)!,
    audioAbs: audioAbs ?? null,
    variant,
    outRel,
  });
  return Response.json({ job_id: job.job_id, status: job.status, output: `/${outRel}` }, { status: 202 });
}
