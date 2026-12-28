// Manual edits. These write only to manual columns/tables, which imports never touch.

import { contactId, nowIso, type DB } from "./db";
import { CATEGORIES } from "./domain/sources";
import { CHURN_REASONS, LOST_REASONS } from "./domain/notes";
import { CLIENT_STATUSES, REFERRAL_STATUSES } from "./domain/status";
import { DEFAULT_SETTINGS, rawKey } from "./domain/seeds";

const blankToNull = (v: string | null | undefined) => (v === undefined ? undefined : v === null || v.trim() === "" ? null : v.trim());
function oneOf(v: string | null | undefined, allowed: readonly string[], label: string) {
  if (v && !allowed.includes(v)) throw new Error(`Invalid ${label}: ${v}`);
}

export interface ClientEdit {
  statusOverride?: string | null;
  churnReason?: string | null;
  notes?: string | null;
  attrOrgId?: number | null;
  attrContactId?: number | null;
  attrNote?: string | null;
}

export async function editClient(db: DB, clientId: number, e: ClientEdit) {
  const statusOverride = blankToNull(e.statusOverride);
  const churnReason = blankToNull(e.churnReason);
  oneOf(statusOverride, CLIENT_STATUSES, "status");
  oneOf(churnReason, CHURN_REASONS, "churn reason");
  const sets: string[] = [];
  const vals: unknown[] = [];
  const add = (col: string, v: unknown) => {
    if (v === undefined) return;
    sets.push(`${col} = ?`);
    vals.push(v);
  };
  add("status_override", statusOverride);
  add("churn_reason", churnReason);
  add("notes", blankToNull(e.notes));
  add("attr_org_id", e.attrOrgId === undefined ? undefined : e.attrOrgId || null);
  add("attr_contact_id", e.attrContactId === undefined ? undefined : e.attrContactId || null);
  add("attr_note", blankToNull(e.attrNote));
  if (!sets.length) return;
  sets.push("updated_at = ?");
  vals.push(nowIso(), clientId);
  await db.run(`UPDATE clients SET ${sets.join(", ")} WHERE id = ?`, vals);
}

export async function decideMatch(db: DB, refKey: string, clientId: number | null, status: "accepted" | "rejected" | "no_client", evidence?: string) {
  await db.tx(async (t) => {
    if (status === "no_client") await t.run("DELETE FROM referral_matches WHERE ref_key = ? AND status IN ('accepted','no_client')", [refKey]);
    else await t.run("DELETE FROM referral_matches WHERE ref_key = ? AND (client_id = ? OR status = 'no_client')", [refKey, clientId]);
    await t.run("INSERT INTO referral_matches (ref_key, client_id, status, source, evidence, decided_at) VALUES (?, ?, ?, 'manual', ?, ?)", [refKey, clientId, status, evidence ?? null, nowIso()]);
  });
}

/** Undo a review decision (back to whatever the matcher suggests). */
export async function clearDecision(db: DB, refKey: string, clientId: number | null) {
  if (clientId === null) await db.run("DELETE FROM referral_matches WHERE ref_key = ? AND status = 'no_client'", [refKey]);
  else await db.run("DELETE FROM referral_matches WHERE ref_key = ? AND client_id = ?", [refKey, clientId]);
}

export interface ReferralEdit {
  statusOverride?: string | null;
  lostReasonOverride?: string | null;
  followUpOverride?: string | null;
  userNotes?: string | null;
}

export async function editReferral(db: DB, referralId: number, e: ReferralEdit) {
  const status = blankToNull(e.statusOverride);
  const lost = blankToNull(e.lostReasonOverride);
  const fu = blankToNull(e.followUpOverride);
  oneOf(status, REFERRAL_STATUSES, "referral status");
  oneOf(lost, LOST_REASONS, "lost reason");
  if (fu && !/^\d{4}-\d{2}-\d{2}$/.test(fu)) throw new Error("Follow-up must be YYYY-MM-DD");
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (status !== undefined) (sets.push("status_override = ?"), vals.push(status));
  if (lost !== undefined) (sets.push("lost_reason_override = ?"), vals.push(lost));
  if (fu !== undefined) (sets.push("followup_override = ?"), vals.push(fu));
  if (e.userNotes !== undefined) (sets.push("user_notes = ?"), vals.push(blankToNull(e.userNotes)));
  if (!sets.length) return;
  vals.push(referralId);
  await db.run(`UPDATE referrals SET ${sets.join(", ")} WHERE id = ?`, vals);
}

export interface SourceAliasEdit {
  orgId: number | null;
  contactName?: string | null;
  subChannel?: string | null;
  secondaryOrgId?: number | null;
  secondaryContactName?: string | null;
}

export async function editSourceAlias(db: DB, aliasId: number, e: SourceAliasEdit) {
  const cId = await contactId(db, e.orgId, blankToNull(e.contactName) ?? null);
  const secOrg = e.secondaryOrgId || null;
  const secC = await contactId(db, secOrg, blankToNull(e.secondaryContactName) ?? null);
  await db.run(
    "UPDATE source_aliases SET org_id = ?, contact_id = ?, sub_channel = ?, secondary_org_id = ?, secondary_contact_id = ?, source = 'manual', needs_review = 0, review_reason = NULL, updated_at = ? WHERE id = ?",
    [e.orgId || null, cId, blankToNull(e.subChannel) ?? null, secOrg, secC, nowIso(), aliasId],
  );
}

export async function createOrg(db: DB, name: string, category: string): Promise<number> {
  const n = name.trim();
  if (!n) throw new Error("Organization name required");
  oneOf(category, CATEGORIES, "category");
  await db.run("INSERT INTO referral_orgs (name, category, source) VALUES (?, ?, 'manual') ON CONFLICT DO NOTHING", [n, category]);
  return (await db.get<{ id: number }>("SELECT id FROM referral_orgs WHERE name = ?", [n]))!.id;
}

export async function setOrgCategory(db: DB, orgId: number, category: string) {
  oneOf(category, CATEGORIES, "category");
  await db.run("UPDATE referral_orgs SET category = ? WHERE id = ?", [category, orgId]);
}

export async function addClientAlias(db: DB, alias: string, clientId: number, note?: string) {
  await db.run(
    "INSERT INTO client_aliases (alias_key, alias, client_id, source, confidence, note, created_at) VALUES (?, ?, ?, 'manual', 1, ?, ?) ON CONFLICT (alias_key) DO UPDATE SET client_id = excluded.client_id, source = 'manual', note = excluded.note",
    [rawKey(alias), alias, clientId, note ?? null, nowIso()],
  );
}

export async function setSetting(db: DB, key: string, value: number) {
  if (!(key in DEFAULT_SETTINGS)) throw new Error(`Unknown setting ${key}`);
  if (!Number.isFinite(value)) throw new Error(`Invalid value for ${key}`);
  await db.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [key, String(value)]);
}
