"use client";
// Daftar layer ala artefak "漫才セル編集室": baris per layer (urutan atas
// = paling depan), tombol mata untuk sembunyikan (baris meredup + mata
// tercoret), label layer terpilih berwarna kuning, plus slider
// "Urai layer" — digeser, gambar "meledak" jadi tampilan 3D miring.
// Tambah layer dari aset yang sudah disiapkan tetap tersedia di bawah.
import { useMemo, useState } from "react";
import { Button, Empty, Input, List, Select, Slider, Space, Typography } from "antd";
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
  explode?: number;
  onExplodeChange?: (v: number) => void;
}

function guessCategory(file: string): LayerCategory {
  const base = file.split("/").pop() ?? "";
  if (/^bg[-_]/.test(base)) return "background";
  if (/^char[-_]/.test(base) || /cutout/.test(base)) return "actor";
  return "asset";
}

export default function LayerPanel({ scene, selectedId, assets, onSelect, onChangeLayer, onDeleteLayer, onAddLayer, explode = 0, onExplodeChange }: Props) {
  const [addFile, setAddFile] = useState<string | undefined>(undefined);
  const [addCat, setAddCat] = useState<LayerCategory>("asset");

  // Urutan atas = paling depan (z besar dulu), seperti artefak.
  const ordered = useMemo(() => [...scene.layers].sort((a, b) => b.z - a.z), [scene.layers]);

  const moveZ = (l: SceneLayer, d: number) => onChangeLayer(l.id, { z: l.z + d });

  return (
    <div>
      {scene.layers.length === 0 && <Empty description="Belum ada layer — tambah dari aset di bawah" />}
      <List
        size="small"
        dataSource={ordered}
        renderItem={(l) => {
          const hidden = !isVisible(l);
          const selected = l.id === selectedId;
          return (
            <List.Item
              style={{
                cursor: "pointer",
                background: selected ? "#3f3f0a" : undefined,
                borderLeft: selected ? "3px solid #facc15" : "3px solid transparent",
                padding: "6px 8px",
                borderBottom: "1px solid #333",
                opacity: hidden ? 0.45 : 1,
              }}
              onClick={() => onSelect(l.id)}
              actions={[
                <Button key="eye" type="text" size="small" icon={hidden ? <EyeInvisibleOutlined /> : <EyeOutlined />} onClick={(e) => { e.stopPropagation(); onChangeLayer(l.id, { visible: !isVisible(l) }); }} />,
                <Button key="up" type="text" size="small" icon={<ArrowUpOutlined />} onClick={(e) => { e.stopPropagation(); moveZ(l, 1); }} />,
                <Button key="down" type="text" size="small" icon={<ArrowDownOutlined />} onClick={(e) => { e.stopPropagation(); moveZ(l, -1); }} />,
                <Button key="del" type="text" size="small" danger icon={<DeleteOutlined />} onClick={(e) => { e.stopPropagation(); onDeleteLayer(l.id); }} />,
              ]}
            >
              <List.Item.Meta
                avatar={<img src={`/api/files/${l.file}`} alt="" style={{ width: 36, height: 36, objectFit: "cover", borderRadius: 4 }} />}
                title={
                  <span style={{ fontSize: 13, color: selected ? "#facc15" : undefined, fontWeight: selected ? 700 : undefined }}>
                    {l.id} · {CATEGORY_LABEL[categoryOf(l)]}
                  </span>
                }
                description={<span style={{ fontSize: 11 }}>z={l.z} · {l.w}×{l.h}{hidden ? " · sembunyi" : ""}</span>}
              />
            </List.Item>
          );
        }}
      />

      <div style={{ marginTop: 12 }}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Urai layer — {explode.toFixed(2)}
        </Typography.Text>
        <Slider
          min={0}
          max={1}
          step={0.01}
          value={explode}
          onChange={(v) => onExplodeChange?.(v)}
        />
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          Geser ke 1.00: layer terpisah depan/belakang dengan outline kuning. Drag di canvas untuk memutar.
        </Typography.Text>
      </div>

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
