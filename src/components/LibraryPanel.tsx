"use client";
// Asset Library — daftar aset yang bisa dipakai ulang tanpa generate baru.
// Kunci ala Manzai: c_<tokoh>_<pose>[__m_half|__m_open|__blink],
// ib_<kode>_<33|67>, h_<tokoh>_<pose>, plate_<lokasi>_<waktu>, prop_<nama>.
import { useCallback, useEffect, useState } from "react";
import { notify } from "@/components/ui";

export interface LibraryEntry {
  key: string;
  kind: "character" | "plate" | "prop";
  file: string;
  character?: string;
  pose?: string;
  variant?: string;
  location?: string;
  time?: string;
  name?: string;
  width: number;
  height: number;
  source: "seed" | "generated" | "upload";
  created_at: string;
}

export default function LibraryPanel() {
  const [entries, setEntries] = useState<LibraryEntry[]>([]);
  const [filter, setFilter] = useState<"semua" | "character" | "plate" | "prop">("semua");
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/library");
      const data = await res.json();
      if (res.ok) setEntries((data.entries ?? []) as LibraryEntry[]);
    } catch {
      // abaikan
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = entries.filter((e) => filter === "semua" || e.kind === filter);
  const counts = {
    character: entries.filter((e) => e.kind === "character").length,
    plate: entries.filter((e) => e.kind === "plate").length,
    prop: entries.filter((e) => e.kind === "prop").length,
  };

  return (
    <div>
      <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
        {entries.length} entri — {counts.character} tokoh · {counts.plate} latar · {counts.prop} properti. Generate selalu
        mengecek kunci di sini dulu; kalau sudah ada, OpenAI tidak dipanggil.
      </p>
      <div className="tabs" role="tablist">
        {(["semua", "character", "plate", "prop"] as const).map((f) => (
          <button key={f} type="button" className="btn small" aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === "semua" ? `Semua (${entries.length})` : f === "character" ? `Tokoh (${counts.character})` : f === "plate" ? `Latar (${counts.plate})` : `Properti (${counts.prop})`}
          </button>
        ))}
        <button type="button" className="btn small" onClick={() => { load(); notify("Library dimuat ulang", "ok"); }}>
          ↻ Muat ulang
        </button>
      </div>
      {!loaded && <p className="muted">Memuat library…</p>}
      {loaded && shown.length === 0 && <p className="muted">Belum ada entri untuk filter ini.</p>}
      <div className="layers">
        {shown.map((e) => (
          <div key={e.key} className="ly">
            <em />
            <span className="nm">
              {e.key}
              <small>
                {e.file} · {e.width}×{e.height} · {e.source}
              </small>
            </span>
            <img src={`/api/files/${e.file}`} alt={e.key} style={{ width: 48, height: 27, objectFit: "cover", borderRadius: 4 }} />
          </div>
        ))}
      </div>
      <p className="note">
        Latar digenerate TANPA tokoh (plate kosong) supaya bisa dipakai ulang; variasi waktu/cahaya lewat filter di kode,
        bukan generate ulang.
      </p>
    </div>
  );
}
