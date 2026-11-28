"use client";
// Daftar layer ala artefak "漫才セル編集室": baris per layer (urutan atas
// = paling depan), tombol mata untuk sembunyikan (baris meredup + mata
// tercoret), label layer terpilih berwarna kuning, plus slider
// "Urai layer" — digeser, gambar "meledak" jadi tampilan 3D miring.
// Tambah layer dari aset yang sudah disiapkan tetap tersedia di bawah.
import { useMemo, useState } from "react";
import { CATEGORY_LABEL, categoryOf, isVisible, type LayerCategory, type Scene, type SceneLayer } from "@/lib/scene";
import { RangeRow } from "@/components/ui";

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
  const [addFile, setAddFile] = useState<string>("");
  const [addCat, setAddCat] = useState<LayerCategory>("asset");

  // Urutan atas = paling depan (z besar dulu), seperti artefak.
  const ordered = useMemo(() => [...scene.layers].sort((a, b) => b.z - a.z), [scene.layers]);

  const moveZ = (l: SceneLayer, d: number) => onChangeLayer(l.id, { z: l.z + d });

  return (
    <div>
      {scene.layers.length === 0 && <p className="muted">Belum ada layer — tambah dari aset di bawah</p>}
      <div className="layers">
        {ordered.map((l) => {
          const hidden = !isVisible(l);
          const selected = l.id === selectedId;
          return (
            <div key={l.id} className={`ly${hidden ? " off" : ""}${selected ? " sel" : ""}`} onClick={() => onSelect(l.id)}>
              <em />
              <span className="nm">
                {l.id} · {CATEGORY_LABEL[categoryOf(l)]}
                <small>
                  z={l.z} · {l.w}×{l.h}
                  {hidden ? " · sembunyi" : ""}
                </small>
              </span>
              <button
                type="button"
                className="eye"
                title={hidden ? "Tampilkan" : "Sembunyikan"}
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeLayer(l.id, { visible: !isVisible(l) });
                }}
              >
                {hidden ? "🚫" : "👁"}
              </button>
              <button type="button" className="mini-btn" title="Naik" onClick={(e) => { e.stopPropagation(); moveZ(l, 1); }}>
                ↑
              </button>
              <button type="button" className="mini-btn" title="Turun" onClick={(e) => { e.stopPropagation(); moveZ(l, -1); }}>
                ↓
              </button>
              <button type="button" className="mini-btn danger" title="Hapus" onClick={(e) => { e.stopPropagation(); onDeleteLayer(l.id); }}>
                ✕
              </button>
            </div>
          );
        })}
      </div>

      <RangeRow
        label="Urai layer"
        value={explode.toFixed(2)}
        min={0}
        max={1}
        step={0.01}
        onChange={(v) => onExplodeChange?.(v)}
      />
      <p className="note">Geser ke 1.00: layer terpisah depan/belakang dengan outline kuning. Drag di canvas untuk memutar.</p>

      <label className="lbl">TAMBAH LAYER DARI ASET</label>
      <select
        className="fld"
        value={addFile}
        onChange={(e) => {
          setAddFile(e.target.value);
          setAddCat(guessCategory(e.target.value));
        }}
      >
        <option value="">Pilih gambar (assets/prepared)</option>
        {assets.map((a) => (
          <option key={a.file} value={a.file}>
            {a.file.split("/").pop()}
          </option>
        ))}
      </select>
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <select className="fld" value={addCat} onChange={(e) => setAddCat(e.target.value as LayerCategory)} style={{ flex: 1 }}>
          {Object.entries(CATEGORY_LABEL).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn primary"
          disabled={!addFile}
          onClick={() => {
            if (!addFile) return;
            onAddLayer(addFile, addCat);
            setAddFile("");
          }}
        >
          + Tambah
        </button>
      </div>
      <p className="note">Tips: klik layer di canvas untuk memilih. Drag untuk geser, handle pojok kanan-bawah untuk resize (tahan Shift = proporsional).</p>
    </div>
  );
}
