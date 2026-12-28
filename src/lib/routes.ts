// Route stops, visits and day plans. Manual data only: imports never touch these tables.
import { nowIso, type DB } from "./db";
import { STOP_KINDS, VISIT_OUTCOMES, cadence, parseClock, typicalMinutes, type Cadence, type Point } from "./domain/routes";
import type { Model } from "./model/build";
import { getText, setText } from "./reviews";

export interface Visit {
  id: number;
  day: string;
  outcome: string;
  minutes: number | null;
  note: string | null;
}
export interface RouteStop {
  id: number;
  name: string;
  address: string | null;
  zone: string | null;
  contact: string | null;
  kind: string;
  minutes: number;
  orgId: number | null;
  strategic: boolean;
  off: boolean;
  point: Point | null;
  visits: Visit[];
}
export interface StopInput {
  name?: string;
  address?: string | null;
  zone?: string | null;
  contact?: string | null;
  kind?: string;
  minutes?: number;
  orgId?: number | null;
  strategic?: boolean;
  off?: boolean;
  location?: string | null; // "lat, lon"
}
type Row = Record<string, unknown>;
const s = (v: unknown) => (v === null || v === undefined || String(v).trim() === "" ? null : String(v).trim());
const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const isDay = (d: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("Pick a date");
};

export function parsePoint(v: string | null | undefined): Point | null {
  if (!s(v)) return null;
  const m = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/.exec(v!.trim());
  const lat = Number(m?.[1]), lon = Number(m?.[2]);
  if (!m || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error("Map location should look like 40.123, -81.456");
  return { lat, lon };
}

export async function listStops(db: DB): Promise<RouteStop[]> {
  const rows = await db.all<Row>("SELECT * FROM route_stops ORDER BY name");
  const byStop = new Map<number, Visit[]>();
  for (const v of await db.all<Row>("SELECT * FROM route_visits ORDER BY day DESC, id DESC")) {
    const id = Number(v.stop_id);
    byStop.set(id, [...(byStop.get(id) ?? []), { id: Number(v.id), day: String(v.day), outcome: String(v.outcome), minutes: n(v.minutes), note: s(v.note) }]);
  }
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    address: s(r.address),
    zone: s(r.zone),
    contact: s(r.contact),
    kind: String(r.kind),
    minutes: Number(r.minutes),
    orgId: n(r.org_id),
    strategic: Number(r.strategic) === 1,
    off: Number(r.off_route) === 1,
    point: r.lat === null || r.lon === null ? null : { lat: Number(r.lat), lon: Number(r.lon) },
    visits: byStop.get(Number(r.id)) ?? [],
  }));
}

export type RoutedStop = RouteStop & Cadence & { referrals: number; lastReferral: string | null; allow: number; learnedMinutes: boolean };
/** Where the CRM and the planner meet: each stop's schedule comes from its linked source's referrals plus the visits logged. */
export function routedStops(m: Model, stops: RouteStop[], today: string): RoutedStop[] {
  return stops.map((s) => {
    const refs = s.orgId ? m.referrals.filter((r) => r.orgId === s.orgId && !r.missingFromLatest && r.referralDate).map((r) => r.referralDate!) : [];
    const c = cadence({ visits: s.visits.map((v) => v.day), referrals: refs, strategic: s.strategic, off: s.off }, today);
    const logged = s.visits.flatMap((v) => (v.minutes ? [v.minutes] : []));
    return { ...s, ...c, referrals: refs.length, lastReferral: refs.sort().at(-1) ?? null, allow: typicalMinutes(logged, s.minutes), learnedMinutes: logged.length >= 2 };
  });
}

export async function saveStop(db: DB, id: number | null, e: StopInput): Promise<number> {
  const set: [string, unknown][] = [];
  if (e.name !== undefined || id === null) {
    if (!s(e.name)) throw new Error("Give the stop a name");
    set.push(["name", s(e.name)]);
  }
  if (e.kind !== undefined) {
    if (!(STOP_KINDS as readonly string[]).includes(e.kind)) throw new Error(`Invalid kind: ${e.kind}`);
    set.push(["kind", e.kind]);
  }
  if (e.minutes !== undefined) {
    if (!(e.minutes >= 1 && e.minutes <= 480)) throw new Error("Minutes should be between 1 and 480");
    set.push(["minutes", Math.round(e.minutes)]);
  }
  for (const k of ["address", "zone", "contact"] as const) if (e[k] !== undefined) set.push([k, s(e[k])]);
  if (e.orgId !== undefined) set.push(["org_id", e.orgId]);
  if (e.strategic !== undefined) set.push(["strategic", e.strategic ? 1 : 0]);
  if (e.off !== undefined) set.push(["off_route", e.off ? 1 : 0]);
  if (e.location !== undefined) {
    const p = parsePoint(e.location);
    set.push(["lat", p?.lat ?? null], ["lon", p?.lon ?? null]);
  }
  const dup = e.name === undefined ? undefined : await db.get<Row>("SELECT id FROM route_stops WHERE lower(name) = lower(?)", [s(e.name)]);
  if (dup && Number(dup.id) !== id) throw new Error("There's already a stop with that name");
  if (id === null) {
    set.push(["created_at", nowIso()]);
    const row = await db.get<{ id: number }>(`INSERT INTO route_stops (${set.map(([c]) => c).join(", ")}) VALUES (${set.map(() => "?").join(", ")}) RETURNING id`, set.map(([, v]) => v));
    return Number(row!.id);
  }
  if (set.length) await db.run(`UPDATE route_stops SET ${set.map(([c]) => `${c} = ?`).join(", ")} WHERE id = ?`, [...set.map(([, v]) => v), id]);
  return id;
}

export async function deleteStop(db: DB, id: number) {
  await db.tx(async (t) => {
    await t.run("DELETE FROM route_plan WHERE stop_id = ?", [id]);
    await t.run("DELETE FROM route_visits WHERE stop_id = ?", [id]);
    await t.run("DELETE FROM route_stops WHERE id = ?", [id]);
  });
}

export async function logVisit(db: DB, stopId: number, e: { day: string; outcome: string; minutes?: number | null; note?: string | null }) {
  isDay(e.day);
  if (!(VISIT_OUTCOMES as readonly string[]).includes(e.outcome)) throw new Error(`Invalid outcome: ${e.outcome}`);
  const minutes = e.minutes && e.minutes > 0 && e.minutes <= 480 ? Math.round(e.minutes) : null;
  await db.run("INSERT INTO route_visits (stop_id, day, outcome, minutes, note, created_at) VALUES (?, ?, ?, ?, ?, ?)", [stopId, e.day, e.outcome, minutes, s(e.note), nowIso()]);
}
export const deleteVisit = (db: DB, id: number) => db.run("DELETE FROM route_visits WHERE id = ?", [id]);

// ---------------------------------------------------------------- day plans

export interface Planned {
  stopId: number;
  fixed: number | null;
}
export async function planFor(db: DB, day: string): Promise<Planned[]> {
  return (await db.all<Row>("SELECT stop_id, fixed_min FROM route_plan WHERE day = ? ORDER BY id", [day])).map((r) => ({ stopId: Number(r.stop_id), fixed: n(r.fixed_min) }));
}
/** Stops already on another day within a week either side, so a suggestion doesn't book them twice. */
export async function plannedNearby(db: DB, day: string, from: string, to: string): Promise<number[]> {
  return (await db.all<Row>("SELECT DISTINCT stop_id FROM route_plan WHERE day >= ? AND day <= ? AND day <> ?", [from, to, day])).map((r) => Number(r.stop_id));
}
export async function addToPlan(db: DB, day: string, stopIds: number[]) {
  isDay(day);
  await db.tx(async (t) => {
    for (const id of stopIds) await t.run("INSERT INTO route_plan (day, stop_id) VALUES (?, ?) ON CONFLICT (day, stop_id) DO NOTHING", [day, id]);
  });
}
export const removeFromPlan = (db: DB, day: string, stopId: number) => db.run("DELETE FROM route_plan WHERE day = ? AND stop_id = ?", [day, stopId]);
export async function setAppointment(db: DB, day: string, stopId: number, time: string | null) {
  const min = parseClock(time);
  if (s(time) && min === null) throw new Error("Time should look like 14:00");
  await db.run("UPDATE route_plan SET fixed_min = ? WHERE day = ? AND stop_id = ?", [min, day, stopId]);
}

// ---------------------------------------------------------------- start point and map lookup

export async function getStart(db: DB): Promise<Point | null> {
  const v = await getText(db, "route_start");
  return v ? parsePoint(v) : null;
}
export async function setStart(db: DB, v: string) {
  const p = parsePoint(v);
  await setText(db, "route_start", p ? `${p.lat}, ${p.lon}` : null);
}

/** Looks up one stop's business address with the US Census geocoder. Runs only when someone presses the button. */
export async function lookUpStop(db: DB, id: number) {
  const row = await db.get<Row>("SELECT address FROM route_stops WHERE id = ?", [id]);
  const address = s(row?.address);
  if (!address) throw new Error("Add a street address first");
  const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=${encodeURIComponent(address)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch(() => null);
  if (!res?.ok) throw new Error("The Census lookup didn't answer. Try again, or paste the location yourself.");
  const c = ((await res.json()) as { result?: { addressMatches?: { coordinates: { x: number; y: number } }[] } }).result?.addressMatches?.[0]?.coordinates;
  if (!c) throw new Error("No match for that address. Check it, or paste the location yourself.");
  await db.run("UPDATE route_stops SET lat = ?, lon = ? WHERE id = ?", [c.y, c.x, id]);
}
