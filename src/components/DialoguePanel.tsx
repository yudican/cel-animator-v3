"use client";
// Panel Naskah ala base "Studio Cel Dialog": daftar dialog scene dengan
// format "Nama: kalimat", satu baris satu kalimat. Klik baris melompat
// ke awal segmen itu; baris yang sedang aktif disorot.
import { Typography } from "antd";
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
    return <Typography.Text type="secondary">Belum ada dialog — buat timesheet dulu.</Typography.Text>;
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 320, overflowY: "auto" }}>
      {dlg.map((d, i) => {
        const active = t >= d.start && t < d.end;
        return (
          <div
            key={i}
            onClick={() => onSeek(Math.floor(d.start * scene.fps))}
            style={{
              padding: "5px 8px",
              borderRadius: 4,
              cursor: "pointer",
              background: active ? "#facc15" : "transparent",
              color: active ? "#111" : "#e4e4e7",
              fontSize: 13,
              lineHeight: 1.5,
            }}
          >
            <strong>{d.speaker === "narator" ? "Narator" : d.speaker.charAt(0).toUpperCase() + d.speaker.slice(1)}:</strong>{" "}
            {d.text}
          </div>
        );
      })}
    </div>
  );
}
