"use client";
// Panel properti layer terpilih + info scene.
import { Button, Descriptions, InputNumber, Select, Space, Switch, Typography } from "antd";
import { DeleteOutlined } from "@ant-design/icons";
import { CATEGORY_LABEL, categoryOf, isVisible, type LayerCategory, type Scene, type SceneLayer } from "@/lib/scene";

interface Props {
  scene: Scene;
  layer: SceneLayer | null;
  onChangeLayer: (id: string, patch: Partial<SceneLayer>) => void;
  onDeleteLayer: (id: string) => void;
}

export default function PropertiesPanel({ scene, layer, onChangeLayer, onDeleteLayer }: Props) {
  if (!layer) {
    return (
      <div>
        <Typography.Text type="secondary">Pilih layer dulu (klik di canvas atau di daftar layer).</Typography.Text>
        <Descriptions size="small" column={1} style={{ marginTop: 12 }}>
          <Descriptions.Item label="Scene">{scene.name}</Descriptions.Item>
          <Descriptions.Item label="Frame">{scene.frames} frame @ {scene.fps} fps</Descriptions.Item>
          <Descriptions.Item label="Durasi">{scene.duration.toFixed(1)} dtk</Descriptions.Item>
          <Descriptions.Item label="Dialog">{scene.dialogue.length} segmen</Descriptions.Item>
          <Descriptions.Item label="Subtitle">{scene.subtitles.length} baris</Descriptions.Item>
          {scene.anchors && (
            <Descriptions.Item label="Anchor mulut">
              ({scene.anchors.mouth.center.x}, {scene.anchors.mouth.center.y})
            </Descriptions.Item>
          )}
        </Descriptions>
      </div>
    );
  }
  const num = (key: "x" | "y" | "w" | "h" | "z") => (
    <InputNumber
      value={layer[key]}
      style={{ width: "100%" }}
      onChange={(v) => onChangeLayer(layer.id, { [key]: typeof v === "number" ? Math.round(v) : 0 } as Partial<SceneLayer>)}
    />
  );
  return (
    <div>
      <Space direction="vertical" style={{ width: "100%" }} size="small">
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>ID</Typography.Text>
          <Typography.Text strong style={{ display: "block" }}>{layer.id}</Typography.Text>
        </div>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>Kategori</Typography.Text>
          <Select
            style={{ width: "100%" }}
            value={categoryOf(layer)}
            onChange={(v) => onChangeLayer(layer.id, { category: v as LayerCategory })}
            options={Object.entries(CATEGORY_LABEL).map(([v, l]) => ({ value: v, label: l }))}
          />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>X</Typography.Text>{num("x")}</div>
          <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>Y</Typography.Text>{num("y")}</div>
          <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>Lebar</Typography.Text>{num("w")}</div>
          <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>Tinggi</Typography.Text>{num("h")}</div>
          <div><Typography.Text type="secondary" style={{ fontSize: 12 }}>Z-order</Typography.Text>{num("z")}</div>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>Tampil</Typography.Text>
            <div><Switch checked={isVisible(layer)} onChange={(v) => onChangeLayer(layer.id, { visible: v })} /></div>
          </div>
        </div>
        <div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>File</Typography.Text>
          <Typography.Text code style={{ display: "block", wordBreak: "break-all", fontSize: 12 }}>{layer.file}</Typography.Text>
        </div>
        {categoryOf(layer) === "background" && (
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>File varian (mis. malam)</Typography.Text>
            <Typography.Text code style={{ display: "block", wordBreak: "break-all", fontSize: 12 }}>
              {layer.variant ?? "—"}
            </Typography.Text>
          </div>
        )}
        <Button danger icon={<DeleteOutlined />} onClick={() => onDeleteLayer(layer.id)}>
          Hapus layer
        </Button>
      </Space>
    </div>
  );
}
