import { getModel } from "@/lib/server";
import { rankings, type RankRow } from "@/lib/model/stats";
import { Card, Note, PageTitle, Stat } from "@/components/ui";
import { money, num, pct } from "@/lib/format";
import { RankingsTable } from "./RankingsTable";
import { ReferralTrend } from "./ReferralTrend";

const best = (rows: RankRow[], score: (r: RankRow) => number | null, min: (r: RankRow) => boolean = () => true) =>
  rows.filter((r) => min(r) && score(r) !== null).sort((a, b) => score(b)! - score(a)!)[0] ?? null;

export default async function RankingsPage() {
  const m = await getModel();
  const r = rankings(m);
  const who = (x: RankRow | null) => (x ? `${x.name}${x.org ? ` · ${x.org}` : ""}` : "—");
  const fastest = r.people.filter((p) => p.converted >= 3 && p.medianDaysToStart !== null).sort((a, b) => a.medianDaysToStart! - b.medianDaysToStart!)[0] ?? null;
  const leaders = [
    { label: "Most revenue", row: best(r.people, (p) => p.ytdBilling), value: (p: RankRow) => money(p.ytdBilling), sub: "YTD billing from their clients" },
    { label: "Most placements", row: best(r.people, (p) => p.converted), value: (p: RankRow) => `${p.converted} placements`, sub: "Referrals that started service" },
    { label: "Best conversion (5+ referrals)", row: best(r.people, (p) => p.conversion, (p) => p.referrals >= 5), value: (p: RankRow) => pct(p.conversion), sub: "Placements ÷ referrals" },
    { label: "Most $ per referral (3+)", row: best(r.people, (p) => p.perReferral, (p) => p.referrals >= 3), value: (p: RankRow) => money(p.perReferral), sub: "YTD billing ÷ referrals sent" },
    { label: "Hottest right now", row: best(r.people, (p) => p.last90), value: (p: RankRow) => `${p.last90} referrals`, sub: "Last 90 days" },
    { label: "Fastest to start (3+ placements)", row: fastest, value: (p: RankRow) => `${num(p.medianDaysToStart)} days`, sub: "Median referral → first shift" },
  ];
  return (
    <div className="space-y-4">
      <PageTitle
        title="Rankings"
        subtitle="Who sends the best business: by person, organization and channel. Sort any column. $ per referral is the single best quality measure: it folds conversion, case size and how long clients stay into one number."
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {leaders.map((l) => (
          <Stat key={l.label} label={l.label} value={<span className="text-[17px]">{who(l.row)}</span>} sub={l.row ? `${l.value(l.row)} · ${l.sub}` : l.sub} />
        ))}
      </div>
      <RankingsTable people={r.people} orgs={r.orgs} channels={r.channels} />
      <Card title="Referrals per month, top 5 sources" subtitle={`Calendar ${m.year} through ${m.asOf} (the current month is partial).`}>
        <ReferralTrend rows={r.monthly} series={r.series} />
      </Card>
      <Note>
        Counts follow the referral tracker; billing follows each client&apos;s attributed source. {money(r.unattributed.billing)} of YTD billing ({r.unattributed.clients} clients) has no matched referral
        yet and isn&apos;t credited to anyone: clearing the review queue on Data Quality will move some of it onto these rankings. Last 90 / prior 90 count referrals by tracker date, relative to the
        data date. Early ends = clients who ended within 4 weeks of starting.
      </Note>
    </div>
  );
}
