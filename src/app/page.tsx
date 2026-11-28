"use client";
// Studio utama Cel Animator v3 (Next.js + Ant Design) — tampilan meniru
// artefak "漫才セル編集室" (nakazakifam): tema gelap + aksen kuning,
// 2 kolom (preview + timesheet di kiri, panel bertumpuk di kanan),
// transport kuning, timesheet 6 track, panel Layer/Background/Aktor/
// Material, dan catatan kaki kredit teknis.
//
// Tab "Agent Editor" (fitur BARU, bukan dari contoh): naskah -> rencana
// shot -> generate aset -> timesheet -> scene baru. Workflow manual
// (Generate per-layer, Naskah->Timesheet, Audio, Render) tetap ada di
// tab "Studio" di bawah preview.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, Col, Layout, Modal, Row, Select, Space, Tabs, Typography, message } from "antd";
import { PlusOutlined, SaveOutlined } from "@ant-design/icons";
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
import {
  blankScene,
  categoryOf,
  type LayerCategory,
  type Scene,
  type SceneLayer,
  type TimesheetFrame,
} from "@/lib/scene";
import type { ShotPlan, TimesheetResult } from "@/lib/openai";

const { Header, Content } = Layout;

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
  const [topTab, setTopTab] = useState("agent");
  const [manualTab, setManualTab] = useState("generate");
  const [explode, setExplode] = useState(0);
  const [rotate, setRotate] = useState(0);
  const [showSubtitle, setShowSubtitle] = useState(true);
  const initialRef = useRef<Scene | null>(null);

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
      message.error("Scene tidak bisa dimuat");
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
    message.success(`Layer "${id}" ditambah (${category === "background" ? "Background" : category === "actor" ? "Aktor" : "Aset"})`);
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
      message.success("Scene tersimpan");
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Simpan gagal");
    }
  };

  const switchScene = (key: string) => {
    if (key === sceneKey) return;
    const go = () => {
      const entry = scenes.find((s) => (s.path === "demo/scene.json" ? "demo" : s.path.split("/")[1]) === key);
      loadScene(key, entry?.path ?? `scenes/${key}/scene.json`);
    };
    if (dirty) {
      Modal.confirm({
        title: "Pindah scene?",
        content: "Perubahan di scene ini belum disimpan — pindah scene akan membuang perubahan itu.",
        okText: "Buang & pindah",
        cancelText: "Batal",
        onOk: go,
      });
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
      message.error(data.error ?? "Buat scene gagal");
      return;
    }
    await loadScenes();
    loadScene(data.name as string, data.path as string);
    message.success(`Scene "${data.name}" dibuat`);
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
    message.success("Kembali ke keadaan awal (timecode tidak direset)");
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
    await saveScene(created.name, full);
    await loadScenes();
    await loadScene(created.name, created.path);
    setTopTab("studio");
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

  return (
    <Layout style={{ minHeight: "100vh", background: "#0c0c0d" }}>
      <Header style={{ display: "flex", alignItems: "center", gap: 12, padding: "0 16px", flexWrap: "wrap", height: "auto", minHeight: 56, background: "#0c0c0d", borderBottom: "1px solid #27272a" }}>
        <Typography.Title level={4} style={{ color: "#fff", margin: 0, whiteSpace: "nowrap" }}>
          Cel Animator
        </Typography.Title>
        <Typography.Text type="secondary" style={{ whiteSpace: "nowrap" }}>Studio Animasi Cel</Typography.Text>
        <Select
          value={sceneKey}
          onChange={switchScene}
          style={{ minWidth: 200, flex: 1, maxWidth: 320 }}
          options={scenes.map((s) => ({
            value: s.path === "demo/scene.json" ? "demo" : s.path.split("/")[1],
            label: `${s.name} (${s.frames} frame)`,
          }))}
        />
        <Space wrap>
          <Button icon={<PlusOutlined />} onClick={() => createScene(false)}>Scene baru</Button>
          <Button onClick={() => createScene(true)}>Duplikasi</Button>
          <Button type="primary" icon={<SaveOutlined />} disabled={!dirty || !scene} onClick={save}>
            Simpan{dirty ? " *" : ""}
          </Button>
        </Space>
      </Header>

      <Content style={{ padding: "12px 16px 24px", maxWidth: 1440, margin: "0 auto", width: "100%" }}>
        <Typography.Paragraph style={{ color: "#a1a1aa", margin: "4px 0 12px", fontSize: 13 }}>
          Tanpa AI video generator — tokoh bergerak lewat pergantian sel transparan; bentuk mulut dipilih dari
          kerasnya suara; lip-sync tetap mengikuti suara walau layer digeser. Tempel naskah di Agent Editor, dan AI
          menyusun shot, menggambar latar/tokoh/aset, lalu menulis timesheet-nya.
        </Typography.Paragraph>

        <Tabs
          activeKey={topTab}
          onChange={setTopTab}
          size="large"
          items={[
            {
              key: "agent",
              label: "Agent Editor",
              children: (
                <Card size="small" title="Agent Editor — AI sebagai editor: naskah → rencana shot → gambar → timesheet">
                  <AgentEditorPanel keyConfigured={keyConfigured} imageModel={imageModel} onApplyPlan={applyAgentPlan} />
                </Card>
              ),
            },
            {
              key: "studio",
              label: "Studio",
              children: !scene ? (
                <Typography.Text>Memuat scene…</Typography.Text>
              ) : (
                <>
                  <Row gutter={[16, 16]}>
                    <Col xs={24} lg={16}>
                      <Card size="small" title={`${scene.name} — ${scene.width}×${scene.height} @ ${scene.fps} fps`}>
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
                        <div style={{ marginTop: 12 }}>
                          <TimesheetCanvas scene={scene} frame={frame} onSeek={(f) => setFrame(f)} />
                        </div>
                      </Card>

                      <Card size="small" title="Buat / ubah scene (manual)" style={{ marginTop: 16 }}>
                        <Tabs
                          activeKey={manualTab}
                          onChange={setManualTab}
                          size="small"
                          items={[
                            {
                              key: "generate",
                              label: "Generate",
                              children: (
                                <GeneratorPanel
                                  keyConfigured={keyConfigured}
                                  imageModel={imageModel}
                                  onUseAsLayer={addLayer}
                                  onPrepAndUseAsLayer={prepAndAddActor}
                                  onAssetsChanged={loadAssets}
                                />
                              ),
                            },
                            {
                              key: "naskah",
                              label: "Naskah",
                              children: <ScriptPanel keyConfigured={keyConfigured} onApply={applyTimesheet} />,
                            },
                            {
                              key: "audio",
                              label: "Audio",
                              children: (
                                <AudioPanel
                                  key={scenePath}
                                  scenePath={scenePath}
                                  initialDialogue={scene.dialogue}
                                  currentAudio={scene.audio}
                                  onApply={applyLipsync}
                                />
                              ),
                            },
                          ]}
                        />
                      </Card>

                      <Card size="small" title="Render" style={{ marginTop: 16 }}>
                        <RenderPanel scenePath={scenePath} hasVariant={Boolean(scene.layers.find((l) => categoryOf(l) === "background")?.variant)} />
                      </Card>
                    </Col>

                    <Col xs={24} lg={8}>
                      <Space direction="vertical" style={{ width: "100%" }} size="middle">
                        <Card size="small" title="Layer">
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
                        </Card>

                        <Card size="small" title="Naskah">
                          <DialoguePanel scene={scene} frame={frame} onSeek={(f) => setFrame(f)} />
                        </Card>

                        <Card size="small" title="Background">
                          <BackgroundPanel scene={scene} backgrounds={backgrounds} onChangeBackground={changeBackground} />
                        </Card>

                        {actorLayers.map((l) => (
                          <Card size="small" key={l.id} title={`Aktor — ${l.id}`}>
                            <ActorPanel layer={l} onChangeLayer={changeLayer} />
                          </Card>
                        ))}

                        <Card size="small" title="Material">
                          <MaterialPanel scene={scene} materials={materials} onAddLayer={(f) => addLayer(f, "asset")} onRemoveLayers={deleteLayers} />
                        </Card>

                        <Card size="small" title="Properti Layer">
                          <PropertiesPanel scene={scene} layer={selectedLayer} onChangeLayer={changeLayer} onDeleteLayer={deleteLayer} />
                        </Card>

                        <Button onClick={resetToInitial} block>
                          Kembali ke keadaan awal
                        </Button>
                      </Space>
                    </Col>
                  </Row>
                </>
              ),
            },
          ]}
        />

        <Typography.Paragraph style={{ color: "#71717a", fontSize: 12, textAlign: "center", marginTop: 20 }}>
          Suara: Gemini TTS • ElevenLabs — bentuk mulut: dari kerasnya suara per frame — gambar: 2 frame hold
          (1 gambar per 1/12 detik). Studio animasi cel: satu gambar dipecah jadi layer, timesheet mengendalikan
          tiap frame, ffmpeg merangkai jadi video — tanpa AI video generator.
        </Typography.Paragraph>
      </Content>
    </Layout>
  );
}
