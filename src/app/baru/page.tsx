"use client";
// Generate Baru — entry SEBELUM studio: judul + prompt + naskah,
// lima agen bekerja (perencana → penjaga → generator → penilai →
// timesheet), hasil dibuka di Studio lewat tombol "Buka di Studio".
import { useEffect, useState } from "react";
import StudioAgentsPanel from "@/components/StudioAgentsPanel";
import { Sec } from "@/components/ui";

export default function BaruPage() {
  const [keyConfigured, setKeyConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    fetch("/api/agent/plan")
      .then((r) => r.json())
      .then((d) => setKeyConfigured(Boolean(d.key_configured)))
      .catch(() => setKeyConfigured(false));
  }, []);

  return (
    <div className="wrap" style={{ display: "block" }}>
      <header>
        <h1>Generate Baru</h1>
        <p>
          Mulai dari naskah: lima agen merencanakan pose, menyusun prompt dari gambar dasar tokoh, men-generate yang
          belum ada, mereview hasilnya, lalu menyusun timesheet — seperti Manzai.
        </p>
      </header>
      <Sec title="Agen Studio" sub="orkestrator: perencana → penjaga → generator → penilai → timesheet">
        <StudioAgentsPanel keyConfigured={keyConfigured} />
      </Sec>
      <p className="foot">
        Suara: Gemini TTS • ElevenLabs — bentuk mulut: dari kerasnya suara per frame — gambar: 2 frame hold (1 gambar
        per 1/12 detik).
      </p>
    </div>
  );
}
