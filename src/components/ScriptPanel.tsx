"use client";
// Naskah -> Timesheet: tempel naskah/dialog, gpt-4.1 menulis timesheet
// JSON (mouth/eyes/cam/breath/subtitles) mengikuti format scene.json.
import { useState } from "react";
import { Alert, Button, Descriptions, Input, Typography, message } from "antd";
import type { TimesheetResult } from "@/lib/openai";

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
      message.warning("Tempel naskah dulu (minimal 10 karakter)");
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
      message.success("Timesheet berhasil dibuat");
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Generate gagal");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {keyConfigured === false && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 8 }}
          message="API key OpenAI belum diatur"
          description="Atur OPENAI_API_KEY di panel Semapod → deployment cel-animator-v3 → ENV, lalu restart deployment."
        />
      )}
      <Input.TextArea
        rows={8}
        value={script}
        onChange={(e) => setScript(e.target.value)}
        placeholder={'Format per baris:\nNARATOR: ...\nSARI: ...\n\nBaris "NARATOR:" jadi narasi (mulut tokoh diam), baris "NAMA:" jadi dialog tokoh itu.'}
      />
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <Button type="primary" loading={busy} disabled={keyConfigured === false} onClick={generate} style={{ flex: 1 }}>
          Buat Timesheet
        </Button>
        <Button onClick={() => setScript(EXAMPLE)}>Contoh</Button>
      </div>
      <Typography.Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 8 }}>
        Model gpt-4.1 menulis timesheet 24 fps: mulut 0/1/2 per frame, kedip tiap ~3,5 detik, kamera zoom/pan pelan, napas sinus, dan subtitle (maks 55 karakter). Format sama persis dengan scene.json yang ada.
      </Typography.Text>
      {result && (
        <div style={{ marginTop: 12 }}>
          <Descriptions size="small" column={1} bordered>
            <Descriptions.Item label="Durasi">{result.duration.toFixed(2)} dtk</Descriptions.Item>
            <Descriptions.Item label="Frame">{result.frames} frame @ 24 fps</Descriptions.Item>
            <Descriptions.Item label="Dialog">{result.dialogue.length} segmen</Descriptions.Item>
            <Descriptions.Item label="Subtitle">{result.subtitles.length} baris</Descriptions.Item>
          </Descriptions>
          <Button
            type="primary"
            style={{ marginTop: 8 }}
            block
            onClick={() => {
              onApply(result);
              message.success("Timesheet diterapkan ke scene — jangan lupa Simpan");
            }}
          >
            Terapkan ke scene
          </Button>
        </div>
      )}
    </div>
  );
}
