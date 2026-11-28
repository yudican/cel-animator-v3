"use client";
// Primitif UI pengganti Ant Design — semua bergaya Manzai (.btn/.sec/.fld).
// Toast: pengganti antd `message` (success/error/warning).
import { useEffect, useState, type ReactNode } from "react";

export type ToastKind = "ok" | "err" | "warn" | "info";
interface ToastItem {
  id: number;
  kind: ToastKind;
  text: string;
}

let seq = 0;
const listeners = new Set<(t: ToastItem) => void>();

/** Tampilkan toast dari mana saja (pengganti message.success/error/warning). */
export function notify(text: string, kind: ToastKind = "info") {
  const t: ToastItem = { id: ++seq, kind, text };
  listeners.forEach((fn) => fn(t));
}

/** Host toast — pasang sekali di root halaman. */
export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    const fn = (t: ToastItem) => {
      setItems((cur) => [...cur, t]);
      window.setTimeout(() => setItems((cur) => cur.filter((x) => x.id !== t.id)), 4500);
    };
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.kind === "err" ? "err" : t.kind === "warn" ? "warn" : ""}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Panel .sec ala Manzai. */
export function Sec({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="sec">
      <h3>
        {title}
        {sub ? <small>{sub}</small> : null}
      </h3>
      {children}
    </div>
  );
}

/** Slider ala Manzai (label + nilai mono + range). */
export function RangeRow({
  label,
  value,
  min,
  max,
  step = 1,
  hue = false,
  onChange,
}: {
  label: string;
  value: string;
  min: number;
  max: number;
  step?: number;
  hue?: boolean;
  onChange: (v: number) => void;
}) {
  const num = Number(value.replace(/[^0-9.\-]/g, "")) || 0;
  const pct = ((num - min) / (max - min)) * 100;
  return (
    <div className="ctl">
      <div className="row">
        <label>{label}</label>
        <span className="val">{value}</span>
      </div>
      <input
        type="range"
        className={hue ? "hue" : undefined}
        min={min}
        max={max}
        step={step}
        value={num}
        style={{ ["--p" as string]: `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}
