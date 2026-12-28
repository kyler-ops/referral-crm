import Link from "next/link";
import { getModel } from "@/lib/server";
import { concentration, monthlyRevenue, overview } from "@/lib/model/stats";
import { money, moneyCompact, num, pct } from "@/lib/format";
import { Card, Note, PageTitle, Stat } from "@/components/ui";
import { RevenueChart } from "@/components/charts/RevenueChart";
import { Concentration } from "@/components/charts/Concentration";

export default async function OverviewPage() {
  const m = await getModel();
  if (!m.clients.length) return <Empty />;
  const o = overview(m);
  const byOrg = monthlyRevenue(m, "org");
  const byCat = monthlyRevenue(m, "category");
  const conc = concentration(m);
  const rec = byOrg.reconciliation;

  return (
    <div className="space-y-4">
      <PageTitle title="Overview" subtitle={`${o.billedClients} billed clients this year. Billing figures are calendar-YTD from the billing export; status comes from shifts as of the data date.`} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="YTD billing" value={moneyCompact(o.ytdBilling)} sub={money(o.ytdBilling, 2)} />
        <Stat label="YTD gross margin" value={moneyCompact(o.grossMargin)} sub={`${pct(o.grossMarginPct, 1)} of billing`} />
        <Stat label="Billed hours" value={num(o.billedHours)} sub={`${num(o.ytdBilling / o.billedHours, 2)} avg $/hr`} />
        <Stat label="Active clients" value={o.activeClients} sub={`${o.atRisk} at risk · ${o.scheduledNotStarted} starting soon`} />
        <Stat label="Churned this year" value={o.churnedYtd} sub="no shift in 21+ days, nothing scheduled" />
        <Stat label={`Projected next ${m.settings.projection_days} days`} value={moneyCompact(o.projectedNext)} sub={o.unratedClients.length ? `+ ${num(o.unratedNextHours)} h for ${o.unratedClients.length} not-yet-billed (no rate)` : "scheduled hours × client $/hr"} />
        <Stat label="Projected full year" value={moneyCompact(o.ytdBilling + o.projectedRest)} sub={`YTD + ${moneyCompact(o.projectedRest)} scheduled to Dec 31`} />
      </div>

      {o.unattributedCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-4 py-2.5">
          <div>
            <span className="font-medium">{money(o.unattributedBilling)}</span> of YTD billing (<span className="font-medium">{pct(o.unattributedBilling / o.ytdBilling, 1)}</span>) from{" "}
            <span className="font-medium">{o.unattributedCount} clients</span> has no referral source yet.
            {o.pendingReview > 0 && <span className="text-ink-2"> {o.pendingReview} suggested matches are waiting for review.</span>}
          </div>
          <Link href="/data-quality" className="rounded-md bg-accent px-3 py-1 text-xs font-medium text-white">
            Review &amp; attribute
          </Link>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card
          title="Estimated monthly revenue by referral source"
          subtitle="Estimated: completed actual hours × each client's YTD $/hr. Dashed outline = scheduled shifts (projection)."
        >
          <RevenueChart byOrg={byOrg} byCategory={byCat} asOfMonth={m.asOf.slice(0, 7)} />
          <div className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-xs text-ink-2">
            <span className="font-medium text-ink">Reconciliation:</span> estimated {money(rec.estimated)} vs billed {money(rec.actualYtd)} ({rec.diff >= 0 ? "+" : ""}
            {money(rec.diff)}, {pct(rec.diff / rec.actualYtd, 2)}). The gap is today&apos;s in-progress shifts (billed already, not yet completed) and
            per-shift rate differences.{rec.unratedHours > 0 && ` ${num(rec.unratedHours, 1)} completed hours belong to clients with no billing record and aren't priced.`}
          </div>
        </Card>
        <Card title="Revenue concentration" subtitle={`Top client ${pct(conc.top1, 1)} · top 5 ${pct(conc.top5, 1)} · top 10 ${pct(conc.top10, 1)} of YTD billing`}>
          <Concentration rows={conc.top} rest={conc.rest} />
          <div className="mt-3">
            <Note>
              {conc.top[0]?.name} alone is {pct(conc.top1, 1)} of the year&apos;s billing. If that service ended, monthly revenue would drop by roughly that share. Bars over 20% are
              shown in red.
            </Note>
          </div>
        </Card>
      </div>
    </div>
  );
}

function Empty() {
  return (
    <div className="mx-auto mt-16 max-w-lg rounded-lg border border-line bg-surface p-6 text-center">
      <h1 className="text-lg font-semibold">No data yet</h1>
      <p className="mt-1 text-ink-2">Import the Client Metrics, Shift Details and referral tracker exports to get started.</p>
      <Link href="/import" className="mt-4 inline-block rounded-md bg-accent px-3 py-1.5 font-medium text-white">
        Go to Import
      </Link>
    </div>
  );
}
