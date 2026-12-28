import { Nav } from "@/components/Nav";
import { getModel, getUser } from "@/lib/server";
import { authEnabled } from "@/lib/auth";
import { longDate } from "@/lib/format";
import { overview } from "@/lib/model/stats";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const m = await getModel(); // redirects to /login when signed out
  const user = await getUser();
  const o = overview(m);
  const dqCount = o.pendingReview + m.sourceAliases.filter((s) => s.needsReview || !s.orgId).length;
  const hasData = m.clients.length > 0;
  return (
    <div className="flex min-h-screen">
      <Nav dqCount={dqCount} userName={authEnabled() ? user.name : null} />
      <main className="min-w-0 flex-1 px-6 py-5">
        <div className="no-print mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-3">
          <div className="text-ink-2">
            {hasData ? (
              <>
                <span className="font-medium text-ink">Data as of {longDate(m.asOf)}</span>
                <span className="mx-2 text-line-strong">|</span>
                {m.year} calendar YTD; scheduled shifts through {longDate(o.lastScheduledDate)} are projection
              </>
            ) : (
              <span>No data imported yet: start on the Import page.</span>
            )}
          </div>
          <div className="text-xs text-muted">{authEnabled() ? "Private: sign-in required" : "Local only · your data stays on this machine"}</div>
        </div>
        {children}
      </main>
    </div>
  );
}
