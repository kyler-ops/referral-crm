// Prospects (new referral sources) and their touch log. Manual data only: imports never touch these tables.

import { nowIso, type DB } from "./db";
import { PROSPECT_AREAS, PROSPECT_STAGES, PROSPECT_TYPES, TOUCH_KINDS, pickBatch } from "./domain/prospects";

export interface Prospect {
  id: number;
  name: string;
  type: string;
  area: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  contact: string | null;
  why: string | null;
  approach: string | null;
  sourceUrl: string | null;
  priority: number;
  weekOf: string | null;
  stage: string;
  nextStep: string | null;
  nextDate: string | null;
  orgId: number | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  touches: { id: number; day: string; kind: string; note: string | null }[];
  lastTouch: string | null;
}

type Row = Record<string, unknown>;
const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
const blank = (v: string | null | undefined) => (v === undefined ? undefined : v === null || v.trim() === "" ? null : v.trim());
function oneOf(v: string | null | undefined, allowed: readonly string[], label: string) {
  if (v && !allowed.includes(v)) throw new Error(`Invalid ${label}: ${v}`);
}

export async function listProspects(db: DB): Promise<Prospect[]> {
  const rows = await db.all<Row>("SELECT * FROM prospects ORDER BY priority, id");
  const touches = await db.all<Row>("SELECT id, prospect_id, day, kind, note FROM prospect_touches ORDER BY day DESC, id DESC");
  const byP = new Map<number, Prospect["touches"]>();
  for (const t of touches) {
    const pid = Number(t.prospect_id);
    byP.set(pid, [...(byP.get(pid) ?? []), { id: Number(t.id), day: String(t.day), kind: String(t.kind), note: s(t.note) }]);
  }
  return rows.map((r) => {
    const ts = byP.get(Number(r.id)) ?? [];
    return {
      id: Number(r.id),
      name: String(r.name),
      type: String(r.type),
      area: s(r.area),
      address: s(r.address),
      phone: s(r.phone),
      website: s(r.website),
      contact: s(r.contact),
      why: s(r.why),
      approach: s(r.approach),
      sourceUrl: s(r.source_url),
      priority: Number(r.priority),
      weekOf: s(r.week_of),
      stage: String(r.stage),
      nextStep: s(r.next_step),
      nextDate: s(r.next_date),
      orgId: r.org_id == null ? null : Number(r.org_id),
      notes: s(r.notes),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      touches: ts,
      lastTouch: ts[0]?.day ?? null,
    };
  });
}

export interface ProspectInput {
  name?: string;
  type?: string;
  area?: string | null;
  address?: string | null;
  phone?: string | null;
  website?: string | null;
  contact?: string | null;
  why?: string | null;
  approach?: string | null;
  sourceUrl?: string | null;
  priority?: number;
  weekOf?: string | null;
  stage?: string;
  nextStep?: string | null;
  nextDate?: string | null;
  orgId?: number | null;
  notes?: string | null;
}

const COLS: [keyof ProspectInput, string][] = [
  ["name", "name"],
  ["type", "type"],
  ["area", "area"],
  ["address", "address"],
  ["phone", "phone"],
  ["website", "website"],
  ["contact", "contact"],
  ["why", "why"],
  ["approach", "approach"],
  ["sourceUrl", "source_url"],
  ["priority", "priority"],
  ["weekOf", "week_of"],
  ["stage", "stage"],
  ["nextStep", "next_step"],
  ["nextDate", "next_date"],
  ["orgId", "org_id"],
  ["notes", "notes"],
];

function clean(e: ProspectInput): ProspectInput {
  const out: ProspectInput = {};
  for (const [k] of COLS) {
    const v = e[k];
    if (v === undefined) continue;
    (out as Record<string, unknown>)[k] = typeof v === "string" ? blank(v) : v;
  }
  oneOf(out.type, PROSPECT_TYPES, "type");
  oneOf(out.area, PROSPECT_AREAS, "area");
  oneOf(out.stage, PROSPECT_STAGES, "stage");
  if (out.priority !== undefined && ![1, 2, 3].includes(Number(out.priority))) throw new Error("Priority must be 1, 2 or 3");
  if (out.name === null) throw new Error("Name is required");
  return out;
}

export async function createProspect(db: DB, e: ProspectInput): Promise<number> {
  const c = clean(e);
  if (!c.name || !c.type) throw new Error("Name and type are required");
  const cols = COLS.filter(([k]) => c[k] !== undefined);
  const now = nowIso();
  const row = await db.get<{ id: number }>(
    `INSERT INTO prospects (${cols.map(([, col]) => col).join(", ")}, created_at, updated_at) VALUES (${cols.map(() => "?").join(", ")}, ?, ?) RETURNING id`,
    [...cols.map(([k]) => c[k]), now, now],
  );
  return row!.id;
}

export async function updateProspect(db: DB, id: number, e: ProspectInput) {
  const c = clean(e);
  const cols = COLS.filter(([k]) => c[k] !== undefined);
  if (!cols.length) return;
  await db.run(`UPDATE prospects SET ${cols.map(([, col]) => `${col} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, [...cols.map(([k]) => c[k]), nowIso(), id]);
}

export async function deleteProspect(db: DB, id: number) {
  await db.tx(async (t) => {
    await t.run("DELETE FROM prospect_touches WHERE prospect_id = ?", [id]);
    await t.run("DELETE FROM prospects WHERE id = ?", [id]);
  });
}

/** Log a touch. A first touch moves "Not contacted" to "Contacted". */
export async function logTouch(db: DB, prospectId: number, day: string, kind: string, note: string | null) {
  oneOf(kind, TOUCH_KINDS, "touch type");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Touch date is required");
  await db.tx(async (t) => {
    await t.run("INSERT INTO prospect_touches (prospect_id, day, kind, note, created_at) VALUES (?, ?, ?, ?, ?)", [prospectId, day, kind, blank(note) ?? null, nowIso()]);
    await t.run("UPDATE prospects SET stage = 'Contacted', updated_at = ? WHERE id = ? AND stage = 'Not contacted'", [nowIso(), prospectId]);
  });
}

export async function deleteTouch(db: DB, touchId: number) {
  await db.run("DELETE FROM prospect_touches WHERE id = ?", [touchId]);
}

/** Assign the next n backlog prospects (not yet scheduled, still open) to a week. Returns the ids picked. */
export async function assignBatch(db: DB, weekOf: string, n: number): Promise<number[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekOf)) throw new Error("Week is required");
  const size = Math.max(1, Math.min(15, Math.round(n)));
  const backlog = (await listProspects(db)).filter((p) => !p.weekOf && p.stage === "Not contacted");
  const picked = pickBatch(backlog, size);
  await db.tx(async (t) => {
    for (const p of picked) await t.run("UPDATE prospects SET week_of = ?, updated_at = ? WHERE id = ?", [weekOf, nowIso(), p.id]);
  });
  return picked.map((p) => p.id);
}

/**
 * Bulk add from a research list. Matches on name; for existing prospects only fills
 * blank research fields, so stage, week, notes and touches are never overwritten.
 */
export async function upsertProspects(db: DB, items: ProspectInput[]) {
  let added = 0;
  let updated = 0;
  await db.tx(async (t) => {
    for (const raw of items) {
      const c = clean(raw);
      if (!c.name || !c.type) throw new Error(`Each prospect needs a name and type (${JSON.stringify(raw).slice(0, 80)})`);
      const have = await t.get<Row>("SELECT * FROM prospects WHERE lower(name) = lower(?)", [c.name]);
      if (!have) {
        await createProspect(t, c);
        added++;
        continue;
      }
      const fill = (["area", "address", "phone", "website", "contact", "why", "approach", "sourceUrl"] as const).filter((k) => c[k] && !have[COLS.find(([x]) => x === k)![1]]);
      if (fill.length) {
        await updateProspect(t, Number(have.id), Object.fromEntries(fill.map((k) => [k, c[k]])));
        updated++;
      }
    }
  });
  return { added, updated };
}
