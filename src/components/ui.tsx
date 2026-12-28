// Small shared presentational pieces.
import type { ReactNode } from "react";

export function PageTitle({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 max-w-3xl text-ink-2">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

export function Card({ title, subtitle, children, actions, className = "" }: { title?: ReactNode; subtitle?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-line bg-surface ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-2 border-b border-line px-4 py-2.5">
          <div>
            {title && <h2 className="text-[14px] font-semibold">{title}</h2>}
            {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "warn" | "critical" }) {
  return (
    <div className="rounded-lg border border-line bg-surface px-4 py-3">
      <div className="text-xs text-ink-2">{label}</div>
      <div className={`mt-0.5 text-[22px] font-semibold leading-tight ${tone === "critical" ? "text-critical" : tone === "warn" ? "text-warn" : ""}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </div>
  );
}

const STATUS_STYLE: Record<string, { dot: string; label?: string }> = {
  Active: { dot: "var(--good)" },
  "At risk": { dot: "var(--warn)" },
  Lapsing: { dot: "var(--serious)" },
  Churned: { dot: "var(--critical)" },
  "Scheduled, not started": { dot: "var(--s1)" },
  "Never started": { dot: "var(--s-other)" },
  Converted: { dot: "var(--good)" },
  Scheduled: { dot: "var(--s1)" },
  Open: { dot: "var(--warn)" },
  Lost: { dot: "var(--s-other)" },
};

/** Status = colored dot + text label (never color alone). */
export function StatusBadge({ status, overridden }: { status: string; overridden?: boolean }) {
  const s = STATUS_STYLE[status] ?? { dot: "var(--s-other)" };
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={overridden ? "Set manually" : undefined}>
      <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.dot }} />
      {status}
      {overridden && <span className="text-[10px] text-muted">(manual)</span>}
    </span>
  );
}

export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "accent" | "warn" | "critical" }) {
  const cls = tone === "accent" ? "bg-accent-wash text-accent" : tone === "warn" ? "bg-surface-2 text-warn" : tone === "critical" ? "bg-surface-2 text-critical" : "bg-surface-2 text-ink-2";
  return <span className={`inline-block whitespace-nowrap rounded px-1.5 py-px text-[11px] font-medium ${cls}`}>{children}</span>;
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-muted">{children}</p>;
}
