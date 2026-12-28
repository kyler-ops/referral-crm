import Link from "next/link";
import { getModel } from "@/lib/server";
import { getDb } from "@/lib/db";
import { fullWeeks, weeklyScorecard } from "@/lib/model/stats";
import { listProspects } from "@/lib/prospects";
import { addDays, planningWeek, todayIso } from "@/lib/domain/prospects";
import { Card, Note, PageTitle, Pill, Stat, StatusBadge } from "@/components/ui";
import { date, longDate, num } from "@/lib/format";
import { CopyScorecard, WeekPicker } from "./WeekControls";

export default async function WeekPage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const m = await getModel();
  const weeks = fullWeeks(m, 12);
  const { w } = await searchParams;
  const week = w && weeks.includes(w) ? w : weeks[0];
  const sc = weeklyScorecard(m, week);
  const today = todayIso();
  const thisMonday = planningWeek(today);
  const prospects = await listProspects(await getDb());
  const batch = prospects.filter((p) => p.weekOf === thisMonday);
  const nextBatch = prospects.filter((p) => p.weekOf === addDays(thisMonday, 7));
  const horizon = addDays(today, 7);
  const due = m.referrals
    .filter((r) => !r.missingFromLatest && (r.status === "Open" || r.status === "Scheduled") && r.nextFollowUp && r.nextFollowUp <= horizon)
    .sort((a, b) => a.nextFollowUp!.localeCompare(b.nextFollowUp!));
  const prospectDue = prospects.filter((p) => p.nextDate && p.nextDate <= horizon && p.stage !== "Not a fit");

  const cells: { label: string; value: number | null; note?: string }[] = [
    { label: "Billed hours (week)", value: sc.billedHours },
    { label: "Scheduled hours next week", value: sc.scheduledHoursNextWeek, note: "latest week only" },
    { label: "Active clients", value: sc.activeClients, note: "latest week only" },
    { label: "Caregivers working", value: sc.caregiversWorking },
    { label: "Overdue follow-ups", value: sc.overdueFollowUps, note: "latest week only" },
    { label: "New referrals", value: sc.newReferrals },
    { label: "Referrals outside top source", value: sc.referralsOutsideTopSource },
    { label: "New placements started", value: sc.newPlacementsStarted },
  ];

  return (
    <div className="space-y-4">
      <PageTitle title="This Week" subtitle={`Today is ${longDate(today)}. Data is through ${longDate(m.asOf)}: re-import the exports and tracker to refresh the numbers.`} />

      <Card
        title={`Scorecard: week of ${longDate(week)}`}
        subtitle="These are the billing and tracker numbers for a weekly scorecard. Activity counts (route days, visits, follow-ups) come from you."
        actions={
          <div className="flex items-center gap-2">
            <WeekPicker weeks={weeks} value={week} />
            <CopyScorecard text={[`Week of ${week}`, ...cells.map((c) => `${c.label}: ${c.value ?? "n/a"}`)].join("\n")} />
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cells.map((c) => (
            <Stat key={c.label} label={c.label} value={c.value === null ? <span className="text-muted">n/a</span> : num(c.value, c.label.startsWith("Billed") || c.label.startsWith("Scheduled") ? 1 : 0)} sub={c.value === null ? c.note : undefined} />
          ))}
        </div>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={`Referral follow-ups due by ${date(horizon)}`} subtitle="Open referrals whose follow-up date (from the notes, or set by you) is overdue or within 7 days." actions={<Link href="/pipeline" className="text-xs text-accent hover:underline">Pipeline →</Link>}>
          {due.length === 0 ? (
            <p className="text-xs text-muted">Nothing due.</p>
          ) : (
            <table className="w-full text-[12px]">
              <tbody>
                {due.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0">
                    <td className={`py-1 pr-2 num ${r.nextFollowUp! < today ? "font-semibold text-critical" : ""}`}>{date(r.nextFollowUp)}</td>
                    <td className="py-1 pr-2 font-medium">{r.name || "(no name)"}</td>
                    <td className="py-1 pr-2 text-ink-2">{r.orgName}</td>
                    <td className="py-1 pr-2 whitespace-nowrap num text-ink-2">{r.phone}</td>
                    <td className="py-1 text-muted">&ldquo;{r.followUpPhrase ?? "set manually"}&rdquo;</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>

        <Card title={`New sources: week of ${longDate(thisMonday)}`} subtitle={`${batch.filter((p) => p.stage !== "Not contacted").length} of ${batch.length} contacted. ${nextBatch.length ? `${nextBatch.length} already lined up for next week.` : "Next week isn't pulled yet."}`} actions={<Link href="/prospects" className="text-xs text-accent hover:underline">Prospecting →</Link>}>
          {batch.length === 0 ? (
            <p className="text-xs text-muted">No batch pulled for this week yet. Pull 5–10 from the backlog on the Prospecting tab.</p>
          ) : (
            <table className="w-full text-[12px]">
              <tbody>
                {batch.map((p) => (
                  <tr key={p.id} className="border-b border-line last:border-0">
                    <td className="py-1 pr-2 font-medium">{p.name}</td>
                    <td className="py-1 pr-2 text-ink-2">{p.type}</td>
                    <td className="py-1 pr-2">
                      <Pill tone={p.stage === "Not contacted" ? "warn" : "neutral"}>{p.stage}</Pill>
                    </td>
                    <td className="py-1 text-right text-muted num">{p.lastTouch ? `last touch ${date(p.lastTouch)}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {prospectDue.length > 0 && (
            <div className="mt-3 border-t border-line pt-2 text-xs">
              <div className="mb-1 font-semibold uppercase tracking-wide text-muted">Prospect next steps due</div>
              {prospectDue.map((p) => (
                <div key={p.id} className="flex justify-between gap-2">
                  <span>
                    {p.name}: {p.nextStep ?? "follow up"}
                  </span>
                  <span className={`num ${p.nextDate! < today ? "text-critical" : "text-ink-2"}`}>{date(p.nextDate)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card title="Clients to watch" subtitle="At-risk clients: schedule dropped 40%+ or 3+ client cancellations in 14 days.">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-[12px]">
          {m.clients
            .filter((c) => c.status === "At risk")
            .map((c) => (
              <Link key={c.id} href={`/clients?id=${c.id}`} className="hover:underline" title={c.statusWhy}>
                <StatusBadge status={c.status} /> <span className="ml-1">{c.name}</span>
              </Link>
            ))}
        </div>
      </Card>
      <Note>Scorecard weeks run Monday–Sunday. A week shows once its Sunday is on or before the data date. Follow-up and prospect due dates use today&apos;s date.</Note>
    </div>
  );
}
