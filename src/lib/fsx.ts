// Helper filesystem server-side: semua path data tinggal di repo
// (process.cwd() saat `next start` di container adalah /app).
import fs from "node:fs";
import path from "node:path";

export const REPO_ROOT = process.cwd();

/** Prefix path yang boleh dibaca/ditulis lewat API (cegah traversal). */
export const ALLOWED_PREFIXES = ["assets/", "demo/", "renders/", "scenes/"] as const;

export function safeJoin(rel: string): string | null {
  const p = path.normalize(path.join(REPO_ROOT, rel));
  if (p !== REPO_ROOT && !p.startsWith(REPO_ROOT + path.sep)) return null;
  return p;
}

export function isAllowedRel(rel: string): boolean {
  if (rel.includes("..")) return false;
  const parts = rel.split("/");
  if (parts.some((p) => p.startsWith(".") && p !== ".")) return false;
  return ALLOWED_PREFIXES.some((pre) => rel === pre.slice(0, -1) || rel.startsWith(pre));
}

export function sceneSlug(name: string): string | null {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || null;
}

export interface SceneEntry {
  name: string;
  path: string; // path relatif repo ke scene.json
  duration: number;
  frames: number;
}

/** Daftar semua scene: demo/ + scenes/<slug>/scene.json. */
export function listScenes(): SceneEntry[] {
  const out: SceneEntry[] = [];
  const read = (rel: string) => {
    const abs = safeJoin(rel);
    if (!abs || !fs.existsSync(abs)) return;
    try {
      const j = JSON.parse(fs.readFileSync(abs, "utf-8"));
      out.push({ name: j.name ?? rel, path: rel, duration: j.duration ?? 0, frames: j.frames ?? 0 });
    } catch {
      // file rusak: lewati, jangan gagalkan daftar
    }
  };
  read("demo/scene.json");
  const dir = safeJoin("scenes");
  if (dir && fs.existsSync(dir)) {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (d.isDirectory()) read(`scenes/${d.name}/scene.json`);
    }
  }
  return out;
}

export function readSceneJson(rel: string): unknown | null {
  const abs = safeJoin(rel);
  if (!abs || !fs.existsSync(abs)) return null;
  try {
    return JSON.parse(fs.readFileSync(abs, "utf-8"));
  } catch {
    return null;
  }
}
