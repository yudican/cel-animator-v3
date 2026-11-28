"use client";
// Panel Background ala artefak: thumbnail latar, yang aktif berbingkai
// kuning. Ganti latar juga menerapkan grading shooting ke tokoh
// (filter warna) supaya tokoh menyatu dengan latar.
import type { Scene, SceneLayer } from "@/lib/scene";
import type { AssetItem } from "@/components/LayerPanel";

export interface BgGrade {
  brightness: number;
  color: number;
}

/** Grading per latar (dipakai juga sebagai default saat latar diganti). */
export const BG_GRADES: Record<string, BgGrade> = {
  siang: { brightness: 1.0, color: 1.0 },
  sore: { brightness: 1.02, color: 1.08 },
  hujan: { brightness: 0.92, color: 0.95 },
  malam: { brightness: 0.85, color: 0.88 },
};

export function gradeForBg(file: string): BgGrade {
  const base = file.split("/").pop() ?? "";
  for (const [key, g] of Object.entries(BG_GRADES)) {
    if (base.includes(key)) return g;
  }
  return { brightness: 1.0, color: 1.0 };
}

export function bgLabel(file: string): string {
  const base = file.split("/").pop()?.replace(/\.[^.]+$/, "") ?? file;
  return base.replace(/^bg[-_]/, "").replace(/[-_]/g, " ");
}

interface Props {
  scene: Scene;
  backgrounds: AssetItem[];
  onChangeBackground: (file: string, grade: BgGrade) => void;
}

export default function BackgroundPanel({ scene, backgrounds, onChangeBackground }: Props) {
  const bgLayer: SceneLayer | undefined = scene.layers.find((l) => l.category === "background" || l.id === "bg");
  const activeFile = bgLayer?.file ?? "";
  if (backgrounds.length === 0) {
    return <p className="muted">Belum ada latar — generate lewat panel Generate.</p>;
  }
  return (
    <div>
      <div className="thumbs">
        {backgrounds.map((b) => {
          const active = b.file === activeFile;
          return (
            <button
              key={b.file}
              type="button"
              aria-pressed={active}
              onClick={() => onChangeBackground(b.file, gradeForBg(b.file))}
              title={bgLabel(b.file)}
              style={{ backgroundImage: `url(/api/files/${b.file})` }}
            >
              <span>{bgLabel(b.file)}</span>
            </button>
          );
        })}
      </div>
      <p className="note">
        Latar aktif: <b style={{ color: "#e4e4e7" }}>{activeFile ? bgLabel(activeFile) : "—"}</b>
        {scene.grade ? ` · grading tokoh: brightness ${scene.grade.brightness}, color ${scene.grade.color}` : ""}
      </p>
      <p className="note">Warna tokoh disesuaikan ke latar lewat filter shooting. Variasi waktu/cahaya (siang/sore/malam) dilakukan lewat filter, bukan generate ulang — lihat Library.</p>
    </div>
  );
}
