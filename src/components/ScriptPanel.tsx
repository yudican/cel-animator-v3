"use client";
// Naskah -> Timesheet: tempel naskah/dialog, gpt-4.1 menulis timesheet
// JSON (mouth/eyes/cam/breath/subtitles) mengikuti format scene.json.
import { useState } from "react";
import type { TimesheetResult } from "@/lib/openai";
import { notify } from "@/components/ui";

const EXAMPLE = `NARATOR: Pagi itu, di warung kopi pinggir jalan, Sari membuka warungnya seperti biasa.
SARI: Selamat datang di warung kopi Sari! Kopinya baru diseduh, masih panas. Silakan duduk dulu, ya.`;

interface Props {
  keyConfigured: boolean | null;
  onApply: (r: TimesheetResult) => void;
}

export default function ScriptPanel({ keyConfigured, onApply }: Props) {
  const [script, setScript] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TimesheetResult | null>(null);

  const generate = async () => {
    if (script.trim().length < 10) {
      notify("Tempel naskah dulu (minimal 10 karakter)", "warn");
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/generate/timesheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Generate gagal (HTTP ${res.status})`);
      setResult(data as TimesheetResult);
      notify("Timesheet berhasil dibuat", "ok");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Generate gagal", "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {keyConfigured === false && (
        <div className="alert warn">
          <strong>API key OpenAI belum diatur.</strong> Atur OPENAI_API_KEY di panel Semapod → deployment cel-animator-v3
          → ENV, lalu restart deployment.
        </div>
      )}
      <textarea
        className="fld"
        rows={8}
        value={script}
        onChange={(e) => setScript(e.target.value)}
        placeholder={'Format per baris:\nNARATOR: ...\nSARI: ...\n\nBaris "NARATOR:" jadi narasi (mulut tokoh diam), baris "NAMA:" jadi dialog tokoh itu.'}
      />
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button type="button" className="btn primary" disabled={busy || keyConfigured === false} onClick={generate} style={{ flex: 1, justifyContent: "center" }}>
          {busy ? "Membuat…" : "Buat Timesheet"}
        </button>
        <button type="button" className="btn" onClick={() => setScript(EXAMPLE)}>
          Contoh
        </button>
      </div>
      <p className="note">
        Model gpt-4.1 menulis timesheet 24 fps: mulut 0/1/2 per frame, kedip tiap ~3,5 detik, kamera zoom/pan pelan, napas
        sinus, dan subtitle (maks 55 karakter). Format sama persis dengan scene.json yang ada.
      </p>
      {result && (
        <div style={{ marginTop: 12 }}>
          <dl className="kv">
            <dt>Durasi</dt>
            <dd>{result.duration.toFixed(2)} dtk</dd>
            <dt>Frame</dt>
            <dd>{result.frames} frame @ 24 fps</dd>
            <dt>Dialog</dt>
            <dd>{result.dialogue.length} segmen</dd>
            <dt>Subtitle</dt>
            <dd>{result.subtitles.length} baris</dd>
          </dl>
          <button
            type="button"
            className="btn primary"
            style={{ marginTop: 8, width: "100%", justifyContent: "center" }}
            onClick={() => {
              onApply(result);
              notify("Timesheet diterapkan ke scene — jangan lupa Simpan", "ok");
            }}
          >
            Terapkan ke scene
          </button>
        </div>
      )}
    </div>
  );
}
