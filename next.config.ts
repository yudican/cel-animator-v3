import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Aset gambar scene dimuat lewat /api/files (bukan next/image).
  images: { unoptimized: true },
};

export default nextConfig;
