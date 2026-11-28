// Panel Agen Studio — orkestrator 5 agen di dalam studio:
// Perencana Pose → Penjaga Karakter → Generator → Penilai (QA) → Timesheet.
// Tempel naskah, jalankan, lihat progres live tiap agen + hasil per pose.
// Gaya Manzai (.btn/.fld/.sec) — tanpa Ant Design.
"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { AgentJob, PoseJobItem, StepStatus } from "@/lib/agents/types";
import { POSE_LABELS } from "@/lib/poses";
import { notify } from "@/components/ui";

const EXAMPLE_BARBERSHOP = `NARATOR: Sore itu, di barbershop Cukur Mas Anto, Budi duduk di kursi dengan penuh harapan.
BUDI: Mas, potongin kayak artis Korea ya. Yang ganteng itu.
ANTO: Siap. Artis Korea, ya? Saya hafal.
NARATOR: Sepuluh menit kemudian, Anto menyerahkan cermin ke tangan Budi.
BUDI: Loh, Mas! Ini kok kayak sawah habis panen?
ANTO: Lah, itu artis Koreanya petani, Mas. Namanya Kim Jong-padi.
BUDI: Saya minta potongan, bukan panenan!
NARATOR: Budi menatap cermin sekali lagi, lalu tersenyum pasrah.
BUDI: Ya sudah. Besok saya datang lagi, Mas. Bawa pupuk.
ANTO: Nah, gitu dong. Pelanggan setia itu yang dirawat.`;

const STEP_TEXT: Record<StepStatus, string> = {
  waiting: "Menunggu",
  running: "Berjalan",
  done: "Selesai",
  failed: "Gagal",
  skipped: "Dilewati",
};

const ITEM_TEXT: Record<PoseJobItem["status"], string> = {
  reuse: "Reuse",
  queued: "Antre",
  generating: "Generate…",
  review: "Direview…",
  generated: "Digenerate",
  failed: "Gagal",
  skipped: "Dilewati",
};

function statusColor(s: StepStatus | PoseJobItem["status"]): string {
  switch (s) {
    case "done":
    case "generated":
    case "reuse":
      return "#22c55e";
    case "running":
    case "generating":
    case "review":
      return "#f3c77a";
    case "failed":
      return "#f0675d";
    default:
      return "#9d9488";
  }
}

/** Satu bagian hasil job yang bisa dibuka/tutup — supaya hasil job yang
 *  panjang tidak memanjangkan halaman. Default terbuka/tutup ditentukan
 *  saat bagian pertama kali tampil (job baru = mount baru). */
function Collapse({ title, defaultOpen, children }: { title: ReactNode; defaultOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{
          all: "unset",
          cursor: "pointer",
          display: "flex",
          gap: 6,
          alignItems: "baseline",
          width: "100%",
          padding: "6px 0",
          boxSizing: "border-box",
        }}
      >
        <span style={{ color: "var(--accent)", flex: "none" }}>{open ? "▾" : "▸"}</span>
        <span style={{ fontWeight: 700, flex: 1 }}>{title}</span>
      </button>
      {open ? children : null}
    </div>
  );
}

export default function StudioAgentsPanel({ keyConfigured }: { keyConfigured: boolean | null }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [script, setScript] = useState("");
  const [dryRun, setDryRun] = useState(true);
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<AgentJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [showAllQueue, setShowAllQueue] = useState(false);
  const timer = useRef<number | null>(null);

  const fetchJob = async (id: string) => {
    try {
      const res = await fetch(`/api/agent/run?id=${encodeURIComponent(id)}`);
      if (!res.ok) return;
      const data = (await res.json()) as AgentJob;
      setJob(data);
      if (data.status !== "running" && timer.current) {
        window.clearInterval(timer.current);
        timer.current = null;
        setBusy(false);
        notify(data.status === "done" ? "Agen Studio selesai" : "Agen Studio gagal", data.status === "done" ? "ok" : "err");
      }
    } catch {
      // polling berikutnya mencoba lagi
    }
  };

  useEffect(() => {
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
  }, []);

  const run = async () => {
    if (script.trim().length < 10) {
      notify("Tempel naskah dulu (minimal 10 karakter)", "warn");
      return;
    }
    setBusy(true);
    setJob(null);
    setShowAllQueue(false);
    try {
      const res = await fetch("/api/agent/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script, title, prompt, dryRun }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Gagal memulai job (HTTP ${res.status})`);
      const id = data.job_id as string;
      setJobId(id);
      void fetchJob(id);
      if (timer.current) window.clearInterval(timer.current);
      timer.current = window.setInterval(() => void fetchJob(id), 1500);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Gagal memulai job", "err");
      setBusy(false);
    }
  };

  const needsMissing = job ? job.needs.filter((n) => n.status === "missing") : [];
  const needsReuse = job ? job.needs.filter((n) => n.status === "reuse") : [];
  const visibleQueue = job ? (showAllQueue ? job.queue : job.queue.slice(0, 5)) : [];

  /** "Buka di Studio": terapkan hasil job ke scene baru (POST
   *  /api/agent/apply — duplikasi panggung barbershop + dialogue +
   *  subtitle + timesheet hasil agen), lalu navigasi ke studio dengan
   *  scene itu terbuka. */
  const openInStudio = async () => {
    if (!jobId || !job || job.status !== "done" || !job.timesheet) return;
    setOpening(true);
    try {
      const res = await fetch("/api/agent/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ job_id: jobId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Gagal membuka di Studio (HTTP ${res.status})`);
      router.push(`/?scene=${encodeURIComponent(data.name as string)}`);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Gagal membuka di Studio", "err");
      setOpening(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <p className="note" style={{ margin: 0 }}>
        Lima agen bekerja berurutan dari satu naskah: Perencana menentukan pose tiap kalimat, Penjaga menyusun prompt
        dari gambar dasar tokoh, Generator men-generate yang belum ada (cek library dulu), Penilai memeriksa hasilnya,
        Timesheet menyusun pose + in-between + on-twos. Hasil akhirnya seperti Manzai.
        {keyConfigured === false
          ? " Key OpenAI belum terpasang di server — generate sungguhan tidak bisa jalan, pakai dry-run untuk latihan."
          : ""}
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn" onClick={() => setScript(EXAMPLE_BARBERSHOP)}>
          Isi contoh barbershop
        </button>
        <label className="tog" style={{ alignSelf: "center" }}>
          <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
          Mode latihan (dry-run, tanpa generate)
        </label>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn primary" disabled={busy} onClick={run}>
          {busy ? "Agen bekerja…" : "Jalankan Agen"}
        </button>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 220px", display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <label htmlFor="sa-title" style={{ fontSize: 12, color: "var(--muted)" }}>
            Judul
          </label>
          <input
            id="sa-title"
            className="fld"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Judul episode baru, mis. Tukang Cukur Kaget"
            style={{ width: "100%" }}
          />
        </div>
        <div style={{ flex: "2 1 320px", display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
          <label htmlFor="sa-prompt" style={{ fontSize: 12, color: "var(--muted)" }}>
            Prompt — arahan tambahan untuk agen
          </label>
          <textarea
            id="sa-prompt"
            className="fld"
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Arahan tambahan untuk agen: mis. Budi lebih pemalu, latar malam hari, jangan pakai pose menunjuk"
            style={{ width: "100%", resize: "vertical" }}
          />
        </div>
      </div>
      <textarea
        className="fld"
        rows={7}
        value={script}
        onChange={(e) => setScript(e.target.value)}
        placeholder={'Tempel naskah format "NARATOR: ..." / "NAMA TOKOH: ..." — satu baris per kalimat.'}
        style={{ width: "100%", resize: "vertical" }}
      />
      {job && (
        <>
          <div>
            <h4 style={{ margin: "6px 0" }}>
              Job: {job.title || "Tanpa judul"}
              {job.prompt ? (
                <span style={{ display: "block", fontWeight: 400, fontSize: 12, color: "var(--muted)" }}>
                  Arahan: {job.prompt}
                </span>
              ) : null}
            </h4>
          </div>
          <Collapse title="Langkah agen" defaultOpen>
            {job.steps.map((s) => (
              <div key={s.agent} className="ly" style={{ display: "flex", gap: 10, alignItems: "baseline", minHeight: 30, borderBottom: "1px solid var(--line)" }}>
                <em style={{ width: 10, height: 10, borderRadius: 2, background: statusColor(s.status), flex: "none" }} />
                <span style={{ flex: 1 }}>
                  <strong>{s.label}</strong>
                  {s.detail ? <span style={{ color: "var(--muted)" }}> — {s.detail}</span> : null}
                </span>
                <span className="val">{STEP_TEXT[s.status]}</span>
              </div>
            ))}
            {job.error ? <p style={{ color: "#f0675d" }}>Error: {job.error}</p> : null}
          </Collapse>
          <Collapse
            title={`Kebutuhan pose dari naskah (${job.needs.length}) — ${needsReuse.length} reuse, ${needsMissing.length} missing`}
            defaultOpen={job.needs.length <= 6}
          >
            {job.needs.length === 0 ? (
              <p className="note">Belum ada — jalankan agen dulu.</p>
            ) : (
              job.needs.map((n, i) => (
                <div key={i} style={{ display: "flex", gap: 10, minHeight: 28, alignItems: "baseline", borderBottom: "1px solid var(--line)" }}>
                  <span style={{ flex: 1 }}>
                    <strong>{n.character}</strong> · {POSE_LABELS[n.pose]} — “{n.trigger.length > 60 ? n.trigger.slice(0, 60) + "…" : n.trigger}”
                  </span>
                  <span style={{ color: "var(--dim)", fontSize: 12 }}>{n.method === "llm" ? "LLM" : n.method === "aturan" ? "aturan" : "default"}</span>
                  <span style={{ color: statusColor(n.status === "reuse" ? "done" : "failed") }}>{n.status === "reuse" ? "Reuse" : "Missing"}</span>
                </div>
              ))
            )}
          </Collapse>
          <Collapse title={`Antrean generate (${job.queue.length} pose)`} defaultOpen={job.queue.length <= 6}>
            {job.queue.length === 0 ? (
              <p className="note">Library cast sudah lengkap — tidak ada yang perlu di-generate.</p>
            ) : (
              <>
                {visibleQueue.map((q) => (
                  <div key={q.key} style={{ display: "flex", gap: 10, padding: "8px 0", borderBottom: "1px solid var(--line)", alignItems: "flex-start" }}>
                    {q.file ? (
                      <img src={`/api/files/${q.file}`} alt={q.key} style={{ width: 56, height: 84, objectFit: "contain", background: "#2e2a33", borderRadius: 6, flex: "none" }} />
                    ) : null}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div>
                        <strong>{q.character}</strong> · {POSE_LABELS[q.pose]} <span style={{ color: "var(--dim)", fontSize: 12 }}>({q.key})</span>
                      </div>
                      <div style={{ color: "var(--muted)", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{q.prompt}</div>
                      {q.review ? (
                        <div style={{ fontSize: 12, color: q.review.passed ? "#22c55e" : "#f0675d" }}>
                          Review: {q.review.passed ? "lolos" : "gagal"}
                          {q.review.score !== null ? ` (skor ${q.review.score})` : ""} — {q.review.reason}
                        </div>
                      ) : null}
                      {q.review?.warnings.map((w, i) => (
                        <div key={i} style={{ fontSize: 12, color: "var(--muted)" }}>Perhatian: {w}</div>
                      ))}
                      {q.error ? <div style={{ fontSize: 12, color: "#f0675d" }}>{q.error}</div> : null}
                    </div>
                    <div style={{ textAlign: "right", flex: "none" }}>
                      <div style={{ color: statusColor(q.status) }}>{ITEM_TEXT[q.status]}</div>
                      {q.retries > 0 ? <div style={{ fontSize: 12, color: "var(--muted)" }}>retry {q.retries}x</div> : null}
                    </div>
                  </div>
                ))}
                {job.queue.length > 5 ? (
                  <button type="button" className="btn" style={{ marginTop: 8 }} onClick={() => setShowAllQueue((v) => !v)}>
                    {showAllQueue ? "Tampilkan lebih sedikit" : `Lihat semua (${job.queue.length})`}
                  </button>
                ) : null}
              </>
            )}
          </Collapse>
          <div>
            <h4 style={{ margin: "6px 0" }}>Ringkasan — {job.title || "Tanpa judul"}</h4>
            <p style={{ margin: 0 }}>
              Reuse {job.summary.reuse} · Digenerate {job.summary.generated} · Gagal {job.summary.failed} · Dilewati{" "}
              {job.summary.skipped} · Retry {job.summary.retries}x
              {job.timesheet
                ? ` — Timesheet: ${job.timesheet.frames} frame, ${job.timesheet.duration} detik, ${job.timesheet.poseChanges} pergantian pose, ${job.timesheet.ibWindows} frame in-between.`
                : " — Timesheet belum terbentuk."}
            </p>
            {jobId ? <p className="note">Job: {jobId}</p> : null}
            {job.status === "done" && job.timesheet ? (
              <button type="button" className="btn primary" disabled={opening} onClick={openInStudio} style={{ marginTop: 8 }}>
                {opening ? "Membuka Studio…" : "Buka di Studio"}
              </button>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
