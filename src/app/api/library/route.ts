import { NextRequest } from "next/server";
import { loadLibrary, lookupLibrary, registerLibrary, libraryFileExists, type LibraryEntry } from "@/lib/library";

/** GET — seluruh manifest library. */
export async function GET() {
  return Response.json(loadLibrary());
}

/**
 * POST — { action: "lookup", key } -> { hit, entry? }
 *        { action: "register", entry } -> { ok, entries }
 * Register menolak file yang tidak ada di repo (cegah entri hantu).
 */
export async function POST(req: NextRequest) {
  let body: { action?: string; key?: string; entry?: LibraryEntry };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "body harus JSON" }, { status: 400 });
  }
  if (body.action === "lookup") {
    const key = (body.key ?? "").trim();
    if (!key) return Response.json({ error: "key wajib diisi" }, { status: 400 });
    const entry = lookupLibrary(key);
    if (!entry) return Response.json({ hit: false, key });
    if (!libraryFileExists(entry.file)) return Response.json({ hit: false, key, stale: true });
    return Response.json({ hit: true, key, entry });
  }
  if (body.action === "register") {
    const e = body.entry;
    if (!e || !e.key || !e.file || !e.kind) {
      return Response.json({ error: "entry wajib berisi key, file, dan kind" }, { status: 400 });
    }
    if (!libraryFileExists(e.file)) {
      return Response.json({ error: `file tidak ada di repo: ${e.file}` }, { status: 400 });
    }
    const m = registerLibrary({ ...e, created_at: e.created_at ?? new Date().toISOString() });
    return Response.json({ ok: true, entries: m.entries.length });
  }
  return Response.json({ error: "action harus lookup atau register" }, { status: 400 });
}
