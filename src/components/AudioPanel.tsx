"use client";
// Audio + lip-sync: upload audio, isi segmen dialog (speaker/start/end),
// lipsync.py menghitung timesheet dari amplitudo audio.
import { useState } from "react";
import { notify } from "@/components/ui";

export interface DialogueSeg {
  speaker: string;
  start: number;
  end: number;
  text: string;
}

interface LipsyncResult {
  duration: number;
  frames: number;
  dialogue: DialogueSeg[];
  subtitles: { start: number; end: number; text: string }[];
  timesheet: { frame: number; t: number; mouth: 0 | 1 | 2; eyes_closed: boolean; cam: { zoom: number; pan_x: number; pan_y: number }; breath_y: number }[];
  audio: string;
}

interface Props {
  scenePath: string;
  initialDialogue: DialogueSeg[];
  currentAudio?: string;
  onApply: (r: LipsyncResult) => void;
}

export default function AudioPanel({ scenePath, initialDialogue, currentAudio, onApply }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [dialogue, setDialogue] = useState<DialogueSeg[]>(
    initialDialogue.length > 0 ? initialDialogue : [{ speaker: "sari", start: 0.3, end: 3, text: "" }],
  );
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LipsyncResult | null>(null);

  const setSeg = (i: number, patch: Partial<DialogueSeg>) => {
    setDialogue((d) => d.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  };

  const run = async () => {
    if (!file) {
      notify("Pilih file audio dulu (mp3/wav)", "warn");
      return;
    }
    const bad = dialogue.find((s) => !s.speaker.trim() || !s.text.trim() || s.end <= s.start);
    if (bad) {
      notify("Periksa segmen dialog: speaker + teks wajib isi, end harus > start", "warn");
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const form = new FormData();
      form.append("audio", file);
      form.append("dialogue", JSON.stringify(dialogue));
      form.append("out_scene", scenePath);
      const res = await fetch("/api/lipsync", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Lip-sync gagal (HTTP ${res.status})`);
      setResult(data as LipsyncResult);
      notify("Lip-sync selesai", "ok");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Lip-sync gagal", "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {currentAudio && (
        <div>
          <p className="note" style={{ marginTop: 0 }}>
            Audio scene saat ini: {currentAudio}
          </p>
          <audio controls src={`/api/files/${currentAudio}`} style={{ width: "100%", marginTop: 4 }} />
        </div>
      )}
      <label className="lbl">File audio (mp3/wav)</label>
      <input className="fld" type="file" accept="audio/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <p style={{ fontSize: 12, margin: "10px 0 4px" }}>
        <strong>SEGMEN DIALOG</strong> <span className="muted">(speaker, mulai–selesai detik, teks)</span>
      </p>
      <table className="tbl">
        <thead>
          <tr>
            <th>Speaker</th>
            <th style={{ width: 64 }}>Mulai</th>
            <th style={{ width: 64 }}>Selesai</th>
            <th>Teks</th>
            <th style={{ width: 32 }} />
          </tr>
        </thead>
        <tbody>
          {dialogue.map((s, i) => (
            <tr key={i}>
              <td>
                <input className="fld" value={s.speaker} onChange={(e) => setSeg(i, { speaker: e.target.value.toLowerCase() })} />
              </td>
              <td>
                <input className="fld" type="number" step={0.1} min={0} value={s.start} onChange={(e) => setSeg(i, { start: Number(e.target.value) || 0 })} />
              </td>
              <td>
                <input className="fld" type="number" step={0.1} min={0} value={s.end} onChange={(e) => setSeg(i, { end: Number(e.target.value) || 0 })} />
              </td>
              <td>
                <input className="fld" value={s.text} onChange={(e) => setSeg(i, { text: e.target.value })} />
              </td>
              <td>
                <button type="button" className="mini-btn danger" title="Hapus segmen" onClick={() => setDialogue((d) => d.filter((_, j) => j !== i))}>
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        type="button"
        className="btn"
        style={{ marginTop: 8 }}
        onClick={() =>
          setDialogue((d) => [...d, { speaker: "sari", start: d.length ? d[d.length - 1].end + 0.3 : 0.3, end: d.length ? d[d.length - 1].end + 3 : 3, text: "" }])
        }
      >
        + Tambah segmen
      </button>
      <p className="note">
        Mulut tokoh bergerak mengikuti amplitudo audio (RMS per frame, threshold 0,02/0,07) hanya saat speaker selain
        &quot;narator&quot; bicara. Kedip tiap ~3,5 detik, kamera dan napas otomatis.
      </p>
      <button type="button" className="btn primary" disabled={busy} onClick={run} style={{ width: "100%", justifyContent: "center" }}>
        {busy ? "Menghitung…" : "Buat Lip-sync dari Audio"}
      </button>
      {result && (
        <div style={{ marginTop: 12 }}>
          <dl className="kv">
            <dt>Durasi</dt>
            <dd>{result.duration.toFixed(2)} dtk</dd>
            <dt>Frame</dt>
            <dd>{result.frames} frame @ 24 fps</dd>
            <dt>Subtitle</dt>
            <dd>{result.subtitles.length} baris</dd>
            <dt>Audio tersimpan</dt>
            <dd>{result.audio}</dd>
          </dl>
          <button
            type="button"
            className="btn primary"
            style={{ marginTop: 8, width: "100%", justifyContent: "center" }}
            onClick={() => {
              onApply(result);
              notify("Lip-sync diterapkan ke scene — jangan lupa Simpan", "ok");
            }}
          >
            Terapkan ke scene
          </button>
        </div>
      )}
    </div>
  );
}
