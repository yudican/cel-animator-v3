"use client";
// Audio + lip-sync: upload audio, isi segmen dialog (speaker/start/end),
// lipsync.py menghitung timesheet dari amplitudo audio.
import { useState } from "react";
import { Button, Descriptions, Input, InputNumber, Space, Table, Typography, Upload, message } from "antd";
import { DeleteOutlined, PlusOutlined, UploadOutlined } from "@ant-design/icons";
import type { UploadFile } from "antd";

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
  const [file, setFile] = useState<UploadFile | null>(null);
  const [dialogue, setDialogue] = useState<DialogueSeg[]>(
    initialDialogue.length > 0 ? initialDialogue : [{ speaker: "sari", start: 0.3, end: 3, text: "" }],
  );
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<LipsyncResult | null>(null);

  const setSeg = (i: number, patch: Partial<DialogueSeg>) => {
    setDialogue((d) => d.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  };

  const run = async () => {
    const f = file?.originFileObj;
    if (!f) {
      message.warning("Pilih file audio dulu (mp3/wav)");
      return;
    }
    const bad = dialogue.find((s) => !s.speaker.trim() || !s.text.trim() || s.end <= s.start);
    if (bad) {
      message.warning("Periksa segmen dialog: speaker + teks wajib isi, end harus > start");
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const form = new FormData();
      form.append("audio", f);
      form.append("dialogue", JSON.stringify(dialogue));
      form.append("out_scene", scenePath);
      const res = await fetch("/api/lipsync", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Lip-sync gagal (HTTP ${res.status})`);
      setResult(data as LipsyncResult);
      message.success("Lip-sync selesai");
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Lip-sync gagal");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Space direction="vertical" style={{ width: "100%" }} size="small">
      {currentAudio && (
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>Audio scene saat ini: {currentAudio}</Typography.Text>
          <audio controls src={`/api/files/${currentAudio}`} style={{ width: "100%", marginTop: 4 }} />
        </div>
      )}
      <Upload
        accept="audio/*"
        maxCount={1}
        beforeUpload={() => false}
        fileList={file ? [file] : []}
        onChange={({ fileList }) => setFile(fileList[0] ?? null)}
      >
        <Button icon={<UploadOutlined />}>Pilih audio (mp3/wav)</Button>
      </Upload>
      <Typography.Text strong style={{ fontSize: 12 }}>SEGMEN DIALOG (speaker, mulai–selesai detik, teks)</Typography.Text>
      <Table
        size="small"
        pagination={false}
        dataSource={dialogue.map((s, i) => ({ ...s, key: i }))}
        columns={[
          {
            title: "Speaker",
            dataIndex: "speaker",
            render: (v: string, _r: unknown, i: number) => (
              <Input value={v} onChange={(e) => setSeg(i, { speaker: e.target.value.toLowerCase() })} />
            ),
          },
          {
            title: "Mulai",
            dataIndex: "start",
            width: 76,
            render: (v: number, _r: unknown, i: number) => (
              <InputNumber value={v} step={0.1} min={0} onChange={(v) => setSeg(i, { start: typeof v === "number" ? v : 0 })} />
            ),
          },
          {
            title: "Selesai",
            dataIndex: "end",
            width: 76,
            render: (v: number, _r: unknown, i: number) => (
              <InputNumber value={v} step={0.1} min={0} onChange={(v) => setSeg(i, { end: typeof v === "number" ? v : 0 })} />
            ),
          },
          {
            title: "Teks",
            dataIndex: "text",
            render: (v: string, _r: unknown, i: number) => (
              <Input value={v} onChange={(e) => setSeg(i, { text: e.target.value })} />
            ),
          },
          {
            title: "",
            width: 40,
            render: (_v: unknown, _r: unknown, i: number) => (
              <Button type="text" danger size="small" icon={<DeleteOutlined />} onClick={() => setDialogue((d) => d.filter((_, j) => j !== i))} />
            ),
          },
        ]}
      />
      <Button
        icon={<PlusOutlined />}
        onClick={() =>
          setDialogue((d) => [...d, { speaker: "sari", start: d.length ? d[d.length - 1].end + 0.3 : 0.3, end: d.length ? d[d.length - 1].end + 3 : 3, text: "" }])
        }
      >
        Tambah segmen
      </Button>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Mulut tokoh bergerak mengikuti amplitudo audio (RMS per frame, threshold 0,02/0,07) hanya saat speaker selain "narator" bicara. Kedip tiap ~3,5 detik, kamera dan napas otomatis.
      </Typography.Text>
      <Button type="primary" loading={busy} onClick={run} block>
        Buat Lip-sync dari Audio
      </Button>
      {result && (
        <div>
          <Descriptions size="small" column={1} bordered>
            <Descriptions.Item label="Durasi">{result.duration.toFixed(2)} dtk</Descriptions.Item>
            <Descriptions.Item label="Frame">{result.frames} frame @ 24 fps</Descriptions.Item>
            <Descriptions.Item label="Subtitle">{result.subtitles.length} baris</Descriptions.Item>
            <Descriptions.Item label="Audio tersimpan">{result.audio}</Descriptions.Item>
          </Descriptions>
          <Button
            type="primary"
            style={{ marginTop: 8 }}
            block
            onClick={() => {
              onApply(result);
              message.success("Lip-sync diterapkan ke scene — jangan lupa Simpan");
            }}
          >
            Terapkan ke scene
          </Button>
        </div>
      )}
    </Space>
  );
}
