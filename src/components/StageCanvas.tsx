"use client";
// Stage canvas — port logika editor.html lama ke React.
// Canvas 960x540 (SCALE 0.5 dari 1920x1080): gambar layer per z,
// aktor fit by-height + napas + part mulut/mata per frame, subtitle,
// klik pilih, drag geser, handle pojok kanan-bawah resize (Shift =
// proporsional). Preview saja — render final tetap di compose.py.
import { useCallback, useEffect, useRef, useState } from "react";
import { actorLayer, backgroundLayer, categoryOf, isVisible, type Scene, type SceneLayer } from "@/lib/scene";

const SCALE = 0.5;
const CW = 960;
const CH = 540;

interface Props {
  scene: Scene;
  frame: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChangeLayer: (id: string, patch: Partial<SceneLayer>) => void;
}

export default function StageCanvas({ scene, frame, selectedId, onSelect, onChangeLayer }: Props) {
  const cvRef = useRef<HTMLCanvasElement>(null);
  const imagesRef = useRef(new Map<string, HTMLImageElement>());
  const [, setLoadedTick] = useState(0);
  const dragRef = useRef<null | {
    mode: "move" | "resize";
    layer: SceneLayer;
    dx: number;
    dy: number;
    startW: number;
    startH: number;
    startX: number;
    startY: number;
    shift: boolean;
  }>(null);

  const fileUrl = useCallback((p: string) => `/api/files/${p}`, []);

  // Muat semua gambar yang dipakai scene (layer + variant + part).
  useEffect(() => {
    const paths = new Set<string>();
    for (const l of scene.layers) paths.add(l.file);
    const bg = backgroundLayer(scene);
    if (bg?.variant) paths.add(bg.variant);
    if (scene.mouth_parts) for (const p of Object.values(scene.mouth_parts)) if (p) paths.add(p);
    if (scene.eye_parts) for (const p of Object.values(scene.eye_parts)) paths.add(p);
    let alive = true;
    const loaders = [...paths].map(
      (p) =>
        new Promise<void>((res) => {
          if (imagesRef.current.has(p)) return res();
          const im = new Image();
          im.onload = () => {
            imagesRef.current.set(p, im);
            if (alive) setLoadedTick((t) => t + 1);
            res();
          };
          im.onerror = () => res();
          im.src = fileUrl(p);
        }),
    );
    Promise.all(loaders).then(() => {
      if (alive) setLoadedTick((t) => t + 1);
    });
    return () => {
      alive = false;
    };
  }, [scene, fileUrl]);

  const draw = useCallback(() => {
    const cv = cvRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, CW, CH);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, CW, CH);
    const ts = scene.timesheet[frame] ?? {
      mouth: 0,
      eyes_closed: false,
      cam: { zoom: 1, pan_x: 0, pan_y: 0 },
      breath_y: 0,
    };
    const actor = actorLayer(scene);
    const layers = [...scene.layers].filter(isVisible).sort((a, b) => a.z - b.z);
    for (const l of layers) {
      const im = imagesRef.current.get(l.file);
      if (!im) continue;
      const r = { x: l.x * SCALE, y: l.y * SCALE, w: l.w * SCALE, h: l.h * SCALE };
      let dx = r.x;
      let dy = r.y;
      const cat = categoryOf(l);
      if (l.id === actor?.id || cat === "actor") {
        dy += (ts.breath_y || 0) * SCALE;
        const s = l.h / im.height;
        const w = im.width * s;
        dx = l.x * SCALE + (l.w * SCALE - w) / 2;
        ctx.drawImage(im, dx, dy, w, l.h * SCALE);
        // part mulut/mata (bila scene punya anchors + parts)
        if (scene.anchors) {
          const a = scene.anchors;
          const ox = a.crop_box[0];
          const oy = a.crop_box[1];
          const place = (path: string, box: [number, number, number, number]) => {
            const pim = imagesRef.current.get(path);
            if (!pim) return;
            const px = dx + (box[0] - ox) * s * SCALE;
            const py = dy + (box[1] - oy) * s * SCALE;
            ctx.drawImage(pim, px, py, pim.width * s * SCALE, pim.height * s * SCALE);
          };
          const mf = scene.mouth_parts?.[String(ts.mouth)];
          if (mf) place(mf, a.mouth.box);
          if (ts.eyes_closed && scene.eye_parts) {
            place(scene.eye_parts.closed_L, a.eye_L.box);
            place(scene.eye_parts.closed_R, a.eye_R.box);
          }
        }
      } else {
        ctx.drawImage(im, dx, dy, r.w, r.h);
      }
    }
    // Seleksi + handle resize
    if (selectedId) {
      const l = scene.layers.find((x) => x.id === selectedId);
      if (l) {
        const r = { x: l.x * SCALE, y: l.y * SCALE, w: l.w * SCALE, h: l.h * SCALE };
        ctx.strokeStyle = "#7aa7e0";
        ctx.lineWidth = 2;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        ctx.fillStyle = "#7aa7e0";
        ctx.fillRect(r.x + r.w - 6, r.y + r.h - 6, 12, 12);
      }
    }
    // Subtitle frame ini
    const t = frame / scene.fps;
    const sub = scene.subtitles.find((s) => s.start <= t && t < s.end);
    if (sub) {
      ctx.font = "bold 22px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#000";
      ctx.fillStyle = "#fff";
      ctx.strokeText(sub.text, CW / 2, CH - 28);
      ctx.fillText(sub.text, CW / 2, CH - 28);
    }
  }, [scene, frame, selectedId]);

  useEffect(() => {
    draw();
  }, [draw]);

  const canvasPos = (e: React.PointerEvent) => {
    const cv = cvRef.current!;
    const r = cv.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * cv.width) / r.width,
      y: ((e.clientY - r.top) * cv.height) / r.height,
    };
  };

  const hitTest = (p: { x: number; y: number }): SceneLayer | null => {
    const layers = [...scene.layers].filter(isVisible).sort((a, b) => a.z - b.z);
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      const r = { x: l.x * SCALE, y: l.y * SCALE, w: l.w * SCALE, h: l.h * SCALE };
      if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return l;
    }
    return null;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const p = canvasPos(e);
    const l = hitTest(p);
    if (!l) {
      onSelect(null);
      return;
    }
    onSelect(l.id);
    const r = { x: l.x * SCALE, y: l.y * SCALE, w: l.w * SCALE, h: l.h * SCALE };
    const onHandle = p.x > r.x + r.w - 10 && p.y > r.y + r.h - 10;
    dragRef.current = {
      mode: onHandle ? "resize" : "move",
      layer: l,
      dx: p.x - r.x,
      dy: p.y - r.y,
      startW: l.w,
      startH: l.h,
      startX: p.x,
      startY: p.y,
      shift: e.shiftKey,
    };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const p = canvasPos(e);
    const l = drag.layer;
    if (drag.mode === "move") {
      onChangeLayer(l.id, {
        x: Math.round((p.x - drag.dx) / SCALE),
        y: Math.round((p.y - drag.dy) / SCALE),
      });
    } else {
      const dw = (p.x - drag.startX) / SCALE;
      const dh = (p.y - drag.startY) / SCALE;
      if (drag.shift) {
        const s = Math.max(0.1, (drag.startW + dw) / drag.startW);
        onChangeLayer(l.id, {
          w: Math.round(drag.startW * s),
          h: Math.round(drag.startH * s),
        });
      } else {
        onChangeLayer(l.id, {
          w: Math.max(20, Math.round(drag.startW + dw)),
          h: Math.max(20, Math.round(drag.startH + dh)),
        });
      }
    }
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  return (
    <canvas
      ref={cvRef}
      width={CW}
      height={CH}
      style={{ width: "100%", background: "#000", border: "1px solid #555", cursor: "grab", touchAction: "none" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    />
  );
}
