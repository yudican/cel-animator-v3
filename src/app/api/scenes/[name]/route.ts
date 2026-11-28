import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { validateScene } from "@/lib/scene";
import { readSceneJson, safeJoin } from "@/lib/fsx";

function sceneFile(name: string): { rel: string; abs: string } | null {
  const decoded = decodeURIComponent(name);
  if (decoded === "demo") return { rel: "demo/scene.json", abs: safeJoin("demo/scene.json")! };
  const rel = `scenes/${decoded}/scene.json`;
  const abs = safeJoin(rel);
  if (!abs) return null;
  return { rel, abs };
}

export async function GET(_req: NextRequest, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const f = sceneFile(name);
  if (!f) return Response.json({ error: "scene tidak valid" }, { status: 400 });
  const data = readSceneJson(f.rel);
  if (!data) return Response.json({ error: "scene tidak ditemukan" }, { status: 404 });
  return Response.json({ ...(data as Record<string, unknown>), _path: f.rel });
}

export async function PUT(req: NextRequest, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  const f = sceneFile(name);
  if (!f) return Response.json({ error: "scene tidak valid" }, { status: 400 });
  if (!fs.existsSync(f.abs)) return Response.json({ error: "scene tidak ditemukan" }, { status: 404 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "body harus JSON" }, { status: 400 });
  }
  const v = validateScene(body);
  if (!v.ok) return Response.json({ error: v.error }, { status: 400 });
  const { _path, ...scene } = v.scene;
  fs.writeFileSync(f.abs, JSON.stringify(scene, null, 2));
  return Response.json({ ok: true, path: f.rel, frames: v.scene.frames, duration: v.scene.duration });
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  if (decodeURIComponent(name) === "demo") {
    return Response.json({ error: "scene demo tidak boleh dihapus" }, { status: 403 });
  }
  const f = sceneFile(name);
  if (!f) return Response.json({ error: "scene tidak valid" }, { status: 400 });
  const dir = path.dirname(f.abs);
  if (!fs.existsSync(dir)) return Response.json({ error: "scene tidak ditemukan" }, { status: 404 });
  fs.rmSync(dir, { recursive: true, force: true });
  return Response.json({ ok: true });
}
