import fs from "node:fs";
import path from "node:path";
import { safeJoin } from "@/lib/fsx";

interface AssetItem {
  file: string;
  url: string;
  size: number;
  mtime: number;
}

function listDir(rel: string): AssetItem[] {
  const abs = safeJoin(rel);
  if (!abs || !fs.existsSync(abs)) return [];
  return fs
    .readdirSync(abs, { withFileTypes: true })
    .filter((d) => d.isFile() && /\.(png|jpe?g|webp|gif)$/i.test(d.name))
    .map((d) => {
      const st = fs.statSync(path.join(abs, d.name));
      return { file: `${rel}${d.name}`, url: `/api/files/${rel}${d.name}`, size: st.size, mtime: st.mtimeMs };
    })
    .sort((a, b) => b.mtime - a.mtime);
}

/** Daftar aset gambar: prepared (siap dipakai) + stage (panggung 16:9
 *  1280x720, siap dipakai sebagai layer full-frame) + raw (mentah). */
export async function GET() {
  return Response.json({
    prepared: [...listDir("assets/prepared/"), ...listDir("assets/stage/")],
    raw: listDir("assets/"),
  });
}
