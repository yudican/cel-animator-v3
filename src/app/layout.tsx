import type { Metadata } from "next";
import TopNav from "@/components/TopNav";
import { ToastHost } from "@/components/ui";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cel Animator — Studio Animasi Cel",
  description: "Studio animasi 2D gaya anime: layer terpisah (background, aset, aktor), generator OpenAI, timesheet, dan render ffmpeg. Tanpa AI video generator.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@400;500;700;900&family=JetBrains+Mono:wght@500&display=swap"
        />
      </head>
      <body>
        <TopNav />
        <ToastHost />
        {children}
      </body>
    </html>
  );
}
