"use client";
// Kontrol putar ala artefak "漫才セル編集室": tombol kuning Putar/Berhenti,
// "Putar dengan suara" (audio scene disinkronkan ke frame), timecode
// MM:SS:FF @ 24 fps, dan checkbox Subtitle.
import { useEffect, useRef, useState } from "react";
import { Button, Checkbox, Typography, message } from "antd";
import type { Scene } from "@/lib/scene";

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
      message.warning("Scene belum punya frame — buat timesheet dulu");
      return;
    }
    // "Suara pembaca" dicentang + scene punya audio -> Putar memakai audio.
    if (readerVoice && scene.audio) {
      toggleAudio();
      return;
    }
    setMode("silent");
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
      message.warning("Scene ini belum punya audio");
      return;
    }
    if (scene.frames === 0) {
      message.warning("Scene belum punya frame — buat timesheet dulu");
      return;
    }
    stop();
    a.currentTime = frameRef.current / scene.fps;
    setMode("audio");
    a.play().catch(() => {
      message.error("Audio tidak bisa diputar");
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
    <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
      <button
        type="button"
        onClick={toggleSilent}
        disabled={scene.frames === 0}
        style={{
          background: "#facc15",
          color: "#111",
          border: "none",
          borderRadius: 6,
          padding: "6px 16px",
          fontWeight: 700,
          fontSize: 14,
          cursor: scene.frames === 0 ? "not-allowed" : "pointer",
          opacity: scene.frames === 0 ? 0.5 : 1,
        }}
      >
        {mode === "silent" ? "⏸ Berhenti" : "▶ Putar"}
      </button>
      <Button size="small" onClick={toggleAudio} disabled={!audioSrc || scene.frames === 0}>
        🔊 Putar dengan suara
      </Button>
      <Typography.Text strong style={{ fontSize: 13, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
        {formatTimecode(frame, scene.fps)}
      </Typography.Text>
      <span style={{ flex: 1 }} />
      <Checkbox checked={readerVoice} onChange={(e) => setReaderVoice(e.target.checked)} disabled={!scene.audio}>
        Suara pembaca
      </Checkbox>
      <Checkbox checked={showSubtitle} onChange={(e) => onToggleSubtitle(e.target.checked)}>
        Teks
      </Checkbox>
      <Checkbox checked={explode > 0} onChange={(e) => onExplodeChange(e.target.checked ? 1 : 0)}>
        Pisahkan lapisan
      </Checkbox>
      {audioSrc && (
        <audio
          ref={audioRef}
          src={audioSrc}
          preload="metadata"
          onEnded={stop}
          onError={() => {
            if (mode === "audio") {
              message.error("Audio gagal dimuat");
              stop();
            }
          }}
          style={{ display: "none" }}
        />
      )}
    </div>
  );
}
