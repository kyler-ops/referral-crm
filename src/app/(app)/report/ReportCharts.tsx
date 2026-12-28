"use client";
// Fixed-size charts for the printable report (no ResponsiveContainer, so they
// render server-side and print exactly as laid out).
import { Bar, BarChart, CartesianGrid, XAxis, YAxis, LabelList } from "recharts";
import type { RevenueSeries } from "@/lib/model/stats";
import { moneyCompact, monthLabel } from "@/lib/format";
import { colorFor } from "@/components/charts/RevenueChart";

export function PrintRevenueChart({ rows, series, width = 940 }: { rows: Record<string, number | string>[]; series: RevenueSeries[]; width?: number }) {
  const data = rows.map((r) => ({ ...r, __total: series.reduce((a, s) => a + (r[s.key] as number), 0) + (r.projected as number) }));
  return (
    <div className="avoid-break">
      <BarChart id="report-revenue" width={width} height={260} data={data} margin={{ top: 18, right: 8, bottom: 0, left: 8 }} barCategoryGap="28%">
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="month" tickFormatter={monthLabel} tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} />
        <YAxis tickFormatter={moneyCompact} tickLine={false} axisLine={false} width={56} />
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} stackId="a" fill={colorFor(s, i)} stroke="var(--surface)" strokeWidth={1} maxBarSize={30} isAnimationActive={false} />
        ))}
        <Bar dataKey="projected" stackId="a" fill="var(--ink)" fillOpacity={0.06} stroke="var(--ink-2)" strokeWidth={1} strokeDasharray="3 2" radius={[4, 4, 0, 0]} maxBarSize={30} isAnimationActive={false}>
          <LabelList dataKey="__total" position="top" formatter={(v: number) => (v > 0 ? moneyCompact(v) : "")} style={{ fontSize: 10, fill: "var(--ink-2)" }} />
        </Bar>
      </BarChart>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-2">
        {series.map((s, i) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: colorFor(s, i) }} />
            {s.name} <span className="text-muted">{moneyCompact(s.total)}</span>
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm border border-dashed border-ink-2" />
          Scheduled (projected)
        </li>
      </ul>
    </div>
  );
}

export function PrintTenureChart({ rows }: { rows: { bucket: string; ongoing: number; ended: number }[] }) {
  return (
    <div>
      <BarChart id="report-tenure" width={440} height={170} data={rows} margin={{ top: 14, right: 4, bottom: 0, left: 0 }} barCategoryGap="30%">
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="bucket" tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} />
        <YAxis allowDecimals={false} width={26} tickLine={false} axisLine={false} />
        <Bar dataKey="ongoing" stackId="t" fill="var(--s1)" stroke="var(--surface)" strokeWidth={1} maxBarSize={24} isAnimationActive={false} />
        <Bar dataKey="ended" stackId="t" fill="var(--s2)" stroke="var(--surface)" strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
      </BarChart>
      <div className="mt-1 flex gap-4 text-[11px] text-ink-2">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "var(--s1)" }} /> Ongoing
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "var(--s2)" }} /> Ended (churned)
        </span>
      </div>
    </div>
  );
}

export function PrintButton() {
  return (
    <div className="no-print flex flex-wrap justify-end gap-2">
      <a href="/api/snapshot" className="rounded-md border border-line px-3 py-1.5 text-xs font-medium text-ink-2 hover:bg-surface-2" title="One .html file with all pages, filters and client details. Opens by double-click, offline. Read-only snapshot.">
        Download interactive file
      </a>
      <button onClick={() => window.print()} className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white">
        Save as PDF / Print
      </button>
    </div>
  );
}
