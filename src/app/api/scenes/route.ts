import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { blankScene, validateScene } from "@/lib/scene";
import { listScenes, readSceneJson, safeJoin, sceneSlug } from "@/lib/fsx";

export async function GET() {
  return Response.json({ scenes: listScenes() });
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "body harus JSON" }, { status: 400 });
  }
  const { name, duplicate_from } = (body ?? {}) as { name?: string; duplicate_from?: string };
  const slug = name ? sceneSlug(name) : null;
  if (!slug) return Response.json({ error: "nama scene tidak valid (huruf, angka, tanda -)" }, { status: 400 });
  const dir = safeJoin(`scenes/${slug}`);
  if (!dir) return Response.json({ error: "path tidak valid" }, { status: 400 });
  if (fs.existsSync(path.join(dir, "scene.json"))) {
    return Response.json({ error: `scene "${slug}" sudah ada` }, { status: 409 });
  }
  let scene = blankScene(slug);
  if (duplicate_from) {
    const src = readSceneJson(duplicate_from);
    if (!src) return Response.json({ error: `scene sumber tidak ditemukan: ${duplicate_from}` }, { status: 404 });
    const v = validateScene(src);
    if (!v.ok) return Response.json({ error: v.error }, { status: 400 });
    scene = { ...v.scene, name: slug };
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "scene.json"), JSON.stringify(scene, null, 2));
  return Response.json({ name: slug, path: `scenes/${slug}/scene.json`, duration: scene.duration, frames: scene.frames }, { status: 201 });
}
