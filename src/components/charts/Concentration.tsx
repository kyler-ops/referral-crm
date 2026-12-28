// Top-client concentration: one series, so no legend; value labeled at each bar tip.
import { money, pct } from "@/lib/format";
import Link from "next/link";

interface Row {
  id: number;
  name: string;
  billing: number;
  share: number;
  cumulative: number;
  status: string;
  org: string;
}

export function Concentration({ rows, rest }: { rows: Row[]; rest: { count: number; billing: number; share: number } }) {
  const max = Math.max(...rows.map((r) => r.share), rest.share);
  return (
    <div className="space-y-1">
      {rows.map((r) => (
        <div key={r.id} className="group grid grid-cols-[140px_1fr_96px] items-center gap-2 text-xs" title={`${r.name}: ${money(r.billing)} · ${pct(r.share, 1)} of YTD · cumulative ${pct(r.cumulative, 1)} · ${r.org} · ${r.status}`}>
          <Link href={`/clients?id=${r.id}`} className="truncate text-ink-2 hover:text-ink hover:underline">
            {r.name}
          </Link>
          <div className="h-3.5 rounded-r bg-surface-2">
            <div className="h-3.5 rounded-r" style={{ width: `${(r.share / max) * 100}%`, background: r.share > 0.2 ? "var(--critical)" : "var(--s1)" }} />
          </div>
          <div className="text-right num text-ink-2">
            {pct(r.share, 1)} <span className="text-muted">{money(r.billing)}</span>
          </div>
        </div>
      ))}
      <div className="grid grid-cols-[140px_1fr_96px] items-center gap-2 border-t border-line pt-1 text-xs">
        <div className="text-muted">All other {rest.count}</div>
        <div className="h-3.5 rounded-r bg-surface-2">
          <div className="h-3.5 rounded-r" style={{ width: `${(rest.share / max) * 100}%`, background: "var(--s-other)" }} />
        </div>
        <div className="text-right num text-ink-2">{pct(rest.share, 1)}</div>
      </div>
    </div>
  );
}
