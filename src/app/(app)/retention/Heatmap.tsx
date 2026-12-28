"use client";
import Link from "next/link";
import { useState } from "react";
import { date, num } from "@/lib/format";
import { StatusBadge } from "@/components/ui";

interface Data {
  weeks: string[];
  asOfWeekIdx: number;
  rows: { id: number; name: string; status: string; firstShift: string | null; lastShift: string | null; org: string; weekly: { c: number; s: number }[] }[];
  max: number;
}

// Sequential single-hue ramp (light -> dark), binned so small differences stay readable.
const BINS = [0, 4, 10, 20, 40, 80, 140];
const binOf = (h: number) => (h <= 0 ? 0 : BINS.findIndex((b, i) => h > b && (i === BINS.length - 1 || h <= BINS[i + 1])) + 1);

export function Heatmap({ data }: { data: Data }) {
  const [hover, setHover] = useState<{ name: string; week: string; c: number; s: number } | null>(null);
  const [showFuture, setShowFuture] = useState(true);
  const lastIdx = showFuture ? data.weeks.length - 1 : data.asOfWeekIdx;
  const weeks = data.weeks.slice(0, lastIdx + 1);
  const cell = 12;
  return (
    <div>
      <div className="no-print mb-2 flex flex-wrap items-center gap-4 text-xs text-ink-2">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={showFuture} onChange={(e) => setShowFuture(e.target.checked)} /> Show scheduled weeks
        </label>
        <span className="flex items-center gap-1">
          Hours/week:
          {BINS.map((b, i) => (
            <span key={b} className="flex items-center gap-0.5">
              <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: `var(--heat-${Math.min(i, 6)})` }} />
              <span className="num">{i === 0 ? "0" : i === BINS.length - 1 ? `>${BINS[i - 1]}` : `≤${BINS[i]}`}</span>
            </span>
          ))}
        </span>
        <span className="min-h-[1.2em] text-ink">{hover ? `${hover.name} · week of ${date(hover.week)} · ${hover.c ? `${num(hover.c, 1)} h completed` : ""}${hover.s ? `${num(hover.s, 1)} h scheduled` : ""}${!hover.c && !hover.s ? "no hours" : ""}` : ""}</span>
      </div>
      <div className="overflow-auto" style={{ maxHeight: 560 }}>
        <table className="border-separate" style={{ borderSpacing: 2 }}>
          <thead className="sticky top-0 z-10 bg-surface">
            <tr>
              <th className="sticky left-0 z-20 bg-surface pr-2 text-left text-[11px] font-medium text-ink-2">Client</th>
              <th className="pr-2 text-left text-[11px] font-medium text-ink-2">Status</th>
              {weeks.map((w, i) => (
                <th key={w} className="p-0 text-[10px] font-normal text-muted" style={{ width: cell, minWidth: cell }}>
                  {w.slice(8, 10) <= "07" ? new Date(`${w}T00:00:00Z`).toLocaleDateString("en-US", { month: "narrow", timeZone: "UTC" }) : i === data.asOfWeekIdx ? "▾" : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.id}>
                <td className="sticky left-0 z-[5] max-w-[150px] truncate bg-surface pr-2 text-[12px]">
                  <Link href={`/clients?id=${r.id}`} className="hover:underline" title={`${r.name} · ${r.org} · first ${date(r.firstShift)} · last ${date(r.lastShift)}`}>
                    {r.name}
                  </Link>
                </td>
                <td className="whitespace-nowrap pr-2 text-[11px] text-ink-2">
                  <StatusBadge status={r.status} />
                </td>
                {r.weekly.slice(0, lastIdx + 1).map((w, i) => {
                  const future = i > data.asOfWeekIdx || (i === data.asOfWeekIdx && w.c === 0 && w.s > 0);
                  const bg = w.c > 0 ? `var(--heat-${Math.min(binOf(w.c), 6)})` : w.s > 0 ? "var(--heat-sched)" : "var(--heat-0)";
                  return (
                    <td
                      key={i}
                      onMouseEnter={() => setHover({ name: r.name, week: data.weeks[i], c: w.c, s: w.s })}
                      onMouseLeave={() => setHover(null)}
                      className="p-0"
                      style={{ width: cell, height: cell, background: bg, borderRadius: 2, outline: future && w.s > 0 ? "1px dashed var(--ink-2)" : undefined, outlineOffset: -1 }}
                    />
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
