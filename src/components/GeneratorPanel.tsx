"use client";
// Generator gambar OpenAI (gpt-image-1.5): Background / Aktor / Aset.
// Hasil generate masuk assets/; aktor bisa dipotong transparan (rembg)
// lalu dijadikan layer. Key dibaca server dari env — panel ini tidak
// pernah melihat nilainya.
//
// HEMAT GPT IMAGE: sebelum generate, panel mengecek Asset Library
// (/api/library) berdasarkan kunci — tokoh+pose+varian atau lokasi+waktu.
// Kalau sudah ada, file library dipakai dan API OpenAI TIDAK dipanggil.
import { useState } from "react";
import type { LayerCategory } from "@/lib/scene";
import { notify } from "@/components/ui";

interface Props {
  keyConfigured: boolean | null;
  imageModel: string | null;
  onUseAsLayer: (file: string, category: LayerCategory) => void;
  onPrepAndUseAsLayer: (file: string) => Promise<void>;
  onAssetsChanged?: () => void;
}

type Kind = "background" | "actor" | "asset";

const KIND_LABEL: Record<Kind, string> = { background: "Background", actor: "Aktor", asset: "Aset" };
const KIND_HINT: Record<Kind, string> = {
  background: "Contoh: warung kopi pinggir jalan di pagi hari, suasana hangat, tanpa orang",
  actor: "Contoh: gadis penjual kopi, rambut pendek, apron cokelat, tersenyum, full body",
  asset: "Contoh: meja kayu kecil dengan dua gelas kopi panas",
};

/** Template prompt ChatGPT Image (aturan base "Studio Cel Dialog"):
 *  semua gambar 16:9 satu ukuran 1280×720, karakter PNG transparan
 *  dengan MULUT TUTUP. [DESKRIPSI] diganti isi gambar yang diinginkan. */
const CHATGPT_PROMPTS: { label: string; template: string }[] = [
  {
    label: "Karakter (PNG transparan, mulut tutup)",
    template:
      "Buatkan gambar karakter anime gaya POHON CERITA, full body, [DESKRIPSI], ekspresi netral, MULUT TERTUTUP (bibir rapat, jangan buka), berdiri tegak menghadap kamera, latar belakang transparan (PNG transparan, tanpa latar sama sekali), tanpa teks, tanpa watermark, kanvas 16:9 ukuran 1280×720, karakter memenuhi tinggi kanvas dengan kaki di tepi bawah.",
  },
  {
    label: "Latar (satu ruangan, 16:9)",
    template:
      "Buatkan gambar latar anime gaya POHON CERITA, [DESKRIPSI], SATU ruangan yang koheren dengan satu garis lantai, tanpa orang, tanpa teks, tanpa watermark, rasio 16:9 ukuran 1280×720, warna hangat, detail interior lengkap (mebel, jendela, lampu).",
  },
];

function slug(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "tanpa-nama";
}

/** Kunci library ala Manzai dari isian panel. */
export function libraryKeyFor(kind: Kind, o: { character: string; pose: string; variant: string; location: string; time: string; name: string }): string {
  if (kind === "background") return `plate_${slug(o.location)}_${slug(o.time)}`;
  if (kind === "actor") return `c_${slug(o.character)}_${slug(o.pose)}${o.variant === "base" ? "" : `__${o.variant}`}`;
  return `prop_${slug(o.name)}`;
}

export default function GeneratorPanel({ keyConfigured, imageModel, onUseAsLayer, onPrepAndUseAsLayer, onAssetsChanged }: Props) {
  const [kind, setKind] = useState<Kind>("background");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [prepping, setPrepping] = useState(false);
  const [result, setResult] = useState<{ file: string; url: string; reused?: boolean } | null>(null);
  const [uploadKind, setUploadKind] = useState<Kind>("actor");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  // Isian kunci library
  const [character, setCharacter] = useState("");
  const [pose, setPose] = useState("key");
  const [variant, setVariant] = useState("base");
  const [location, setLocation] = useState("");
  const [time, setTime] = useState("siang");
  const [assetName, setAssetName] = useState("");

  const key = libraryKeyFor(kind, { character, pose, variant, location, time, name: assetName });

  const upload = async () => {
    if (!uploadFile) {
      notify("Pilih file gambar dulu", "warn");
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", uploadFile);
      fd.append("category", uploadKind);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Upload gagal (HTTP ${res.status})`);
      onUseAsLayer(data.file as string, uploadKind);
      onAssetsChanged?.();
      notify(`Aset "${uploadFile.name}" diunggah & dinormalisasi ke panggung 1280×720`, "ok");
      setUploadFile(null);
    } catch (e) {
      notify(e instanceof Error ? e.message : "Upload gagal", "err");
    } finally {
      setUploading(false);
    }
  };

  const generate = async () => {
    if (prompt.trim().length < 3) {
      notify("Tulis prompt dulu (minimal 3 karakter)", "warn");
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      // 1) Cek library dulu — kalau sudah ada, JANGAN panggil OpenAI.
      const look = await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "lookup", key }),
      });
      const lookData = await look.json();
      if (look.ok && lookData.hit) {
        const file = lookData.entry.file as string;
        setResult({ file, url: `/api/files/${file}`, reused: true });
        notify(`Dipakai dari Library (${key}) — tidak generate ulang, hemat 1 panggilan GPT Image`, "ok");
        return;
      }
      // 2) Belum ada — generate, server mendaftarkan hasilnya ke library.
      const res = await fetch("/api/generate/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          prompt,
          libraryKey: key,
          library:
            kind === "background"
              ? { kind: "plate", location: location || undefined, time }
              : kind === "actor"
                ? { kind: "character", character: character || undefined, pose, variant }
                : { kind: "prop", name: assetName || undefined },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Generate gagal (HTTP ${res.status})`);
      setResult({ file: data.file, url: data.url, reused: Boolean(data.reused) });
      notify(data.reused ? `Dipakai dari Library (${key}) — tidak generate ulang` : "Gambar berhasil di-generate & didaftarkan ke Library", "ok");
    } catch (e) {
      notify(e instanceof Error ? e.message : "Generate gagal", "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {keyConfigured === false && (
        <div className="alert warn">
          <strong>API key OpenAI belum diatur.</strong> Generator tidak bisa jalan tanpa key. Atur di panel Semapod →
          deployment cel-animator-v3 → ENV → tambah OPENAI_API_KEY (nilai key OpenAI kamu), lalu restart deployment. Key
          tidak pernah disimpan di repo ini.
        </div>
      )}
      <div className="tabs" role="tablist">
        {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
          <button key={k} type="button" className="btn small" aria-pressed={kind === k} onClick={() => setKind(k)}>
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <textarea className="fld" rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={KIND_HINT[kind]} />

      <p style={{ fontSize: 13, margin: "8px 0 0" }}>
        <strong>Kunci Library</strong> <span className="muted">(dicek dulu sebelum generate — kalau sudah ada, tidak panggil OpenAI)</span>
      </p>
      {kind === "background" && (
        <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
          <input className="fld" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Lokasi, mis. warung" style={{ flex: 2 }} />
          <select className="fld" value={time} onChange={(e) => setTime(e.target.value)} style={{ flex: 1 }}>
            {["siang", "sore", "malam", "hujan"].map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      )}
      {kind === "actor" && (
        <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
          <input className="fld" value={character} onChange={(e) => setCharacter(e.target.value)} placeholder="Nama tokoh, mis. sari" style={{ flex: 2 }} />
          <select className="fld" value={pose} onChange={(e) => setPose(e.target.value)} style={{ flex: 1 }}>
            {["key", "delight", "hmm", "point", "turn", "tsk"].map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select className="fld" value={variant} onChange={(e) => setVariant(e.target.value)} style={{ flex: 1 }}>
            {[
              { v: "base", l: "mulut tutup" },
              { v: "m_half", l: "mulut ½" },
              { v: "m_open", l: "mulut buka" },
              { v: "blink", l: "kedip" },
            ].map((o) => (
              <option key={o.v} value={o.v}>
                {o.l}
              </option>
            ))}
          </select>
        </div>
      )}
      {kind === "asset" && (
        <input className="fld" value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="Nama aset, mis. kucing-oranye" style={{ marginTop: 6 }} />
      )}
      <p className="note">
        Kunci: <code>{key}</code> — latar digenerate TANPA tokoh (plate kosong) supaya bisa dipakai ulang; variasi
        waktu/cahaya lewat filter, bukan generate ulang.
      </p>
      <p className="note">
        Model {imageModel ?? "gpt-image-1.5"}. Background dihasilkan tanpa orang (1536×1024), aktor full-body latar polos
        (1024×1536), aset satu objek (1024×1024).
      </p>
      <button type="button" className="btn primary" disabled={busy || keyConfigured === false} onClick={generate} style={{ width: "100%", justifyContent: "center" }}>
        {busy ? "Generate…" : `Generate ${KIND_LABEL[kind]}`}
      </button>

      {result && (
        <div style={{ marginTop: 10 }}>
          <img src={result.url} alt={result.file} style={{ width: "100%", borderRadius: 8 }} />
          {result.reused && <p className="note">♻ Dipakai ulang dari Library — tidak ada panggilan GPT Image.</p>}
          <code style={{ display: "block", wordBreak: "break-all", fontSize: 12, marginTop: 6 }}>{result.file}</code>
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            {kind === "actor" ? (
              <>
                <button
                  type="button"
                  className="btn primary"
                  disabled={prepping}
                  onClick={async () => {
                    setPrepping(true);
                    try {
                      await onPrepAndUseAsLayer(result.file);
                      notify("Aktor dipotong transparan dan ditambah sebagai layer", "ok");
                    } catch (e) {
                      notify(e instanceof Error ? e.message : "Prep gagal", "err");
                    } finally {
                      setPrepping(false);
                    }
                  }}
                >
                  {prepping ? "Memotong…" : "Potong transparan & jadikan layer"}
                </button>
                <button type="button" className="btn" onClick={() => onUseAsLayer(result.file, "actor")}>
                  Jadikan layer (tanpa potong)
                </button>
              </>
            ) : (
              <button type="button" className="btn primary" onClick={() => onUseAsLayer(result.file, kind)}>
                Jadikan layer {KIND_LABEL[kind]}
              </button>
            )}
          </div>
          {kind === "actor" && (
            <p className="note">
              Aktor baru tanpa anchor wajah tampil tanpa part mulut/mata (lip-sync butuh anchor — pakai menu &quot;Potong
              transparan&quot; lalu tentukan anchor di panel Aktor). Gerakan napas + kamera tetap jalan.
            </p>
          )}
        </div>
      )}

      <p style={{ fontSize: 13, margin: "14px 0 0" }}>
        <strong>Unggah aset sendiri</strong>
      </p>
      <p className="muted" style={{ fontSize: 12, margin: "4px 0" }}>
        Pakai gambarmu sendiri (bukan generate AI). Aktor/aset yang tidak transparan dipotong otomatis; kalau pemotongan
        gagal, gambar tidak dipakai sebagai aktor. Semua gambar dinormalisasi ke panggung 16:9 1280×720.
      </p>
      <div className="tabs" role="tablist">
        {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
          <button key={k} type="button" className="btn small" aria-pressed={uploadKind === k} onClick={() => setUploadKind(k)}>
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <input className="fld" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)} />
      {uploadFile && (
        <p style={{ fontSize: 12, margin: "4px 0" }}>
          {uploadFile.name} ({Math.round(uploadFile.size / 1024)} KB)
        </p>
      )}
      <button type="button" className="btn primary" disabled={uploading || !uploadFile} onClick={upload} style={{ width: "100%", justifyContent: "center", marginTop: 8 }}>
        {uploading ? "Mengunggah…" : `Unggah & jadikan layer ${KIND_LABEL[uploadKind]}`}
      </button>

      <p style={{ fontSize: 13, margin: "14px 0 0" }}>
        <strong>Prompt untuk ChatGPT Image</strong>
      </p>
      <p className="muted" style={{ fontSize: 12, margin: "4px 0" }}>
        Salin template ini ke ChatGPT Image untuk membuat gambar yang sesuai aturan base: semua 16:9 1280×720, karakter
        PNG transparan dengan mulut tutup. Ganti [DESKRIPSI] dengan isi gambarmu.
      </p>
      {CHATGPT_PROMPTS.map((p) => (
        <div key={p.label} style={{ marginTop: 8 }}>
          <strong style={{ fontSize: 12 }}>{p.label}</strong>
          <textarea className="fld" rows={4} readOnly value={p.template} style={{ fontSize: 12, marginTop: 4 }} />
          <button
            type="button"
            className="btn small"
            style={{ marginTop: 4 }}
            onClick={() => {
              navigator.clipboard?.writeText(p.template).then(
                () => notify("Prompt disalin", "ok"),
                () => notify("Gagal menyalin", "err"),
              );
            }}
          >
            Salin prompt
          </button>
        </div>
      ))}
    </div>
  );
}
