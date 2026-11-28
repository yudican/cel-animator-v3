"use client";
// Panel per-tokoh ala artefak: Ukuran (%), Warna pakaian (hue 0-360°),
// Posisi horizontal. Semua live di preview. Ukuran/posisi relatif
// terhadap keadaan layer saat panel dibuka (100% / 0 = keadaan itu).
import { useEffect, useRef, useState } from "react";
import { Slider, Typography } from "antd";
import type { SceneLayer } from "@/lib/scene";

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
      <Typography.Text strong style={{ display: "block", marginBottom: 4 }}>
        {layer.id}
      </Typography.Text>
      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Ukuran — {sizePct}%
        </Typography.Text>
        <Slider min={50} max={150} value={sizePct} onChange={setSize} />
      </div>
      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Warna pakaian — {hue}°
        </Typography.Text>
        <Slider
          min={0}
          max={360}
          value={hue}
          onChange={(v) => onChangeLayer(layer.id, { hue: v })}
          styles={{ track: { background: "linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)" } }}
        />
      </div>
      <div>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Posisi — {posOff > 0 ? `+${posOff}` : posOff} px
        </Typography.Text>
        <Slider min={-600} max={600} value={posOff} onChange={(v) => onChangeLayer(layer.id, { x: base.x + v })} />
      </div>
    </div>
  );
}
