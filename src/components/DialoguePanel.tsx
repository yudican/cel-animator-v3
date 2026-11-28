"use client";
// Panel Naskah ala base "Studio Cel Dialog": daftar dialog scene dengan
// format "Nama: kalimat", satu baris satu kalimat. Klik baris melompat
// ke awal segmen itu; baris yang sedang aktif disorot.
import type { Scene } from "@/lib/scene";

interface Props {
  scene: Scene;
  frame: number;
  onSeek: (f: number) => void;
}

export default function DialoguePanel({ scene, frame, onSeek }: Props) {
  const t = frame / scene.fps;
  const dlg = scene.dialogue ?? [];
  if (dlg.length === 0) {
    return <p className="muted">Belum ada dialog — buat timesheet dulu.</p>;
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 320, overflowY: "auto" }}>
      {dlg.map((d, i) => {
        const active = t >= d.start && t < d.end;
        return (
          <div key={i} className={`dlg-row${active ? " active" : ""}`} onClick={() => onSeek(Math.floor(d.start * scene.fps))}>
            <strong>{d.speaker === "narator" ? "Narator" : d.speaker.charAt(0).toUpperCase() + d.speaker.slice(1)}:</strong> {d.text}
          </div>
        );
      })}
    </div>
  );
}
