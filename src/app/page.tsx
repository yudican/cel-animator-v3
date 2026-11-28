"use client";
// Studio utama Cel Animator v3 — tampilan SAMA PERSIS dengan artefak
// "漫才セル編集室" (nakazakifam): tema gelap #121015 + aksen kuning
// #f3c77a, font Zen Kaku Gothic New + JetBrains Mono, layout 2 kolom
// (viewer 16:9 + timesheet di kiri, inspector 340px di kanan).
// TANPA Ant Design — semua kontrol HTML biasa + CSS Manzai.
//
// Fitur produksi v3 tetap ada, sebagai panel .sec di bawah layar utama:
// Agent Editor (naskah -> rencana shot -> generate -> timesheet -> scene
// baru), Generate, Naskah, Audio, Render, dan Asset Library.
// Panel produksi tampil sebagai TAB (satu panel dalam satu waktu) supaya
// halaman tidak memanjang ke bawah — tab default: Agen Studio.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import StageCanvas from "@/components/StageCanvas";
import TransportBar from "@/components/TransportBar";
import SheetBar from "@/components/SheetBar";
import DialoguePanel from "@/components/DialoguePanel";
import TimesheetCanvas from "@/components/TimesheetCanvas";
import LayerPanel, { type AssetItem } from "@/components/LayerPanel";
import PropertiesPanel from "@/components/PropertiesPanel";
import GeneratorPanel from "@/components/GeneratorPanel";
import ScriptPanel from "@/components/ScriptPanel";
import AudioPanel, { type DialogueSeg } from "@/components/AudioPanel";
import RenderPanel from "@/components/RenderPanel";
import BackgroundPanel, { type BgGrade } from "@/components/BackgroundPanel";
import ActorPanel from "@/components/ActorPanel";
import MaterialPanel from "@/components/MaterialPanel";
import AgentEditorPanel from "@/components/AgentEditorPanel";
import LibraryPanel from "@/components/LibraryPanel";
import StudioAgentsPanel from "@/components/StudioAgentsPanel";
import { Sec, ToastHost, notify } from "@/components/ui";
import {
  blankScene,
  categoryOf,
  type LayerCategory,
  type Scene,
  type SceneLayer,
  type TimesheetFrame,
} from "@/lib/scene";
import type { ShotPlan, TimesheetResult } from "@/lib/openai";
import { classifyPose, POSE_LIST, type PoseId } from "@/lib/poses";

interface SceneEntry {
  name: string;
  path: string;
  duration: number;
  frames: number;
}

function slugify(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || `agent-${Date.now().toString(36)}`;
}

/** Tab panel produksi (satu tampil dalam satu waktu). Tab default "agen"
 *  selalu ter-render di HTML awal; tab lain dirender saat pertama kali
 *  dibuka, lalu tetap terpasang (display:none saat tidak aktif) supaya
 *  isian panelnya tidak hilang. */
const PROD_TABS = [
  { id: "agen", label: "Agen Studio" },
  { id: "editor", label: "Agent Editor" },
  { id: "generate", label: "Generate" },
  { id: "naskah", label: "Naskah" },
  { id: "audio", label: "Audio" },
  { id: "render", label: "Render" },
  { id: "library", label: "Library" },
] as const;

type ProdTabId = (typeof PROD_TABS)[number]["id"];

export default function StudioPage() {
  const [scenes, setScenes] = useState<SceneEntry[]>([]);
  const [sceneKey, setSceneKey] = useState<string>("demo");
  const [scenePath, setScenePath] = useState<string>("demo/scene.json");
  const [scene, setScene] = useState<Scene | null>(null);
  const [frame, setFrame] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [keyConfigured, setKeyConfigured] = useState<boolean | null>(null);
  const [imageModel, setImageModel] = useState<string | null>(null);
  const [explode, setExplode] = useState(0);
  const [rotate, setRotate] = useState(0);
  const [showSubtitle, setShowSubtitle] = useState(true);
  const [prodTab, setProdTab] = useState<ProdTabId>("agen");
  const [visitedTabs, setVisitedTabs] = useState<ProdTabId[]>(["agen"]);
  const initialRef = useRef<Scene | null>(null);

  const selectTab = (id: ProdTabId) => {
    setProdTab(id);
    setVisitedTabs((cur) => (cur.includes(id) ? cur : [...cur, id]));
  };

  const loadScenes = useCallback(async () => {
    const res = await fetch("/api/scenes");
    if (res.ok) {
      const data = await res.json();
      setScenes(data.scenes as SceneEntry[]);
    }
  }, []);

  const loadAssets = useCallback(async () => {
    const res = await fetch("/api/assets");
    if (res.ok) {
      const data = await res.json();
      setAssets(data.prepared as AssetItem[]);
    }
  }, []);

  const loadScene = useCallback(async (key: string, path: string) => {
    const res = await fetch(`/api/scenes/${encodeURIComponent(key)}`);
    if (!res.ok) {
      notify("Scene tidak bisa dimuat", "err");
      return;
    }
    const data = (await res.json()) as Scene;
    setScene(data);
    initialRef.current = structuredClone(data);
    setSceneKey(key);
    setScenePath(path);
    setFrame(0);
    setSelectedId(null);
    setDirty(false);
    setExplode(0);
    setRotate(0);
  }, []);

  useEffect(() => {
    loadScenes();
    loadAssets();
    loadScene("demo", "demo/scene.json");
    fetch("/api/agent/plan")
      .then((r) => r.json())
      .then((d) => {
        setKeyConfigured(Boolean(d.key_configured));
        setImageModel(typeof d.image_model === "string" ? d.image_model : null);
      })
      .catch(() => setKeyConfigured(false));
  }, [loadScenes, loadAssets, loadScene]);

  const patchScene = (fn: (s: Scene) => Scene) => {
    setScene((s) => {
      if (!s) return s;
      return fn(structuredClone(s));
    });
    setDirty(true);
  };

  const changeLayer = (id: string, patch: Partial<SceneLayer>) => {
    patchScene((s) => {
      s.layers = s.layers.map((l) => (l.id === id ? { ...l, ...patch } : l));
      return s;
    });
  };

  const deleteLayer = (id: string) => {
    patchScene((s) => {
      s.layers = s.layers.filter((l) => l.id !== id);
      return s;
    });
    setSelectedId((cur) => (cur === id ? null : cur));
  };

  const deleteLayers = (ids: string[]) => {
    patchScene((s) => {
      s.layers = s.layers.filter((l) => !ids.includes(l.id));
      return s;
    });
    setSelectedId(null);
  };

  const addLayer = (file: string, category: LayerCategory) => {
    if (!scene) return;
    const base = file.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "layer";
    let id = base;
    let n = 2;
    while (scene.layers.some((l) => l.id === id)) id = `${base}-${n++}`;
    const maxZ = scene.layers.reduce((m, l) => Math.max(m, l.z), -1);
    // File panggung (assets/stage/...) sudah 1280x720 dengan posisi
    // aktor/aset dibake di kanvas — layer-nya full-frame (0,0,1920,1080)
    // supaya posisi di kanvas tampil 1:1 di layar.
    const isStage = file.startsWith("assets/stage/");
    const rect =
      category === "background" || isStage
        ? { x: 0, y: 0, w: 1920, h: 1080, z: category === "background" ? 0 : maxZ + 1 }
        : category === "actor"
          ? { x: 1120, y: 180, w: 660, h: 900, z: maxZ + 1 }
          : { x: 760, y: 340, w: 400, h: 400, z: maxZ + 1 };
    const layer: SceneLayer = { id, file, category, visible: true, ...rect };
    patchScene((s) => {
      s.layers = [...s.layers, layer];
      return s;
    });
    setSelectedId(id);
    notify(`Layer "${id}" ditambah (${category === "background" ? "Background" : category === "actor" ? "Aktor" : "Aset"})`, "ok");
  };

  const prepAndAddActor = async (file: string) => {
    const res = await fetch("/api/prep", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ src: file }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? `Prep gagal (HTTP ${res.status})`);
    addLayer(data.file as string, "actor");
    loadAssets();
  };

  const applyTimesheet = (r: TimesheetResult) => {
    patchScene((s) => {
      s.timesheet = r.timesheet as TimesheetFrame[];
      s.subtitles = r.subtitles;
      s.dialogue = r.dialogue;
      s.frames = r.frames;
      s.duration = r.duration;
      return s;
    });
    setFrame(0);
  };

  const applyLipsync = (r: { duration: number; frames: number; dialogue: DialogueSeg[]; subtitles: { start: number; end: number; text: string }[]; timesheet: TimesheetFrame[]; audio: string }) => {
    patchScene((s) => {
      s.timesheet = r.timesheet;
      s.subtitles = r.subtitles;
      s.dialogue = r.dialogue;
      s.frames = r.frames;
      s.duration = r.duration;
      s.audio = r.audio;
      return s;
    });
    setFrame(0);
  };

  const saveScene = async (key: string, sceneObj: Scene): Promise<void> => {
    const res = await fetch(`/api/scenes/${encodeURIComponent(key)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...sceneObj, _path: undefined }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Simpan gagal");
  };

  const save = async () => {
    if (!scene) return;
    try {
      await saveScene(sceneKey, scene);
      setDirty(false);
      loadScenes();
      notify("Scene tersimpan", "ok");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Simpan gagal", "err");
    }
  };

  const switchScene = (key: string) => {
    if (key === sceneKey) return;
    const go = () => {
      const entry = scenes.find((s) => (s.path === "demo/scene.json" ? "demo" : s.path.split("/")[1]) === key);
      loadScene(key, entry?.path ?? `scenes/${key}/scene.json`);
    };
    if (dirty) {
      if (window.confirm("Pindah scene? Perubahan di scene ini belum disimpan — pindah scene akan membuang perubahan itu.")) go();
    } else {
      go();
    }
  };

  const createScene = async (duplicate: boolean) => {
    const name = window.prompt(duplicate ? "Nama scene duplikat (huruf, angka, -):" : "Nama scene baru (huruf, angka, -):");
    if (!name) return;
    const res = await fetch("/api/scenes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, duplicate_from: duplicate ? scenePath : undefined }),
    });
    const data = await res.json();
    if (!res.ok) {
      notify(data.error ?? "Buat scene gagal", "err");
      return;
    }
    await loadScenes();
    loadScene(data.name as string, data.path as string);
    notify(`Scene "${data.name}" dibuat`, "ok");
  };

  /** Ganti latar + terapkan grading shooting ke tokoh. */
  const changeBackground = (file: string, grade: BgGrade) => {
    patchScene((s) => {
      const bg = s.layers.find((l) => categoryOf(l) === "background");
      if (bg) bg.file = file;
      else s.layers = [{ id: "bg", file, category: "background", visible: true, x: 0, y: 0, w: 1920, h: 1080, z: 0 }, ...s.layers];
      s.grade = grade;
      return s;
    });
  };

  /** Kembali ke keadaan awal (latar, ukuran, hue, posisi, urai, aset
   *  tambahan dikembalikan; timecode TIDAK direset). */
  const resetToInitial = () => {
    const init = initialRef.current;
    if (!init || !scene) return;
    patchScene((s) => {
      s.layers = structuredClone(init.layers);
      s.grade = init.grade ? { ...init.grade } : undefined;
      return s;
    });
    setExplode(0);
    setRotate(0);
    setSelectedId(null);
    notify("Kembali ke keadaan awal (timecode tidak direset)", "ok");
  };

  /** Agent Editor: rencana + layer hasil generate + timesheet -> scene baru. */
  const applyAgentPlan = async (plan: ShotPlan, layers: SceneLayer[], ts: TimesheetResult) => {
    const baseSlug = slugify(plan.title);
    let slug = baseSlug;
    let n = 2;
    let created: { name: string; path: string } | null = null;
    while (!created) {
      const res = await fetch("/api/scenes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: slug }),
      });
      if (res.ok) {
        created = (await res.json()) as { name: string; path: string };
        break;
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        slug = `${baseSlug}-${n++}`;
        continue;
      }
      throw new Error((data as { error?: string }).error ?? "Buat scene gagal");
    }
    const full: Scene = {
      ...blankScene(created.name),
      name: created.name,
      layers,
      timesheet: ts.timesheet as TimesheetFrame[],
      subtitles: ts.subtitles,
      dialogue: ts.dialogue,
      frames: ts.frames,
      duration: ts.duration,
    };
    // Peta pose -> cel sumber (ala Manzai): tiap pose tokoh memakai file +
    // anchor wajah dari layer shot yang dialognya pertama kali menunjukkan
    // pose itu; pose yang belum muncul memakai layer pertama (key). Tanpa
    // peta ini, preview/render tetap jalan (fallback ke file layer sendiri).
    const posesMap: Record<string, Partial<Record<PoseId, string>>> = {};
    for (const l of layers) {
      if (categoryOf(l) !== "actor" || !l.speaker) continue;
      const sp = l.speaker.toLowerCase();
      posesMap[sp] ??= {};
      posesMap[sp].key ??= l.id;
      const from = l.show_from ?? 0;
      const to = l.show_to ?? Number.POSITIVE_INFINITY;
      for (const d of ts.dialogue) {
        if (d.speaker.toLowerCase() !== sp || d.start < from || d.start >= to) continue;
        const p = d.pose ?? classifyPose(d.text);
        posesMap[sp][p] ??= l.id;
      }
    }
    for (const sp of Object.keys(posesMap)) {
      const keyLayer = posesMap[sp].key;
      if (!keyLayer) continue;
      for (const p of POSE_LIST) posesMap[sp][p] ??= keyLayer;
    }
    if (Object.keys(posesMap).length > 0) full.poses = posesMap;
    await saveScene(created.name, full);
    await loadScenes();
    await loadScene(created.name, created.path);
  };

  const backgrounds = useMemo(
    () => assets.filter((a) => /^bg[-_]/.test(a.file.split("/").pop() ?? "")),
    [assets],
  );
  const materials = useMemo(
    () =>
      assets.filter((a) => {
        const base = a.file.split("/").pop() ?? "";
        return base.startsWith("prop-");
      }),
    [assets],
  );
  const actorLayers = useMemo(
    () => (scene ? scene.layers.filter((l) => categoryOf(l) === "actor") : []),
    [scene],
  );
  const selectedLayer = scene?.layers.find((l) => l.id === selectedId) ?? null;

  /** Isi tiap tab produksi — props/callback sama persis seperti sebelum
   *  ditab (tidak ada fitur yang hilang karena pemindahan). */
  const prodPanels: Record<ProdTabId, ReactNode> = {
    agen: (
      <Sec title="Agen Studio" sub="orkestrator: perencana → penjaga → generator → penilai → timesheet">
        <StudioAgentsPanel keyConfigured={keyConfigured} />
      </Sec>
    ),
    editor: (
      <Sec title="Agent Editor" sub="naskah → rencana shot → gambar → timesheet → scene baru">
        <AgentEditorPanel keyConfigured={keyConfigured} imageModel={imageModel} onApplyPlan={applyAgentPlan} />
      </Sec>
    ),
    generate: (
      <Sec title="Generate" sub="gambar + unggah aset sendiri">
        <GeneratorPanel
          keyConfigured={keyConfigured}
          imageModel={imageModel}
          onUseAsLayer={addLayer}
          onPrepAndUseAsLayer={prepAndAddActor}
          onAssetsChanged={loadAssets}
        />
      </Sec>
    ),
    naskah: (
      <Sec title="Naskah → Timesheet" sub="manual">
        <ScriptPanel keyConfigured={keyConfigured} onApply={applyTimesheet} />
      </Sec>
    ),
    audio: (
      <Sec title="Audio & Lip-sync" sub="dari amplitudo audio">
        {scene && (
          <AudioPanel
            key={scenePath}
            scenePath={scenePath}
            initialDialogue={scene.dialogue}
            currentAudio={scene.audio}
            onApply={applyLipsync}
          />
        )}
      </Sec>
    ),
    render: (
      <Sec title="Render" sub="ffmpeg → mp4">
        <RenderPanel scenePath={scenePath} hasVariant={Boolean(scene?.layers.find((l) => categoryOf(l) === "background")?.variant)} />
      </Sec>
    ),
    library: (
      <Sec title="Asset Library" sub="hemat GPT Image — cek dulu, generate belakangan">
        <LibraryPanel />
      </Sec>
    ),
  };

  return (
    <div className="wrap">
      <ToastHost />
      <header>
        <h1>Cel Animator</h1>
        <p>
          Tanpa AI video generator — tokoh bergerak lewat pergantian sel transparan; bentuk mulut dipilih dari kerasnya
          suara; lip-sync tetap mengikuti suara walau layer digeser.
        </p>
        <span className="sp" />
        <select className="fld" style={{ width: 260, flex: "none" }} value={sceneKey} onChange={(e) => switchScene(e.target.value)} aria-label="Pilih scene">
          {scenes.map((s) => (
            <option key={s.path} value={s.path === "demo/scene.json" ? "demo" : s.path.split("/")[1]}>
              {s.name} ({s.frames} frame)
            </option>
          ))}
        </select>
        <button type="button" className="btn" onClick={() => createScene(false)}>
          + Scene baru
        </button>
        <button type="button" className="btn" onClick={() => createScene(true)}>
          Duplikasi
        </button>
        <button type="button" className="btn primary" disabled={!dirty || !scene} onClick={save}>
          Simpan{dirty ? " *" : ""}
        </button>
      </header>

      <section className="stage" aria-label="Gambar dan timesheet">
        {!scene ? (
          <p className="muted">Memuat scene…</p>
        ) : (
          <>
            <div className="vw">
              <StageCanvas
                scene={scene}
                frame={frame}
                selectedId={selectedId}
                onSelect={setSelectedId}
                onChangeLayer={changeLayer}
                explode={explode}
                rotate={rotate}
                onRotate={setRotate}
                showSubtitle={showSubtitle}
              />
            </div>
            <TransportBar
              scene={scene}
              frame={frame}
              onFrameChange={(f) => setFrame(f)}
              showSubtitle={showSubtitle}
              onToggleSubtitle={setShowSubtitle}
              explode={explode}
              onExplodeChange={setExplode}
            />
            <SheetBar scene={scene} frame={frame} onSeek={(f) => setFrame(f)} />
            <div className="xs">
              <h2>
                Timesheet<small>suara → bentuk mulut → nomor gambar (1 frame = 1/24 detik). Klik/drag untuk pindah</small>
              </h2>
              <TimesheetCanvas scene={scene} frame={frame} onSeek={(f) => setFrame(f)} />
            </div>
            <Sec title="Naskah" sub="klik baris untuk lompat">
              <DialoguePanel scene={scene} frame={frame} onSeek={(f) => setFrame(f)} />
            </Sec>
          </>
        )}
      </section>

      <aside className="insp" aria-label="Panel layer dan produksi">
        {scene && (
          <>
            <Sec title="Layer">
              <LayerPanel
                scene={scene}
                selectedId={selectedId}
                assets={assets}
                onSelect={setSelectedId}
                onChangeLayer={changeLayer}
                onDeleteLayer={deleteLayer}
                onAddLayer={addLayer}
                explode={explode}
                onExplodeChange={setExplode}
              />
            </Sec>
            <Sec title="Background" sub="latar">
              <BackgroundPanel scene={scene} backgrounds={backgrounds} onChangeBackground={changeBackground} />
            </Sec>
            {actorLayers.map((l) => (
              <Sec key={l.id} title="Aktor" sub={l.id}>
                <ActorPanel layer={l} onChangeLayer={changeLayer} />
              </Sec>
            ))}
            <Sec title="Material">
              <MaterialPanel scene={scene} materials={materials} onAddLayer={(f) => addLayer(f, "asset")} onRemoveLayers={deleteLayers} />
            </Sec>
            <Sec title="Properti Layer">
              <PropertiesPanel scene={scene} layer={selectedLayer} onChangeLayer={changeLayer} onDeleteLayer={deleteLayer} />
            </Sec>
            <button type="button" className="btn" onClick={resetToInitial} style={{ justifyContent: "center" }}>
              Kembali ke keadaan awal
            </button>
          </>
        )}
      </aside>

      {/* Produksi — satu tab tampil dalam satu waktu (bukan tumpukan). */}
      <section style={{ gridColumn: "1 / -1", display: "flex", flexDirection: "column", gap: 10 }} aria-label="Produksi">
        <div className="tabs" role="tablist" aria-label="Panel produksi">
          {PROD_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={prodTab === t.id}
              aria-pressed={prodTab === t.id}
              className="btn"
              onClick={() => selectTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {PROD_TABS.map((t) => {
          const active = prodTab === t.id;
          if (!active && !visitedTabs.includes(t.id)) return null;
          return (
            <div key={t.id} role="tabpanel" style={{ display: active ? undefined : "none" }}>
              {prodPanels[t.id]}
            </div>
          );
        })}
      </section>

      <p className="foot">
        Suara: Gemini TTS • ElevenLabs — bentuk mulut: dari kerasnya suara per frame — gambar: 2 frame hold (1 gambar per
        1/12 detik). Studio animasi cel: satu gambar dipecah jadi layer, timesheet mengendalikan tiap frame, ffmpeg
        merangkai jadi video — tanpa AI video generator.
      </p>
    </div>
  );
}
