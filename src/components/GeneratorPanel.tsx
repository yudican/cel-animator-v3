"use client";
// Generator gambar OpenAI (gpt-image-1): Background / Aktor / Aset.
// Hasil generate masuk assets/; aktor bisa dipotong transparan (rembg)
// lalu dijadikan layer. Key dibaca server dari env — panel ini tidak
// pernah melihat nilainya.
import { useState } from "react";
import { Alert, Button, Image, Input, Segmented, Space, Typography, message } from "antd";
import type { LayerCategory } from "@/lib/scene";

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

export default function GeneratorPanel({ keyConfigured, imageModel, onUseAsLayer, onPrepAndUseAsLayer, onAssetsChanged }: Props) {
  const [kind, setKind] = useState<Kind>("background");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [prepping, setPrepping] = useState(false);
  const [result, setResult] = useState<{ file: string; url: string } | null>(null);
  const [uploadKind, setUploadKind] = useState<Kind>("actor");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const upload = async () => {
    if (!uploadFile) {
      message.warning("Pilih file gambar dulu");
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
      message.success(`Aset "${uploadFile.name}" diunggah & dinormalisasi ke panggung 1280×720`);
      setUploadFile(null);
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Upload gagal");
    } finally {
      setUploading(false);
    }
  };

  const generate = async () => {
    if (prompt.trim().length < 3) {
      message.warning("Tulis prompt dulu (minimal 3 karakter)");
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/generate/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, prompt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Generate gagal (HTTP ${res.status})`);
      setResult({ file: data.file, url: data.url });
      message.success("Gambar berhasil di-generate");
    } catch (e) {
      message.error(e instanceof Error ? e.message : "Generate gagal");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Space direction="vertical" style={{ width: "100%" }} size="small">
      {keyConfigured === false && (
        <Alert
          type="warning"
          showIcon
          message="API key OpenAI belum diatur"
          description="Generator tidak bisa jalan tanpa key. Atur di panel Semapod → deployment cel-animator-v3 → ENV → tambah OPENAI_API_KEY (nilai key OpenAI kamu), lalu restart deployment. Key tidak pernah disimpan di repo ini."
        />
      )}
      <Segmented
        options={[
          { label: "Background", value: "background" },
          { label: "Aktor", value: "actor" },
          { label: "Aset", value: "asset" },
        ]}
        value={kind}
        onChange={(v) => setKind(v as Kind)}
        block
      />
      <Input.TextArea
        rows={4}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder={KIND_HINT[kind]}
      />
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Model {imageModel ?? "gpt-image-1.5"}. Background dihasilkan tanpa orang (1536×1024), aktor full-body latar polos (1024×1536), aset satu objek (1024×1024).
      </Typography.Text>
      <Button type="primary" loading={busy} disabled={keyConfigured === false} onClick={generate} block>
        Generate {KIND_LABEL[kind]}
      </Button>

      {result && (
        <div>
          <Image src={result.url} alt={result.file} style={{ width: "100%", borderRadius: 8 }} />
          <Typography.Text code style={{ display: "block", wordBreak: "break-all", fontSize: 12, marginTop: 6 }}>
            {result.file}
          </Typography.Text>
          <Space style={{ marginTop: 8 }} wrap>
            {kind === "actor" ? (
              <>
                <Button
                  type="primary"
                  loading={prepping}
                  onClick={async () => {
                    setPrepping(true);
                    try {
                      await onPrepAndUseAsLayer(result.file);
                      message.success("Aktor dipotong transparan dan ditambah sebagai layer");
                    } catch (e) {
                      message.error(e instanceof Error ? e.message : "Prep gagal");
                    } finally {
                      setPrepping(false);
                    }
                  }}
                >
                  Potong transparan & jadikan layer
                </Button>
                <Button onClick={() => onUseAsLayer(result.file, "actor")}>Jadikan layer (tanpa potong)</Button>
              </>
            ) : (
              <Button type="primary" onClick={() => onUseAsLayer(result.file, kind)}>
                Jadikan layer {KIND_LABEL[kind]}
              </Button>
            )}
          </Space>
          {kind === "actor" && (
            <Typography.Text type="secondary" style={{ display: "block", fontSize: 12, marginTop: 6 }}>
              Aktor baru tanpa anchor wajah tampil tanpa part mulut/mata (lip-sync butuh anchor — pakai menu
              "Potong transparan" lalu tentukan anchor di panel Aktor). Gerakan napas + kamera tetap jalan.
            </Typography.Text>
          )}
        </div>
      )}

      <Typography.Text strong style={{ display: "block", marginTop: 12, fontSize: 13 }}>
        Unggah aset sendiri
      </Typography.Text>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Pakai gambarmu sendiri (bukan generate AI). Aktor/aset yang tidak transparan dipotong otomatis; kalau
        pemotongan gagal, gambar tidak dipakai sebagai aktor. Semua gambar dinormalisasi ke panggung 16:9 1280×720.
      </Typography.Text>
      <Segmented
        options={[
          { label: "Background", value: "background" },
          { label: "Aktor", value: "actor" },
          { label: "Aset", value: "asset" },
        ]}
        value={uploadKind}
        onChange={(v) => setUploadKind(v as Kind)}
        block
      />
      <Input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
      />
      {uploadFile && (
        <Typography.Text style={{ fontSize: 12 }}>{uploadFile.name} ({Math.round(uploadFile.size / 1024)} KB)</Typography.Text>
      )}
      <Button type="primary" loading={uploading} disabled={!uploadFile} onClick={upload} block>
        Unggah & jadikan layer {KIND_LABEL[uploadKind]}
      </Button>

      <Typography.Text strong style={{ display: "block", marginTop: 12, fontSize: 13 }}>
        Prompt untuk ChatGPT Image
      </Typography.Text>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Salin template ini ke ChatGPT Image untuk membuat gambar yang sesuai aturan base: semua 16:9 1280×720,
        karakter PNG transparan dengan mulut tutup. Ganti [DESKRIPSI] dengan isi gambarmu.
      </Typography.Text>
      {CHATGPT_PROMPTS.map((p) => (
        <div key={p.label}>
          <Typography.Text strong style={{ fontSize: 12 }}>{p.label}</Typography.Text>
          <Input.TextArea rows={4} readOnly value={p.template} style={{ fontSize: 12, marginTop: 4 }} />
          <Button
            size="small"
            style={{ marginTop: 4 }}
            onClick={() => {
              navigator.clipboard?.writeText(p.template).then(
                () => message.success("Prompt disalin"),
                () => message.error("Gagal menyalin"),
              );
            }}
          >
            Salin prompt
          </Button>
        </div>
      ))}
    </Space>
  );
}
