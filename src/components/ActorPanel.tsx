"use client";
// Panel per-tokoh ala artefak: Ukuran (%), Warna pakaian (hue 0-360°),
// Posisi horizontal. Semua live di preview. Ukuran/posisi relatif
// terhadap keadaan layer saat panel dibuka (100% / 0 = keadaan itu).
import { useEffect, useRef, useState } from "react";
import type { SceneLayer } from "@/lib/scene";
import { RangeRow } from "@/components/ui";

interface Props {
  layer: SceneLayer;
  onChangeLayer: (id: string, patch: Partial<SceneLayer>) => void;
}

export default function ActorPanel({ layer, onChangeLayer }: Props) {
  const baseRef = useRef<{ w: number; h: number; x: number } | null>(null);
  const [, setTick] = useState(0);
  // Tangkap ukuran/posisi dasar saat ganti layer.
  useEffect(() => {
    baseRef.current = { w: layer.w, h: layer.h, x: layer.x };
    setTick((t) => t + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layer.id]);

  const base = baseRef.current ?? { w: layer.w, h: layer.h, x: layer.x };
  const sizePct = Math.round((layer.w / Math.max(1, base.w)) * 100);
  const posOff = Math.round(layer.x - base.x);
  const hue = layer.hue ?? 0;

  const setSize = (pct: number) => {
    const s = pct / 100;
    const w = Math.max(20, Math.round(base.w * s));
    const h = Math.max(20, Math.round(base.h * s));
    const x = Math.round(base.x + (base.w - w) / 2);
    onChangeLayer(layer.id, { w, h, x });
  };

  return (
    <div>
      <p style={{ margin: "0 0 4px" }}>
        <strong>{layer.id}</strong>
      </p>
      <RangeRow label="Ukuran" value={`${sizePct}%`} min={50} max={150} onChange={setSize} />
      <RangeRow label="Warna pakaian" value={`${hue}°`} min={0} max={360} hue onChange={(v) => onChangeLayer(layer.id, { hue: v })} />
      <RangeRow label="Posisi" value={posOff > 0 ? `+${posOff}` : `${posOff}`} min={-600} max={600} onChange={(v) => onChangeLayer(layer.id, { x: base.x + v })} />
    </div>
  );
}
