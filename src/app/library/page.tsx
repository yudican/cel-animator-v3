// Asset Library — halaman sendiri: daftar aset yang bisa dipakai ulang
// tanpa generate baru (hemat GPT Image — cek dulu, generate belakangan).
import LibraryPanel from "@/components/LibraryPanel";
import { Sec } from "@/components/ui";

export default function LibraryPage() {
  return (
    <div className="wrap" style={{ display: "block" }}>
      <header>
        <h1>Asset Library</h1>
        <p>
          Hemat GPT Image — cek dulu, generate belakangan. Satu gambar dibuat sekali, dipakai di banyak episode.
        </p>
      </header>
      <Sec title="Asset Library" sub="hemat GPT Image — cek dulu, generate belakangan">
        <LibraryPanel />
      </Sec>
    </div>
  );
}
