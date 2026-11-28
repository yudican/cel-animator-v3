"use client";
// Timesheet ala artefak "漫才セル編集室": satu canvas, 6 track —
// Suara tokoh A (waveform biru muda), Suara tokoh B (waveform oranye),
// Mulut tokoh A, Mulut tokoh B (blok: emas/setengah, ungu/buka, abu/tutup),
// Gambar tokoh A, Gambar tokoh B (batang biru + nomor pose).
// Sumbu waktu 0s-5s-10s-..., playhead MERAH. Klik/drag = scrub.
// Waveform dihitung dari audio scene (Web Audio API); tanpa audio,
// amplitudo diturunkan dari bentuk mulut timesheet.
import { useCallback, useEffect, useRef, useState } from "react";
import { poseAt, speakersOf, type Scene } from "@/lib/scene";
import { POSE_COLORS, POSE_SHORT } from "@/lib/poses";

const W = 960;
const GUTTER = 78;
const TRACK_H = 24;
const TRACK_GAP = 4;
const AXIS_H = 16;
const ROWS = 6;
const H = AXIS_H + ROWS * (TRACK_H + TRACK_GAP);

const MOUTH_COLOR = ["#3f3f46", "#eab308", "#a855f7"];

interface Props {
  scene: Scene;
  frame: number;
  onSeek: (frame: number) => void;
}

export default function TimesheetCanvas({ scene, frame, onSeek }: Props) {
  const cvRef = useRef<HTMLCanvasElement>(null);
  const [envelope, setEnvelope] = useState<number[] | null>(null);
  const dragRef = useRef(false);

  // Amplitudo per frame dari audio (RMS), atau fallback dari mulut.
  useEffect(() => {
    let alive = true;
    setEnvelope(null);
    const fromMouth = () => {
      if (!alive) return;
      setEnvelope(scene.timesheet.map((f) => (f.mouth === 2 ? 0.9 : f.mouth === 1 ? 0.5 : 0.06)));
    };
    if (!scene.audio || scene.frames === 0) {
      fromMouth();
      return;
    }
    fetch(`/api/files/${scene.audio}`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((buf) => new AudioContext().decodeAudioData(buf))
      .then((decoded) => {
        if (!alive) return;
        const ch = decoded.getChannelData(0);
        const perFrame = Math.max(1, Math.floor(decoded.sampleRate / scene.fps));
        const env: number[] = [];
        for (let i = 0; i < scene.frames; i++) {
          const start = i * perFrame;
          const end = Math.min(ch.length, start + perFrame);
          let sum = 0;
          for (let j = start; j < end; j += 4) sum += ch[j] * ch[j];
          const n = Math.max(1, Math.floor((end - start) / 4));
          env.push(Math.min(1, Math.sqrt(sum / n) * 3));
        }
        setEnvelope(env);
      })
      .catch(() => fromMouth());
    return () => {
      alive = false;
    };
  }, [scene.audio, scene.frames, scene.timesheet]);

  const draw = useCallback(() => {
    const cv = cvRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#18181b";
    ctx.fillRect(0, 0, W, H);
    const dur = scene.duration || (scene.frames > 0 ? scene.frames / scene.fps : 1);
    const plotW = W - GUTTER;
    const xOf = (t: number) => GUTTER + (t / dur) * plotW;
    const speakers = speakersOf(scene);
    const spkA = speakers[0] ?? "—";
    const spkB = speakers[1] ?? null;

    // Sumbu waktu
    ctx.fillStyle = "#a1a1aa";
    ctx.font = "11px system-ui, sans-serif";
    ctx.textAlign = "left";
    for (let s = 0; s <= Math.ceil(dur); s += 5) {
      const x = xOf(s);
      ctx.fillText(`${s}s`, x + 2, 12);
      ctx.strokeStyle = "#27272a";
      ctx.beginPath();
      ctx.moveTo(x, AXIS_H);
      ctx.lineTo(x, H);
      ctx.stroke();
    }

    const rowY = (row: number) => AXIS_H + row * (TRACK_H + TRACK_GAP);
    const label = (row: number, text: string, color: string) => {
      ctx.fillStyle = color;
      ctx.font = "11px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(text, 6, rowY(row) + TRACK_H / 2 + 4);
    };
    const inRange = (speaker: string, t: number) =>
      scene.dialogue.some((d) => d.speaker.toLowerCase() === speaker && d.start <= t && t < d.end);

    // Track 0-1: waveform suara (masking ke rentang dialog pembicara)
    const drawVoice = (row: number, speaker: string | null, color: string) => {
      const y = rowY(row);
      ctx.strokeStyle = "#27272a";
      ctx.strokeRect(GUTTER, y, plotW, TRACK_H);
      if (!speaker || !envelope) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      let started = false;
      for (let f = 0; f < scene.frames; f++) {
        const t = f / scene.fps;
        const amp = inRange(speaker, t) ? envelope[f] ?? 0 : 0;
        const x = xOf(t);
        const yv = y + TRACK_H / 2 - amp * (TRACK_H / 2 - 2);
        if (!started) {
          ctx.moveTo(x, y + TRACK_H / 2);
          started = true;
        }
        ctx.lineTo(x, yv);
      }
      ctx.stroke();
      ctx.lineWidth = 1;
    };
    label(0, `Suara ${spkA}`, "#7dd3fc");
    drawVoice(0, spkA === "—" ? null : spkA, "#7dd3fc");
    label(1, spkB ? `Suara ${spkB}` : "Suara —", "#fb923c");
    drawVoice(1, spkB, "#fb923c");

    // Track 2-3: mulut (blok per frame; biru tipis di bawah = kedip)
    const drawMouth = (row: number, speaker: string | null) => {
      const y = rowY(row);
      ctx.strokeStyle = "#27272a";
      ctx.strokeRect(GUTTER, y, plotW, TRACK_H);
      if (!speaker) return;
      for (let f = 0; f < scene.timesheet.length; f++) {
        const ts = scene.timesheet[f];
        const t = f / scene.fps;
        const active = inRange(speaker, t);
        const mouth = active ? ts.mouth : 0;
        const x0 = xOf(t);
        const x1 = xOf((f + 1) / scene.fps);
        ctx.fillStyle = MOUTH_COLOR[mouth];
        ctx.fillRect(x0, y + 1, Math.max(1, x1 - x0), TRACK_H - 2);
        if (active && ts.eyes_closed) {
          ctx.fillStyle = "#3b82f6";
          ctx.fillRect(x0, y + TRACK_H - 4, Math.max(1, x1 - x0), 3);
        }
      }
    };
    label(2, `Mulut ${spkA}`, "#eab308");
    drawMouth(2, spkA === "—" ? null : spkA);
    label(3, spkB ? `Mulut ${spkB}` : "Mulut —", "#eab308");
    drawMouth(3, spkB);

    // Track 4-5: gambar/pose (satu batang per segmen dialog pembicara,
    // warna + singkatan pose ala Manzai; garis gelap di awal = in-between)
    const drawPoses = (row: number, speaker: string | null) => {
      const y = rowY(row);
      ctx.strokeStyle = "#27272a";
      ctx.strokeRect(GUTTER, y, plotW, TRACK_H);
      if (!speaker) return;
      const segs = scene.dialogue.filter((d) => d.speaker.toLowerCase() === speaker);
      segs.forEach((d) => {
        const pose = poseAt(scene, d.start + 0.01, speaker);
        const x0 = xOf(d.start);
        const x1 = xOf(d.end);
        ctx.fillStyle = POSE_COLORS[pose];
        ctx.fillRect(x0, y + 1, Math.max(2, x1 - x0), TRACK_H - 2);
        // Jendela in-between di awal segmen (bila pose berubah).
        const f0 = Math.ceil(d.start * scene.fps);
        const ts0 = scene.timesheet[f0];
        if (ts0?.ib?.[speaker]) {
          ctx.fillStyle = "rgba(0,0,0,0.55)";
          ctx.fillRect(x0, y + 1, Math.min(x1 - x0, ((4 / scene.fps) / (scene.duration || 1)) * plotW), TRACK_H - 2);
        }
        if (x1 - x0 > 22) {
          ctx.fillStyle = "#fff";
          ctx.font = "bold 11px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(POSE_SHORT[pose], (x0 + x1) / 2, y + TRACK_H / 2 + 4);
        }
      });
    };
    label(4, `Gambar ${spkA}`, "#60a5fa");
    drawPoses(4, spkA === "—" ? null : spkA);
    label(5, spkB ? `Gambar ${spkB}` : "Gambar —", "#60a5fa");
    drawPoses(5, spkB);

    // Playhead merah
    const px = xOf(frame / scene.fps);
    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, H);
    ctx.stroke();
    ctx.lineWidth = 1;
  }, [scene, frame, envelope]);

  useEffect(() => {
    draw();
  }, [draw]);

  const seekFromEvent = (e: React.PointerEvent) => {
    const cv = cvRef.current!;
    const r = cv.getBoundingClientRect();
    const x = ((e.clientX - r.left) * cv.width) / r.width;
    const dur = scene.duration || (scene.frames > 0 ? scene.frames / scene.fps : 1);
    const t = Math.min(dur, Math.max(0, ((x - GUTTER) / (W - GUTTER)) * dur));
    onSeek(Math.min(scene.frames - 1, Math.max(0, Math.floor(t * scene.fps))));
  };

  return (
    <div>
      <canvas
        ref={cvRef}
        width={W}
        height={H}
        style={{ width: "100%", cursor: "pointer", touchAction: "none", display: "block" }}
        onPointerDown={(e) => {
          dragRef.current = true;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          seekFromEvent(e);
        }}
        onPointerMove={(e) => {
          if (dragRef.current) seekFromEvent(e);
        }}
        onPointerUp={() => {
          dragRef.current = false;
        }}
      />
      <div style={{ fontSize: 11, color: "#a1a1aa", marginTop: 4 }}>
        Timesheet — suara → bentuk mulut → nomor gambar (1 frame = 1/24 detik), klik/drag untuk pindah.
        Blok mulut: abu-abu tutup, kuning setengah, ungu buka, garis biru = kedip. Track gambar: warna + singkatan
        pose per segmen (KEY dasar, SEN senang, HM berpikir, TJK menunjuk, BLK berbalik, TSK tsukkomi, DTR datar,
        KGT kaget); garis gelap di awal batang = in-between. Tiap gambar ditahan 2 frame (on-twos).
      </div>
    </div>
  );
}
