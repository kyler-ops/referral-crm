import { AGENCY_NAME } from "./brand";
// Builds a single self-contained, interactive HTML snapshot of the CRM:
// data + CSS + JS inlined, no network requests, opens by double-click.
// Read-only: it's a point-in-time copy to share privately (contains client names).

import fs from "node:fs";
import path from "node:path";
import type { DB } from "./db";
import { dayToIso, isoToDay } from "./domain/dates";
import { segmentNotes } from "./domain/notes";
import { todayIso } from "./domain/prospects";
import { TIERS, planDay, suggestStops } from "./domain/routes";
import type { Model } from "./model/build";
import { getStart, listStops, routedStops } from "./routes";
import { churnByOrg, cohorts, concentration, dataQuality, effectiveChurnReason, heatmap, lostByOrg, monthlyRevenue, overview, sourceStats, tenure } from "./model/stats";

const time = (iso: string | null) => {
  if (!iso || iso.length < 16) return "";
  const h = Number(iso.slice(11, 13));
  return `${((h + 11) % 12) + 1}:${iso.slice(14, 16)}${h < 12 ? "a" : "p"}`;
};
const r2 = (n: number | null | undefined) => (n == null ? null : Math.round(n * 100) / 100);

export function snapshotData(m: Model) {
  const o = overview(m);
  const { orgs, categories } = sourceStats(m);
  const clientById = new Map(m.clients.map((c) => [c.id, c]));
  const refById = new Map(m.referrals.map((r) => [r.id, r]));
  const ctx = (r: { referralDate: string | null }) => (r.referralDate ? isoToDay(r.referralDate) : isoToDay(`${m.year}-01-01`) - 30);
  const dq = dataQuality(m);

  const clients = m.clients.map((c) => ({
    id: c.id,
    name: c.name,
    status: c.status,
    why: c.statusWhy,
    org: c.attribution.orgName,
    contact: c.attribution.contactName,
    via: c.attribution.via,
    payer: c.payerType ?? (c.snapshot ? "" : "Not billed"),
    first: c.firstShift,
    last: c.lastShift,
    tenure: c.tenureDays,
    billing: r2(c.snapshot?.totalBilling),
    gm: r2(c.snapshot?.grossMargin),
    gmPct: c.snapshot?.grossMarginPct ?? null,
    rate: r2(c.snapshot?.billingPerHr),
    billedHours: r2(c.snapshot?.billedHours),
    actualHours: r2(c.actualHours),
    avgWeekly: r2(c.avgWeeklyHours4w),
    next4w: r2(c.schedHoursNext4w),
    next30: r2(c.projectedNextN),
    cancels: c.clientCancels,
    cgCancels: c.cgCancels,
    cgs: c.caregivers.map((g) => [g.name, g.shifts, r2(g.hours)]),
    churn: c.status === "Churned" || c.status === "Never started" ? (c.churnReason ?? (c.suggestedChurnReason ? `${c.suggestedChurnReason} (from notes)` : null)) : null,
    weekly: c.weekly.map((w) => [r2(w.completed), r2(w.scheduled)]),
    shifts: (m.shiftsByClient[c.id] ?? []).map((s) => [dayToIso(s.day), `${time(s.actualStart ?? s.scheduledStart)}–${time(s.actualEnd ?? s.scheduledEnd)}`, s.status, s.caregiver ?? "", r2(s.status === "Completed" ? s.actualHours : s.scheduledHours)]),
    refs: c.referralIds.map((id) => {
      const r = refById.get(id)!;
      return { name: r.name, source: r.sourceRaw, org: r.orgName, contact: r.contactName, date: r.referralDate, phone: r.phone, family: r.contact, entries: segmentNotes(r.notes, ctx(r)).map((s) => [s.day !== null ? dayToIso(s.day) : null, s.text]) };
    }),
    pendingFrom: c.attribution.via === "none" ? c.pendingReferralIds.map((id) => refById.get(id)!.name) : [],
  }));

  const pipeRow = (r: (typeof m.referrals)[number]) => ({
    name: r.name || "(no name)",
    org: r.orgName,
    contact: r.contactName,
    phone: r.phone,
    family: r.contact,
    date: r.referralDate,
    last: r.lastActivity,
    fu: r.nextFollowUp,
    phrase: r.followUpPhrase,
    overdue: r.overdue,
    note: r.lastNote,
    notes: r.notes,
    status: r.status,
    reason: r.lostReason,
    evidence: r.lostEvidence,
    pending: r.suggestions.length > 0 && !r.accepted.length,
    clients: r.accepted.map((a) => a.clientName).join(", "),
  });

  const strip = <T extends { clientIds: number[]; referralIds: number[] }>(s: T) => {
    const { clientIds, referralIds, ...rest } = s;
    return { ...rest, clients: clientIds.map((id) => id), refs: referralIds.length };
  };

  const findings: string[] = [];
  dq.hoursMismatch.forEach(({ client: c, note }) => findings.push(`${c.name}: billed hours exceed recorded hours by ${(c.snapshot!.billedHours - c.actualHours - c.inProgressHours).toFixed(1)} h. ${note ?? ""}`));
  dq.startingNoShifts.filter((r) => !r.suggestions.length).forEach((r) => findings.push(`${r.name} (${r.orgName}): notes say "${r.statedStartPhrase ?? "starting service"}" but there are no shifts on file.`));
  dq.referralBeforeStart.forEach((x) => findings.push(`${x.client.name}: tracker row ("${x.referral.sourceRaw}") dated ${x.days} days after service began. Likely a returning client.`));
  dq.shiftOnly.filter((c) => c.status === "Scheduled, not started" || c.status === "Never started").forEach((c) => findings.push(`${c.name}: ${c.status.toLowerCase()} (${c.statusWhy}), no billing yet.`));

  const rev = monthlyRevenue(m, "org");
  const revCat = monthlyRevenue(m, "category");
  return {
    meta: { asOf: m.asOf, year: m.year, generated: new Date().toISOString(), lastScheduled: o.lastScheduledDate, settings: m.settings },
    kpis: o,
    revenue: { org: { rows: rev.rows, series: rev.series }, cat: { rows: revCat.rows, series: revCat.series }, rec: rev.reconciliation },
    concentration: concentration(m),
    orgs: orgs.map((g) => ({ ...strip(g), contacts: g.contacts.map(strip) })),
    categories: categories.map(strip),
    clients,
    weeks: m.weeks,
    heat: heatmap(m).rows.map((r) => r.id),
    asOfWeekIdx: heatmap(m).asOfWeekIdx,
    cohorts: cohorts(m),
    tenure: tenure(m),
    churn: churnByOrg(m),
    churnedList: m.clients.filter((c) => c.status === "Churned").map((c) => ({ name: c.name, last: c.lastShift, reason: effectiveChurnReason(c) })),
    open: m.referrals.filter((r) => (r.status === "Open" || r.status === "Scheduled") && !r.missingFromLatest).map(pipeRow),
    lost: m.referrals.filter((r) => r.status === "Lost" && !r.missingFromLatest).map(pipeRow),
    lostByOrg: lostByOrg(m),
    refCounts: ["Converted", "Scheduled", "Open", "Lost"].map((s) => [s, m.referrals.filter((r) => r.status === s && !r.missingFromLatest).length]),
    dq: {
      unattributed: dq.unattributed.map((c) => ({ id: c.id, name: c.name, billing: c.snapshot!.totalBilling, first: c.firstShift, last: c.lastShift, pending: c.pendingReferralIds.length > 0 })),
      review: dq.reviewQueue.map((r) => ({ name: r.name, org: r.orgName, source: r.sourceRaw, date: r.referralDate, start: r.statedStartPhrase, suggestions: r.suggestions.map((s) => ({ client: s.clientName, conf: s.confidence, owner: s.source === "seed-probable", evidence: s.evidence })) })),
      findings,
    },
    clientIndex: Object.fromEntries([...clientById.keys()].map((id, i) => [id, i])),
  };
}

/** Stops with their schedule, and a suggested day per area. The starting point is used for timing but never written to the file. */
export async function snapshotRoutes(db: DB, m: Model) {
  const today = todayIso();
  const start = await getStart(db);
  const stops = routedStops(m, await listStops(db), today);
  const orgName = new Map(m.orgs.map((o) => [o.id, o.name]));
  const zones = [...new Set(stops.flatMap((s) => (s.zone ? [s.zone] : [])))].sort();
  return {
    today,
    days: [null, ...zones].map((zone) => ({
      zone,
      plan: planDay(suggestStops(stops, today, 6, zone).map((s) => ({ id: s.id, kind: s.kind, minutes: s.allow, point: s.point })), start),
    })),
    stops: stops.map((s) => ({
      id: s.id, name: s.name, zone: s.zone, kind: s.kind, source: s.orgId ? (orgName.get(s.orgId) ?? null) : null, tier: s.tier, every: TIERS[s.tier].every, why: s.why, referrals: s.referrals,
      lastReferral: s.lastReferral, lastVisit: s.lastVisit, nextDue: s.nextDue, allow: s.allow, learned: s.learnedMinutes, visits: s.visits.map((v) => ({ day: v.day, outcome: v.outcome, minutes: v.minutes, note: v.note })),
    })),
  };
}

const ASSET_DIR = () => path.join(/* turbopackIgnore: true */ process.cwd(), ["src", "snapshot"].join(path.sep));

export async function snapshotHtml(db: DB, m: Model): Promise<string> {
  const data = { ...snapshotData(m), routes: await snapshotRoutes(db, m) };
  const css = fs.readFileSync(path.join(ASSET_DIR(), "app.css"), "utf8");
  const js = fs.readFileSync(path.join(ASSET_DIR(), "app.js"), "utf8");
  const LS = new RegExp(String.fromCharCode(0x2028), "g");
  const PS = new RegExp(String.fromCharCode(0x2029), "g");
  // Escape so note text can never close the script tag; keep JSON valid JS.
  const BS = String.fromCharCode(92);
  const json = JSON.stringify(data).replace(/</g, BS + "u003c").replace(LS, BS + "u2028").replace(PS, BS + "u2029");
  const title = `CRM snapshot · data as of ${m.asOf}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'none'">
<title>${title}</title>
<style>${css}</style>
</head>
<body>
<div id="app"></div>
<script>window.__AGENCY__ = ${JSON.stringify(AGENCY_NAME).replace(/</g, BS + "u003c")}; window.DATA = ${json};</script>
<script>${js}</script>
</body>
</html>`;
}

export const snapshotFileName = (m: Model) => `CRM_Snapshot_${m.asOf}.html`;
