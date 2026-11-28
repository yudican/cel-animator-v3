import type { Metadata } from "next";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { ConfigProvider, theme } from "antd";
import idID from "antd/locale/id_ID";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cel Animator — Studio Animasi Cel",
  description: "Studio animasi 2D gaya anime: layer terpisah (background, aset, aktor), generator OpenAI, timesheet, dan render ffmpeg.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>
        <AntdRegistry>
          <ConfigProvider
            theme={{
              algorithm: theme.darkAlgorithm,
              token: {
                // Aksen kuning ala artefak "漫才セル編集室".
                colorPrimary: "#eab308",
                colorLink: "#facc15",
              },
            }}
            locale={idID}
          >
            {children}
          </ConfigProvider>
        </AntdRegistry>
      </body>
    </html>
  );
}
