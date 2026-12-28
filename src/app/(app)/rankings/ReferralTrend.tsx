"use client";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { colorFor } from "@/components/charts/RevenueChart";
import { monthLabel } from "@/lib/format";

interface Series {
  key: string;
  name: string;
  kind: string;
}

export function ReferralTrend({ rows, series }: { rows: Record<string, number | string>[]; series: Series[] }) {
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        {series.map((s, i) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: colorFor(s, i) }} />
            {s.name}
          </span>
        ))}
      </div>
      <div style={{ height: 240 }}>
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="28%">
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="month" tickFormatter={monthLabel} tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
            <Tooltip
              cursor={{ fill: "var(--surface-2)" }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0].payload as Record<string, number | string>;
                const total = series.reduce((a, s) => a + (row[s.key] as number), 0);
                return (
                  <div className="rounded-md border border-line bg-surface px-3 py-2 text-xs shadow-sm">
                    <div className="mb-1 font-medium">
                      {monthLabel(String(label))} · {total} referrals
                    </div>
                    {series.map((s, i) =>
                      (row[s.key] as number) > 0 ? (
                        <div key={s.key} className="flex items-center justify-between gap-4">
                          <span className="flex items-center gap-1.5">
                            <span className="inline-block h-2 w-2 rounded-sm" style={{ background: colorFor(s, i) }} />
                            {s.name}
                          </span>
                          <span className="num">{row[s.key]}</span>
                        </div>
                      ) : null,
                    )}
                  </div>
                );
              }}
            />
            {series.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} stackId="a" fill={colorFor(s, i)} stroke="var(--surface)" strokeWidth={1} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
