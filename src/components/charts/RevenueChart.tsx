"use client";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { RevenueSeries } from "@/lib/model/stats";
import { money, moneyCompact, monthLabel } from "@/lib/format";

export const SLOT_VARS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)"];
export const colorFor = (s: { kind: string }, i: number) => (s.kind === "other" ? "var(--s-other)" : s.kind === "unattributed" ? "var(--s-unattr)" : SLOT_VARS[i % SLOT_VARS.length]);

interface Data {
  rows: Record<string, number | string>[];
  series: RevenueSeries[];
}

export function RevenueChart({ byOrg, byCategory, asOfMonth }: { byOrg: Data; byCategory: Data; asOfMonth: string }) {
  const [mode, setMode] = useState<"org" | "category">("org");
  const [view, setView] = useState<"chart" | "table">("chart");
  const d = mode === "org" ? byOrg : byCategory;
  const total = (r: Record<string, number | string>) => d.series.reduce((a, s) => a + (r[s.key] as number), 0);
  return (
    <div>
      <div className="no-print mb-3 flex flex-wrap items-center gap-2">
        <Seg value={mode} onChange={setMode} options={[["org", "By referral org"], ["category", "By channel"]]} />
        <Seg value={view} onChange={setView} options={[["chart", "Chart"], ["table", "Table"]]} />
      </div>
      {view === "chart" ? (
        <>
          <div style={{ height: 280 }}>
            <ResponsiveContainer>
              <BarChart data={d.rows} margin={{ top: 8, right: 8, bottom: 0, left: 8 }} barCategoryGap="28%">
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="month" tickFormatter={monthLabel} tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} />
                <YAxis tickFormatter={moneyCompact} tickLine={false} axisLine={false} width={56} />
                <Tooltip
                  cursor={{ fill: "var(--surface-2)" }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    const row = payload[0].payload as Record<string, number | string>;
                    return (
                      <div className="rounded-md border border-line bg-surface px-3 py-2 text-xs shadow-sm">
                        <div className="mb-1 font-medium">
                          {monthLabel(String(label))} {String(label) > asOfMonth ? "(projected)" : String(label) === asOfMonth ? "(partial + projected)" : ""}
                        </div>
                        {d.series.map((s, i) =>
                          (row[s.key] as number) > 0 ? (
                            <div key={s.key} className="flex items-center justify-between gap-4">
                              <span className="flex items-center gap-1.5">
                                <span className="inline-block h-2 w-2 rounded-sm" style={{ background: colorFor(s, i) }} />
                                {s.name}
                              </span>
                              <span className="num">{money(row[s.key] as number)}</span>
                            </div>
                          ) : null,
                        )}
                        {(row.projected as number) > 0 && (
                          <div className="flex items-center justify-between gap-4 text-ink-2">
                            <span className="flex items-center gap-1.5">
                              <span className="inline-block h-2 w-2 rounded-sm border border-dashed border-ink-2" />
                              Scheduled (projected)
                            </span>
                            <span className="num">{money(row.projected as number)}</span>
                          </div>
                        )}
                        <div className="mt-1 flex justify-between border-t border-line pt-1 font-medium">
                          <span>Total</span>
                          <span className="num">{money(total(row) + (row.projected as number))}</span>
                        </div>
                      </div>
                    );
                  }}
                />
                {d.series.map((s, i) => (
                  <Bar key={s.key} dataKey={s.key} stackId="a" fill={colorFor(s, i)} stroke="var(--surface)" strokeWidth={1} maxBarSize={28} isAnimationActive={false} />
                ))}
                <Bar dataKey="projected" stackId="a" fill="var(--ink)" fillOpacity={0.06} stroke="var(--ink-2)" strokeWidth={1} strokeDasharray="3 2" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Legend series={d.series} />
        </>
      ) : (
        <div className="overflow-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b border-line text-ink-2">
                <th className="py-1 pr-2 text-left font-medium">Series</th>
                {d.rows.map((r) => (
                  <th key={r.month} className="px-1.5 py-1 text-right font-medium">
                    {monthLabel(String(r.month))}
                  </th>
                ))}
                <th className="px-1.5 py-1 text-right font-medium">YTD est.</th>
              </tr>
            </thead>
            <tbody>
              {d.series.map((s) => (
                <tr key={s.key} className="border-b border-line">
                  <td className="py-1 pr-2">{s.name}</td>
                  {d.rows.map((r) => (
                    <td key={r.month} className="px-1.5 py-1 text-right num">
                      {moneyCompact(r[s.key] as number) || "–"}
                    </td>
                  ))}
                  <td className="px-1.5 py-1 text-right num font-medium">{money(s.total)}</td>
                </tr>
              ))}
              <tr className="text-ink-2">
                <td className="py-1 pr-2">Scheduled (projected)</td>
                {d.rows.map((r) => (
                  <td key={r.month} className="px-1.5 py-1 text-right num">
                    {(r.projected as number) > 0 ? moneyCompact(r.projected as number) : "–"}
                  </td>
                ))}
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Legend({ series }: { series: RevenueSeries[] }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      {series.map((s, i) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: colorFor(s, i) }} />
          {s.name} <span className="text-muted num">{moneyCompact(s.total)}</span>
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span className="inline-block h-2.5 w-2.5 rounded-sm border border-dashed border-ink-2" />
        Scheduled (projected)
      </li>
    </ul>
  );
}

export function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="inline-flex rounded-md border border-line p-0.5">
      {options.map(([v, label]) => (
        <button key={v} onClick={() => onChange(v)} className={`rounded px-2 py-0.5 text-xs ${value === v ? "bg-surface-2 font-medium text-ink" : "text-ink-2 hover:text-ink"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}
