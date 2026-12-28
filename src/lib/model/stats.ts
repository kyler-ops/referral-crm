// Aggregations over the read model. Every page derives its numbers here, from
// the same Model, so totals agree everywhere.

import { dayToIso, isoToDay, weekStart } from "../domain/dates";
import { isFuture } from "../domain/status";
import type { ClientRow, Model, ReferralRow } from "./build";

export const ACTIVE_STATUSES = new Set(["Active", "At risk"]);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

// ---------------------------------------------------------------- overview

export function overview(m: Model) {
  const billed = m.clients.filter((c) => c.snapshot);
  const ytdBilling = billed.reduce((a, c) => a + c.snapshot!.totalBilling, 0);
  const grossMargin = billed.reduce((a, c) => a + (c.snapshot!.grossMargin ?? 0), 0);
  const billedHours = billed.reduce((a, c) => a + c.snapshot!.billedHours, 0);
  const caregiverFees = billed.reduce((a, c) => a + (c.snapshot!.caregiverFees ?? 0), 0);
  const unattributed = billed.filter((c) => c.attribution.via === "none");
  const unattributedBilling = unattributed.reduce((a, c) => a + c.snapshot!.totalBilling, 0);
  const rated = m.clients.filter((c) => c.projectedNextN !== null);
  const unrated = m.clients.filter((c) => c.projectedNextN === null && c.futureCount > 0);
  const projectedNext = rated.reduce((a, c) => a + (c.projectedNextN ?? 0), 0);
  const projectedRest = rated.reduce((a, c) => a + (c.projectedRestOfYear ?? 0), 0);
  const unratedNextHours = unrated.reduce((a, c) => {
    const shifts = m.shiftsByClient[c.id] ?? [];
    return a + shifts.filter((s) => isFuture(s, m.asOfDay) && s.day <= m.asOfDay + m.settings.projection_days).reduce((x, s) => x + (s.scheduledHours ?? 0), 0);
  }, 0);
  const lastScheduled = Object.values(m.shiftsByClient).flat().filter((s) => isFuture(s, m.asOfDay)).reduce((a, s) => Math.max(a, s.day), 0);
  return {
    ytdBilling,
    grossMargin,
    grossMarginPct: ytdBilling ? grossMargin / ytdBilling : null,
    billedHours,
    caregiverFees,
    billedClients: billed.length,
    activeClients: m.clients.filter((c) => ACTIVE_STATUSES.has(c.status)).length,
    atRisk: m.clients.filter((c) => c.status === "At risk").length,
    churnedYtd: m.clients.filter((c) => c.status === "Churned").length,
    scheduledNotStarted: m.clients.filter((c) => c.status === "Scheduled, not started").length,
    projectedNext,
    projectedRest,
    unratedClients: unrated.map((c) => c.name),
    unratedNextHours,
    lastScheduledDate: lastScheduled ? dayToIso(lastScheduled) : null,
    unattributedBilling,
    unattributedCount: unattributed.length,
    pendingReview: m.referrals.filter((r) => r.suggestions.length && !r.accepted.length && !r.noClient).length,
  };
}

// ---------------------------------------------------------------- monthly revenue (estimated)

export interface RevenueSeries {
  key: string;
  name: string;
  total: number;
  kind: "org" | "other" | "unattributed";
}

/**
 * Estimated revenue = completed actual hours x the client's YTD Billing/Hr, by month
 * of shift, stacked by referral org (or category). Future scheduled shifts form one
 * "projected" series. Reconciled against the billing export's YTD total.
 */
export function monthlyRevenue(m: Model, by: "org" | "category", topN = 6) {
  const months = Array.from({ length: 12 }, (_, i) => `${m.year}-${String(i + 1).padStart(2, "0")}`);
  const groupOf = (c: ClientRow) => (by === "org" ? c.attribution.orgName : c.attribution.category);
  const totals = new Map<string, number>();
  const cell = new Map<string, number>(); // `${month}|${group}`
  const projected = new Map<string, number>();
  let estimated = 0;
  let unratedHours = 0;
  for (const c of m.clients) {
    const rate = c.snapshot?.billingPerHr ?? null;
    for (const s of m.shiftsByClient[c.id] ?? []) {
      const month = dayToIso(s.day).slice(0, 7);
      if (s.status === "Completed" && s.day <= m.asOfDay) {
        if (rate === null) {
          unratedHours += s.actualHours ?? 0;
          continue;
        }
        const v = (s.actualHours ?? 0) * rate;
        const g = groupOf(c);
        estimated += v;
        totals.set(g, (totals.get(g) ?? 0) + v);
        cell.set(`${month}|${g}`, (cell.get(`${month}|${g}`) ?? 0) + v);
      } else if (isFuture(s, m.asOfDay) && rate !== null) {
        projected.set(month, (projected.get(month) ?? 0) + (s.scheduledHours ?? 0) * rate);
      }
    }
  }
  const ranked = [...totals.entries()].filter(([g]) => g !== "Unattributed").sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, topN).map(([g]) => g);
  const series: RevenueSeries[] = top.map((g) => ({ key: g, name: g, total: totals.get(g)!, kind: "org" }));
  const otherTotal = ranked.slice(topN).reduce((a, [, v]) => a + v, 0);
  if (otherTotal > 0) series.push({ key: "__other", name: `Other (${ranked.length - topN})`, total: otherTotal, kind: "other" });
  if (totals.get("Unattributed")) series.push({ key: "Unattributed", name: "Unattributed", total: totals.get("Unattributed")!, kind: "unattributed" });
  const keyOf = (g: string) => (top.includes(g) || g === "Unattributed" ? g : "__other");
  const rows = months.map((month) => {
    const row: Record<string, number | string> = { month };
    for (const s of series) row[s.key] = 0;
    for (const [k, v] of cell) {
      const [mo, g] = k.split("|");
      if (mo === month) row[keyOf(g)] = (row[keyOf(g)] as number) + v;
    }
    row.projected = projected.get(month) ?? 0;
    return row;
  });
  const actualYtd = m.clients.reduce((a, c) => a + (c.snapshot?.totalBilling ?? 0), 0);
  return {
    rows,
    series,
    reconciliation: { estimated, actualYtd, diff: estimated - actualYtd, unratedHours, projectedTotal: [...projected.values()].reduce((a, b) => a + b, 0) },
  };
}

export function concentration(m: Model, n = 10) {
  const billed = m.clients.filter((c) => c.snapshot).sort((a, b) => b.snapshot!.totalBilling - a.snapshot!.totalBilling);
  const total = billed.reduce((a, c) => a + c.snapshot!.totalBilling, 0);
  let cum = 0;
  const rows = billed.map((c) => {
    cum += c.snapshot!.totalBilling;
    return { id: c.id, name: c.name, billing: c.snapshot!.totalBilling, share: c.snapshot!.totalBilling / total, cumulative: cum / total, status: c.status, org: c.attribution.orgName };
  });
  const shareOf = (k: number) => rows.slice(0, k).reduce((a, r) => a + r.share, 0);
  return { top: rows.slice(0, n), rest: { count: Math.max(0, rows.length - n), billing: rows.slice(n).reduce((a, r) => a + r.billing, 0), share: 1 - shareOf(n) }, top1: shareOf(1), top5: shareOf(5), top10: shareOf(10), total };
}

// ---------------------------------------------------------------- referral sources

export interface SourceStat {
  key: string;
  name: string;
  category: string;
  orgId: number | null;
  contactId: number | null;
  referrals: number;
  converted: number;
  scheduled: number;
  open: number;
  lost: number;
  conversion: number | null;
  ytdBilling: number;
  grossMargin: number;
  billedClients: number;
  avgBillingPerClient: number | null;
  activeNow: number;
  projectedNext: number;
  medianDaysToStart: number | null;
  lastReferral: string | null;
  clientIds: number[];
  referralIds: number[];
}

function emptyStat(key: string, name: string, category: string, orgId: number | null, contactId: number | null): SourceStat {
  return { key, name, category, orgId, contactId, referrals: 0, converted: 0, scheduled: 0, open: 0, lost: 0, conversion: null, ytdBilling: 0, grossMargin: 0, billedClients: 0, avgBillingPerClient: null, activeNow: 0, projectedNext: 0, medianDaysToStart: null, lastReferral: null, clientIds: [], referralIds: [] };
}

function addReferral(s: SourceStat, r: ReferralRow, days: number[]) {
  s.referrals++;
  s.referralIds.push(r.id);
  if (r.status === "Converted") s.converted++;
  else if (r.status === "Scheduled") s.scheduled++;
  else if (r.status === "Open") s.open++;
  else s.lost++;
  if (r.referralDate && (!s.lastReferral || r.referralDate > s.lastReferral)) s.lastReferral = r.referralDate;
  if (r.status === "Converted" && r.daysToFirstShift !== null && r.daysToFirstShift >= 0) days.push(r.daysToFirstShift);
}

function addClient(s: SourceStat, c: ClientRow) {
  s.clientIds.push(c.id);
  if (c.snapshot) {
    s.ytdBilling += c.snapshot.totalBilling;
    s.grossMargin += c.snapshot.grossMargin ?? 0;
    s.billedClients++;
  }
  if (ACTIVE_STATUSES.has(c.status)) s.activeNow++;
  s.projectedNext += c.projectedNextN ?? 0;
}

function finish(s: SourceStat, days: number[]) {
  s.conversion = s.referrals ? s.converted / s.referrals : null;
  s.avgBillingPerClient = s.billedClients ? s.ytdBilling / s.billedClients : null;
  s.medianDaysToStart = median(days);
  return s;
}

/** Org rows (with contact children) + category rollup. Billing follows client attribution; counts follow referral rows. */
export function sourceStats(m: Model) {
  const orgMap = new Map<string, { stat: SourceStat; days: number[]; contacts: Map<string, { stat: SourceStat; days: number[] }> }>();
  const orgEntry = (name: string, category: string, orgId: number | null) => {
    let e = orgMap.get(name);
    if (!e) {
      e = { stat: emptyStat(`org:${name}`, name, category, orgId, null), days: [], contacts: new Map() };
      orgMap.set(name, e);
    }
    return e;
  };
  const contactEntry = (org: ReturnType<typeof orgEntry>, name: string | null, contactId: number | null) => {
    const label = name ?? "(contact not specified)";
    let e = org.contacts.get(label);
    if (!e) {
      e = { stat: emptyStat(`${org.stat.key}|${label}`, label, org.stat.category, org.stat.orgId, contactId), days: [] };
      org.contacts.set(label, e);
    }
    return e;
  };
  for (const r of m.referrals) {
    if (r.missingFromLatest) continue;
    const o = orgEntry(r.orgName, r.category, r.orgId);
    addReferral(o.stat, r, o.days);
    const c = contactEntry(o, r.contactName, r.contactId);
    addReferral(c.stat, r, c.days);
  }
  for (const c of m.clients) {
    const a = c.attribution;
    const o = orgEntry(a.orgName, a.category, a.orgId);
    addClient(o.stat, c);
    addClient(contactEntry(o, a.contactName, a.contactId).stat, c);
  }
  const orgs = [...orgMap.values()].map((e) => ({
    ...finish(e.stat, e.days),
    contacts: [...e.contacts.values()].map((x) => finish(x.stat, x.days)).sort((a, b) => b.ytdBilling - a.ytdBilling || b.referrals - a.referrals),
  }));
  orgs.sort((a, b) => b.ytdBilling - a.ytdBilling || b.referrals - a.referrals);

  const catMap = new Map<string, { stat: SourceStat; days: number[] }>();
  for (const r of m.referrals) {
    if (r.missingFromLatest) continue;
    const k = r.category;
    if (!catMap.has(k)) catMap.set(k, { stat: emptyStat(`cat:${k}`, k, k, null, null), days: [] });
    const e = catMap.get(k)!;
    addReferral(e.stat, r, e.days);
  }
  for (const c of m.clients) {
    const k = c.attribution.category;
    if (!catMap.has(k)) catMap.set(k, { stat: emptyStat(`cat:${k}`, k, k, null, null), days: [] });
    addClient(catMap.get(k)!.stat, c);
  }
  const categories = [...catMap.values()].map((e) => finish(e.stat, e.days)).sort((a, b) => b.ytdBilling - a.ytdBilling);
  return { orgs, categories };
}

// ---------------------------------------------------------------- retention

export function heatmap(m: Model) {
  const asOfWeekIdx = m.weeks.findIndex((w, i) => isoToDay(w) <= m.asOfDay && (i === m.weeks.length - 1 || isoToDay(m.weeks[i + 1]) > m.asOfDay));
  const rows = m.clients
    .filter((c) => c.firstShift)
    .sort((a, b) => a.firstShift!.localeCompare(b.firstShift!) || a.name.localeCompare(b.name))
    .map((c) => ({ id: c.id, name: c.name, status: c.status, firstShift: c.firstShift, lastShift: c.lastShift, org: c.attribution.orgName, weekly: c.weekly.map((w) => ({ c: w.completed, s: w.scheduled })) }));
  const max = Math.max(1, ...rows.flatMap((r) => r.weekly.map((w) => Math.max(w.c, w.s))));
  return { weeks: m.weeks, asOfWeekIdx, rows, max };
}

/** Start-month cohorts: share of clients still served N days after their first shift. */
export function cohorts(m: Model, checkpoints = [7, 30, 60, 90, 180]) {
  const started = m.clients.filter((c) => c.firstShift);
  const byMonth = new Map<string, ClientRow[]>();
  started.forEach((c) => byMonth.set(c.firstShift!.slice(0, 7), [...(byMonth.get(c.firstShift!.slice(0, 7)) ?? []), c]));
  const retainedAt = (c: ClientRow, k: number) => {
    const first = isoToDay(c.firstShift!);
    if (first + k > m.asOfDay) return null; // not old enough to know
    const last = isoToDay(c.lastShift!);
    return last >= first + k || ACTIVE_STATUSES.has(c.status) ? 1 : 0;
  };
  const rows = [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, cs]) => ({
      month,
      size: cs.length,
      stillActive: cs.filter((c) => ACTIVE_STATUSES.has(c.status)).length,
      points: checkpoints.map((k) => {
        const vals = cs.map((c) => retainedAt(c, k)).filter((v): v is 0 | 1 => v !== null);
        return { k, eligible: vals.length, retained: vals.reduce((a: number, b) => a + b, 0), rate: vals.length ? vals.reduce((a: number, b) => a + b, 0) / vals.length : null };
      }),
    }));
  return { checkpoints, rows };
}

export const TENURE_BUCKETS = [
  { label: "1 shift / <1 wk", max: 7 },
  { label: "1–4 wks", max: 28 },
  { label: "1–3 mo", max: 91 },
  { label: "3–6 mo", max: 182 },
  { label: "6+ mo", max: Infinity },
];

export function tenure(m: Model) {
  const started = m.clients.filter((c) => c.tenureDays !== null);
  return TENURE_BUCKETS.map((b, i) => {
    const min = i === 0 ? 0 : TENURE_BUCKETS[i - 1].max;
    const inB = started.filter((c) => c.tenureDays! > min && c.tenureDays! <= b.max);
    return {
      bucket: b.label,
      ongoing: inB.filter((c) => ACTIVE_STATUSES.has(c.status) || c.status === "Lapsing").length,
      ended: inB.filter((c) => c.status === "Churned").length,
      billing: inB.reduce((a, c) => a + (c.snapshot?.totalBilling ?? 0), 0),
    };
  });
}

export function effectiveChurnReason(c: ClientRow) {
  return c.churnReason ?? c.suggestedChurnReason ?? "Unknown";
}

export function churnByOrg(m: Model) {
  const churned = m.clients.filter((c) => c.status === "Churned");
  const reasons = [...new Set(churned.map(effectiveChurnReason))].sort((a, b) => (a === "Unknown" ? 1 : b === "Unknown" ? -1 : a.localeCompare(b)));
  const orgs = new Map<string, Record<string, number>>();
  churned.forEach((c) => {
    const o = orgs.get(c.attribution.orgName) ?? {};
    const r = effectiveChurnReason(c);
    o[r] = (o[r] ?? 0) + 1;
    orgs.set(c.attribution.orgName, o);
  });
  return {
    reasons,
    rows: [...orgs.entries()].map(([org, counts]) => ({ org, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total),
  };
}

export function lostByOrg(m: Model) {
  const lost = m.referrals.filter((r) => r.status === "Lost" && !r.missingFromLatest);
  const reasons = [...new Set(lost.map((r) => r.lostReason ?? "Unknown"))].sort();
  const orgs = new Map<string, Record<string, number>>();
  lost.forEach((r) => {
    const o = orgs.get(r.orgName) ?? {};
    const k = r.lostReason ?? "Unknown";
    o[k] = (o[k] ?? 0) + 1;
    orgs.set(r.orgName, o);
  });
  const totals: Record<string, number> = {};
  lost.forEach((r) => (totals[r.lostReason ?? "Unknown"] = (totals[r.lostReason ?? "Unknown"] ?? 0) + 1));
  return {
    reasons: reasons.sort((a, b) => totals[b] - totals[a]),
    totals,
    rows: [...orgs.entries()].map(([org, counts]) => ({ org, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total),
  };
}

// ---------------------------------------------------------------- data quality

export function dataQuality(m: Model) {
  const clientById = new Map(m.clients.map((c) => [c.id, c]));
  const reviewQueue = m.referrals.filter((r) => r.suggestions.length && !r.noClient && !r.missingFromLatest);
  const sourceReview = m.sourceAliases.filter((s) => s.needsReview || !s.orgId);
  const unattributed = m.clients.filter((c) => c.snapshot && c.attribution.via === "none").sort((a, b) => b.snapshot!.totalBilling - a.snapshot!.totalBilling);
  const startingNoShifts = m.referrals.filter(
    (r) =>
      !r.missingFromLatest &&
      (r.statedStart !== null || /\b(start(ing|ed)?|begin\w*|began) service\b|\bservice (start|began)/i.test(r.notes)) &&
      r.status !== "Converted" &&
      r.status !== "Scheduled" &&
      (r.statedStart === null || r.statedStart >= dayToIso(isoToDay(m.asOf) - 365)),
  );
  const hoursMismatch = m.clients
    .filter((c) => c.hoursDiffPct !== null && Math.abs(c.hoursDiffPct) * 100 > m.settings.hours_diff_pct)
    .map((c) => {
      const gap = c.snapshot!.billedHours - c.actualHours - c.inProgressHours;
      // An unbilled client with the same surname whose hours equal the gap: billed on this account.
      const household = m.clients.find((o) => !o.snapshot && o.last.toLowerCase() === c.last.toLowerCase() && Math.abs(o.actualHours - gap) < 0.5);
      return { client: c, gap, note: household ? `${household.name}'s ${household.actualHours.toFixed(2)} h (no billing record of their own) match this gap: likely billed on this account` : null };
    });
  const referralBeforeStart = m.referrals.flatMap((r) =>
    r.accepted
      .map((a) => clientById.get(a.clientId)!)
      .filter((c) => c.firstShift && r.referralDate && isoToDay(c.firstShift) < isoToDay(r.referralDate) - 30)
      .map((c) => ({ referral: r, client: c, days: isoToDay(r.referralDate!) - isoToDay(c.firstShift!) })),
  );
  const names = new Map<string, ReferralRow[]>();
  m.referrals.forEach((r) => {
    const k = r.name.toLowerCase().trim();
    if (k && !/^(mom|husband|unknown|mary|amy|thomas)$/.test(k)) names.set(k, [...(names.get(k) ?? []), r]);
  });
  const duplicates = [...names.values()].filter((rs) => rs.length > 1);
  const autoMatches = m.referrals.flatMap((r) => r.accepted.filter((a) => a.source === "auto").map((a) => ({ referral: r, link: a })));
  const missing = m.referrals.filter((r) => r.missingFromLatest);
  const blanks = m.referrals.filter((r) => !r.name.trim() || !r.sourceRaw.trim() || !r.referralDate);
  const shiftOnly = m.clients.filter((c) => !c.snapshot);
  return { reviewQueue, sourceReview, unattributed, startingNoShifts, hoursMismatch, referralBeforeStart, duplicates, autoMatches, missing, blanks, shiftOnly };
}

// ---------------------------------------------------------------- rankings (who refers best)

export interface RankRow {
  key: string;
  name: string;
  org: string | null;
  channel: string;
  referrals: number;
  converted: number;
  conversion: number | null;
  ytdBilling: number;
  perReferral: number | null;
  activeNow: number;
  last90: number;
  prior90: number;
  medianDaysToStart: number | null;
  earlyEnds: number;
  lastReferral: string | null;
}

/** Ranked partners at three levels. Billing follows client attribution; counts follow the tracker. */
export function rankings(m: Model) {
  const { orgs, categories } = sourceStats(m);
  const refById = new Map(m.referrals.map((r) => [r.id, r]));
  const clientById = new Map(m.clients.map((c) => [c.id, c]));
  const windowCounts = (ids: number[]) => {
    let last90 = 0;
    let prior90 = 0;
    for (const id of ids) {
      const d = refById.get(id)?.referralDate;
      if (!d) continue;
      const age = m.asOfDay - isoToDay(d);
      if (age >= 0 && age < 90) last90++;
      else if (age >= 90 && age < 180) prior90++;
    }
    return { last90, prior90 };
  };
  const earlyEnds = (ids: number[]) => ids.map((id) => clientById.get(id)!).filter((c) => c.status === "Churned" && (c.tenureDays ?? 0) <= 28).length;
  const row = (s: SourceStat, org: string | null): RankRow => ({
    key: s.key,
    name: s.name,
    org,
    channel: s.category,
    referrals: s.referrals,
    converted: s.converted,
    conversion: s.conversion,
    ytdBilling: s.ytdBilling,
    perReferral: s.referrals ? s.ytdBilling / s.referrals : null,
    activeNow: s.activeNow,
    ...windowCounts(s.referralIds),
    medianDaysToStart: s.medianDaysToStart,
    earlyEnds: earlyEnds(s.clientIds),
    lastReferral: s.lastReferral,
  });
  const known = orgs.filter((o) => o.name !== "Unattributed");
  const people = known
    .flatMap((o) => o.contacts.filter((c) => c.name !== "(contact not specified)").map((c) => row(c, o.name)))
    .sort((a, b) => b.ytdBilling - a.ytdBilling || b.converted - a.converted || b.referrals - a.referrals);
  const orgRows = known.map((o) => row(o, null));
  const channels = categories.filter((c) => c.name !== "Unattributed").map((c) => row(c, null));
  const unattributed = orgs.find((o) => o.name === "Unattributed");

  // referrals per month, top 5 orgs by YTD referral count + Other
  const months = Array.from({ length: Number(m.asOf.slice(5, 7)) }, (_, i) => `${m.year}-${String(i + 1).padStart(2, "0")}`);
  const live = m.referrals.filter((r) => !r.missingFromLatest && r.referralDate?.startsWith(String(m.year)) && r.referralDate <= m.asOf);
  const counts = new Map<string, number>();
  live.forEach((r) => counts.set(r.orgName, (counts.get(r.orgName) ?? 0) + 1));
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
  const series = [...top.map((k) => ({ key: k, name: k, kind: "org" })), ...(counts.size > top.length ? [{ key: "__other", name: "All other sources", kind: "other" }] : [])];
  const monthly = months.map((mo) => {
    const rowM: Record<string, number | string> = { month: mo };
    for (const s of series) rowM[s.key] = 0;
    for (const r of live.filter((x) => x.referralDate!.startsWith(mo))) {
      const k = top.includes(r.orgName) ? r.orgName : "__other";
      rowM[k] = (rowM[k] as number) + 1;
    }
    return rowM;
  });

  return {
    people,
    orgs: orgRows,
    channels,
    unattributed: unattributed ? { billing: unattributed.ytdBilling, clients: unattributed.billedClients } : { billing: 0, clients: 0 },
    monthly,
    series,
  };
}

// ---------------------------------------------------------------- weekly scorecard (feeds the Notion Weekly Scorecard)

/** Full Mon–Sun weeks that have ended on or before the data date, newest first. */
export function fullWeeks(m: Model, n = 12) {
  const out: string[] = [];
  let w = weekStart(m.asOfDay);
  if (w + 6 > m.asOfDay) w -= 7;
  for (let i = 0; i < n; i++, w -= 7) out.push(dayToIso(w));
  return out;
}

export function weeklyScorecard(m: Model, weekIso: string) {
  const w = isoToDay(weekIso);
  const inWeek = (day: number) => day >= w && day <= w + 6;
  const shifts = Object.values(m.shiftsByClient).flat();
  const done = shifts.filter((s) => s.status === "Completed" && inWeek(s.day) && s.day <= m.asOfDay);
  const refs = m.referrals.filter((r) => !r.missingFromLatest && r.referralDate && inWeek(isoToDay(r.referralDate)));
  const latest = fullWeeks(m, 1)[0] === weekIso;
  const nextWeek = shifts.filter((s) => isFuture(s, m.asOfDay) && s.day >= w + 7 && s.day <= w + 13);
  return {
    weekOf: weekIso,
    latest,
    billedHours: Math.round(done.reduce((a, s) => a + (s.actualHours ?? 0), 0) * 10) / 10,
    caregiversWorking: new Set(done.map((s) => s.caregiver).filter(Boolean)).size,
    newReferrals: refs.length,
    referralsOutsideTopSource: refs.filter((r) => r.orgName !== topSource(m)).length,
    newPlacementsStarted: m.clients.filter((c) => c.firstShift && inWeek(isoToDay(c.firstShift.slice(0, 10)))).length,
    // point-in-time numbers: only meaningful for the latest week
    scheduledHoursNextWeek: latest ? Math.round(nextWeek.reduce((a, s) => a + (s.scheduledHours ?? 0), 0) * 10) / 10 : null,
    activeClients: latest ? m.clients.filter((c) => ACTIVE_STATUSES.has(c.status)).length : null,
    overdueFollowUps: latest ? m.referrals.filter((r) => r.overdue && !r.missingFromLatest).length : null,
  };
}

/** The organization with the most referrals overall: used to track dependence on one source. */
function topSource(m: Model): string | null {
  const n = new Map<string, number>();
  for (const r of m.referrals) if (r.orgName && !r.missingFromLatest) n.set(r.orgName, (n.get(r.orgName) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
