"use client";
// Stage canvas — port logika editor.html lama ke React, dengan tampilan
// ala artefak "漫才セル編集室": label layer mengambang (saat terurai /
// hover / terpilih), subtitle besar outline hitam, dan mode "Urai layer"
// (explode): layer terpisah depan/belakang dengan outline kuning, bisa
// diputar dengan drag.
// Canvas 960x540 (SCALE 0.5 dari 1920x1080): gambar layer per z,
// aktor fit by-height + napas + part mulut/mata per frame, subtitle,
// klik pilih, drag geser, handle pojok kanan-bawah resize (Shift =
// proporsional). Preview saja — render final tetap di compose.py.
import { useCallback, useEffect, useRef, useState } from "react";
import { actorLayer, actorMotion, actorMouth, backgroundLayer, categoryOf, ibFor, layerVisibleAt, legacyFace, poseCelFor, speakerAt, visibleTime, type Scene, type SceneLayer } from "@/lib/scene";
import { heldFrame } from "@/lib/poses";

const SCALE = 0.5;
const CW = 960;
const CH = 540;
const YELLOW = "#facc15";

interface Props {
  scene: Scene;
  frame: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChangeLayer: (id: string, patch: Partial<SceneLayer>) => void;
  /** 0..1 — seberapa "meledak" tampilan layer (slider Urai layer). */
  explode?: number;
  /** Sudut putar tampilan terurai (derajat). */
  rotate?: number;
  onRotate?: (deg: number) => void;
  /** Tampilkan subtitle di preview (checkbox Subtitle). */
  showSubtitle?: boolean;
}

export default function StageCanvas({ scene, frame, selectedId, onSelect, onChangeLayer, explode = 0, rotate = 0, onRotate, showSubtitle = true }: Props) {
  const cvRef = useRef<HTMLCanvasElement>(null);
  const imagesRef = useRef(new Map<string, HTMLImageElement>());
  // Tick ini HARUS dipakai (lihat draw): gambar dimuat async; setiap
  // gambar yang selesai memicu draw ulang — tanpanya canvas tetap hitam
  // sampai frame berubah (bug viewer hitam saat load/ganti scene).
  const [loadedTick, setLoadedTick] = useState(0);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const dragRef = useRef<null | {
    mode: "move" | "resize" | "rotate";
    layer: SceneLayer;
    dx: number;
    dy: number;
    startW: number;
    startH: number;
    startX: number;
    startY: number;
    shift: boolean;
    startRotate: number;
  }>(null);

  const fileUrl = useCallback((p: string) => `/api/files/${p}`, []);

  // Muat semua gambar yang dipakai scene (layer + variant + part).
  useEffect(() => {
    const paths = new Set<string>();
    for (const l of scene.layers) {
      paths.add(l.file);
      if (l.face) {
        for (const p of [l.face.mouth_closed, l.face.mouth_half, l.face.mouth_open, l.face.eye_L_closed, l.face.eye_R_closed]) {
          if (p) paths.add(p);
        }
      }
    }
    const bg = backgroundLayer(scene);
    if (bg?.variant) paths.add(bg.variant);
    if (scene.mouth_parts) for (const p of Object.values(scene.mouth_parts)) if (p) paths.add(p);
    if (scene.eye_parts) for (const p of Object.values(scene.eye_parts)) paths.add(p);
    // Cel pose (scene.poses): file + part wajah layer sumber tiap pose.
    if (scene.poses) {
      for (const perActor of Object.values(scene.poses)) {
        for (const layerId of Object.values(perActor)) {
          const src = scene.layers.find((x) => x.id === layerId);
          if (!src) continue;
          paths.add(src.file);
          if (src.face) {
            for (const p of [src.face.mouth_closed, src.face.mouth_half, src.face.mouth_open, src.face.eye_L_closed, src.face.eye_R_closed]) {
              if (p) paths.add(p);
            }
          }
        }
      }
    }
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
    // ON-TWOS (ala Manzai): gambar (pose/mulut/kedip) dibaca dari frame
    // genap ke bawah — tiap gambar unik ditahan 2 frame.
    const held = heldFrame(frame);
    const t = held / scene.fps;
    // Visibilitas layer memakai waktu yang dijepit (visibleTime): di
    // ekor scene shot terakhir sudah berakhir (show_to) sebelum frame
    // terakhir — tanpa jepit ini semua layer hilang dan canvas HITAM.
    const tVis = visibleTime(scene, t);
    const ts = scene.timesheet[held] ?? {
      mouth: 0,
      eyes_closed: false,
      cam: { zoom: 1, pan_x: 0, pan_y: 0 },
      breath_y: 0,
    };
    const actor = actorLayer(scene);
    const exploded = explode > 0.02;
    const rotRad = (rotate * Math.PI) / 180;
    const layers = [...scene.layers].filter((l) => layerVisibleAt(l, tVis)).sort((a, b) => a.z - b.z);
    // Offset "meledak" per kedalaman: makin depan makin menjauh dari pusat.
    const explodeOffset = (depth: number) => {
      if (!exploded) return { ox: 0, oy: 0, s: 1 };
      const ox = Math.sin(rotRad) * depth * 110 * explode;
      const oy = -Math.cos(rotRad) * depth * 70 * explode;
      return { ox, oy, s: 1 - depth * 0.04 * explode };
    };
    const grade = scene.grade;
    for (let depth = 0; depth < layers.length; depth++) {
      const l = layers[depth];
      let im = imagesRef.current.get(l.file);
      if (!im) continue;
      const { ox, oy, s } = explodeOffset(depth);
      const r = { x: l.x * SCALE + ox, y: l.y * SCALE + oy, w: l.w * SCALE * s, h: l.h * SCALE * s };
      let dx = r.x;
      let dy = r.y;
      const cat = categoryOf(l);
      // POSE per segmen (ala Manzai): cel aktor diganti sesuai pose frame
      // ini — file + anchor wajah dari layer sumber pose itu, digambar di
      // rect layer yang sama (offset tiap pose tetap).
      const cel = cat === "actor" ? poseCelFor(scene, l, ts) : null;
      if (cel) {
        const celIm = imagesRef.current.get(cel.file);
        if (celIm) im = celIm;
      }
      // Filter shooting: grade (tokoh) + hue pakaian — sama seperti compose.py.
      const filters: string[] = [];
      if (cat === "actor" && grade) {
        if (grade.brightness !== 1) filters.push(`brightness(${grade.brightness})`);
        if (grade.color !== 1) filters.push(`saturate(${grade.color})`);
      }
      if (l.hue) filters.push(`hue-rotate(${l.hue}deg)`);
      ctx.filter = filters.length > 0 ? filters.join(" ") : "none";
      if (l.id === actor?.id || cat === "actor") {
        // Gerakan per aktor: mulut hanya saat aktor ini bicara + micro-motion
        // (sway/tilt/pulse, fase unik per layer) — bukan bob seragam.
        const speaking = l.speaker
          ? speakerAt(scene, t) === l.speaker.toLowerCase()
          : ts.mouth > 0;
        const motion = actorMotion(l.id, t, speaking);
        const mouthVal = actorMouth(scene, l, ts);
        // IN-BETWEEN (fallback transform): 4 frame pertama pose baru,
        // cel baru "settle" — membesar 5% -> 100%, turun 8px -> 0,
        // miring 2° -> 0. Bila file ib ada, cel-nya yang dipakai (lihat cel).
        const ibInfo = ibFor(l, ts);
        const settle = ibInfo ? 1 - ibInfo.p : 0;
        const pulse = motion.pulse * (1 + 0.05 * settle);
        const sc = (l.h * s * pulse) / im.height;
        const w = im.width * sc;
        const hh = l.h * SCALE * s * pulse;
        const dx = r.x + (r.w - w) / 2 + motion.sway_x * SCALE;
        // Kaki tetap menapak: top dihitung dari bawah.
        const top = r.y + (l.h * SCALE * s - hh) + (ts.breath_y || 0) * SCALE + 8 * settle * SCALE;
        const cxA = dx + w / 2;
        const cyA = top + hh / 2;
        ctx.save();
        ctx.translate(cxA, cyA);
        if (!exploded) ctx.rotate(((motion.tilt + 2 * settle) * Math.PI) / 180);
        ctx.drawImage(im, -w / 2, -hh / 2, w, hh);
        // part mulut/mata per aktor — anchor wajah ikut bersama cel pose
        // (cel.face), bukan anchor layer ini.
        const face = cel?.face ?? l.face ?? legacyFace(scene);
        if (face) {
          const place = (path: string | null | undefined, box: [number, number, number, number]) => {
            if (!path) return;
            const pim = imagesRef.current.get(path);
            if (!pim) return;
            const pw = (box[2] - box[0]) * sc * SCALE;
            const ph = (box[3] - box[1]) * sc * SCALE;
            const px = -w / 2 + box[0] * sc * SCALE;
            const py = -hh / 2 + box[1] * sc * SCALE;
            ctx.drawImage(pim, px, py, pw, ph);
          };
          const mf = mouthVal === 0 ? face.mouth_closed : mouthVal === 1 ? face.mouth_half : face.mouth_open;
          if (mf) place(mf, face.mouth.box);
          if (ts.eyes_closed) {
            place(face.eye_L_closed, face.eye_L.box);
            place(face.eye_R_closed, face.eye_R.box);
          }
        }
        ctx.restore();
      } else {
        ctx.drawImage(im, dx, dy, r.w, r.h);
      }
      ctx.filter = "none";
      // Outline + label kuning saat terurai (semua layer) atau saat
      // layer di-hover / terpilih.
      const labelled = exploded || l.id === hoveredId || l.id === selectedId;
      if (labelled) {
        ctx.strokeStyle = l.id === selectedId ? YELLOW : exploded ? YELLOW : "#e4e4e7";
        ctx.lineWidth = l.id === selectedId ? 2.5 : 1.5;
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        if (exploded || l.id === hoveredId || l.id === selectedId) {
          const poseTag = cel && l.speaker ? ` · ${ts.poses?.[l.speaker.toLowerCase()] ?? "key"}` : "";
          const label = `${l.id}${poseTag} · ${cat === "background" ? "Background" : cat === "actor" ? "Aktor" : "Aset"}`;
          ctx.font = "bold 13px system-ui, sans-serif";
          const tw = ctx.measureText(label).width;
          const lx = Math.max(2, Math.min(CW - tw - 14, r.x));
          const ly = Math.max(16, r.y - 6);
          ctx.fillStyle = "rgba(0,0,0,0.75)";
          ctx.fillRect(lx - 4, ly - 13, tw + 8, 17);
          ctx.fillStyle = YELLOW;
          ctx.fillText(label, lx, ly);
        }
      }
      // Handle resize (hanya bila tidak terurai)
      if (!exploded && l.id === selectedId) {
        ctx.fillStyle = YELLOW;
        ctx.fillRect(r.x + r.w - 6, r.y + r.h - 6, 12, 12);
      }
    }
    // Subtitle frame ini (besar, putih tebal, outline hitam)
    if (showSubtitle) {
      const sub = scene.subtitles.find((s) => s.start <= t && t < s.end);
      if (sub) {
        ctx.font = "bold 26px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.lineWidth = 5;
        ctx.strokeStyle = "#000";
        ctx.fillStyle = "#fff";
        ctx.strokeText(sub.text, CW / 2, CH - 26);
        ctx.fillText(sub.text, CW / 2, CH - 26);
      }
    }
  }, [scene, frame, selectedId, hoveredId, explode, rotate, showSubtitle, loadedTick]);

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
    const t = visibleTime(scene, frame / scene.fps);
    const layers = [...scene.layers].filter((l) => layerVisibleAt(l, t)).sort((a, b) => a.z - b.z);
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      const r = { x: l.x * SCALE, y: l.y * SCALE, w: l.w * SCALE, h: l.h * SCALE };
      if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return l;
    }
    return null;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const p = canvasPos(e);
    // Mode terurai: drag memutar tampilan, bukan menggeser layer.
    if (explode > 0.05 && onRotate) {
      dragRef.current = {
        mode: "rotate", layer: scene.layers[0], dx: 0, dy: 0,
        startW: 0, startH: 0, startX: p.x, startY: p.y, shift: false, startRotate: rotate,
      };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }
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
      startRotate: rotate,
    };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    const p = canvasPos(e);
    if (!drag) {
      setHoveredId(hitTest(p)?.id ?? null);
      return;
    }
    const l = drag.layer;
    if (drag.mode === "rotate") {
      if (onRotate) onRotate(drag.startRotate + (p.x - drag.startX) * 0.4);
      return;
    }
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
      style={{ width: "100%", background: "#000", border: "1px solid #555", cursor: explode > 0.05 ? "grab" : "grab", touchAction: "none" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => setHoveredId(null)}
    />
  );
}
