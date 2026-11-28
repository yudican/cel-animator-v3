"use client";
// Agent Editor (FITUR BARU — tidak ada di artefak contoh): tempel naskah,
// gpt-4.1 membuat rencana shot (latar, aktor, aset, angle + gerakan
// kamera, dialog + timing), pengguna membaca/mengedit rencana, lalu
// agent men-generate semua gambar (gpt-image-1.5), memotong aktor jadi
// transparan, menulis timesheet (kamera mengikuti rencana shot), dan
// menerapkannya sebagai scene baru. Lip-sync tetap dari audio (tab Audio);
// TTS tetap Gemini.
import { useState } from "react";
import { Alert, Button, Card, Input, InputNumber, List, Select, Space, Tag, Typography, message } from "antd";
import type { CameraAngle, CameraMovement, PlanAsset, PlanActor, ShotPlan, TimesheetResult } from "@/lib/openai";
import type { SceneLayer } from "@/lib/scene";

const EXAMPLE = `NARATOR: Pagi itu, di warung kopi pinggir jalan, Sari membuka warungnya seperti biasa.
SARI: Selamat datang di warung kopi Sari! Kopinya baru diseduh, masih panas. Silakan duduk dulu, ya.
NARATOR: Seekor kucing oranye melompat ke kursi kosong dan mengeong pelan.
SARI: Eh, kamu lagi. Mau kopi juga?`;

const ANGLE_LABEL: Record<CameraAngle, string> = {
  wide: "Lebar (wide)",
  medium: "Sedang (medium)",
  "close-up": "Dekat (close-up)",
};
const MOVE_LABEL: Record<CameraMovement, string> = {
  static: "Diam",
  "zoom-in": "Zoom masuk",
  "zoom-out": "Zoom keluar",
  "pan-left": "Pan kiri",
  "pan-right": "Pan kanan",
};

interface GenItem {
  id: string;
  label: string;
  status: "waiting" | "busy" | "done" | "error";
  error?: string;
}

interface Props {
  keyConfigured: boolean | null;
  imageModel: string | null;
  onApplyPlan: (plan: ShotPlan, layers: SceneLayer[], ts: TimesheetResult) => Promise<void>;
}

export default function AgentEditorPanel({ keyConfigured, imageModel, onApplyPlan }: Props) {
  const [script, setScript] = useState("");
  const [plan, setPlan] = useState<ShotPlan | null>(null);
  const [step, setStep] = useState<"script" | "plan" | "assets" | "done">("script");
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<GenItem[]>([]);
  const [genLayers, setGenLayers] = useState<SceneLayer[]>([]);
  const [applying, setApplying] = useState(false);

  const runPlan = async () => {
    if (script.trim().length < 10) {
      message.warning("Tempel naskah dulu (minimal 10 karakter)");
      return;
    }
    setBusy(true);
    setPlan(null);
    try {
      const res = await fetch("/api/agent/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Rencana gagal (HTTP ${res.status})`);
      setPlan(data as ShotPlan);
      setStep("plan");
      message.success(`Rencana dibuat: ${(data as ShotPlan).shots.length} shot`);
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Rencana gagal");
    } finally {
      setBusy(false);
    }
  };

  const setShot = (i: number, patch: Partial<ShotPlan["shots"][number]>) => {
    setPlan((p) => (p ? { ...p, shots: p.shots.map((s, j) => (j === i ? { ...s, ...patch } : s)) } : p));
  };
  const setShotActor = (i: number, j: number, patch: Partial<PlanActor>) => {
    setPlan((p) =>
      p
        ? { ...p, shots: p.shots.map((s, si) => (si === i ? { ...s, actors: s.actors.map((a, aj) => (aj === j ? { ...a, ...patch } : a)) } : s)) }
        : p,
    );
  };
  const setShotAsset = (i: number, j: number, patch: Partial<PlanAsset>) => {
    setPlan((p) =>
      p
        ? { ...p, shots: p.shots.map((s, si) => (si === i ? { ...s, assets: s.assets.map((a, aj) => (aj === j ? { ...a, ...patch } : a)) } : s)) }
        : p,
    );
  };

  const genOneImage = async (kind: "background" | "actor" | "asset", prompt: string): Promise<string> => {
    const res = await fetch("/api/generate/image", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, prompt }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? `Generate gagal (HTTP ${res.status})`);
    return data.file as string;
  };

  const prepActor = async (file: string): Promise<string> => {
    const res = await fetch("/api/prep", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ src: file }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Potong transparan gagal");
    return data.file as string;
  };

  /** Normalisasi gambar ke panggung 16:9 1280x720 (aturan base
   *  "Studio Cel Dialog"). Mengembalikan path file panggung. */
  const stageFile = async (src: string, role: "background" | "actor" | "asset", extra?: { slot?: string; rect?: string }): Promise<string> => {
    const res = await fetch("/api/stage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ src, role, ...extra }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Stage gagal");
    return data.file as string;
  };

  /** Slot panggung dari posisi aktor: kiri/kanan/tengah. */
  const actorSlot = (count: number, idx: number): string => {
    if (count === 1) return "center";
    return idx === 0 ? "left" : "right";
  };

  const runGeneration = async () => {
    if (!plan) return;
    setBusy(true);
    setStep("assets");
    const list: GenItem[] = [];
    for (let si = 0; si < plan.shots.length; si++) {
      const s = plan.shots[si];
      list.push({ id: `s${si}-bg`, label: `Shot ${si + 1} — latar (${s.setting})`, status: "waiting" });
      s.actors.forEach((a, ai) => list.push({ id: `s${si}-a${ai}`, label: `Shot ${si + 1} — aktor ${a.name}`, status: "waiting" }));
      s.assets.forEach((a, ai) => list.push({ id: `s${si}-p${ai}`, label: `Shot ${si + 1} — aset ${a.name}`, status: "waiting" }));
    }
    setItems(list);
    const setItem = (id: string, patch: Partial<GenItem>) =>
      setItems((its) => its.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    const layers: SceneLayer[] = [];
    for (let si = 0; si < plan.shots.length; si++) {
      const s = plan.shots[si];
      const range = { show_from: s.start, show_to: s.end };
      setItem(`s${si}-bg`, { status: "busy" });
      try {
        const raw = await genOneImage("background", s.background_prompt);
        // Normalisasi ke panggung 1280x720 (base "Studio Cel Dialog").
        const f = await stageFile(raw, "background");
        layers.push({ id: `shot${si + 1}-bg`, file: f, category: "background", visible: true, x: 0, y: 0, w: 1920, h: 1080, z: 0, ...range });
        setItem(`s${si}-bg`, { status: "done" });
      } catch (e) {
        setItem(`s${si}-bg`, { status: "error", error: e instanceof Error ? e.message : "gagal" });
      }
      for (let ai = 0; ai < s.actors.length; ai++) {
        const a = s.actors[ai];
        setItem(`s${si}-a${ai}`, { status: "busy" });
        try {
          const raw = await genOneImage("actor", a.image_prompt);
          // Potong transparan WAJIB berhasil: gambar mentah membawa
          // background solid sendiri yang menutupi latar (bug shot 2
          // barbershop). Coba 2x; bila tetap gagal, layer dilewati saja
          // (jangan pakai mentah) supaya shot tidak rusak.
          let file: string | null = null;
          let prepErr = "";
          for (let attempt = 0; attempt < 2 && !file; attempt++) {
            try {
              file = await prepActor(raw);
            } catch (e) {
              prepErr = e instanceof Error ? e.message : "gagal";
            }
          }
          if (!file) {
            setItem(`s${si}-a${ai}`, { status: "error", error: `Potong transparan gagal (${prepErr}) — aktor dilewati, ulangi generate shot ini` });
            continue;
          }
          // Normalisasi ke panggung 1280x720 (slot kiri/kanan dari
          // posisi aktor) — layer full-frame, posisi dibake di kanvas.
          const staged = await stageFile(file, "actor", { slot: actorSlot(s.actors.length, ai) });
          layers.push({
            id: `shot${si + 1}-${a.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
            file: staged,
            category: "actor",
            visible: true,
            x: 0,
            y: 0,
            w: 1920,
            h: 1080,
            z: 2,
            speaker: a.name.toLowerCase(),
            ...range,
          });
          setItem(`s${si}-a${ai}`, { status: "done" });
        } catch (e) {
          setItem(`s${si}-a${ai}`, { status: "error", error: e instanceof Error ? e.message : "gagal" });
        }
      }
      for (let ai = 0; ai < s.assets.length; ai++) {
        const a = s.assets[ai];
        setItem(`s${si}-p${ai}`, { status: "busy" });
        try {
          const raw = await genOneImage("asset", a.image_prompt);
          // Aset juga WAJIB transparan + dinormalisasi ke panggung
          // (aset mentah membawa latar solid sendiri — bug cermin
          // kuning di shot 3 barbershop). Gagal potong -> lewati.
          let cut: string | null = null;
          for (let attempt = 0; attempt < 2 && !cut; attempt++) {
            try {
              cut = await prepActor(raw);
            } catch {
              cut = null;
            }
          }
          if (!cut) {
            setItem(`s${si}-p${ai}`, { status: "error", error: "Potong transparan gagal — aset dilewati" });
            continue;
          }
          const staged = await stageFile(cut, "asset", { rect: `${507 + ai * 80},227,267,267` });
          layers.push({
            id: `shot${si + 1}-${a.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
            file: staged,
            category: "asset",
            visible: true,
            x: 0,
            y: 0,
            w: 1920,
            h: 1080,
            z: 1,
            ...range,
          });
          setItem(`s${si}-p${ai}`, { status: "done" });
        } catch (e) {
          setItem(`s${si}-p${ai}`, { status: "error", error: e instanceof Error ? e.message : "gagal" });
        }
      }
    }
    setGenLayers(layers);
    setBusy(false);
    const failed = items.filter((it) => it.status === "error").length;
    if (layers.length === 0) {
      message.error("Semua generate gagal — tidak ada layer yang dibuat");
    } else if (failed > 0) {
      message.warning(`${layers.length} layer dibuat, ${failed} item gagal (bisa diulangi manual lewat tab Generate)`);
    } else {
      message.success(`${layers.length} layer berhasil di-generate`);
    }
  };

  const applyAll = async () => {
    if (!plan || genLayers.length === 0) {
      message.warning("Belum ada layer hasil generate");
      return;
    }
    setApplying(true);
    try {
      const res = await fetch("/api/generate/timesheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          script,
          shots: plan.shots.map((s) => ({ start: s.start, end: s.end, angle: s.camera.angle, movement: s.camera.movement })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Timesheet gagal (HTTP ${res.status})`);
      await onApplyPlan(plan, genLayers, data as TimesheetResult);
      setStep("done");
      message.success("Scene baru dari Agent Editor sudah jadi — cek tab Studio");
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Terapkan gagal");
    } finally {
      setApplying(false);
    }
  };

  return (
    <div>
      {keyConfigured === false && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message="API key OpenAI belum diatur"
          description="Agent Editor tidak bisa jalan tanpa key. Atur OPENAI_API_KEY di panel Semapod → deployment cel-animator-v3 → ENV, lalu restart deployment."
        />
      )}

      {step === "script" && (
        <div>
          <Typography.Text strong>1 — Tempel naskah</Typography.Text>
          <Input.TextArea
            rows={8}
            value={script}
            onChange={(e) => setScript(e.target.value)}
            placeholder={'Format per baris:\nNARATOR: ...\nSARI: ...\n\nAgent membaca naskah, lalu membuat rencana shot: latar, aktor, aset, angle + gerakan kamera, dialog + timing.'}
            style={{ marginTop: 8 }}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <Button type="primary" loading={busy} disabled={keyConfigured === false} onClick={runPlan} style={{ flex: 1 }}>
              Jalankan Agent Editor
            </Button>
            <Button onClick={() => setScript(EXAMPLE)}>Contoh</Button>
          </div>
          <Typography.Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 8 }}>
            Model gpt-4.1 menyusun rencana shot; gambar di-generate {imageModel ? `(${imageModel})` : ""} setelah
            rencana disetujui. Lip-sync tetap dari audio (tab Audio), TTS tetap Gemini.
          </Typography.Text>
        </div>
      )}

      {step !== "script" && plan && (
        <div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <Typography.Text strong>
              2 — Rencana shot: {plan.title} ({plan.shots.length} shot)
            </Typography.Text>
            <span style={{ flex: 1 }} />
            <Button size="small" disabled={busy || applying} onClick={() => { setPlan(null); setItems([]); setGenLayers([]); setStep("script"); }}>
              Buat ulang rencana
            </Button>
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Baca dan edit rencana di bawah sebelum generate. Prompt gambar, angle, dan gerakan kamera bisa diubah.
          </Typography.Text>
          <Space direction="vertical" style={{ width: "100%", marginTop: 8 }} size="middle">
            {plan.shots.map((s, si) => (
              <Card key={si} size="small" title={`${s.title} — ${s.start.toFixed(1)}s–${s.end.toFixed(1)}s · ${s.setting}`}>
                <Space direction="vertical" style={{ width: "100%" }} size="small">
                  <div>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>Prompt latar</Typography.Text>
                    <Input.TextArea rows={2} value={s.background_prompt} onChange={(e) => setShot(si, { background_prompt: e.target.value })} />
                  </div>
                  <Space wrap>
                    <div>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>Angle kamera</Typography.Text>
                      <Select
                        value={s.camera.angle}
                        style={{ width: 170, display: "block" }}
                        onChange={(v) => setShot(si, { camera: { ...s.camera, angle: v as CameraAngle } })}
                        options={Object.entries(ANGLE_LABEL).map(([v, l]) => ({ value: v, label: l }))}
                      />
                    </div>
                    <div>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>Gerakan kamera</Typography.Text>
                      <Select
                        value={s.camera.movement}
                        style={{ width: 170, display: "block" }}
                        onChange={(v) => setShot(si, { camera: { ...s.camera, movement: v as CameraMovement } })}
                        options={Object.entries(MOVE_LABEL).map(([v, l]) => ({ value: v, label: l }))}
                      />
                    </div>
                    <div>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>Waktu</Typography.Text>
                      <Space>
                        <InputNumber min={0} step={0.1} value={s.start} onChange={(v) => setShot(si, { start: typeof v === "number" ? v : s.start })} />
                        <span>–</span>
                        <InputNumber min={0} step={0.1} value={s.end} onChange={(v) => setShot(si, { end: typeof v === "number" ? v : s.end })} />
                        <span>dtk</span>
                      </Space>
                    </div>
                  </Space>
                  {s.actors.map((a, ai) => (
                    <div key={ai} style={{ border: "1px solid #333", borderRadius: 6, padding: 8 }}>
                      <Typography.Text strong style={{ fontSize: 12 }}>Aktor: {a.name}</Typography.Text>
                      <Input
                        value={a.description}
                        onChange={(e) => setShotActor(si, ai, { description: e.target.value })}
                        placeholder="Deskripsi penampilan"
                        style={{ marginTop: 4 }}
                      />
                      <Input.TextArea
                        rows={2}
                        value={a.image_prompt}
                        onChange={(e) => setShotActor(si, ai, { image_prompt: e.target.value })}
                        placeholder="Prompt gambar tokoh"
                        style={{ marginTop: 4 }}
                      />
                    </div>
                  ))}
                  {s.assets.map((a, ai) => (
                    <div key={ai} style={{ border: "1px solid #333", borderRadius: 6, padding: 8 }}>
                      <Typography.Text strong style={{ fontSize: 12 }}>Aset: {a.name}</Typography.Text>
                      <Input.TextArea
                        rows={2}
                        value={a.image_prompt}
                        onChange={(e) => setShotAsset(si, ai, { image_prompt: e.target.value })}
                        placeholder="Prompt gambar aset"
                        style={{ marginTop: 4 }}
                      />
                    </div>
                  ))}
                  <div>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      Dialog ({s.dialogue.length} segmen):{" "}
                      {s.dialogue.map((d) => `${d.speaker.toUpperCase()}: “${d.text.slice(0, 40)}${d.text.length > 40 ? "…" : ""}”`).join(" · ") || "—"}
                    </Typography.Text>
                  </div>
                </Space>
              </Card>
            ))}
          </Space>

          {step === "plan" && (
            <Button type="primary" loading={busy} disabled={keyConfigured === false} onClick={runGeneration} block style={{ marginTop: 12 }}>
              Generate semua aset ({plan.shots.reduce((n, s) => n + 1 + s.actors.length + s.assets.length, 0)} gambar)
            </Button>
          )}

          {step !== "plan" && (
            <div style={{ marginTop: 12 }}>
              <Typography.Text strong>3 — Generate aset</Typography.Text>
              <List
                size="small"
                style={{ marginTop: 8 }}
                dataSource={items}
                renderItem={(it) => (
                  <List.Item>
                    <Space>
                      <Tag color={it.status === "done" ? "green" : it.status === "error" ? "red" : it.status === "busy" ? "blue" : "default"}>
                        {it.status === "done" ? "selesai" : it.status === "error" ? "gagal" : it.status === "busy" ? "jalan…" : "menunggu"}
                      </Tag>
                      <Typography.Text style={{ fontSize: 13 }}>{it.label}</Typography.Text>
                      {it.error && <Typography.Text type="danger" style={{ fontSize: 12 }}>{it.error}</Typography.Text>}
                    </Space>
                  </List.Item>
                )}
              />
              <Button
                type="primary"
                loading={applying}
                disabled={busy || genLayers.length === 0}
                onClick={applyAll}
                block
                style={{ marginTop: 12 }}
              >
                Buat timesheet + terapkan sebagai scene baru ({genLayers.length} layer)
              </Button>
              <Typography.Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 8 }}>
                Timesheet ditulis gpt-4.1 dari naskah; nilai kamera (zoom/pan) mengikuti angle + gerakan tiap shot di
                rencana. Scene demo tidak diubah — hasil agent jadi scene baru.
              </Typography.Text>
            </div>
          )}

          {step === "done" && (
            <Alert
              type="success"
              showIcon
              style={{ marginTop: 12 }}
              message="Scene baru sudah jadi"
              description="Buka tab Studio — scene hasil Agent Editor sudah aktif dan tersimpan. Lanjutkan dengan lip-sync dari audio (tab Audio) lalu render."
            />
          )}
        </div>
      )}
    </div>
  );
}
