// The single read model every page uses, so numbers agree across pages.
// Small data (~4k shifts), so we compute it fresh per request.

import type { DB } from "../db";
import { getSettings } from "../db";
import { dayToIso, isoToDay, weekStart, ymdToDay } from "../domain/dates";
import { loadNameMappings } from "../domain/ownerSeeds";
import { matchReferrals, type Decision, type MatchClient, type MatchLink, type MatchReferral } from "../domain/matching";
import { classifyLostReason, cleanNotes, parseStatedStart, segmentNotes, suggestChurnReason, type LostReason } from "../domain/notes";
import { rawKey, type Settings } from "../domain/seeds";
import { resolveSource } from "../domain/sources";
import { deriveClientStatus, deriveReferralStatus, isFuture, type ClientStatus, type ReferralStatus, type ShiftLite } from "../domain/status";

export interface Org {
  id: number;
  name: string;
  category: string;
}
export interface Contact {
  id: number;
  orgId: number;
  name: string;
}

export interface Shift {
  id: number;
  status: string;
  day: number;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  caregiver: string | null;
  actualHours: number | null;
  scheduledHours: number | null;
  clientName: string;
}

export interface Snapshot {
  billedHours: number;
  billingPerHr: number | null;
  totalBilling: number;
  caregiverFees: number | null;
  overtureFees: number | null;
  grossMargin: number | null;
  grossMarginPct: number | null;
  payerType: string | null;
  inserviceDays: number | null;
  registryDays: number | null;
  snapshotDate: string;
}

export interface Attribution {
  via: "manual" | "referral" | "none";
  orgId: number | null;
  orgName: string; // "Unattributed" when none
  category: string; // "Unattributed" when none
  contactId: number | null;
  contactName: string | null;
  referralId: number | null;
  subChannel: string | null;
}

export interface ClientRow {
  id: number;
  overtureId: number | null;
  name: string;
  first: string;
  last: string;
  payerType: string | null;
  status: ClientStatus;
  derivedStatus: ClientStatus;
  statusWhy: string;
  statusOverride: string | null;
  churnReason: string | null;
  suggestedChurnReason: string | null;
  churnEvidence: string | null;
  notes: string | null;
  attrNote: string | null;
  firstShift: string | null;
  lastShift: string | null;
  firstAnyShift: string | null;
  tenureDays: number | null;
  completedCount: number;
  futureCount: number;
  snapshot: Snapshot | null;
  actualHours: number; // completed YTD
  inProgressHours: number; // "Checked In" today, at scheduled length (billing exports include these)
  hoursDiffPct: number | null; // (actual + in progress - billed) / billed
  avgWeeklyHours4w: number;
  schedHoursNext4w: number;
  schedHoursRestOfYear: number;
  projectedNextN: number | null; // $ in settings.projection_days, null when no rate
  projectedRestOfYear: number | null;
  clientCancels: number;
  cgCancels: number;
  noShows: number;
  caregivers: { name: string; shifts: number; hours: number }[];
  weekly: { week: string; completed: number; scheduled: number }[];
  attribution: Attribution;
  referralIds: number[];
  pendingReferralIds: number[];
  recentClientCancels: number;
  trailingHours: number;
  nextHours: number;
}

export interface ReferralRow {
  id: number;
  key: string;
  rowNum: number | null;
  notes: string;
  sourceRaw: string;
  referralDate: string | null;
  name: string;
  phone: string;
  contact: string;
  address: string;
  city: string;
  flag: string;
  hourly: string;
  orgId: number | null;
  orgName: string;
  category: string;
  contactId: number | null;
  contactName: string | null;
  subChannel: string | null;
  secondaryOrgName: string | null;
  secondaryContactName: string | null;
  sourceNeedsReview: boolean;
  sourceReviewReason: string | null;
  statedStart: string | null;
  statedStartPhrase: string | null;
  accepted: (MatchLink & { clientName: string })[];
  suggestions: (MatchLink & { clientName: string })[];
  noClient: boolean;
  status: ReferralStatus;
  derivedStatus: ReferralStatus;
  statusOverride: string | null;
  lostReason: string | null;
  derivedLostReason: LostReason | null;
  lostReasonOverride: string | null;
  lostEvidence: string | null;
  nextFollowUp: string | null;
  followUpPhrase: string | null;
  followUpOverride: string | null;
  overdue: boolean;
  lastActivity: string | null;
  lastNote: string;
  firstShift: string | null;
  daysToFirstShift: number | null;
  missingFromLatest: boolean;
  userNotes: string | null;
}

export interface ImportRow {
  id: number;
  kind: string;
  fileName: string;
  importedAt: string;
  rowCount: number;
  droppedCount: number;
  asOf: string | null;
  summary: unknown;
}

export interface Model {
  asOf: string;
  asOfDay: number;
  year: number;
  settings: Settings;
  orgs: Org[];
  contacts: Contact[];
  clients: ClientRow[];
  referrals: ReferralRow[];
  shiftsByClient: Record<number, Shift[]>;
  imports: ImportRow[];
  sourceAliases: SourceAliasRow[];
  weeks: string[];
  latestMetricsImport: ImportRow | null;
  latestShiftsImport: ImportRow | null;
  latestReferralsImport: ImportRow | null;
}

export interface SourceAliasRow {
  id: number;
  raw: string;
  rawKey: string;
  orgId: number | null;
  orgName: string | null;
  contactId: number | null;
  contactName: string | null;
  subChannel: string | null;
  secondaryOrgName: string | null;
  secondaryContactName: string | null;
  source: string;
  needsReview: boolean;
  reviewReason: string | null;
  referralCount: number;
}

const UNATTRIBUTED: Attribution = { via: "none", orgId: null, orgName: "Unattributed", category: "Unattributed", contactId: null, contactName: null, referralId: null, subChannel: null };

export async function buildModel(db: DB): Promise<Model> {
  const settings = await getSettings(db);
  const imports: ImportRow[] = (await db.all<{ id: number; kind: string; file_name: string; imported_at: string; row_count: number; dropped_count: number; as_of: string | null; summary_json: string | null }>("SELECT * FROM imports ORDER BY id DESC"))
    .map((r) => ({ id: r.id, kind: r.kind, fileName: r.file_name, importedAt: r.imported_at, rowCount: r.row_count, droppedCount: r.dropped_count, asOf: r.as_of, summary: r.summary_json ? JSON.parse(r.summary_json) : null }));
  const latest = (k: string) => imports.find((i) => i.kind === k) ?? null;
  const latestShiftsImport = latest("shifts");
  const latestMetricsImport = latest("metrics");
  const latestReferralsImport = latest("referrals");

  // shift files merge by date range, so the as-of comes from all stored shifts, not just the latest file
  const asOf =
    (await db.get<{ d: string | null }>("SELECT max(substr(actual_start,1,10)) d FROM shifts WHERE status='Completed'"))?.d ??
    latestShiftsImport?.asOf ??
    new Date().toISOString().slice(0, 10);
  const asOfDay = isoToDay(asOf);
  const year = Number(asOf.slice(0, 4));
  const yearStart = ymdToDay(year, 1, 1);
  const yearEnd = ymdToDay(year, 12, 31);

  const orgs = (await db.all<Org>("SELECT id, name, category FROM referral_orgs ORDER BY name"));
  const contacts = (await db.all<Contact>('SELECT id, org_id AS "orgId", name FROM referral_contacts ORDER BY name'));
  const orgById = new Map(orgs.map((o) => [o.id, o]));
  const contactById = new Map(contacts.map((c) => [c.id, c]));

  // ---------------- clients + billing + shifts
  const clientRows = (await db.all<{ id: number; overture_id: number | null; canonical_name: string; first_name: string | null; last_name: string | null; payer_type: string | null; status_override: string | null; churn_reason: string | null; notes: string | null; attr_org_id: number | null; attr_contact_id: number | null; attr_note: string | null }>("SELECT * FROM clients ORDER BY canonical_name"));
  const snapByClient = new Map<number, Snapshot>();
  if (latestMetricsImport) {
    // each client's newest snapshot, so a client left out of the latest metrics file keeps their last numbers
    const newestSnapshots = "SELECT b.* FROM billing_snapshots b JOIN (SELECT client_id, max(import_id) AS last_id FROM billing_snapshots GROUP BY client_id) l ON l.client_id = b.client_id AND l.last_id = b.import_id";
    for (const s of (await db.all<{ client_id: number; billed_hours: number; billing_per_hr: number | null; total_billing: number; caregiver_fees: number | null; overture_fees: number | null; gross_margin: number | null; gross_margin_pct: number | null; payer_type: string | null; inservice_days: number | null; registry_days: number | null; snapshot_date: string }>(newestSnapshots))) {
      snapByClient.set(s.client_id, {
        billedHours: s.billed_hours,
        billingPerHr: s.billing_per_hr,
        totalBilling: s.total_billing,
        caregiverFees: s.caregiver_fees,
        overtureFees: s.overture_fees,
        grossMargin: s.gross_margin,
        grossMarginPct: s.gross_margin_pct,
        payerType: s.payer_type,
        inserviceDays: s.inservice_days,
        registryDays: s.registry_days,
        snapshotDate: s.snapshot_date,
      });
    }
  }
  const shiftsByClient: Record<number, Shift[]> = {};
  for (const s of (await db.all<{ id: number; client_id: number | null; status: string; scheduled_start: string | null; scheduled_end: string | null; actual_start: string | null; actual_end: string | null; caregiver_name: string | null; actual_hours: number | null; scheduled_hours: number | null; client_name: string }>("SELECT id, client_id, status, scheduled_start, scheduled_end, actual_start, actual_end, caregiver_name, actual_hours, scheduled_hours, client_name FROM shifts ORDER BY scheduled_start"))) {
    if (s.client_id === null || !s.scheduled_start) continue;
    (shiftsByClient[s.client_id] ??= []).push({
      id: s.id,
      status: s.status,
      day: isoToDay(s.scheduled_start),
      scheduledStart: s.scheduled_start,
      scheduledEnd: s.scheduled_end,
      actualStart: s.actual_start,
      actualEnd: s.actual_end,
      caregiver: s.caregiver_name,
      actualHours: s.actual_hours,
      scheduledHours: s.scheduled_hours,
      clientName: s.client_name,
    });
  }

  const firstWeek = weekStart(yearStart);
  const weekCount = Math.floor((weekStart(yearEnd) - firstWeek) / 7) + 1;
  const weeks = Array.from({ length: weekCount }, (_, i) => dayToIso(firstWeek + i * 7));

  const clients: ClientRow[] = clientRows.map((c) => {
    const shifts = shiftsByClient[c.id] ?? [];
    const lite: ShiftLite[] = shifts.map((s) => ({ status: s.status, day: s.day, actualHours: s.actualHours, scheduledHours: s.scheduledHours }));
    const st = deriveClientStatus(lite, asOfDay, settings);
    const snap = snapByClient.get(c.id) ?? null;
    const completed = shifts.filter((s) => s.status === "Completed" && s.day <= asOfDay);
    const future = shifts.filter((s) => isFuture(s, asOfDay));
    const actualHours = completed.reduce((a, s) => a + (s.actualHours ?? 0), 0);
    const inProgressHours = shifts.filter((s) => s.status === "Checked In").reduce((a, s) => a + (s.scheduledHours ?? 0), 0);
    const rate = snap?.billingPerHr ?? null;
    const sumSched = (pred: (s: Shift) => boolean) => future.filter(pred).reduce((a, s) => a + (s.scheduledHours ?? 0), 0);
    const nextN = sumSched((s) => s.day <= asOfDay + settings.projection_days);
    const rest = sumSched((s) => s.day <= yearEnd);
    const cg = new Map<string, { shifts: number; hours: number }>();
    completed.forEach((s) => {
      const k = s.caregiver ?? "(none)";
      const e = cg.get(k) ?? { shifts: 0, hours: 0 };
      e.shifts++;
      e.hours += s.actualHours ?? 0;
      cg.set(k, e);
    });
    const weekly = weeks.map((w) => ({ week: w, completed: 0, scheduled: 0 }));
    shifts.forEach((s) => {
      const i = Math.floor((weekStart(s.day) - firstWeek) / 7);
      if (i < 0 || i >= weekly.length) return;
      if (s.status === "Completed" && s.day <= asOfDay) weekly[i].completed += s.actualHours ?? 0;
      else if (isFuture(s, asOfDay)) weekly[i].scheduled += s.scheduledHours ?? 0;
    });
    const last4 = completed.filter((s) => s.day > asOfDay - 28).reduce((a, s) => a + (s.actualHours ?? 0), 0);
    const anyDays = shifts.map((s) => s.day);
    const statusOverride = c.status_override && c.status_override.trim() ? c.status_override : null;
    return {
      id: c.id,
      overtureId: c.overture_id,
      name: c.canonical_name,
      first: c.first_name ?? c.canonical_name.split(" ")[0],
      last: c.last_name ?? c.canonical_name.split(" ").slice(1).join(" "),
      payerType: snap?.payerType ?? c.payer_type,
      status: (statusOverride as ClientStatus) ?? st.status,
      derivedStatus: st.status,
      statusWhy: st.why,
      statusOverride,
      churnReason: c.churn_reason,
      suggestedChurnReason: null,
      churnEvidence: null,
      notes: c.notes,
      attrNote: c.attr_note,
      firstShift: st.firstCompletedDay !== null ? dayToIso(st.firstCompletedDay) : null,
      lastShift: st.lastCompletedDay !== null ? dayToIso(st.lastCompletedDay) : null,
      firstAnyShift: anyDays.length ? dayToIso(Math.min(...anyDays)) : null,
      tenureDays:
        st.firstCompletedDay === null
          ? null
          : (st.status === "Churned" || st.status === "Lapsing" ? (st.lastCompletedDay as number) : asOfDay) - st.firstCompletedDay + 1,
      completedCount: st.completedCount,
      futureCount: st.futureCount,
      snapshot: snap,
      actualHours,
      inProgressHours,
      hoursDiffPct: snap && snap.billedHours > 0 ? (actualHours + inProgressHours - snap.billedHours) / snap.billedHours : null,
      avgWeeklyHours4w: last4 / 4,
      schedHoursNext4w: sumSched((s) => s.day <= asOfDay + 28),
      schedHoursRestOfYear: rest,
      projectedNextN: rate !== null ? nextN * rate : null,
      projectedRestOfYear: rate !== null ? rest * rate : null,
      clientCancels: shifts.filter((s) => s.status === "Client Canceled").length,
      cgCancels: shifts.filter((s) => s.status === "CG Canceled").length,
      noShows: shifts.filter((s) => s.status === "CG No Show").length,
      caregivers: [...cg.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.shifts - a.shifts),
      weekly,
      attribution: UNATTRIBUTED,
      referralIds: [],
      pendingReferralIds: [],
      recentClientCancels: st.recentClientCancels,
      trailingHours: st.trailingHours,
      nextHours: st.nextHours,
    };
  });
  const clientById = new Map(clients.map((c) => [c.id, c]));

  // ---------------- source aliases
  const saRows = (await db.all<{ id: number; raw: string; raw_key: string; org_id: number | null; contact_id: number | null; sub_channel: string | null; secondary_org_id: number | null; secondary_contact_id: number | null; source: string; needs_review: number; review_reason: string | null }>("SELECT * FROM source_aliases ORDER BY raw"));
  const saByKey = new Map(saRows.map((r) => [r.raw_key, r]));

  // ---------------- referrals + matching
  const refRows = (await db.all<{ id: number; ref_key: string; row_num: number | null; notes: string | null; referral_source: string | null; referral_date: string | null; name: string | null; phone: string | null; contact: string | null; address: string | null; city: string | null; flag: string | null; hourly: string | null; missing_from_latest: number; status_override: string | null; lost_reason_override: string | null; followup_override: string | null; user_notes: string | null }>("SELECT * FROM referrals ORDER BY row_num"));
  const aliasRows = (await db.all<{ alias_key: string; client_id: number; source: "seed" | "manual" | "auto" }>("SELECT alias_key, client_id, source FROM client_aliases"));
  const aliases = new Map(aliasRows.map((a) => [a.alias_key, { clientId: a.client_id, source: a.source }]));
  const decisions = new Map<string, Decision[]>();
  for (const d of (await db.all<{ ref_key: string; client_id: number | null; status: Decision["status"] }>("SELECT ref_key, client_id, status FROM referral_matches ORDER BY id"))) {
    const arr = decisions.get(d.ref_key) ?? [];
    arr.push({ clientId: d.client_id, status: d.status });
    decisions.set(d.ref_key, arr);
  }

  const fallbackCtx = yearStart - 30;
  const ctxOf = (r: { referral_date: string | null }) => (r.referral_date ? isoToDay(r.referral_date) : fallbackCtx);
  const matchClients: MatchClient[] = clients.map((c) => {
    const fut = (shiftsByClient[c.id] ?? []).filter((s) => isFuture(s, asOfDay)).map((s) => s.day);
    const startDay = c.firstShift ? isoToDay(c.firstShift) : fut.length ? Math.min(...fut) : null;
    return { id: c.id, first: c.first, last: c.last, name: c.name, startDay, startKind: c.firstShift ? "completed" : fut.length ? "scheduled" : "none" };
  });
  const matchInput: MatchReferral[] = refRows.map((r) => {
    const ctx = ctxOf(r);
    const ss = parseStatedStart(r.notes ?? "", ctx);
    return {
      key: r.ref_key,
      name: r.name ?? "",
      contact: r.contact,
      source: r.referral_source,
      referralDay: r.referral_date ? isoToDay(r.referral_date) : null,
      statedStart: ss ? { day: ss.day, precision: ss.precision, phrase: ss.phrase } : null,
      hasLostSignal: classifyLostReason(r.notes ?? "", ctx) !== null,
    };
  });
  const matches = matchReferrals(matchInput, matchClients, aliases, decisions, settings, loadNameMappings().probable);
  const matchByKey = new Map(matches.map((m) => [m.key, m]));
  const withName = (l: MatchLink) => ({ ...l, clientName: clientById.get(l.clientId)?.name ?? `#${l.clientId}` });

  const referrals: ReferralRow[] = refRows.map((r, i) => {
    const ctx = ctxOf(r);
    const notes = r.notes ?? "";
    const m = matchByKey.get(r.ref_key)!;
    const linked = m.accepted.map((a) => clientById.get(a.clientId)).filter(Boolean) as ClientRow[];
    const rs = deriveReferralStatus({
      notes,
      contextDay: ctx,
      referralDay: r.referral_date ? isoToDay(r.referral_date) : null,
      statedStartDay: matchInput[i].statedStart?.day ?? null,
      asOf: asOfDay,
      linked: linked.map((c) => ({ completedCount: c.completedCount, futureCount: c.futureCount })),
      settings,
    });
    const sa = saByKey.get(rawKey(r.referral_source));
    const res = sa ? null : resolveSource(r.referral_source);
    const org = sa?.org_id ? orgById.get(sa.org_id) : res?.org ? orgs.find((o) => o.name === res.org) : undefined;
    const contact = sa?.contact_id ? contactById.get(sa.contact_id) : res?.contact ? contacts.find((c) => c.name === res.contact && c.orgId === org?.id) : undefined;
    const secOrg = sa?.secondary_org_id ? orgById.get(sa.secondary_org_id)?.name ?? null : res?.secondaryOrg ?? null;
    const secContact = sa?.secondary_contact_id ? contactById.get(sa.secondary_contact_id)?.name ?? null : res?.secondaryContact ?? null;
    const statusOverride = r.status_override?.trim() ? r.status_override : null;
    const status = (statusOverride as ReferralStatus) ?? rs.status;
    const lostReasonOverride = r.lost_reason_override?.trim() ? r.lost_reason_override : null;
    const followUpOverride = r.followup_override?.trim() ? r.followup_override : null;
    const nextFollowUp = followUpOverride ?? (rs.followUp ? rs.followUp.date : null);
    const firstShifts = linked.map((c) => c.firstShift).filter(Boolean) as string[];
    const firstShift = firstShifts.length ? firstShifts.sort()[0] : null;
    const segs = segmentNotes(notes, ctx);
    const ss = matchInput[i].statedStart;
    return {
      id: r.id,
      key: r.ref_key,
      rowNum: r.row_num,
      notes,
      sourceRaw: r.referral_source ?? "",
      referralDate: r.referral_date,
      name: r.name ?? "",
      phone: r.phone ?? "",
      contact: r.contact ?? "",
      address: r.address ?? "",
      city: r.city ?? "",
      flag: r.flag ?? "",
      hourly: r.hourly ?? "",
      orgId: org?.id ?? null,
      orgName: org?.name ?? (r.referral_source?.trim() ? `Unmapped: ${r.referral_source.trim()}` : "Unknown source"),
      category: org?.category ?? "Unmapped",
      contactId: contact?.id ?? null,
      contactName: contact?.name ?? null,
      subChannel: sa ? sa.sub_channel : res?.subChannel ?? null,
      secondaryOrgName: secOrg,
      secondaryContactName: secContact,
      sourceNeedsReview: sa ? !!sa.needs_review : res?.needsReview ?? true,
      sourceReviewReason: sa ? sa.review_reason : res?.reviewReason ?? null,
      statedStart: ss ? dayToIso(ss.day) : null,
      statedStartPhrase: ss?.phrase ?? null,
      accepted: m.accepted.map(withName),
      suggestions: m.suggestions.map(withName),
      noClient: m.noClient,
      status,
      derivedStatus: rs.status,
      statusOverride,
      lostReason: status === "Lost" ? lostReasonOverride ?? rs.lostReason ?? "Not ready / declined" : null,
      derivedLostReason: rs.lostReason,
      lostReasonOverride,
      lostEvidence: rs.evidence,
      nextFollowUp,
      followUpPhrase: followUpOverride ? "set manually" : rs.followUp?.phrase ?? null,
      followUpOverride,
      overdue: status === "Open" && nextFollowUp !== null && nextFollowUp < asOf,
      lastActivity: rs.lastActivityDay !== null ? dayToIso(rs.lastActivityDay) : null,
      lastNote: segs[0]?.text ?? cleanNotes(notes),
      firstShift,
      daysToFirstShift: firstShift && r.referral_date ? isoToDay(firstShift) - isoToDay(r.referral_date) : null,
      missingFromLatest: !!r.missing_from_latest,
      userNotes: r.user_notes,
    };
  });

  // ---------------- attribution
  for (const ref of referrals) {
    for (const a of ref.accepted) clientById.get(a.clientId)?.referralIds.push(ref.id);
    for (const s of ref.suggestions) clientById.get(s.clientId)?.pendingReferralIds.push(ref.id);
  }
  const refById = new Map(referrals.map((r) => [r.id, r]));
  const yearEndIso = dayToIso(yearEnd);
  for (const c of clients) {
    const raw = clientRows.find((x) => x.id === c.id)!;
    if (raw.attr_org_id) {
      const o = orgById.get(raw.attr_org_id);
      const ct = raw.attr_contact_id ? contactById.get(raw.attr_contact_id) : undefined;
      c.attribution = { via: "manual", orgId: o?.id ?? null, orgName: o?.name ?? "Unattributed", category: o?.category ?? "Unattributed", contactId: ct?.id ?? null, contactName: ct?.name ?? null, referralId: null, subChannel: null };
    } else if (c.referralIds.length) {
      // Earliest referral wins when a client was referred more than once.
      const refs = c.referralIds.map((id) => refById.get(id)!).sort((a, b) => (a.referralDate ?? yearEndIso).localeCompare(b.referralDate ?? yearEndIso));
      const r = refs[0];
      c.attribution = { via: "referral", orgId: r.orgId, orgName: r.orgName, category: r.category, contactId: r.contactId, contactName: r.contactName, referralId: r.id, subChannel: r.subChannel };
    }
    // Churn reason suggestion from the attributed referral's notes (entries on/after first shift only).
    if (c.status === "Churned" || c.status === "Never started") {
      for (const rid of c.referralIds) {
        const r = refById.get(rid)!;
        const hit = suggestChurnReason(r.notes, r.referralDate ? isoToDay(r.referralDate) : fallbackCtx, c.firstShift ? isoToDay(c.firstShift) : null);
        if (hit) {
          c.suggestedChurnReason = hit.reason;
          c.churnEvidence = `"${hit.phrase}"`;
          break;
        }
      }
    }
  }

  const refCount = new Map<string, number>();
  referrals.forEach((r) => refCount.set(rawKey(r.sourceRaw), (refCount.get(rawKey(r.sourceRaw)) ?? 0) + 1));
  const sourceAliases: SourceAliasRow[] = saRows.map((r) => ({
    id: r.id,
    raw: r.raw,
    rawKey: r.raw_key,
    orgId: r.org_id,
    orgName: r.org_id ? orgById.get(r.org_id)?.name ?? null : null,
    contactId: r.contact_id,
    contactName: r.contact_id ? contactById.get(r.contact_id)?.name ?? null : null,
    subChannel: r.sub_channel,
    secondaryOrgName: r.secondary_org_id ? orgById.get(r.secondary_org_id)?.name ?? null : null,
    secondaryContactName: r.secondary_contact_id ? contactById.get(r.secondary_contact_id)?.name ?? null : null,
    source: r.source,
    needsReview: !!r.needs_review,
    reviewReason: r.review_reason,
    referralCount: refCount.get(r.raw_key) ?? 0,
  }));

  return { asOf, asOfDay, year, settings, orgs, contacts, clients, referrals, shiftsByClient, imports, sourceAliases, weeks, latestMetricsImport, latestShiftsImport, latestReferralsImport };
}
