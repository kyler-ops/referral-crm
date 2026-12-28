import { describe, expect, it } from "vitest";
import { openDb } from "../../src/lib/db";
import { addDays, mondayOf, pickBatch, planningWeek } from "../../src/lib/domain/prospects";
import { reviewTiming } from "../../src/lib/domain/reviews";
import { assignBatch, listProspects, logTouch, updateProspect, upsertProspects } from "../../src/lib/prospects";
import { listReviewAsks, setReviewAsk } from "../../src/lib/reviews";

describe("weekly batch picking", () => {
  const p = (id: number, type: string, priority: number) => ({ id, type, priority });
  it("takes the highest priority first and rotates across types within a priority", () => {
    const backlog = [p(1, "Elder law", 1), p(2, "Elder law", 1), p(3, "Elder law", 1), p(4, "Hospice", 1), p(5, "Wealth", 2), p(6, "Home health", 1)];
    expect(pickBatch(backlog, 4).map((x) => x.id)).toEqual([1, 4, 6, 2]);
    expect(pickBatch(backlog, 10).map((x) => x.id)).toEqual([1, 4, 6, 2, 3, 5]);
  });
  it("weeks start on Monday", () => {
    expect(mondayOf("2026-10-17")).toBe("2026-10-12"); // Saturday
    expect(mondayOf("2026-10-19")).toBe("2026-10-19");
    expect(addDays("2026-10-12", 7)).toBe("2026-10-19");
    // weekends plan the coming week
    expect(planningWeek("2026-10-17")).toBe("2026-10-19");
    expect(planningWeek("2026-10-18")).toBe("2026-10-19");
    expect(planningWeek("2026-10-16")).toBe("2026-10-12");
  });
});

describe("prospects store", () => {
  it("re-importing research never overwrites stage, week or notes; first touch moves to Contacted", async () => {
    const db = await openDb(":memory:");
    await upsertProspects(db, [
      { name: "Acme Elder Law", type: "Elder law / estate attorney", priority: 1 },
      { name: "Best Hospice", type: "Hospice", priority: 2 },
      { name: "Calm Movers", type: "Senior move manager", priority: 1 },
    ]);
    const picked = await assignBatch(db, "2026-10-19", 2);
    expect(picked).toHaveLength(2);
    let all = await listProspects(db);
    const acme = all.find((x) => x.name === "Acme Elder Law")!;
    expect(acme.weekOf).toBe("2026-10-19");
    await updateProspect(db, acme.id, { notes: "met the paralegal" });
    await logTouch(db, acme.id, "2026-10-20", "Visit", "dropped off sheet");
    const again = await upsertProspects(db, [{ name: "acme elder law", type: "Elder law / estate attorney", phone: "212-555-0100", priority: 3 }]);
    expect(again).toEqual({ added: 0, updated: 1 });
    all = await listProspects(db);
    const after = all.find((x) => x.id === acme.id)!;
    expect(after).toMatchObject({ stage: "Contacted", weekOf: "2026-10-19", notes: "met the paralegal", phone: "212-555-0100", priority: 1, lastTouch: "2026-10-20" });
    // already-scheduled and contacted sources are not pulled again
    expect(await assignBatch(db, "2026-10-26", 5)).toEqual(all.filter((x) => !x.weekOf).map((x) => x.id));
  });

  it("rejects values outside the lists", async () => {
    const db = await openDb(":memory:");
    await expect(upsertProspects(db, [{ name: "X", type: "Bowling alley" }])).rejects.toThrow(/Invalid type/);
  });
});

describe("review asks", () => {
  const today = "2026-10-17";
  it("times asks by service, never by sentiment", () => {
    expect(reviewTiming({ status: "Active", firstShift: "2026-10-01", lastShift: "2026-10-11", tenureDays: 10, churnReason: null, hasContact: true }, today)).toMatchObject({ timing: "Wait", askFrom: "2026-10-31" });
    expect(reviewTiming({ status: "Active", firstShift: "2026-06-01", lastShift: "2026-10-11", tenureDays: 132, churnReason: null, hasContact: true }, today).timing).toBe("Ask now");
    expect(reviewTiming({ status: "Churned", firstShift: "2026-03-01", lastShift: "2026-05-01", tenureDays: 61, churnReason: "Chose another agency", hasContact: true }, today).timing).toBe("Ask now");
    expect(reviewTiming({ status: "Churned", firstShift: "2026-08-01", lastShift: "2026-09-01", tenureDays: 31, churnReason: "Deceased", hasContact: true }, today)).toMatchObject({ timing: "Wait", askFrom: "2026-10-31" });
    expect(reviewTiming({ status: "Churned", firstShift: "2026-03-01", lastShift: "2026-05-01", tenureDays: 61, churnReason: "Deceased", hasContact: true }, today).timing).toBe("Ask with care");
    expect(reviewTiming({ status: "Churned", firstShift: "2026-03-01", lastShift: "2026-05-01", tenureDays: 61, churnReason: null, hasContact: false }, today).timing).toBe("Find contact");
  });
  it("stores one ask per client and updates it in place", async () => {
    const db = await openDb(":memory:");
    await db.run("INSERT INTO clients (canonical_name, name_key, created_at, updated_at) VALUES ('Ann Able', 'ann able', 'x', 'x')");
    await setReviewAsk(db, 1, { stage: "Asked", askedOn: "2026-10-20", channel: "Text" });
    await setReviewAsk(db, 1, { stage: "Reviewed", askedOn: "2026-10-20", channel: "Text", note: "5 stars" });
    expect([...(await listReviewAsks(db)).values()]).toMatchObject([{ clientId: 1, stage: "Reviewed", note: "5 stars" }]);
    await expect(setReviewAsk(db, 1, { stage: "Bribed" })).rejects.toThrow(/Invalid review stage/);
  });
});
