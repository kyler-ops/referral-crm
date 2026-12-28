import { describe, expect, it } from "vitest";
import { openDb } from "../../src/lib/db";
import { cadence, orderDay, planDay, suggestStops, tierOf, typicalMinutes, type DayStop } from "../../src/lib/domain/routes";
import { addToPlan, deleteStop, listStops, logVisit, parsePoint, planFor, plannedNearby, saveStop, setAppointment } from "../../src/lib/routes";

const today = "2026-06-30";
const visits = (n: number) => Array.from({ length: n }, (_, i) => `2026-0${1 + (i % 5)}-1${i % 9}`);
const h = (v: number, referrals: string[] = [], x = {}) => ({ visits: visits(v), referrals, strategic: false, off: false, ...x });

describe("visit schedule follows results", () => {
  it("moves a stop between tiers as visits and referrals come in", () => {
    expect(tierOf(h(0), today)).toBe("Prove");
    expect(tierOf(h(5), today)).toBe("Stalled");
    expect(tierOf(h(5, ["2026-03-01"]), today)).toBe("Producer");
    expect(tierOf(h(5, ["2026-06-10"]), today)).toBe("Anchor");
    expect(tierOf(h(5, ["2026-02-01", "2026-02-10", "2026-03-01"]), today)).toBe("Anchor");
    expect(tierOf(h(12), today)).toBe("Dormant");
    expect(tierOf(h(12, ["2025-06-01"]), today)).toBe("Stalled"); // referred once, long ago
    expect(tierOf(h(6, [], { strategic: true }), today)).toBe("Develop");
    expect(tierOf(h(6, ["2026-06-10"], { off: true }), today)).toBe("Off");
  });
  it("sets the next visit from the last one, and never routes dormant stops", () => {
    expect(cadence({ ...h(0), visits: ["2026-06-20"] }, today)).toMatchObject({ tier: "Prove", lastVisit: "2026-06-20", nextDue: "2026-07-04" });
    expect(cadence(h(0), today).nextDue).toBe(today);
    expect(cadence(h(12), today).nextDue).toBeNull();
  });
  it("learns how long a stop takes once two visits are timed", () => {
    expect(typicalMinutes([40], 15)).toBe(15);
    expect(typicalMinutes([20, 60, 30], 15)).toBe(30);
  });
});

describe("day planning", () => {
  const start = { lat: 40, lon: -89 };
  const stop = (id: number, lat: number, x: Partial<DayStop> = {}): DayStop => ({ id, kind: "Other", minutes: 10, point: { lat, lon: -89 }, ...x });
  it("orders stops without backtracking and matches the best order found by brute force", () => {
    const s = [stop(1, 40.3), stop(2, 40.1), stop(3, 40.2)];
    const ids = orderDay(s, start).map((x) => x.id).join("");
    expect(["231", "132"]).toContain(ids);
  });
  it("holds health facilities until 11:15 and puts offices first", () => {
    const p = planDay([stop(1, 40.05, { kind: "Health facility" }), stop(2, 40.06, { kind: "Office" })], start);
    expect(p.legs.map((l) => l.id)).toEqual([2, 1]);
    expect(p.legs[1].arrive).toBeGreaterThanOrEqual(675);
  });
  it("keeps appointments and says so when one can't be reached", () => {
    const ok = planDay([stop(1, 40.05), stop(2, 40.06, { fixed: 840 })], start);
    expect(ok.legs.find((l) => l.id === 2)!.arrive).toBe(840);
    expect(ok.late).toEqual([]);
    expect(planDay([stop(1, 41.5, { fixed: 605 })], start).late).toEqual([1]);
  });
  it("copes with no stops, no start and no map location", () => {
    expect(planDay([], null)).toMatchObject({ legs: [], miles: 0 });
    expect(planDay([stop(1, 40, { point: null }), stop(2, 40.1)], null).legs).toHaveLength(2);
  });
  it("suggests due stops that are close together, and skips ones not due or dormant", () => {
    const c = (id: number, lat: number, nextDue: string | null, tier: "Anchor" | "Prove" | "Dormant" = "Prove") => ({ id, tier, nextDue, zone: null, point: { lat, lon: -89 } });
    const all = [c(1, 40, today, "Anchor"), c(2, 41, today), c(3, 40.01, today), c(4, 40, "2026-07-10"), c(5, 40, null, "Dormant")];
    expect(suggestStops(all, today, 2, null).map((x) => x.id)).toEqual([1, 3]);
    expect(suggestStops(all, today, 9, null).map((x) => x.id).sort()).toEqual([1, 2, 3]);
  });
});

describe("routes store", () => {
  it("saves stops, visits and plans, and deletes them together", async () => {
    const db = await openDb(":memory:");
    const id = await saveStop(db, null, { name: "Acme Rehab", kind: "Health facility", location: "40.1, -89.2" });
    await expect(saveStop(db, null, { name: "acme rehab" })).rejects.toThrow("already");
    await saveStop(db, id, { contact: "Pat" });
    await logVisit(db, id, { day: "2026-06-01", outcome: "Met the contact", minutes: 20 });
    await addToPlan(db, "2026-06-30", [id, id]);
    await setAppointment(db, "2026-06-30", id, "14:00");
    expect(await planFor(db, "2026-06-30")).toEqual([{ stopId: id, fixed: 840 }]);
    expect(await plannedNearby(db, "2026-07-01", "2026-06-29", "2026-07-05")).toEqual([id]);
    expect((await listStops(db))[0]).toMatchObject({ name: "Acme Rehab", contact: "Pat", point: { lat: 40.1, lon: -89.2 }, visits: [{ minutes: 20 }] });
    await deleteStop(db, id);
    expect(await listStops(db)).toEqual([]);
    expect(await planFor(db, "2026-06-30")).toEqual([]);
  });
  it("rejects a bad map location", () => {
    expect(() => parsePoint("100 Main St")).toThrow("Map location");
    expect(parsePoint("")).toBeNull();
  });
});
