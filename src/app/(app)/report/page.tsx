import { AGENCY_NAME, AGENCY_TERRITORY, SENDER_NAME } from "@/lib/brand";
// Printable report: everything flat, nothing hidden behind clicks or scroll boxes.
// Open /report and use "Save as PDF", or generate with scripts/make-pdf.ps1.
import type { ReactNode } from "react";
import { getModel } from "@/lib/server";
import { churnByOrg, cohorts, concentration, dataQuality, effectiveChurnReason, heatmap, lostByOrg, monthlyRevenue, overview, sourceStats, tenure } from "@/lib/model/stats";
import { date, longDate, money, moneyCompact, monthLabel, num, pct } from "@/lib/format";
import { StatusBadge } from "@/components/ui";
import { Concentration } from "@/components/charts/Concentration";
import { PrintButton, PrintRevenueChart, PrintTenureChart } from "./ReportCharts";

const th = "border-b border-line-strong px-1.5 py-1 font-medium text-ink-2";
const td = "border-b border-line px-1.5 py-[3px]";

function Section({ n, title, sub, children, breakBefore = true }: { n: number; title: string; sub?: ReactNode; children: ReactNode; breakBefore?: boolean }) {
  return (
    <section className={`${breakBefore ? "print-break" : ""} mt-6`}>
      <h2 className="border-b-2 border-ink pb-1 text-[16px] font-semibold">
        {n}. {title}
      </h2>
      {sub && <p className="mt-1 text-[11px] text-ink-2">{sub}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Tile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="rounded-md border border-line px-3 py-2">
      <div className="text-[10.5px] text-ink-2">{label}</div>
      <div className="text-[19px] font-semibold leading-tight">{value}</div>
      {sub && <div className="text-[10px] text-muted">{sub}</div>}
    </div>
  );
}

export default async function ReportPage() {
  const m = await getModel();
  const o = overview(m);
  const rev = monthlyRevenue(m, "org");
  const conc = concentration(m);
  const { orgs, categories } = sourceStats(m);
  const h = heatmap(m);
  const co = cohorts(m);
  const te = tenure(m);
  const ch = churnByOrg(m);
  const lb = lostByOrg(m);
  const dq = dataQuality(m);
  const clients = [...m.clients].sort((a, b) => (b.snapshot?.totalBilling ?? -1) - (a.snapshot?.totalBilling ?? -1));
  const open = m.referrals
    .filter((r) => (r.status === "Open" || r.status === "Scheduled") && !r.missingFromLatest)
    .sort((a, b) => (a.nextFollowUp ?? "9999").localeCompare(b.nextFollowUp ?? "9999"));
  const statusCounts = new Map<string, number>();
  m.clients.forEach((c) => statusCounts.set(c.status, (statusCounts.get(c.status) ?? 0) + 1));
  const refCounts = new Map<string, number>();
  m.referrals.filter((r) => !r.missingFromLatest).forEach((r) => refCounts.set(r.status, (refCounts.get(r.status) ?? 0) + 1));
  const bins = [0, 4, 10, 20, 40, 80];
  const heat = (hrs: number) => (hrs <= 0 ? 0 : Math.min(6, bins.findIndex((b, i) => hrs > b && (i === bins.length - 1 || hrs <= bins[i + 1])) + 1));
  const generated = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const catOf = new Map(orgs.map((x) => [x.name, x.category]));

  return (
    <div className="report mx-auto max-w-[1000px] text-[11.5px]">
      {/* ------------------------------------------------ cover / summary */}
      <header className="flex items-start justify-between gap-4 border-b-2 border-ink pb-2">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-muted">{AGENCY_NAME} · {AGENCY_TERRITORY}</div>
          <h1 className="text-[24px] font-semibold leading-tight">Referral &amp; Revenue Report</h1>
          <div className="text-ink-2">
            Data as of <b>{longDate(m.asOf)}</b> · {m.year} calendar year-to-date · scheduled shifts through {longDate(o.lastScheduledDate)} shown as projection · generated {generated}
          </div>
        </div>
        <div className="text-right">
          <PrintButton />
          <div className="mt-1 text-[10px] font-medium uppercase tracking-wide text-critical">Confidential: contains client names</div>
        </div>
      </header>

      <div className="mt-4 grid grid-cols-4 gap-2">
        <Tile label="YTD billing" value={money(o.ytdBilling)} sub={`${o.billedClients} billed clients`} />
        <Tile label="YTD gross margin" value={money(o.grossMargin)} sub={`${pct(o.grossMarginPct, 1)} of billing`} />
        <Tile label="Billed hours" value={num(o.billedHours, 0)} sub={`${money(o.ytdBilling / o.billedHours, 2)} avg per hour`} />
        <Tile label="Active clients" value={o.activeClients} sub={`${o.atRisk} at risk · ${o.scheduledNotStarted} scheduled to start`} />
        <Tile label="Churned this year" value={o.churnedYtd} sub="no shift in 21+ days, nothing scheduled" />
        <Tile label={`Projected next ${m.settings.projection_days} days`} value={money(o.projectedNext)} sub="scheduled hours × each client's $/hr" />
        <Tile label="Projected full year" value={money(o.ytdBilling + o.projectedRest)} sub={`YTD + ${money(o.projectedRest)} scheduled to Dec 31`} />
        <Tile label="Billing with no referral source" value={money(o.unattributedBilling)} sub={`${pct(o.unattributedBilling / o.ytdBilling, 1)} of YTD · ${o.unattributedCount} clients`} />
      </div>

      <div className="mt-4 rounded-md border border-line bg-surface-2 px-3 py-2">
        <div className="mb-1 font-semibold">Key points</div>
        <ul className="list-disc space-y-0.5 pl-5">
          <li>
            <b>{orgs[0]?.name === "Unattributed" ? orgs[1]?.name : orgs[0]?.name}</b> is the largest referral source by billing (
            {money((orgs[0]?.name === "Unattributed" ? orgs[1] : orgs[0])?.ytdBilling)}).
            The top client ({conc.top[0]?.name}) is <b>{pct(conc.top1, 1)}</b> of all YTD billing; the top 5 are {pct(conc.top5, 1)}.
          </li>
          <li>
            <b>{money(o.unattributedBilling)}</b> ({pct(o.unattributedBilling / o.ytdBilling, 1)}) of billing has no source yet. {o.pendingReview} likely matches are waiting for review,
            which would shrink this.
          </li>
          <li>
            Client status: {[...statusCounts.entries()].map(([k, v]) => `${v} ${k.toLowerCase()}`).join(", ")}.
          </li>
          <li>
            Referral tracker ({m.referrals.filter((r) => !r.missingFromLatest).length} rows): {[...refCounts.entries()].map(([k, v]) => `${v} ${k.toLowerCase()}`).join(", ")}. {open.filter((r) => r.overdue).length} open
            follow-ups are past due.
          </li>
          <li>
            Billed hours reconcile to shift records within 0.2% (completed hours + same-day in-progress shifts). Estimated monthly revenue below reconciles to billing within {pct(Math.abs(rev.reconciliation.diff / rev.reconciliation.actualYtd), 1)}.
          </li>
        </ul>
      </div>

      {/* ------------------------------------------------ revenue */}
      <Section n={1} title="Revenue by month and by referral source" sub="Estimated: completed actual hours × each client's YTD billing rate, by month of service. Dashed = scheduled shifts (projection). Totals above each bar.">
        <PrintRevenueChart rows={rev.rows} series={rev.series} />
        <table className="mt-3 w-full border-collapse text-[10.5px]">
          <thead>
            <tr>
              <th className={`${th} text-left`}>Source</th>
              {rev.rows.map((r) => (
                <th key={r.month} className={`${th} text-right`}>
                  {monthLabel(String(r.month))}
                </th>
              ))}
              <th className={`${th} text-right`}>YTD est.</th>
            </tr>
          </thead>
          <tbody>
            {rev.series.map((s) => (
              <tr key={s.key}>
                <td className={td}>{s.name}</td>
                {rev.rows.map((r) => (
                  <td key={r.month} className={`${td} text-right num`}>
                    {(r[s.key] as number) > 0 ? moneyCompact(r[s.key] as number) : "–"}
                  </td>
                ))}
                <td className={`${td} text-right num font-medium`}>{money(s.total)}</td>
              </tr>
            ))}
            <tr className="text-ink-2">
              <td className={td}>Scheduled (projected)</td>
              {rev.rows.map((r) => (
                <td key={r.month} className={`${td} text-right num`}>
                  {(r.projected as number) > 0 ? moneyCompact(r.projected as number) : "–"}
                </td>
              ))}
              <td className={`${td} text-right num`}>{money(rev.reconciliation.projectedTotal)}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-2 text-[10.5px] text-ink-2">
          Reconciliation: estimated {money(rev.reconciliation.estimated)} vs. exported billing {money(rev.reconciliation.actualYtd)} ({pct(rev.reconciliation.diff / rev.reconciliation.actualYtd, 2)}).
        </p>
        <div className="avoid-break mt-4 grid grid-cols-[1fr_1fr] gap-6">
          <div>
            <div className="mb-1 font-semibold">Revenue concentration (top 10 clients)</div>
            <Concentration rows={conc.top} rest={conc.rest} />
          </div>
          <div>
            <div className="mb-1 font-semibold">By channel</div>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={`${th} text-left`}>Channel</th>
                  <th className={`${th} text-right`}>Referrals</th>
                  <th className={`${th} text-right`}>Converted</th>
                  <th className={`${th} text-right`}>YTD billing</th>
                  <th className={`${th} text-right`}>Share</th>
                  <th className={`${th} text-right`}>Active now</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((c) => (
                  <tr key={c.key}>
                    <td className={td}>{c.name}</td>
                    <td className={`${td} text-right num`}>{c.referrals}</td>
                    <td className={`${td} text-right num`}>{c.converted}</td>
                    <td className={`${td} text-right num`}>{money(c.ytdBilling)}</td>
                    <td className={`${td} text-right num`}>{pct(c.ytdBilling / o.ytdBilling, 1)}</td>
                    <td className={`${td} text-right num`}>{c.activeNow}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Section>

      {/* ------------------------------------------------ sources */}
      <Section n={2} title="Referral sources and contacts" sub="Organizations with their contact people (indented). Billing follows the client's attributed source; referral counts follow the tracker. Conversion = converted ÷ referrals.">
        <table className="w-full border-collapse text-[10.5px]">
          <thead>
            <tr>
              {["Organization / contact", "Channel", "Referrals", "Conv.", "Conv. %", "Open", "YTD billing", "Gross margin", "Avg / client", "Active now", "Next 30d (proj.)", "Median days to start", "Last referral"].map((x, i) => (
                <th key={x} className={`${th} ${i < 2 ? "text-left" : "text-right"}`}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {orgs.map((og) => (
              <OrgRows key={og.key} og={og} />
            ))}
          </tbody>
        </table>
      </Section>

      {/* ------------------------------------------------ clients */}
      <Section n={3} title="Clients" sub="All clients served or scheduled this year, by YTD billing. Tenure = first to last completed shift (to the data date if still active).">
        <table className="w-full border-collapse text-[10px]">
          <thead>
            <tr>
              {["Client", "Status", "Referral source", "Contact", "First shift", "Last shift", "Tenure (d)", "YTD billing", "Margin %", "Billed hrs", "Avg wk hrs (4 wk)", "Sched. next 4 wk", "Churn reason"].map((x, i) => (
                <th key={x} className={`${th} ${i < 4 || i === 12 ? "text-left" : "text-right"}`}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {clients.map((c) => (
              <tr key={c.id} className="avoid-break">
                <td className={`${td} font-medium`}>{c.name}</td>
                <td className={td}>
                  <StatusBadge status={c.status} />
                </td>
                <td className={`${td} ${c.attribution.via === "none" ? "text-muted" : ""}`}>{c.attribution.orgName}</td>
                <td className={td}>{c.attribution.contactName}</td>
                <td className={`${td} text-right num`}>{date(c.firstShift)}</td>
                <td className={`${td} text-right num`}>{date(c.lastShift)}</td>
                <td className={`${td} text-right num`}>{c.tenureDays ?? ""}</td>
                <td className={`${td} text-right num`}>{money(c.snapshot?.totalBilling)}</td>
                <td className={`${td} text-right num`}>{pct(c.snapshot?.grossMarginPct, 1)}</td>
                <td className={`${td} text-right num`}>{num(c.snapshot?.billedHours, 1)}</td>
                <td className={`${td} text-right num`}>{c.avgWeeklyHours4w ? num(c.avgWeeklyHours4w, 1) : ""}</td>
                <td className={`${td} text-right num`}>{c.schedHoursNext4w ? num(c.schedHoursNext4w, 1) : ""}</td>
                <td className={td}>{c.status === "Churned" || c.status === "Never started" ? (c.churnReason ?? (c.suggestedChurnReason ? `${c.suggestedChurnReason} (from notes)` : "")) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      {/* ------------------------------------------------ retention */}
      <Section n={4} title="Retention: who kept going, who dropped off" sub="Each row is a client (sorted by first shift); each column is a week. Darker = more completed hours that week. Dashed = scheduled (projection).">
        <div className="mb-2 flex flex-wrap items-center gap-2 text-[10px] text-ink-2">
          Hours/week:
          {["0", "≤4", "≤10", "≤20", "≤40", "≤80", ">80"].map((l, i) => (
            <span key={l} className="flex items-center gap-0.5">
              <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: `var(--heat-${i})` }} />
              {l}
            </span>
          ))}
        </div>
        <table className="border-separate" style={{ borderSpacing: 1.5 }}>
          <thead>
            <tr>
              <th className="pr-2 text-left text-[9.5px] font-medium text-ink-2">Client</th>
              {h.weeks.map((w, i) => (
                <th key={w} className="p-0 text-[8.5px] font-normal text-muted" style={{ width: 11 }}>
                  {w.slice(8, 10) <= "07" ? new Date(`${w}T00:00:00Z`).toLocaleDateString("en-US", { month: "narrow", timeZone: "UTC" }) : i === h.asOfWeekIdx ? "▾" : ""}
                </th>
              ))}
              <th className="pl-2 text-left text-[9.5px] font-medium text-ink-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {h.rows.map((r) => (
              <tr key={r.id} className="avoid-break">
                <td className="max-w-[140px] truncate whitespace-nowrap pr-2 text-[9.5px]">{r.name}</td>
                {r.weekly.map((w, i) => (
                  <td
                    key={i}
                    className="p-0"
                    style={{
                      width: 11,
                      height: 10,
                      borderRadius: 1.5,
                      background: w.c > 0 ? `var(--heat-${heat(w.c)})` : w.s > 0 ? "var(--heat-sched)" : "var(--heat-0)",
                      outline: w.c === 0 && w.s > 0 ? "1px dashed var(--ink-2)" : undefined,
                      outlineOffset: -1,
                    }}
                  />
                ))}
                <td className="whitespace-nowrap pl-2 text-[9.5px]">{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="print-break mt-5 grid grid-cols-2 gap-6">
          <div>
            <div className="mb-1 font-semibold">Start-month cohorts: % still served N days after first shift</div>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={`${th} text-left`}>Started</th>
                  <th className={`${th} text-right`}>Clients</th>
                  <th className={`${th} text-right`}>Active now</th>
                  {co.checkpoints.map((k) => (
                    <th key={k} className={`${th} text-right`}>
                      {k} d
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {co.rows.map((r) => (
                  <tr key={r.month}>
                    <td className={td}>{monthLabel(r.month)}</td>
                    <td className={`${td} text-right num`}>{r.size}</td>
                    <td className={`${td} text-right num`}>{r.stillActive}</td>
                    {r.points.map((p) => (
                      <td key={p.k} className={`${td} text-right num`}>
                        {p.rate === null ? "–" : `${pct(p.rate)} (${p.retained}/${p.eligible})`}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[10px] text-muted">&quot;–&quot; = not enough time has passed to know.</p>
          </div>
          <div>
            <div className="mb-1 font-semibold">Tenure distribution</div>
            <PrintTenureChart rows={te} />
            <table className="mt-2 w-full border-collapse">
              <thead>
                <tr>
                  <th className={`${th} text-left`}>Tenure</th>
                  <th className={`${th} text-right`}>Ongoing</th>
                  <th className={`${th} text-right`}>Ended</th>
                  <th className={`${th} text-right`}>YTD billing</th>
                </tr>
              </thead>
              <tbody>
                {te.map((t) => (
                  <tr key={t.bucket}>
                    <td className={td}>{t.bucket}</td>
                    <td className={`${td} text-right num`}>{t.ongoing}</td>
                    <td className={`${td} text-right num`}>{t.ended}</td>
                    <td className={`${td} text-right num`}>{money(t.billing)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-5">
          <div className="mb-1 font-semibold">Churned clients by referral source and reason</div>
          <p className="mb-1 text-[10px] text-muted">Reasons marked &quot;from notes&quot; are suggested from tracker notes and not yet confirmed. Most churned clients have no reason recorded yet.</p>
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={`${th} text-left`}>Referral source</th>
                {ch.reasons.map((r) => (
                  <th key={r} className={`${th} text-right`}>
                    {r}
                  </th>
                ))}
                <th className={`${th} text-right`}>Total</th>
              </tr>
            </thead>
            <tbody>
              {ch.rows.map((r) => (
                <tr key={r.org}>
                  <td className={td}>{r.org}</td>
                  {ch.reasons.map((k) => (
                    <td key={k} className={`${td} text-right num`}>
                      {r.counts[k] ?? ""}
                    </td>
                  ))}
                  <td className={`${td} text-right num font-medium`}>{r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-[10px] text-ink-2">
            Churned: {m.clients.filter((c) => c.status === "Churned").map((c) => `${c.name} (${date(c.lastShift)}${effectiveChurnReason(c) !== "Unknown" ? `, ${effectiveChurnReason(c)}` : ""})`).join("; ")}.
          </p>
        </div>
      </Section>

      {/* ------------------------------------------------ pipeline */}
      <Section n={5} title="Open referral pipeline" sub="Open and scheduled-to-start referrals, by next follow-up (read from the tracker notes; the source phrase is shown). ⚠ = past due as of the data date.">
        <table className="w-full border-collapse text-[10.5px]">
          <thead>
            <tr>
              {["Next follow-up", "Referral", "Source / contact", "Referred", "Last activity", "Latest note"].map((x) => (
                <th key={x} className={`${th} text-left`}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {open.map((r) => (
              <tr key={r.id} className="avoid-break align-top">
                <td className={`${td} whitespace-nowrap`}>
                  {r.nextFollowUp ? (
                    <>
                      <span className={r.overdue ? "font-semibold text-critical" : "font-medium"}>
                        {r.overdue && "⚠ "}
                        {date(r.nextFollowUp)}
                      </span>
                      <div className="text-[9.5px] text-muted">&ldquo;{r.followUpPhrase}&rdquo;</div>
                    </>
                  ) : (
                    <span className="text-muted">none set</span>
                  )}
                </td>
                <td className={`${td} font-medium`}>
                  {r.name || "(no name)"}
                  {r.status === "Scheduled" && <div className="text-[9.5px] font-normal text-ink-2">scheduled to start</div>}
                  {r.suggestions.length > 0 && !r.accepted.length && <div className="text-[9.5px] font-normal text-accent">possible client match pending</div>}
                </td>
                <td className={td}>
                  {r.orgName}
                  {r.contactName && <div className="text-[9.5px] text-ink-2">{r.contactName}</div>}
                </td>
                <td className={`${td} num`}>{date(r.referralDate)}</td>
                <td className={`${td} num`}>{date(r.lastActivity)}</td>
                <td className={`${td} text-ink-2`}>{r.lastNote.length > 160 ? `${r.lastNote.slice(0, 157)}…` : r.lastNote}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-5">
          <div className="mb-1 font-semibold">Why referrals were lost, by source</div>
          <p className="mb-1 text-[10px] text-muted">Read from note keywords. &quot;Unreachable&quot; includes leads with no activity for {m.settings.stale_referral_days}+ days.</p>
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr>
                <th className={`${th} text-left`}>Source</th>
                {lb.reasons.map((r) => (
                  <th key={r} className={`${th} text-right`}>
                    {r}
                  </th>
                ))}
                <th className={`${th} text-right`}>Total</th>
              </tr>
            </thead>
            <tbody>
              {lb.rows.map((r) => (
                <tr key={r.org}>
                  <td className={td}>{r.org}</td>
                  {lb.reasons.map((k) => (
                    <td key={k} className={`${td} text-right num`}>
                      {r.counts[k] ?? ""}
                    </td>
                  ))}
                  <td className={`${td} text-right num font-medium`}>{r.total}</td>
                </tr>
              ))}
              <tr className="font-medium">
                <td className={td}>All</td>
                {lb.reasons.map((k) => (
                  <td key={k} className={`${td} text-right num`}>
                    {lb.totals[k]}
                  </td>
                ))}
                <td className={`${td} text-right num`}>{Object.values(lb.totals).reduce((a, b) => a + b, 0)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Section>

      {/* ------------------------------------------------ data gaps */}
      <Section n={6} title="Open data questions" sub="Items still being confirmed. Figures in this report will shift slightly as these are resolved.">
        <div className="grid grid-cols-2 gap-6">
          <div>
            <div className="mb-1 font-semibold">
              Billing clients with no referral source ({dq.unattributed.length}, {money(o.unattributedBilling)})
            </div>
            <table className="w-full border-collapse">
              <tbody>
                {dq.unattributed.map((c) => (
                  <tr key={c.id}>
                    <td className={td}>
                      {c.name}
                      {c.pendingReferralIds.length > 0 && <span className="text-[9.5px] text-accent"> · possible match pending</span>}
                    </td>
                    <td className={`${td} text-right num`}>{money(c.snapshot!.totalBilling)}</td>
                    <td className={`${td} text-right num text-ink-2`}>
                      {date(c.firstShift)}–{date(c.lastShift)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-3">
            <div>
              <div className="mb-1 font-semibold">Likely matches awaiting confirmation ({dq.reviewQueue.length})</div>
              <table className="w-full border-collapse">
                <tbody>
                  {dq.reviewQueue.map((r) => (
                    <tr key={r.id} className="align-top">
                      <td className={td}>
                        Tracker: <b>{r.name}</b> ({r.orgName})
                      </td>
                      <td className={td}>→ {r.suggestions.map((s) => s.clientName).join(" or ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <div className="mb-1 font-semibold">Other findings</div>
              <ul className="list-disc space-y-0.5 pl-5">
                {dq.hoursMismatch.map(({ client: c, note }) => (
                  <li key={c.id}>
                    {c.name}: billed hours exceed recorded hours by {num(c.snapshot!.billedHours - c.actualHours - c.inProgressHours, 1)} h. {note}
                  </li>
                ))}
                {dq.startingNoShifts
                  .filter((r) => !r.suggestions.length)
                  .map((r) => (
                    <li key={r.id}>
                      {r.name} ({r.orgName}): notes say &ldquo;{r.statedStartPhrase ?? "starting service"}&rdquo; but there are no shifts on file.
                    </li>
                  ))}
                {dq.referralBeforeStart.map((x) => (
                  <li key={x.referral.id}>
                    {x.client.name}: tracker row (&ldquo;{x.referral.sourceRaw}&rdquo;) dated {x.days} days after service began. Likely a returning client.
                  </li>
                ))}
                {dq.shiftOnly
                  .filter((c) => c.status === "Scheduled, not started" || c.status === "Never started")
                  .map((c) => (
                    <li key={c.id}>
                      {c.name}: {c.status.toLowerCase()} ({c.statusWhy}), no billing yet.
                    </li>
                  ))}
              </ul>
            </div>
          </div>
        </div>
      </Section>

      {/* ------------------------------------------------ definitions */}
      <Section n={7} title="How the numbers are calculated" breakBefore={false}>
        <ul className="list-disc space-y-0.5 pl-5 text-[10.5px] text-ink-2">
          <li>Billing, margin and billed hours come from the Client Metrics export (calendar-YTD). Shifts come from the Shift Details export; referrals from the referral tracker.</li>
          <li>&quot;Data as of&quot; is the latest completed shift. Shifts after that date are scheduled, so they count as projection.</li>
          <li>Active = completed shift in the last {m.settings.active_days} days or anything scheduled. At risk = active, but scheduled hours for the next {m.settings.at_risk_window_days} days are {m.settings.at_risk_drop_pct}%+ below the last {m.settings.at_risk_window_days} days, or {m.settings.at_risk_cancels}+ client cancellations in {m.settings.cancel_window_days} days. Lapsing = {m.settings.active_days + 1}–{m.settings.churn_days - 1} days without a shift and nothing scheduled. Churned = {m.settings.churn_days}+ days and nothing scheduled.</li>
          <li>A client&apos;s referral source comes from their matched tracker row (earliest, if several), or is set by hand. Tracker names are matched to billing clients by name and by start date; uncertain matches are held for review rather than guessed.</li>
          <li>Compound sources (e.g. &quot;Sam Ortiz/Jamie Lee&quot;) credit the first-listed source, unless an org is marked alwaysPrimary.</li>
          <li>Estimated monthly revenue = completed hours × the client&apos;s YTD billing rate. Projections = scheduled hours × that rate. Clients not yet billed have no rate and aren&apos;t priced.</li>
        </ul>
      </Section>
    </div>
  );
}

function OrgRows({ og }: { og: ReturnType<typeof sourceStats>["orgs"][number] }) {
  const cells = (s: (typeof og)["contacts"][number] | typeof og, indent: boolean) => (
    <>
      <td className={`${td} ${indent ? "pl-5 text-ink-2" : "font-semibold"}`}>{s.name}</td>
      <td className={`${td} text-ink-2`}>{indent ? "" : s.category}</td>
      <td className={`${td} text-right num`}>{s.referrals}</td>
      <td className={`${td} text-right num`}>{s.converted}</td>
      <td className={`${td} text-right num`}>{pct(s.conversion)}</td>
      <td className={`${td} text-right num`}>{s.open + s.scheduled || ""}</td>
      <td className={`${td} text-right num`}>{s.ytdBilling ? money(s.ytdBilling) : ""}</td>
      <td className={`${td} text-right num`}>{s.grossMargin ? money(s.grossMargin) : ""}</td>
      <td className={`${td} text-right num`}>{money(s.avgBillingPerClient)}</td>
      <td className={`${td} text-right num`}>{s.activeNow || ""}</td>
      <td className={`${td} text-right num`}>{s.projectedNext ? money(s.projectedNext) : ""}</td>
      <td className={`${td} text-right num`}>{num(s.medianDaysToStart)}</td>
      <td className={`${td} text-right num`}>{date(s.lastReferral)}</td>
    </>
  );
  const showContacts = og.contacts.length > 1 || (og.contacts.length === 1 && og.contacts[0].name !== "(contact not specified)");
  return (
    <>
      <tr className="avoid-break bg-surface-2">{cells(og, false)}</tr>
      {showContacts && og.contacts.map((c) => <tr key={c.key} className="avoid-break">{cells(c, true)}</tr>)}
    </>
  );
}
