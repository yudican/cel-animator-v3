"use client";
// Render: jalankan compose.py di background (1 job dalam satu waktu),
// polling status + log, unduh mp4 bila selesai.
import { useCallback, useEffect, useRef, useState } from "react";
import { notify } from "@/components/ui";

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
        if (job.status === "done") notify("Render selesai — video siap diunduh", "ok");
        else notify("Render gagal — lihat log", "err");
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
      notify("Render dimulai", "ok");
      setActiveId(data.job_id as string);
      refresh();
      poll(data.job_id as string);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Render gagal", "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {hasVariant && (
          <select className="fld" value={variant ?? ""} onChange={(e) => setVariant(e.target.value || null)} style={{ width: 260, flex: "none" }}>
            <option value="">Varian: normal</option>
            <option value="malam">Varian: malam (ganti background)</option>
          </select>
        )}
        <button type="button" className="btn primary" disabled={busy} onClick={start}>
          ▶ Render scene ini
        </button>
        <button type="button" className="btn" onClick={refresh}>
          ↻ Muat ulang job
        </button>
      </div>
      <p className="note">
        Render frame demi frame (PIL) lalu ffmpeg jadi mp4 1920×1080. Satu render dalam satu waktu; scene demo 325 frame ≈
        2 menit.
      </p>
      <div>
        {jobs.map((j) => (
          <div key={j.job_id} style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <code style={{ fontSize: 12 }}>{j.job_id}</code>
              <span className={`tag ${j.status === "done" ? "green" : j.status === "failed" ? "red" : "blue"}`}>{j.status}</span>
              {j.status === "running" && <span className="muted">render jalan…</span>}
              {j.status === "done" && j.output && (
                <a className="btn small" href={`/api/files${j.output}`} download>
                  ⬇ Unduh mp4
                </a>
              )}
            </div>
            <p className="note" style={{ marginTop: 4 }}>
              {j.scene}
              {j.variant ? ` · varian ${j.variant}` : ""} · {new Date(j.created_at).toLocaleString("id-ID")}
            </p>
            {j.log && <pre className="log">{j.log}</pre>}
            {j.status === "done" && j.output && (
              <video controls src={`/api/files${j.output}`} style={{ width: "100%", maxWidth: 480, marginTop: 8, borderRadius: 8 }} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
