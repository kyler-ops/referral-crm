"use client";
import { AGENCY_NAME, AGENCY_TERRITORY, SENDER_NAME } from "@/lib/brand";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "@/app/(auth)/actions";

const ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/week", label: "This Week" },
  { href: "/rankings", label: "Rankings" },
  { href: "/sources", label: "Referral Sources" },
  { href: "/prospects", label: "Prospecting" },
  { href: "/routes", label: "Routes" },
  { href: "/reviews", label: "Google Reviews" },
  { href: "/clients", label: "Clients" },
  { href: "/retention", label: "Retention" },
  { href: "/pipeline", label: "Pipeline" },
  { href: "/data-quality", label: "Data Quality" },
  { href: "/report", label: "Printable report" },
  { href: "/import", label: "Import" },
  { href: "/settings", label: "Settings" },
];

export function Nav({ dqCount, userName }: { dqCount: number; userName: string | null }) {
  const path = usePathname();
  return (
    <nav className="sticky top-0 flex h-screen w-48 shrink-0 flex-col border-r border-line bg-surface px-3 py-4">
      <div className="mb-5 px-2">
        <div className="text-[15px] font-semibold tracking-tight">{AGENCY_NAME}</div>
        <div className="text-xs text-muted">Referral CRM &amp; route planner</div>
      </div>
      <ul className="space-y-0.5">
        {ITEMS.map((it) => {
          const active = it.href === "/" ? path === "/" : path.startsWith(it.href);
          return (
            <li key={it.href}>
              <Link
                href={it.href}
                className={`flex items-center justify-between rounded-md px-2 py-1.5 ${active ? "bg-accent-wash font-medium text-ink" : "text-ink-2 hover:bg-surface-2"}`}
              >
                {it.label}
                {it.href === "/data-quality" && dqCount > 0 && (
                  <span className="rounded-full bg-surface-2 px-1.5 text-[11px] font-medium text-ink-2 num" title="Items waiting for review">
                    {dqCount}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="mt-auto space-y-2 px-2 text-[11px] leading-snug text-muted">
        {userName && (
          <form action={logoutAction} className="flex items-center justify-between gap-2 border-t border-line pt-2">
            <span className="truncate text-ink-2" title={`Signed in as ${userName}`}>
              {userName}
            </span>
            <button className="rounded border border-line px-1.5 py-0.5 text-[11px] text-ink-2 hover:bg-surface-2">Sign out</button>
          </form>
        )}
        <div>Sources: Client Metrics &amp; Shift Details, referral tracker.</div>
      </div>
    </nav>
  );
}
