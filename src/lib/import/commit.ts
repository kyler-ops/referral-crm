// Import = parse -> write inside a transaction -> diff vs. before.
// Preview runs the exact same code and rolls back, so what you preview is what you get.

import { contactId, nowIso, orgIdByName, type DB } from "../db";
import { personKey } from "../domain/names";
import { rawKey } from "../domain/seeds";
import { loadNameMappings } from "../domain/ownerSeeds";
import { resolveSource } from "../domain/sources";
import { buildModel } from "../model/build";
import { detectKind, parseMetrics, parseReferrals, parseShifts, readSheetRows, type Dropped, type FileKind, type MetricsRow, type ReferralRow, type ShiftRow } from "./parse";

export interface ImportDiff {
  newClients: string[];
  statusChanges: { name: string; from: string; to: string }[];
  referralStatusChanges: { name: string; from: string; to: string }[];
  newReferrals: string[];
  missingReferrals: string[];
  updatedReferralNotes: number;
  billingDeltas: { name: string; prev: number | null; now: number; delta: number }[];
  totals: { prevBilling: number | null; billing: number | null; prevShifts: number; shifts: number; referrals: number };
  newSources: string[];
}

export interface ImportSummary {
  kind: FileKind;
  fileName: string;
  rowCount: number;
  dropped: Dropped[];
  warnings: string[];
  asOf: string | null;
  diff: ImportDiff;
  committed: boolean;
  importId: number | null;
}

class PreviewRollback extends Error {}

async function insertId(db: DB, sql: string, params: unknown[]): Promise<number> {
  return (await db.get<{ id: number }>(`${sql} RETURNING id`, params))!.id;
}

async function upsertClientByName(db: DB, name: string): Promise<{ id: number; created: boolean }> {
  const alias = await db.get<{ client_id: number }>("SELECT client_id FROM client_aliases WHERE alias_key = ?", [rawKey(name)]);
  if (alias) return { id: alias.client_id, created: false };
  const key = personKey(name);
  const hit = await db.get<{ id: number }>("SELECT id FROM clients WHERE name_key = ? ORDER BY overture_id IS NULL, id LIMIT 1", [key]);
  if (hit) return { id: hit.id, created: false };
  const parts = name.split(" ");
  const id = await insertId(db, "INSERT INTO clients (canonical_name, name_key, first_name, last_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", [
    name,
    key,
    parts[0],
    parts.slice(1).join(" "),
    nowIso(),
    nowIso(),
  ]);
  return { id, created: true };
}

/** Seed + owner-confirmed aliases. ON CONFLICT DO NOTHING: an existing (e.g. manual) alias always wins. */
export async function applySeedAliases(db: DB) {
  const find = (key: string) => db.get<{ id: number }>("SELECT id FROM clients WHERE name_key = ? ORDER BY overture_id IS NULL, id LIMIT 1", [key]);
  const ins = "INSERT INTO client_aliases (alias_key, alias, client_id, source, confidence, note, created_at) VALUES (?, ?, ?, ?, 1, ?, ?) ON CONFLICT DO NOTHING";
  const maps = loadNameMappings();
  for (const { tracker, client } of maps.aliases) {
    const c = await find(personKey(client));
    if (c) await db.run(ins, [rawKey(tracker), tracker, c.id, "seed", null, nowIso()]);
  }
  for (const { tracker, client, note } of maps.confirmed) {
    const c = await find(personKey(client));
    if (c) await db.run(ins, [rawKey(tracker), tracker, c.id, "manual", note, nowIso()]);
  }
}

async function importMetrics(db: DB, rows: MetricsRow[], importId: number, diff: ImportDiff, warnings: string[]) {
  // compare against each client's newest earlier snapshot (what the CRM showed before this file)
  const prev = new Map<number, number>();
  const prevSnaps = await db.all<{ overture_id: number; total_billing: number }>(
    "SELECT b.overture_id, b.total_billing FROM billing_snapshots b JOIN (SELECT overture_id, max(import_id) AS last_id FROM billing_snapshots WHERE import_id < ? GROUP BY overture_id) l ON l.overture_id = b.overture_id AND l.last_id = b.import_id",
    [importId],
  );
  for (const s of prevSnaps) prev.set(s.overture_id, s.total_billing);
  if (prevSnaps.length) diff.totals.prevBilling = [...prev.values()].reduce((a, b) => a + b, 0);
  const today = nowIso().slice(0, 10);
  const snaps: unknown[][] = [];
  let total = 0;
  for (const m of rows) {
    const name = `${m.firstName} ${m.lastName}`.replace(/\s+/g, " ").trim();
    const key = personKey(m.firstName, m.lastName);
    let id = (await db.get<{ id: number }>("SELECT id FROM clients WHERE overture_id = ?", [m.overtureId]))?.id;
    if (!id) {
      const a = await db.get<{ client_id: number; overture_id: number | null }>("SELECT a.client_id, c.overture_id FROM client_aliases a JOIN clients c ON c.id = a.client_id WHERE a.alias_key = ?", [rawKey(name)]);
      id = (a && a.overture_id === null ? a.client_id : undefined) ?? (await db.get<{ id: number }>("SELECT id FROM clients WHERE overture_id IS NULL AND name_key = ? LIMIT 1", [key]))?.id;
    }
    if (id) {
      await db.run("UPDATE clients SET overture_id = ?, canonical_name = ?, name_key = ?, first_name = ?, last_name = ?, payer_type = ?, updated_at = ? WHERE id = ?", [m.overtureId, name, key, m.firstName, m.lastName, m.payerType, nowIso(), id]);
    } else {
      id = await insertId(db, "INSERT INTO clients (overture_id, canonical_name, name_key, first_name, last_name, payer_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [
        m.overtureId,
        name,
        key,
        m.firstName,
        m.lastName,
        m.payerType,
        nowIso(),
        nowIso(),
      ]);
      diff.newClients.push(name);
    }
    snaps.push([importId, today, id, m.overtureId, m.franchisee, m.lastName, m.firstName, m.billedHours, m.billingPerHr, m.totalBilling, m.caregiverFees, m.overtureFees, m.grossMargin, m.grossMarginPct, m.payerType, m.inserviceDays, m.registryDays]);
    total += m.totalBilling;
    const p = prev.get(m.overtureId) ?? null;
    if (p === null || Math.abs(p - m.totalBilling) >= 0.005) diff.billingDeltas.push({ name, prev: p, now: m.totalBilling, delta: m.totalBilling - (p ?? 0) });
  }
  await db.insertMany(
    "billing_snapshots",
    ["import_id", "snapshot_date", "client_id", "overture_id", "franchisee", "last_name", "first_name", "billed_hours", "billing_per_hr", "total_billing", "caregiver_fees", "overture_fees", "gross_margin", "gross_margin_pct", "payer_type", "inservice_days", "registry_days"],
    snaps,
  );
  const kept = [...prev.entries()].filter(([oid]) => !rows.some((m) => m.overtureId === oid)).reduce((a, [, b]) => a + b, 0);
  diff.totals.billing = total + kept;
  diff.billingDeltas.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  // Clients missing from this file keep their last snapshot (the model reads each client's newest one).
  // Totals are to-date figures, so several going down means the file covers a shorter period than the last one.
  const drops = diff.billingDeltas.filter((d) => d.prev !== null && d.delta < -0.005).length;
  if (drops >= 3) warnings.push(`${drops} clients' total billing went down vs. the last metrics file. It probably covers a shorter reporting period: export the same range as before (e.g. calendar year to date).`);
}

// A shift file replaces only the dates it covers (first to last scheduled day in the file); shifts outside
// that window are kept, so a one-month export updates that month without wiping the rest of the year.
async function importShifts(db: DB, rows: ShiftRow[], importId: number, diff: ImportDiff, warnings: string[]) {
  diff.totals.prevShifts = (await db.get<{ n: number }>("SELECT CAST(count(*) AS INTEGER) AS n FROM shifts"))!.n;
  const days = rows.map((r) => (r.scheduledStart as string).slice(0, 10)).sort();
  if (days.length) {
    const [from, to] = [days[0], days.at(-1)!];
    const replaced = (await db.get<{ n: number }>("SELECT CAST(count(*) AS INTEGER) AS n FROM shifts WHERE substr(scheduled_start, 1, 10) BETWEEN ? AND ?", [from, to]))!.n;
    await db.run("DELETE FROM shifts WHERE substr(scheduled_start, 1, 10) BETWEEN ? AND ?", [from, to]);
    if (diff.totals.prevShifts > replaced) warnings.push(`Updated shifts dated ${from} to ${to} (${replaced} old rows replaced); kept ${diff.totals.prevShifts - replaced} shifts outside that range.`);
  }
  // Caregiver names can come last-name-first with no comma; reuse the stored spelling when the same words match.
  const wordKey = (n: string) => personKey(n).split(" ").sort().join(" ");
  const knownCaregivers = new Map((await db.all<{ caregiver_name: string }>("SELECT DISTINCT caregiver_name FROM shifts WHERE caregiver_name IS NOT NULL")).map((r) => [wordKey(r.caregiver_name), r.caregiver_name]));
  for (const r of rows) if (r.caregiverName) r.caregiverName = knownCaregivers.get(wordKey(r.caregiverName)) ?? r.caregiverName;
  const ids = new Map<string, number>();
  for (const name of new Set(rows.map((r) => r.clientName))) {
    const { id, created } = await upsertClientByName(db, name);
    ids.set(name, id);
    if (created) diff.newClients.push(`${name} (shift file only, no billing yet)`);
  }
  await db.insertMany(
    "shifts",
    ["import_id", "row_num", "franchisee", "status", "scheduled_start", "actual_start", "checked_in_out", "scheduled_end", "actual_end", "disposition_date", "disposition", "invoice_hold", "caregiver_name", "client_name", "client_id", "actual_hours", "scheduled_hours"],
    rows.map((s) => [importId, s.rowNum, s.franchisee, s.status, s.scheduledStart, s.actualStart, s.checkedInOut, s.scheduledEnd, s.actualEnd, s.dispositionDate, s.disposition, s.invoiceHold, s.caregiverName, s.clientName, ids.get(s.clientName), s.actualHours, s.scheduledHours]),
  );
  diff.totals.shifts = (await db.get<{ n: number }>("SELECT CAST(count(*) AS INTEGER) AS n FROM shifts"))!.n;
}

async function ensureSourceAliases(db: DB, raws: string[], diff: ImportDiff) {
  for (const raw of new Set(raws)) {
    const key = rawKey(raw);
    if (await db.get("SELECT id FROM source_aliases WHERE raw_key = ?", [key])) continue; // existing (possibly hand-edited) mapping is kept
    const r = resolveSource(raw);
    const orgId = await orgIdByName(db, r.org);
    const secOrgId = await orgIdByName(db, r.secondaryOrg);
    await db.run(
      `INSERT INTO source_aliases (raw_key, raw, org_id, contact_id, sub_channel, secondary_org_id, secondary_contact_id, source, needs_review, review_reason, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [key, raw, orgId, await contactId(db, orgId, r.contact), r.subChannel, secOrgId, await contactId(db, secOrgId, r.secondaryContact), r.needsReview ? "auto" : "seed", r.needsReview ? 1 : 0, r.reviewReason, nowIso()],
    );
    diff.newSources.push(raw || "(blank)");
  }
}

async function importReferrals(db: DB, rows: ReferralRow[], importId: number, diff: ImportDiff, warnings: string[]) {
  type Existing = { ref_key: string; name: string | null; phone: string | null; referral_source: string | null; notes: string | null };
  const existing = new Map((await db.all<Existing>("SELECT ref_key, name, phone, referral_source, notes FROM referrals")).map((r) => [r.ref_key, r]));
  const incoming = new Set(rows.map((r) => r.key));
  // Carry decisions over when a row's key changed (e.g. its date was corrected in the tracker).
  const orphans = [...existing.values()].filter((e) => !incoming.has(e.ref_key));
  for (const r of rows) {
    if (existing.has(r.key)) continue;
    const cands = orphans.filter((o) => rawKey(o.name) === rawKey(r.name) && (o.phone === r.phone || rawKey(o.referral_source) === rawKey(r.source)));
    if (cands.length === 1 && r.name.trim()) {
      const old = cands[0].ref_key;
      await db.run("UPDATE referrals SET ref_key = ? WHERE ref_key = ?", [r.key, old]);
      await db.run("UPDATE referral_matches SET ref_key = ? WHERE ref_key = ?", [r.key, old]);
      existing.set(r.key, { ...cands[0], ref_key: r.key });
      existing.delete(old);
      orphans.splice(orphans.indexOf(cands[0]), 1);
    }
  }
  const upsert = `INSERT INTO referrals (ref_key, row_num, notes, referral_source, referral_date_raw, referral_date, name, phone, contact, address, city, flag, hourly, missing_from_latest, first_import_id, last_import_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
     ON CONFLICT (ref_key) DO UPDATE SET row_num = excluded.row_num, notes = excluded.notes, referral_source = excluded.referral_source,
       referral_date_raw = excluded.referral_date_raw, referral_date = excluded.referral_date, name = excluded.name, phone = excluded.phone,
       contact = excluded.contact, address = excluded.address, city = excluded.city, flag = excluded.flag, hourly = excluded.hourly,
       missing_from_latest = 0, last_import_id = excluded.last_import_id`;
  for (const r of rows) {
    const prev = existing.get(r.key);
    if (!prev) diff.newReferrals.push(`${r.name || "(no name)"} (${r.source || "no source"}, ${r.dateRaw || "no date"})`);
    else if ((prev.notes ?? "") !== r.notes) diff.updatedReferralNotes++;
    await db.run(upsert, [r.key, r.rowNum, r.notes, r.source, r.dateRaw, r.date, r.name, r.phone, r.contact, r.address, r.city, r.flag, r.hourly, importId, importId]);
  }
  for (const o of orphans) {
    await db.run("UPDATE referrals SET missing_from_latest = 1 WHERE ref_key = ?", [o.ref_key]);
    diff.missingReferrals.push(o.name || o.ref_key);
  }
  if (existing.size >= 10 && orphans.length > existing.size * 0.2)
    warnings.push(`${orphans.length} of ${existing.size} existing tracker rows are not in this file. Is it the full tracker? (They'd be kept but flagged and left out of counts.)`);
  diff.totals.referrals = rows.length;
  await ensureSourceAliases(db, rows.map((r) => r.source), diff);
}

function emptyDiff(): ImportDiff {
  return { newClients: [], statusChanges: [], referralStatusChanges: [], newReferrals: [], missingReferrals: [], updatedReferralNotes: 0, billingDeltas: [], totals: { prevBilling: null, billing: null, prevShifts: 0, shifts: 0, referrals: 0 }, newSources: [] };
}

export async function runImport(db: DB, buf: Buffer, fileName: string, opts: { commit: boolean; kind?: FileKind }): Promise<ImportSummary> {
  const kind = opts.kind ?? detectKind(buf, fileName);
  const parsed = kind === "metrics" ? parseMetrics(readSheetRows(buf)) : kind === "shifts" ? parseShifts(readSheetRows(buf)) : parseReferrals(buf, fileName);
  const asOf = kind === "shifts" ? (parsed as ReturnType<typeof parseShifts>).asOf : null;
  const before = await buildModel(db);
  const diff = emptyDiff();
  const summary: ImportSummary = { kind, fileName, rowCount: parsed.rows.length, dropped: parsed.dropped, warnings: parsed.warnings, asOf, diff, committed: opts.commit, importId: null };

  try {
    await db.tx(async (t) => {
      const importId = await insertId(t, "INSERT INTO imports (kind, file_name, imported_at, row_count, dropped_count, as_of) VALUES (?, ?, ?, ?, ?, ?)", [kind, fileName, nowIso(), parsed.rows.length, parsed.dropped.length, asOf]);
      if (kind === "metrics") await importMetrics(t, parsed.rows as MetricsRow[], importId, diff, summary.warnings);
      else if (kind === "shifts") await importShifts(t, parsed.rows as ShiftRow[], importId, diff, summary.warnings);
      else await importReferrals(t, parsed.rows as ReferralRow[], importId, diff, summary.warnings);
      await applySeedAliases(t);

      const after = await buildModel(t);
      const prevStatus = new Map(before.clients.map((c) => [c.id, c.status]));
      for (const c of after.clients) {
        const p = prevStatus.get(c.id);
        if (p && p !== c.status) diff.statusChanges.push({ name: c.name, from: p, to: c.status });
      }
      const prevRef = new Map(before.referrals.map((r) => [r.key, r.status]));
      for (const r of after.referrals) {
        const p = prevRef.get(r.key);
        if (p && p !== r.status) diff.referralStatusChanges.push({ name: r.name, from: p, to: r.status });
      }
      for (const c of after.clients) if (c.derivedStatus !== before.clients.find((x) => x.id === c.id)?.derivedStatus) await t.run("UPDATE clients SET derived_status = ? WHERE id = ?", [c.derivedStatus, c.id]);
      summary.importId = importId;
      await t.run("UPDATE imports SET summary_json = ? WHERE id = ?", [JSON.stringify(summary), importId]);
      if (!opts.commit) throw new PreviewRollback();
    });
  } catch (e) {
    if (!(e instanceof PreviewRollback)) throw e;
    summary.importId = null;
  }
  return summary;
}
