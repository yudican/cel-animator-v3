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
}

type Kind = "background" | "actor" | "asset";

const KIND_LABEL: Record<Kind, string> = { background: "Background", actor: "Aktor", asset: "Aset" };
const KIND_HINT: Record<Kind, string> = {
  background: "Contoh: warung kopi pinggir jalan di pagi hari, suasana hangat, tanpa orang",
  actor: "Contoh: gadis penjual kopi, rambut pendek, apron cokelat, tersenyum, full body",
  asset: "Contoh: meja kayu kecil dengan dua gelas kopi panas",
};

export default function GeneratorPanel({ keyConfigured, imageModel, onUseAsLayer, onPrepAndUseAsLayer }: Props) {
  const [kind, setKind] = useState<Kind>("background");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [prepping, setPrepping] = useState(false);
  const [result, setResult] = useState<{ file: string; url: string } | null>(null);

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
              Catatan: aktor baru tampil tanpa part mulut/mata (lip-sync butuh anchor wajah — baru scene demo yang punya). Gerakan napas + kamera tetap jalan.
            </Typography.Text>
          )}
        </div>
      )}
    </Space>
  );
}
