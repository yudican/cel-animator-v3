// "Buka di Studio" — terapkan hasil job Agen Studio yang sudah selesai
// ke scene baru, lalu kembalikan nama scene-nya supaya UI bisa navigasi
// ke /?scene=<nama>. POST { job_id, source? }.
// Scene sumber (panggung yang diduplikasi) default barbershop — cast
// yang dikenal library agen (Budi/Anto); bisa diisi "demo" atau slug
// scene lain. Nama scene dari judul job (dedupe -2, -3 seperti
// applyAgentPlan di studio).
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { getAgentJob } from "@/lib/agents/orchestrator";
import { sceneFromAgentJob } from "@/lib/agentScene";
import { validateScene } from "@/lib/scene";
import { readSceneJson, safeJoin, sceneSlug } from "@/lib/fsx";

const DEFAULT_SOURCE = "scenes/barbershop-sore-hari/scene.json";

export async function POST(req: NextRequest) {
  let body: { job_id?: string; source?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "body harus JSON" }, { status: 400 });
  }
  const job = body.job_id ? getAgentJob(body.job_id) : undefined;
  if (!job) return Response.json({ error: "job tidak ditemukan" }, { status: 404 });
  if (job.status !== "done" || job.dialogue.length === 0) {
    return Response.json({ error: "job belum selesai / tidak punya dialogue" }, { status: 400 });
  }

  let sourceRel = DEFAULT_SOURCE;
  if (body.source) {
    if (body.source === "demo") {
      sourceRel = "demo/scene.json";
    } else {
      const slug = sceneSlug(body.source);
      if (!slug) return Response.json({ error: "source tidak valid" }, { status: 400 });
      sourceRel = `scenes/${slug}/scene.json`;
    }
  }
  const srcRaw = readSceneJson(sourceRel);
  if (!srcRaw) return Response.json({ error: `scene sumber tidak ditemukan: ${sourceRel}` }, { status: 404 });
  const vSrc = validateScene(srcRaw);
  if (!vSrc.ok) return Response.json({ error: vSrc.error }, { status: 500 });

  const baseSlug = sceneSlug(job.title || "tanpa-judul") ?? `agen-${Date.now().toString(36)}`;
  let slug = baseSlug;
  let n = 2;
  while (fs.existsSync(path.join(safeJoin(`scenes/${slug}`)!, "scene.json"))) {
    slug = `${baseSlug}-${n++}`;
  }

  const scene = sceneFromAgentJob(job, vSrc.scene, slug);
  const v = validateScene(scene);
  if (!v.ok) return Response.json({ error: v.error }, { status: 500 });
  const dir = safeJoin(`scenes/${slug}`)!;
  fs.mkdirSync(dir, { recursive: true });
  const { _path, ...toSave } = v.scene;
  fs.writeFileSync(path.join(dir, "scene.json"), JSON.stringify(toSave, null, 2));
  return Response.json(
    { name: slug, path: `scenes/${slug}/scene.json`, frames: v.scene.frames, duration: v.scene.duration },
    { status: 201 },
  );
}
