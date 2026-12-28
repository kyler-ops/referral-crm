// De-identified business metrics for planning (no client or caregiver names).
// Safe to paste into planning docs / Notion.   npm run plan-metrics
import { openDb } from "../src/lib/db";
import { dayToIso, isoToDay, weekStart } from "../src/lib/domain/dates";
import { isFuture } from "../src/lib/domain/status";
import { buildModel } from "../src/lib/model/build";
import { cohorts, lostByOrg, overview, sourceStats, tenure } from "../src/lib/model/stats";

const r1 = (n: number) => Math.round(n * 10) / 10;

async function main() {
  const m = await buildModel(await openDb());
  const o = overview(m);
  const asOf = m.asOfDay;
  const shifts = Object.entries(m.shiftsByClient).flatMap(([cid, ss]) => ss.map((s) => ({ ...s, cid: Number(cid) })));
  const completed = shifts.filter((s) => s.status === "Completed" && s.day <= asOf);

  // weekly completed hours (Mon-based); a week is full once its Sunday is on/before the as-of date
  const byWeek = new Map<number, number>();
  completed.forEach((s) => byWeek.set(weekStart(s.day), (byWeek.get(weekStart(s.day)) ?? 0) + (s.actualHours ?? 0)));
  const fullWeeks = [...byWeek.entries()].filter(([w]) => w + 6 <= asOf).sort((a, b) => a[0] - b[0]);
  const lastN = (n: number) => fullWeeks.slice(-n).reduce((a, [, h]) => a + h, 0) / n;
  const schedByWeek = new Map<number, number>();
  shifts.filter((s) => isFuture(s, asOf)).forEach((s) => schedByWeek.set(weekStart(s.day), (schedByWeek.get(weekStart(s.day)) ?? 0) + (s.scheduledHours ?? 0)));
  const nextWeeks = [...schedByWeek.entries()].sort((a, b) => a[0] - b[0]).slice(0, 6);

  // monthly hours, starts and churn
  const months = Array.from({ length: Number(m.asOf.slice(5, 7)) }, (_, i) => `${m.year}-${String(i + 1).padStart(2, "0")}`);
  const monthly = months.map((mo) => ({
    month: mo,
    hours: r1(completed.filter((s) => dayToIso(s.day).startsWith(mo)).reduce((a, s) => a + (s.actualHours ?? 0), 0)),
    starts: m.clients.filter((c) => c.firstShift?.startsWith(mo)).length,
    ended: m.clients.filter((c) => c.status === "Churned" && c.lastShift?.startsWith(mo)).length,
  }));

  // client size bands (last 4 weeks avg weekly hours) among active
  const active = m.clients.filter((c) => c.status === "Active" || c.status === "At risk");
  const band = (h: number) => (h >= 120 ? "24/7 or near (120+ h/wk)" : h >= 40 ? "40–119 h/wk" : h >= 20 ? "20–39 h/wk" : h > 0 ? "<20 h/wk" : "0 h last 4 wks (scheduled only)");
  const bands: Record<string, { clients: number; hoursPerWeek: number }> = {};
  active.forEach((c) => {
    const b = band(c.avgWeeklyHours4w);
    bands[b] = bands[b] ?? { clients: 0, hoursPerWeek: 0 };
    bands[b].clients++;
    bands[b].hoursPerWeek = r1(bands[b].hoursPerWeek + c.avgWeeklyHours4w);
  });
  const activeHrs = active.map((c) => c.avgWeeklyHours4w).sort((a, b) => b - a);
  const totalActiveHrs = activeHrs.reduce((a, b) => a + b, 0);

  // caregivers
  const cgHours = new Map<string, number>();
  const cgRecent = new Set<string>();
  completed.forEach((s) => {
    const k = s.caregiver ?? "?";
    cgHours.set(k, (cgHours.get(k) ?? 0) + (s.actualHours ?? 0));
    if (s.day > asOf - 28) cgRecent.add(k);
  });
  const recentCgHours = [...cgRecent].map((k) => completed.filter((s) => s.caregiver === k && s.day > asOf - 28).reduce((a, s) => a + (s.actualHours ?? 0), 0) / 4).sort((a, b) => b - a);

  // cancellations
  const last90 = shifts.filter((s) => s.day <= asOf && s.day > asOf - 90);
  const cnt = (st: string) => last90.filter((s) => s.status === st).length;

  // early churn
  const started = m.clients.filter((c) => c.firstShift);
  const ended = started.filter((c) => c.status === "Churned");
  const shortEnded = ended.filter((c) => (c.tenureDays ?? 0) <= 28);

  const src = sourceStats(m);
  const out = {
    asOf: m.asOf,
    revenue: {
      ytdBilling: Math.round(o.ytdBilling),
      ytdGrossMargin: Math.round(o.grossMargin),
      grossMarginPct: r1((o.grossMarginPct ?? 0) * 100),
      avgBillRatePerHour: Math.round((o.ytdBilling / o.billedHours) * 100) / 100,
      billedHoursYtd: Math.round(o.billedHours),
      projectedNext30: Math.round(o.projectedNext),
      projectedRestOfYear: Math.round(o.projectedRest),
    },
    hours: {
      last1FullWeek: r1(lastN(1)),
      avgLast4Weeks: r1(lastN(4)),
      avgLast8Weeks: r1(lastN(8)),
      avgLast12Weeks: r1(lastN(12)),
      peakWeek: r1(Math.max(...fullWeeks.map(([, h]) => h))),
      scheduledNextWeeks: nextWeeks.map(([w, h]) => ({ week: dayToIso(w), hours: r1(h) })),
      annualizedRevenueRunRate: Math.round(lastN(4) * 52 * (o.ytdBilling / o.billedHours)),
      annualizedGrossMarginRunRate: Math.round(lastN(4) * 52 * (o.grossMargin / o.billedHours)),
    },
    monthly,
    clients: {
      active: active.length,
      atRisk: o.atRisk,
      churnedYtd: o.churnedYtd,
      scheduledNotStarted: o.scheduledNotStarted,
      startedYtd: started.length,
      endedWithin4Weeks: shortEnded.length,
      endedTotal: ended.length,
      medianTenureDaysEnded: ended.map((c) => c.tenureDays ?? 0).sort((a, b) => a - b)[Math.floor(ended.length / 2)],
      activeSizeBands: bands,
      top1ShareOfActiveHours: r1((activeHrs[0] / totalActiveHrs) * 100),
      top3ShareOfActiveHours: r1((activeHrs.slice(0, 3).reduce((a, b) => a + b, 0) / totalActiveHrs) * 100),
      top1ShareOfYtdBilling: r1((m.clients.map((c) => c.snapshot?.totalBilling ?? 0).sort((a, b) => b - a)[0] / o.ytdBilling) * 100),
      avgActiveClientHoursPerWeek: r1(totalActiveHrs / active.length),
    },
    caregivers: {
      withCompletedShiftsYtd: cgHours.size,
      activeLast4Weeks: cgRecent.size,
      avgHoursPerWeekPerActiveCaregiver: r1(recentCgHours.reduce((a, b) => a + b, 0) / Math.max(1, recentCgHours.length)),
      caregiversOver40hPerWeek: recentCgHours.filter((h) => h > 40).length,
      top5ShareOfRecentHours: r1((recentCgHours.slice(0, 5).reduce((a, b) => a + b, 0) / Math.max(1, recentCgHours.reduce((a, b) => a + b, 0))) * 100),
    },
    shiftReliabilityLast90Days: {
      completed: cnt("Completed"),
      clientCanceled: cnt("Client Canceled"),
      caregiverCanceled: cnt("CG Canceled"),
      caregiverNoShow: cnt("CG No Show"),
      openUnfilled: cnt("Open Shift"),
    },
    referrals: {
      byStatus: Object.fromEntries(["Converted", "Scheduled", "Open", "Lost"].map((s) => [s, m.referrals.filter((r) => r.status === s && !r.missingFromLatest).length])),
      overdueFollowUps: m.referrals.filter((r) => r.overdue).length,
      unattributedBilling: Math.round(o.unattributedBilling),
      unattributedPct: r1((o.unattributedBilling / o.ytdBilling) * 100),
      unattributedClients: o.unattributedCount,
      pendingMatchReview: o.pendingReview,
      byChannel: src.categories.map((c) => ({ channel: c.name, referrals: c.referrals, converted: c.converted, conversionPct: c.conversion == null ? null : r1(c.conversion * 100), ytdBilling: Math.round(c.ytdBilling), activeNow: c.activeNow, medianDaysToStart: c.medianDaysToStart })),
      byOrg: src.orgs.map((g) => ({ org: g.name, channel: g.category, referrals: g.referrals, converted: g.converted, conversionPct: g.conversion == null ? null : r1(g.conversion * 100), ytdBilling: Math.round(g.ytdBilling), activeNow: g.activeNow, lastReferral: g.lastReferral })),
      lostReasons: lostByOrg(m).totals,
    },
    retention: { cohorts: cohorts(m).rows.map((r) => ({ month: r.month, size: r.size, stillActive: r.stillActive, d30: r.points[1]?.rate, d90: r.points[3]?.rate })), tenure: tenure(m) },
  };
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
