"use client";
// Navigasi atas bersama — Studio | Generate Baru | Library.
// Dipakai semua halaman lewat root layout. Gaya Manzai yang sama
// (gelap + aksen kuning), tanpa Ant Design, tanpa library baru.
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Studio" },
  { href: "/baru", label: "Generate Baru" },
  { href: "/library", label: "Library" },
] as const;

export default function TopNav() {
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
  return (
    <nav className="topnav" aria-label="Navigasi utama">
      <span className="topnav-brand">Cel Animator</span>
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={isActive(l.href) ? "page" : undefined}
          className={isActive(l.href) ? "active" : undefined}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
