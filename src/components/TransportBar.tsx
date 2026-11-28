"use client";
// Kontrol putar ala artefak "漫才セル編集室": tombol kuning Putar/Berhenti,
// "Putar dengan suara" (audio scene disinkronkan ke frame), timecode
// HH:MM:SS @ 24 fps, dan checkbox Subtitle.
import { useEffect, useRef, useState } from "react";
import type { Scene } from "@/lib/scene";
import { notify } from "@/components/ui";

interface Props {
  scene: Scene;
  frame: number;
  onFrameChange: (f: number) => void;
  showSubtitle: boolean;
  onToggleSubtitle: (v: boolean) => void;
  explode: number;
  onExplodeChange: (v: number) => void;
}

/** Timecode HH:MM:SS sesuai base "Studio Cel Dialog" (00:00:00). */
export function formatTimecode(frame: number, fps: number): string {
  const totalSec = Math.floor(frame / fps);
  const hh = Math.floor(totalSec / 3600);
  const mm = Math.floor((totalSec % 3600) / 60);
  const ss = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

export default function TransportBar({ scene, frame, onFrameChange, showSubtitle, onToggleSubtitle, explode, onExplodeChange }: Props) {
  const [mode, setMode] = useState<"idle" | "silent" | "audio">("idle");
  const [readerVoice, setReaderVoice] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const frameRef = useRef(frame);
  frameRef.current = frame;

  const stop = () => {
    setMode("idle");
    if (timerRef.current) clearInterval(timerRef.current);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    const a = audioRef.current;
    if (a) a.pause();
  };

  useEffect(() => stop, []);

  useEffect(() => {
    // Ganti scene: hentikan pemutaran.
    stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.name]);

  const toggleSilent = () => {
    if (mode !== "idle") {
      stop();
      return;
    }
    if (scene.frames === 0) {
      notify("Scene belum punya frame — buat timesheet dulu", "warn");
      return;
    }
    // "Suara pembaca" dicentang + scene punya audio -> Putar memakai audio.
    if (readerVoice && scene.audio) {
      toggleAudio();
      return;
    }
    setMode("silent");
    // Sudah di frame terakhir: putar ulang dari awal (kalau tidak,
    // Putar langsung berhenti lagi di frame terakhir).
    if (frameRef.current >= scene.frames - 1) {
      onFrameChange(0);
    }
    timerRef.current = setInterval(() => {
      const next = frameRef.current + 1;
      if (next >= scene.frames) {
        stop();
        return;
      }
      onFrameChange(next);
    }, 1000 / scene.fps);
  };

  const toggleAudio = () => {
    if (mode === "audio") {
      stop();
      return;
    }
    const a = audioRef.current;
    if (!a || !scene.audio) {
      notify("Scene ini belum punya audio", "warn");
      return;
    }
    if (scene.frames === 0) {
      notify("Scene belum punya frame — buat timesheet dulu", "warn");
      return;
    }
    stop();
    a.currentTime = frameRef.current / scene.fps;
    setMode("audio");
    a.play().catch(() => {
      notify("Audio tidak bisa diputar", "err");
      setMode("idle");
    });
    const tick = () => {
      if (!audioRef.current) return;
      const f = Math.floor(audioRef.current.currentTime * scene.fps);
      if (f >= scene.frames) {
        stop();
        return;
      }
      if (f !== frameRef.current) onFrameChange(f);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const audioSrc = scene.audio ? `/api/files/${scene.audio}` : undefined;

  return (
    <div className="transport" style={{ marginTop: 0 }}>
      <button type="button" className="btn primary" onClick={toggleSilent} disabled={scene.frames === 0}>
        {mode === "silent" ? "⏸ Berhenti" : "▶ Putar"}
      </button>
      <button type="button" className="btn" onClick={toggleAudio} disabled={!audioSrc || scene.frames === 0}>
        🔊 Putar dengan suara
      </button>
      <span id="tc">{formatTimecode(frame, scene.fps)}</span>
      <span className="sp" />
      <label className="tog">
        <input type="checkbox" checked={readerVoice} disabled={!scene.audio} onChange={(e) => setReaderVoice(e.target.checked)} />
        Suara pembaca
      </label>
      <label className="tog">
        <input type="checkbox" checked={showSubtitle} onChange={(e) => onToggleSubtitle(e.target.checked)} />
        Teks
      </label>
      <label className="tog">
        <input type="checkbox" checked={explode > 0} onChange={(e) => onExplodeChange(e.target.checked ? 1 : 0)} />
        Pisahkan lapisan
      </label>
      {audioSrc && (
        <audio
          ref={audioRef}
          src={audioSrc}
          preload="metadata"
          onEnded={stop}
          onError={() => {
            if (mode === "audio") notify("Audio gagal dimuat", "err");
          }}
          style={{ display: "none" }}
        />
      )}
    </div>
  );
}
