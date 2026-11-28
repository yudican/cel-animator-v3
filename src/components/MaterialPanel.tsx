"use client";
// Panel Material ala artefak: kartu aset — ketuk untuk tambah sebagai
// layer paling atas. Bila sudah ditambah, muncul tombol "Hapus semua <nama>".
import { Button, Empty, Typography } from "antd";
import type { Scene, SceneLayer } from "@/lib/scene";
import type { AssetItem } from "@/components/LayerPanel";

interface Props {
  materials: AssetItem[];
  scene: Scene;
  onAddLayer: (file: string, category: "asset") => void;
  onRemoveLayers: (ids: string[]) => void;
}

function materialName(file: string): string {
  const base = file.split("/").pop()?.replace(/\.[^.]+$/, "") ?? file;
  return base.replace(/^(prop|asset)[-_]/, "").replace(/[-_]/g, " ");
}

export default function MaterialPanel({ materials, scene, onAddLayer, onRemoveLayers }: Props) {
  // Layer yang berasal dari material (cocokkan file).
  const addedByMaterial = new Map<string, SceneLayer[]>();
  for (const l of scene.layers) {
    const m = materials.find((a) => a.file === l.file);
    if (m) {
      const list = addedByMaterial.get(m.file) ?? [];
      list.push(l);
      addedByMaterial.set(m.file, list);
    }
  }

  if (materials.length === 0) {
    return (
      <Empty
        description={
          <span>
            Belum ada material. Generate aset lewat tab Generate (jenis Aset) — hasilnya muncul di sini setelah
            dipotong transparan.
          </span>
        }
      />
    );
  }
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {materials.map((m) => {
          const added = addedByMaterial.get(m.file) ?? [];
          return (
            <div key={m.file}>
              <button
                type="button"
                onClick={() => onAddLayer(m.file, "asset")}
                title={`Tambah ${materialName(m.file)} sebagai layer`}
                style={{
                  padding: 0,
                  border: "1px solid #444",
                  borderRadius: 6,
                  overflow: "hidden",
                  cursor: "pointer",
                  background: "#27272a",
                  width: "100%",
                }}
              >
                <img
                  src={`/api/files/${m.file}`}
                  alt={materialName(m.file)}
                  style={{ width: "100%", aspectRatio: "1/1", objectFit: "contain", display: "block" }}
                />
              </button>
              <Typography.Text style={{ fontSize: 11, display: "block", textAlign: "center", marginTop: 2 }}>
                {materialName(m.file)}
                {added.length > 0 ? ` (${added.length})` : ""}
              </Typography.Text>
            </div>
          );
        })}
      </div>
      {[...addedByMaterial.entries()].map(([file, layers]) => (
        <Button
          key={file}
          danger
          size="small"
          style={{ marginTop: 8 }}
          onClick={() => onRemoveLayers(layers.map((l) => l.id))}
        >
          Hapus semua {materialName(file)}
        </Button>
      ))}
      <Typography.Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 8 }}>
        Ketuk kartu untuk menambah sebagai layer paling atas.
      </Typography.Text>
    </div>
  );
}
