"use client";
// Navigasi "Lembar" ala base "Studio Cel Dialog": "Lembar X (klik atau
// geser untuk loncat)". Lembar diturunkan dari layer background
// (show_from/show_to); tiap lembar = satu shot. Klik lembar melompat ke
// awal shot; geser (drag) di atas bar melompat terus-menerus.
import { useRef } from "react";
import { Typography } from "antd";
import { categoryOf, type Scene } from "@/lib/scene";

interface Props {
  scene: Scene;
  frame: number;
  onSeek: (f: number) => void;
}

interface Sheet {
  n: number;
  from: number; // frame awal
  to: number; // frame akhir (eksklusif)
}

export function deriveSheets(scene: Scene): Sheet[] {
  const bgs = scene.layers
    .filter((l) => categoryOf(l) === "background")
    .map((l) => ({
      from: Math.max(0, Math.floor((l.show_from ?? 0) * scene.fps)),
      to: Math.min(scene.frames, Math.ceil((l.show_to ?? scene.duration) * scene.fps)),
    }))
    .filter((s) => s.to > s.from)
    .sort((a, b) => a.from - b.from);
  if (bgs.length === 0) return [{ n: 1, from: 0, to: Math.max(scene.frames, 1) }];
  return bgs.map((s, i) => ({ n: i + 1, ...s }));
}

export default function SheetBar({ scene, frame, onSeek }: Props) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const sheets = deriveSheets(scene);
  const total = Math.max(scene.frames, 1);
  const current = sheets.findIndex((s) => frame >= s.from && frame < s.to);

  const seekFromEvent = (e: React.PointerEvent) => {
    const bar = barRef.current;
    if (!bar) return;
    const r = bar.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    onSeek(Math.min(scene.frames - 1, Math.floor(ratio * total)));
  };

  return (
    <div style={{ marginTop: 12 }}>
      <Typography.Text strong style={{ fontSize: 13, display: "block", marginBottom: 6 }}>
        Lembar {current >= 0 ? current + 1 : "—"} dari {sheets.length}
      </Typography.Text>
      <div
        ref={barRef}
        onPointerDown={(e) => {
          draggingRef.current = true;
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          seekFromEvent(e);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) seekFromEvent(e);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        style={{
          display: "flex",
          gap: 4,
          cursor: "pointer",
          touchAction: "none",
          userSelect: "none",
        }}
      >
        {sheets.map((s, i) => (
          <div
            key={s.n}
            onClick={() => onSeek(s.from)}
            title={`Lembar ${s.n} — ${s.from / scene.fps}s`}
            style={{
              flexGrow: Math.max(1, s.to - s.from),
              flexBasis: 0,
              height: 26,
              borderRadius: 4,
              background: i === current ? "#facc15" : "#3f3f46",
              color: i === current ? "#111" : "#d4d4d8",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 12,
              fontWeight: i === current ? 700 : 400,
            }}
          >
            Lembar {s.n}
          </div>
        ))}
      </div>
    </div>
  );
}
