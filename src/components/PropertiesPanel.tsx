"use client";
// Panel properti layer terpilih + info scene.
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
        <p className="muted">Pilih layer dulu (klik di canvas atau di daftar layer).</p>
        <dl className="kv" style={{ marginTop: 12 }}>
          <dt>Scene</dt>
          <dd>{scene.name}</dd>
          <dt>Frame</dt>
          <dd>
            {scene.frames} frame @ {scene.fps} fps
          </dd>
          <dt>Durasi</dt>
          <dd>{scene.duration.toFixed(1)} dtk</dd>
          <dt>Dialog</dt>
          <dd>{scene.dialogue.length} segmen</dd>
          <dt>Subtitle</dt>
          <dd>{scene.subtitles.length} baris</dd>
          {scene.anchors && (
            <>
              <dt>Anchor mulut</dt>
              <dd>
                ({scene.anchors.mouth.center.x}, {scene.anchors.mouth.center.y})
              </dd>
            </>
          )}
        </dl>
      </div>
    );
  }
  const num = (key: "x" | "y" | "w" | "h" | "z") => (
    <input
      type="number"
      className="fld"
      value={layer[key]}
      onChange={(e) => onChangeLayer(layer.id, { [key]: Math.round(Number(e.target.value) || 0) } as Partial<SceneLayer>)}
    />
  );
  return (
    <div>
      <label className="lbl">ID</label>
      <strong>{layer.id}</strong>
      <label className="lbl">Kategori</label>
      <select className="fld" value={categoryOf(layer)} onChange={(e) => onChangeLayer(layer.id, { category: e.target.value as LayerCategory })}>
        {Object.entries(CATEGORY_LABEL).map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 4 }}>
        <div>
          <label className="lbl">X</label>
          {num("x")}
        </div>
        <div>
          <label className="lbl">Y</label>
          {num("y")}
        </div>
        <div>
          <label className="lbl">Lebar</label>
          {num("w")}
        </div>
        <div>
          <label className="lbl">Tinggi</label>
          {num("h")}
        </div>
        <div>
          <label className="lbl">Z-order</label>
          {num("z")}
        </div>
        <div>
          <label className="lbl">Tampil</label>
          <label className="tog" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={isVisible(layer)} onChange={(e) => onChangeLayer(layer.id, { visible: e.target.checked })} />
            Tampil
          </label>
        </div>
      </div>
      <label className="lbl">File</label>
      <code style={{ display: "block", wordBreak: "break-all", fontSize: 12 }}>{layer.file}</code>
      {categoryOf(layer) === "background" && (
        <>
          <label className="lbl">File varian (mis. malam)</label>
          <code style={{ display: "block", wordBreak: "break-all", fontSize: 12 }}>{layer.variant ?? "—"}</code>
        </>
      )}
      <button type="button" className="btn danger" style={{ marginTop: 12 }} onClick={() => onDeleteLayer(layer.id)}>
        Hapus layer
      </button>
    </div>
  );
}
