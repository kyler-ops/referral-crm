"use server";
// Server actions: thin wrappers over src/lib/edits + import. Every action checks the session first.

import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import * as edits from "@/lib/edits";
import * as prospects from "@/lib/prospects";
import * as reviews from "@/lib/reviews";
import * as routes from "@/lib/routes";
import { runImport, type ImportSummary } from "@/lib/import/commit";
import { detectKind } from "@/lib/import/parse";
import { buildModel } from "@/lib/model/build";
import { segmentNotes } from "@/lib/domain/notes";
import { dayToIso, isoToDay } from "@/lib/domain/dates";
import { createInvite, listPeople, removeUser, requireUser, revokeInvite, siteOrigin } from "@/lib/auth";

type Result = { ok: true } | { ok: false; error: string };

async function run(fn: (db: Awaited<ReturnType<typeof getDb>>) => Promise<unknown>): Promise<Result> {
  await requireUser();
  try {
    await fn(await getDb());
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function updateClient(clientId: number, e: edits.ClientEdit) {
  return run((db) => edits.editClient(db, clientId, e));
}
export async function acceptMatch(refKey: string, clientId: number) {
  return run((db) => edits.decideMatch(db, refKey, clientId, "accepted"));
}
export async function rejectMatch(refKey: string, clientId: number) {
  return run((db) => edits.decideMatch(db, refKey, clientId, "rejected"));
}
export async function markNoClient(refKey: string) {
  return run((db) => edits.decideMatch(db, refKey, null, "no_client"));
}
export async function undoDecision(refKey: string, clientId: number | null) {
  return run((db) => edits.clearDecision(db, refKey, clientId));
}
export async function updateReferral(referralId: number, e: edits.ReferralEdit) {
  return run((db) => edits.editReferral(db, referralId, e));
}
export async function updateSourceAlias(aliasId: number, e: edits.SourceAliasEdit) {
  return run((db) => edits.editSourceAlias(db, aliasId, e));
}
export async function createOrg(name: string, category: string) {
  return run((db) => edits.createOrg(db, name, category));
}
export async function setOrgCategory(orgId: number, category: string) {
  return run((db) => edits.setOrgCategory(db, orgId, category));
}
export async function saveSettings(values: Record<string, number>) {
  return run((db) => db.tx(async (t) => {
    for (const [k, v] of Object.entries(values)) await edits.setSetting(t, k, v);
  }));
}

// ---------------------------------------------------------------- client detail (drawer)

export async function getClientDetail(clientId: number) {
  await requireUser();
  const m = await buildModel(await getDb());
  const c = m.clients.find((x) => x.id === clientId);
  if (!c) return null;
  const shifts = (m.shiftsByClient[clientId] ?? []).map((s) => ({ ...s }));
  const referrals = m.referrals
    .filter((r) => c.referralIds.includes(r.id) || c.pendingReferralIds.includes(r.id))
    .map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      sourceRaw: r.sourceRaw,
      orgName: r.orgName,
      contactName: r.contactName,
      referralDate: r.referralDate,
      contact: r.contact,
      phone: r.phone,
      status: r.status,
      accepted: c.referralIds.includes(r.id),
      suggestion: r.suggestions.find((s) => s.clientId === clientId) ?? null,
      entries: segmentNotes(r.notes, r.referralDate ? isoToDay(r.referralDate) : isoToDay(`${m.year}-01-01`)).map((s) => ({ date: s.day !== null ? dayToIso(s.day) : null, text: s.text })),
    }));
  return { client: c, shifts, referrals, orgs: m.orgs, contacts: m.contacts, asOf: m.asOf, weeks: m.weeks };
}

// ---------------------------------------------------------------- import
// Files are never stored: preview and commit each receive the uploaded files.

export interface StagedFile {
  fileName: string;
  kind: string;
  summary: ImportSummary | null;
  error: string | null;
}

const ORDER: Record<string, number> = { metrics: 0, shifts: 1, referrals: 2 };

async function readFiles(form: FormData) {
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  const out: { fileName: string; buf: Buffer; kind: string; error: string | null }[] = [];
  for (const f of files) {
    if (f.size > 15_000_000) {
      out.push({ fileName: f.name, buf: Buffer.alloc(0), kind: "unknown", error: "File is larger than 15 MB" });
      continue;
    }
    const buf = Buffer.from(await f.arrayBuffer());
    const fileName = f.name.replace(/[^\w.() -]/g, "_");
    try {
      out.push({ fileName, buf, kind: detectKind(buf, fileName), error: null });
    } catch (e) {
      out.push({ fileName, buf, kind: "unknown", error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out.sort((a, b) => (ORDER[a.kind] ?? 9) - (ORDER[b.kind] ?? 9));
}

export async function previewImport(form: FormData): Promise<StagedFile[]> {
  await requireUser();
  const db = await getDb();
  const staged: StagedFile[] = [];
  for (const f of await readFiles(form)) {
    if (f.error) {
      staged.push({ fileName: f.fileName, kind: f.kind, summary: null, error: f.error });
      continue;
    }
    try {
      staged.push({ fileName: f.fileName, kind: f.kind, summary: await runImport(db, f.buf, f.fileName, { commit: false }), error: null });
    } catch (e) {
      staged.push({ fileName: f.fileName, kind: f.kind, summary: null, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return staged;
}

export async function commitImport(form: FormData): Promise<{ ok: boolean; results: (ImportSummary | { error: string })[] }> {
  await requireUser();
  const db = await getDb();
  const results: (ImportSummary | { error: string })[] = [];
  let ok = true;
  for (const f of await readFiles(form)) {
    if (f.error) {
      ok = false;
      results.push({ error: `${f.fileName}: ${f.error}` });
      continue;
    }
    try {
      results.push(await runImport(db, f.buf, f.fileName, { commit: true }));
    } catch (e) {
      ok = false;
      results.push({ error: `${f.fileName}: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  revalidatePath("/", "layout");
  return { ok, results };
}

// ---------------------------------------------------------------- people (hosted logins)

export async function getPeople() {
  await requireUser();
  return listPeople(await getDb());
}

export async function newInviteLink(note: string): Promise<{ ok: true; link: string; expiresAt: string } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    const { token, expiresAt } = await createInvite(await getDb(), me.id || null, note.trim() || null);
    revalidatePath("/settings");
    return { ok: true, link: `${await siteOrigin()}/invite/${token}`, expiresAt };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function removePerson(userId: number) {
  const me = await requireUser();
  if (me.id === userId) return { ok: false as const, error: "You can't remove yourself." };
  return run((db) => removeUser(db, userId));
}

export async function cancelInvite(inviteId: number) {
  return run((db) => revokeInvite(db, inviteId));
}

// ---------------------------------------------------------------- prospecting

export async function addProspect(e: prospects.ProspectInput) {
  return run((db) => prospects.createProspect(db, e));
}
export async function saveProspect(id: number, e: prospects.ProspectInput) {
  return run((db) => prospects.updateProspect(db, id, e));
}
export async function removeProspect(id: number) {
  return run((db) => prospects.deleteProspect(db, id));
}
export async function addTouch(prospectId: number, day: string, kind: string, note: string | null) {
  return run((db) => prospects.logTouch(db, prospectId, day, kind, note));
}
export async function removeTouch(touchId: number) {
  return run((db) => prospects.deleteTouch(db, touchId));
}
export async function pullBatch(weekOf: string, n: number) {
  return run((db) => prospects.assignBatch(db, weekOf, n));
}

// ---------------------------------------------------------------- field routes

export async function saveRouteStop(id: number | null, e: routes.StopInput) {
  return run((db) => routes.saveStop(db, id, e));
}
export async function removeRouteStop(id: number) {
  return run((db) => routes.deleteStop(db, id));
}
export async function lookUpRouteStop(id: number) {
  return run((db) => routes.lookUpStop(db, id));
}
export async function addRouteVisit(stopId: number, e: { day: string; outcome: string; minutes?: number | null; note?: string | null }) {
  return run((db) => routes.logVisit(db, stopId, e));
}
export async function removeRouteVisit(id: number) {
  return run((db) => routes.deleteVisit(db, id));
}
export async function addRouteStops(day: string, stopIds: number[]) {
  return run((db) => routes.addToPlan(db, day, stopIds));
}
export async function removeRoutePlanStop(day: string, stopId: number) {
  return run((db) => routes.removeFromPlan(db, day, stopId));
}
export async function setRouteAppointment(day: string, stopId: number, time: string | null) {
  return run((db) => routes.setAppointment(db, day, stopId, time));
}
export async function saveRouteStart(location: string) {
  return run((db) => routes.setStart(db, location));
}

// ---------------------------------------------------------------- review outreach

export async function saveReviewAsk(clientId: number, e: { stage: string; askedOn?: string | null; channel?: string | null; note?: string | null }) {
  return run((db) => reviews.setReviewAsk(db, clientId, e));
}
export async function saveReviewLink(url: string) {
  return run(async (db) => {
    if (url.trim() && !/^https:\/\/\S+$/.test(url.trim())) throw new Error("Paste the full https:// review link");
    await reviews.setText(db, "google_review_link", url);
  });
}
