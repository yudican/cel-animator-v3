"use client";
// Studio utama Cel Animator v3 (Next.js + Ant Design).
// Stage canvas di tengah, panel Layer/Generate/Naskah/Audio di kiri,
// properti layer di kanan, render di bawah.
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Card, Col, Layout, Modal, Row, Select, Space, Tabs, Typography, message } from "antd";
import { PlusOutlined, SaveOutlined } from "@ant-design/icons";
import StageCanvas from "@/components/StageCanvas";
import LayerPanel, { type AssetItem } from "@/components/LayerPanel";
import PropertiesPanel from "@/components/PropertiesPanel";
import GeneratorPanel from "@/components/GeneratorPanel";
import ScriptPanel from "@/components/ScriptPanel";
import AudioPanel, { type DialogueSeg } from "@/components/AudioPanel";
import RenderPanel from "@/components/RenderPanel";
import {
  categoryOf,
  type LayerCategory,
  type Scene,
  type SceneLayer,
  type TimesheetFrame,
} from "@/lib/scene";
import type { TimesheetResult } from "@/lib/openai";

const { Header, Content } = Layout;

interface SceneEntry {
  name: string;
  path: string;
  duration: number;
  frames: number;
}

const MOUTH_LABEL = ["tutup", "setengah", "buka"];

export default function StudioPage() {
  const [scenes, setScenes] = useState<SceneEntry[]>([]);
  const [sceneKey, setSceneKey] = useState<string>("demo");
  const [scenePath, setScenePath] = useState<string>("demo/scene.json");
  const [scene, setScene] = useState<Scene | null>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [keyConfigured, setKeyConfigured] = useState<boolean | null>(null);
  const [leftTab, setLeftTab] = useState("layer");
  const playRef = useRef<ReturnType<typeof setInterval> | null>(null);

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
    setSceneKey(key);
    setScenePath(path);
    setFrame(0);
    setPlaying(false);
    setSelectedId(null);
    setDirty(false);
  }, []);

  useEffect(() => {
    loadScenes();
    loadAssets();
    loadScene("demo", "demo/scene.json");
    fetch("/api/generate/image")
      .then((r) => r.json())
      .then((d) => setKeyConfigured(Boolean(d.key_configured)))
      .catch(() => setKeyConfigured(false));
  }, [loadScenes, loadAssets, loadScene]);

  // Playback
  useEffect(() => {
    if (playing && scene && scene.frames > 0) {
      playRef.current = setInterval(() => {
        setFrame((f) => (f + 1) % scene.frames);
      }, 1000 / scene.fps);
    } else if (playRef.current) {
      clearInterval(playRef.current);
      playRef.current = null;
    }
    return () => {
      if (playRef.current) clearInterval(playRef.current);
    };
  }, [playing, scene]);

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

  const addLayer = (file: string, category: LayerCategory) => {
    if (!scene) return;
    const base = file.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "layer";
    let id = base;
    let n = 2;
    while (scene.layers.some((l) => l.id === id)) id = `${base}-${n++}`;
    const maxZ = scene.layers.reduce((m, l) => Math.max(m, l.z), -1);
    const rect =
      category === "background"
        ? { x: 0, y: 0, w: 1920, h: 1080, z: 0 }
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

  const save = async () => {
    if (!scene) return;
    const res = await fetch(`/api/scenes/${encodeURIComponent(sceneKey)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...scene, _path: undefined }),
    });
    const data = await res.json();
    if (!res.ok) {
      message.error(data.error ?? "Simpan gagal");
      return;
    }
    setDirty(false);
    loadScenes();
    message.success("Scene tersimpan");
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

  const ts = scene?.timesheet[frame];
  const selectedLayer = scene?.layers.find((l) => l.id === selectedId) ?? null;

  return (
    <Layout style={{ minHeight: "100vh" }}>
      <Header style={{ display: "flex", alignItems: "center", gap: 12, padding: "0 16px", flexWrap: "wrap", height: "auto", minHeight: 56 }}>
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

      <Content style={{ padding: 16 }}>
        {!scene ? (
          <Typography.Text>Memuat scene…</Typography.Text>
        ) : (
          <>
            <Row gutter={[16, 16]}>
              <Col xs={{ span: 24, order: 2 }} md={{ span: 6, order: 1 }}>
                <Card size="small" title="Panel" style={{ marginBottom: 0 }}>
                  <Tabs
                    activeKey={leftTab}
                    onChange={setLeftTab}
                    size="small"
                    items={[
                      {
                        key: "layer",
                        label: "Layer",
                        children: (
                          <LayerPanel
                            scene={scene}
                            selectedId={selectedId}
                            assets={assets}
                            onSelect={setSelectedId}
                            onChangeLayer={changeLayer}
                            onDeleteLayer={deleteLayer}
                            onAddLayer={addLayer}
                          />
                        ),
                      },
                      {
                        key: "generate",
                        label: "Generate",
                        children: (
                          <GeneratorPanel
                            keyConfigured={keyConfigured}
                            onUseAsLayer={addLayer}
                            onPrepAndUseAsLayer={prepAndAddActor}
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
              </Col>

              <Col xs={{ span: 24, order: 1 }} md={{ span: 12, order: 2 }}>
                <Card size="small" title={`${scene.name} — ${scene.width}×${scene.height} @ ${scene.fps} fps`}>
                  <StageCanvas
                    scene={scene}
                    frame={frame}
                    selectedId={selectedId}
                    onSelect={setSelectedId}
                    onChangeLayer={changeLayer}
                  />
                  <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12 }}>
                    <Button size="small" onClick={() => setPlaying((p) => !p)} disabled={scene.frames === 0}>
                      {playing ? "⏸ Jeda" : "▶ Putar"}
                    </Button>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, scene.frames - 1)}
                      value={frame}
                      onChange={(e) => {
                        setPlaying(false);
                        setFrame(parseInt(e.target.value, 10));
                      }}
                      style={{ flex: 1 }}
                    />
                    <Typography.Text style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                      frame {frame}/{Math.max(0, scene.frames - 1)}
                      {ts ? ` · mulut ${MOUTH_LABEL[ts.mouth]}${ts.eyes_closed ? " · kedip" : ""}` : ""}
                    </Typography.Text>
                  </div>
                  {scene.timesheet.length > 0 && (
                    <div style={{ display: "flex", gap: 1, marginTop: 8, height: 14, cursor: "pointer" }} title="Klik strip untuk pindah frame (warna = bentuk mulut)">
                      {scene.timesheet.map((f) => (
                        <div
                          key={f.frame}
                          onClick={() => {
                            setPlaying(false);
                            setFrame(f.frame);
                          }}
                          style={{
                            flex: 1,
                            background: f.frame === frame ? "#fff" : f.eyes_closed ? "#3b82f6" : ["#444", "#eab308", "#22c55e"][f.mouth],
                            minWidth: 1,
                          }}
                        />
                      ))}
                    </div>
                  )}
                  <Typography.Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 6 }}>
                    Strip: abu-abu mulut tutup, kuning setengah, hijau buka, biru kedip — klik untuk pindah frame.
                  </Typography.Text>
                </Card>
              </Col>

              <Col xs={{ span: 24, order: 3 }} md={{ span: 6, order: 3 }}>
                <Card size="small" title="Properti Layer">
                  <PropertiesPanel scene={scene} layer={selectedLayer} onChangeLayer={changeLayer} onDeleteLayer={deleteLayer} />
                </Card>
              </Col>
            </Row>

            <Card size="small" title="Render" style={{ marginTop: 16 }}>
              <RenderPanel scenePath={scenePath} hasVariant={Boolean(scene.layers.find((l) => categoryOf(l) === "background")?.variant)} />
            </Card>
          </>
        )}
      </Content>
    </Layout>
  );
}
