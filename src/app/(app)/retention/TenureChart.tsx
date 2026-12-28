"use client";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export function TenureChart({ rows }: { rows: { bucket: string; ongoing: number; ended: number }[] }) {
  return (
    <div>
      <div style={{ height: 180 }}>
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap="30%">
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="bucket" tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} />
            <YAxis allowDecimals={false} width={28} tickLine={false} axisLine={false} />
            <Tooltip
              cursor={{ fill: "var(--surface-2)" }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <div className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs shadow-sm">
                    <div className="font-medium">{label}</div>
                    <div>Ongoing: {payload.find((p) => p.dataKey === "ongoing")?.value}</div>
                    <div>Ended: {payload.find((p) => p.dataKey === "ended")?.value}</div>
                  </div>
                ) : null
              }
            />
            <Bar dataKey="ongoing" stackId="t" fill="var(--s1)" stroke="var(--surface)" strokeWidth={1} maxBarSize={24} isAnimationActive={false} />
            <Bar dataKey="ended" stackId="t" fill="var(--s2)" stroke="var(--surface)" strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-1 flex gap-4 text-xs text-ink-2">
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
