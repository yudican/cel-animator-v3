"use client";
// Render: jalankan compose.py di background (1 job dalam satu waktu),
// polling status + log, unduh mp4 bila selesai.
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, List, Select, Space, Tag, Typography, message } from "antd";
import { DownloadOutlined, PlayCircleOutlined, ReloadOutlined } from "@ant-design/icons";

export interface RenderJob {
  job_id: string;
  status: "running" | "done" | "failed";
  scene: string;
  variant: string | null;
  output: string | null;
  created_at: string;
  log: string;
}

interface Props {
  scenePath: string;
  hasVariant: boolean;
}

export default function RenderPanel({ scenePath, hasVariant }: Props) {
  const [jobs, setJobs] = useState<RenderJob[]>([]);
  const [variant, setVariant] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/render");
      const data = await res.json();
      if (res.ok) setJobs(data.jobs as RenderJob[]);
    } catch {
      // abaikan: panel tetap menampilkan data terakhir
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => () => {
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  const poll = (id: string) => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(async () => {
      const res = await fetch(`/api/render/${id}`);
      if (!res.ok) return;
      const job = (await res.json()) as RenderJob;
      setJobs((js) => {
        const i = js.findIndex((j) => j.job_id === id);
        if (i < 0) return [job, ...js];
        const next = [...js];
        next[i] = job;
        return next;
      });
      if (job.status !== "running") {
        if (timerRef.current) clearInterval(timerRef.current);
        timerRef.current = null;
        setActiveId(null);
        if (job.status === "done") message.success("Render selesai — video siap diunduh");
        else message.error("Render gagal — lihat log");
      }
    }, 2000);
  };

  const start = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scene: scenePath, variant }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Render gagal (HTTP ${res.status})`);
      message.success("Render dimulai");
      setActiveId(data.job_id as string);
      refresh();
      poll(data.job_id as string);
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Render gagal");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <Space wrap>
        {hasVariant && (
          <Select
            value={variant}
            onChange={(v) => setVariant(v)}
            options={[
              { value: null, label: "Varian: normal" },
              { value: "malam", label: "Varian: malam (ganti background)" },
            ]}
            style={{ width: 260 }}
          />
        )}
        <Button type="primary" icon={<PlayCircleOutlined />} loading={busy} onClick={start}>
          Render scene ini
        </Button>
        <Button icon={<ReloadOutlined />} onClick={refresh}>
          Muat ulang job
        </Button>
      </Space>
      <Typography.Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 6 }}>
        Render frame demi frame (PIL) lalu ffmpeg jadi mp4 1920×1080. Satu render dalam satu waktu; scene demo 325 frame ≈ 2 menit.
      </Typography.Text>
      <List
        size="small"
        style={{ marginTop: 8 }}
        dataSource={jobs}
        renderItem={(j) => (
          <List.Item
            actions={
              j.status === "done" && j.output
                ? [
                    <a key="dl" href={`/api/files${j.output}`} download>
                      <Button size="small" icon={<DownloadOutlined />}>Unduh mp4</Button>
                    </a>,
                  ]
                : undefined
            }
          >
            <List.Item.Meta
              title={
                <Space>
                  <Typography.Text code style={{ fontSize: 12 }}>{j.job_id}</Typography.Text>
                  <Tag color={j.status === "done" ? "green" : j.status === "failed" ? "red" : "blue"}>{j.status}</Tag>
                  {j.status === "running" && <Typography.Text type="secondary">render jalan…</Typography.Text>}
                </Space>
              }
              description={
                <span style={{ fontSize: 12 }}>
                  {j.scene}
                  {j.variant ? ` · varian ${j.variant}` : ""} · {new Date(j.created_at).toLocaleString("id-ID")}
                  {j.log && (
                    <pre style={{ margin: "6px 0 0", padding: 8, background: "#1f1f1f", borderRadius: 6, maxHeight: 140, overflow: "auto", fontSize: 11, whiteSpace: "pre-wrap" }}>
                      {j.log}
                    </pre>
                  )}
                  {j.status === "done" && j.output && (
                    <video controls src={`/api/files${j.output}`} style={{ width: "100%", maxWidth: 480, marginTop: 8, borderRadius: 8 }} />
                  )}
                </span>
              }
            />
          </List.Item>
        )}
      />
    </div>
  );
}
