import { getModel } from "@/lib/server";
import { getDb } from "@/lib/db";
import { sourceStats } from "@/lib/model/stats";
import { listProspects } from "@/lib/prospects";
import { addDays, planningWeek, todayIso } from "@/lib/domain/prospects";
import { Note, PageTitle, Stat } from "@/components/ui";
import { ProspectsBoard, type ProspectRow } from "./ProspectsBoard";

export default async function ProspectsPage() {
  const m = await getModel();
  const prospects = await listProspects(await getDb());
  const today = todayIso();
  const thisMonday = planningWeek(today);
  const nextMonday = addDays(thisMonday, 7);
  const orgStat = new Map(sourceStats(m).orgs.filter((o) => o.orgId).map((o) => [o.orgId!, o]));
  const rows: ProspectRow[] = prospects.map((p) => {
    const o = p.orgId ? orgStat.get(p.orgId) : undefined;
    const since = p.orgId ? m.referrals.filter((r) => r.orgId === p.orgId && !r.missingFromLatest && r.referralDate && r.referralDate >= p.createdAt.slice(0, 10)) : [];
    return {
      ...p,
      linked: o ? { name: o.name, referrals: o.referrals, converted: o.converted, billing: o.ytdBilling, sinceAdded: since.length, firstSince: since.map((r) => r.referralDate!).sort()[0] ?? null } : null,
    };
  });
  const open = rows.filter((p) => p.stage !== "Not a fit");
  const count = (f: (p: ProspectRow) => boolean) => rows.filter(f).length;
  const batch = rows.filter((p) => p.weekOf === thisMonday);
  return (
    <div className="space-y-4">
      <PageTitle
        title="Prospecting"
        subtitle="New referral sources to work each week. Pull 5–10 from the backlog, log each touch, and link the tracker source once they refer: the Rankings tab picks them up from there."
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label={`Week of ${thisMonday.slice(5).replace("-", "/")} batch`} value={batch.length} sub={`${batch.filter((p) => p.stage !== "Not contacted").length} contacted so far`} />
        <Stat label="Backlog" value={count((p) => !p.weekOf && p.stage === "Not contacted")} sub="Researched, not yet scheduled" />
        <Stat label="Met / relationship" value={count((p) => p.stage === "Met" || p.stage === "Relationship")} sub="Past the first touch" />
        <Stat label="Referring" value={count((p) => p.stage === "Referring" || (p.linked?.sinceAdded ?? 0) > 0)} sub="Sent at least one referral since added" />
        <Stat label="Touches logged" value={rows.reduce((a, p) => a + p.touches.length, 0)} sub={`${open.length} open sources`} />
      </div>
      <ProspectsBoard rows={rows} orgs={m.orgs.map((o) => ({ id: o.id, name: o.name })).sort((a, b) => a.name.localeCompare(b.name))} thisMonday={thisMonday} nextMonday={nextMonday} today={today} />
      <Note>
        Weeks follow the real calendar (Monday start). Pulling a batch takes the highest-priority backlog sources and rotates across types so a week isn&apos;t all one channel. Logging the first
        touch moves a source to &ldquo;Contacted&rdquo;. Research lists can be bulk-loaded with <code>npm run prospects:import</code> (reads &lt;data dir&gt;\config\prospects.json; never
        overwrites your stages, weeks or notes).
      </Note>
    </div>
  );
}
