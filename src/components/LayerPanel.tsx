"use client";
// Daftar layer dikelompokkan Background / Aset / Aktor + tambah layer
// dari aset yang sudah disiapkan.
import { useMemo, useState } from "react";
import { Button, Empty, Input, List, Select, Space, Typography } from "antd";
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, EyeInvisibleOutlined, EyeOutlined, PlusOutlined } from "@ant-design/icons";
import { CATEGORY_LABEL, categoryOf, isVisible, type LayerCategory, type Scene, type SceneLayer } from "@/lib/scene";

export interface AssetItem {
  file: string;
  url: string;
  size: number;
  mtime: number;
}

interface Props {
  scene: Scene;
  selectedId: string | null;
  assets: AssetItem[];
  onSelect: (id: string | null) => void;
  onChangeLayer: (id: string, patch: Partial<SceneLayer>) => void;
  onDeleteLayer: (id: string) => void;
  onAddLayer: (file: string, category: LayerCategory) => void;
}

const ORDER: LayerCategory[] = ["background", "asset", "actor"];

function guessCategory(file: string): LayerCategory {
  const base = file.split("/").pop() ?? "";
  if (/^bg[-_]/.test(base)) return "background";
  if (/^char[-_]/.test(base) || /cutout/.test(base)) return "actor";
  return "asset";
}

export default function LayerPanel({ scene, selectedId, assets, onSelect, onChangeLayer, onDeleteLayer, onAddLayer }: Props) {
  const [addFile, setAddFile] = useState<string | undefined>(undefined);
  const [addCat, setAddCat] = useState<LayerCategory>("asset");

  const groups = useMemo(() => {
    const g: Record<LayerCategory, SceneLayer[]> = { background: [], asset: [], actor: [] };
    for (const l of [...scene.layers].sort((a, b) => b.z - a.z)) g[categoryOf(l)].push(l);
    return g;
  }, [scene.layers]);

  const moveZ = (l: SceneLayer, d: number) => onChangeLayer(l.id, { z: l.z + d });

  return (
    <div>
      {scene.layers.length === 0 && <Empty description="Belum ada layer — tambah dari aset di bawah" />}
      {ORDER.map((cat) => {
        const items = groups[cat];
        if (items.length === 0) return null;
        return (
          <div key={cat} style={{ marginBottom: 12 }}>
            <Typography.Text strong style={{ fontSize: 12, color: "#aaa" }}>
              {CATEGORY_LABEL[cat].toUpperCase()} ({items.length})
            </Typography.Text>
            <List
              size="small"
              dataSource={items}
              renderItem={(l) => (
                <List.Item
                  style={{
                    cursor: "pointer",
                    background: l.id === selectedId ? "#3a5a8c" : undefined,
                    padding: "6px 8px",
                    borderBottom: "1px solid #333",
                  }}
                  onClick={() => onSelect(l.id)}
                  actions={[
                    <Button key="eye" type="text" size="small" icon={isVisible(l) ? <EyeOutlined /> : <EyeInvisibleOutlined />} onClick={(e) => { e.stopPropagation(); onChangeLayer(l.id, { visible: !isVisible(l) }); }} />,
                    <Button key="up" type="text" size="small" icon={<ArrowUpOutlined />} onClick={(e) => { e.stopPropagation(); moveZ(l, 1); }} />,
                    <Button key="down" type="text" size="small" icon={<ArrowDownOutlined />} onClick={(e) => { e.stopPropagation(); moveZ(l, -1); }} />,
                    <Button key="del" type="text" size="small" danger icon={<DeleteOutlined />} onClick={(e) => { e.stopPropagation(); onDeleteLayer(l.id); }} />,
                  ]}
                >
                  <List.Item.Meta
                    avatar={<img src={`/api/files/${l.file}`} alt="" style={{ width: 36, height: 36, objectFit: "cover", borderRadius: 4 }} />}
                    title={<span style={{ fontSize: 13 }}>{l.id}</span>}
                    description={<span style={{ fontSize: 11 }}>z={l.z} · {l.w}×{l.h} · {isVisible(l) ? "tampil" : "sembunyi"}</span>}
                  />
                </List.Item>
              )}
            />
          </div>
        );
      })}

      <Typography.Text strong style={{ fontSize: 12, color: "#aaa" }}>TAMBAH LAYER DARI ASET</Typography.Text>
      <Space.Compact style={{ width: "100%", marginTop: 6 }}>
        <Select
          style={{ flex: 1 }}
          placeholder="Pilih gambar (assets/prepared)"
          value={addFile}
          onChange={(v) => {
            setAddFile(v);
            setAddCat(guessCategory(v));
          }}
          options={assets.map((a) => ({ value: a.file, label: a.file.split("/").pop() }))}
          showSearch
        />
      </Space.Compact>
      <Space style={{ marginTop: 8 }} wrap>
        <Select value={addCat} onChange={(v) => setAddCat(v)} options={Object.entries(CATEGORY_LABEL).map(([v, l]) => ({ value: v, label: l }))} />
        <Button
          type="primary"
          icon={<PlusOutlined />}
          disabled={!addFile}
          onClick={() => {
            if (!addFile) return;
            onAddLayer(addFile, addCat);
            setAddFile(undefined);
          }}
        >
          Tambah
        </Button>
      </Space>
      <div style={{ marginTop: 8 }}>
        <Input.TextArea
          rows={2}
          readOnly
          value="Tips: klik layer di canvas untuk memilih. Drag untuk geser, handle pojok kanan-bawah untuk resize (tahan Shift = proporsional)."
          style={{ fontSize: 12, background: "transparent", border: "none", color: "#888", padding: 0 }}
        />
      </div>
    </div>
  );
}
