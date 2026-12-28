import { describe, expect, it } from "vitest";
import { ymdToDay } from "../../src/lib/domain/dates";
import { DEFAULT_SETTINGS, type Settings } from "../../src/lib/domain/seeds";
import { deriveClientStatus, deriveReferralStatus, type ShiftLite } from "../../src/lib/domain/status";

const S = { ...DEFAULT_SETTINGS } as Settings;
const AS_OF = ymdToDay(2026, 10, 11);
const d = (m: number, day: number) => ymdToDay(2026, m, day);
const done = (day: number, h = 4): ShiftLite => ({ status: "Completed", day, actualHours: h, scheduledHours: h });
const sched = (day: number, h = 4): ShiftLite => ({ status: "Scheduled", day, actualHours: null, scheduledHours: h });
const cancel = (day: number): ShiftLite => ({ status: "Client Canceled", day, actualHours: null, scheduledHours: 4 });
const weekly = (from: number, to: number, f: (day: number) => ShiftLite) => {
  const out: ShiftLite[] = [];
  for (let x = from; x <= to; x += 7) out.push(f(x));
  return out;
};

describe("client status at a fixed as-of date", () => {
  it("Active: recent completed + steady schedule", () => {
    const s = [...weekly(d(9, 1), d(10, 10), (x) => done(x)), ...weekly(d(10, 14), d(11, 30), (x) => sched(x))];
    expect(deriveClientStatus(s, AS_OF, S).status).toBe("Active");
  });
  it("Active via future shifts even with no recent completed shift", () => {
    expect(deriveClientStatus([done(d(6, 1)), sched(d(10, 20))], AS_OF, S).status).toBe("Active");
  });
  it("At risk: next-28-day schedule drops 40%+", () => {
    const s = [...weekly(d(9, 14), d(10, 10), (x) => done(x, 10)), sched(d(10, 15), 4)];
    expect(deriveClientStatus(s, AS_OF, S).status).toBe("At risk");
  });
  it("At risk: 3 client cancellations in 14 days", () => {
    const s = [...weekly(d(9, 14), d(10, 10), (x) => done(x)), ...weekly(d(10, 14), d(11, 10), (x) => sched(x)), cancel(d(10, 1)), cancel(d(10, 5)), cancel(d(10, 9))];
    expect(deriveClientStatus(s, AS_OF, S).status).toBe("At risk");
  });
  it("Churned: 21+ days since last completed, nothing scheduled", () => {
    expect(deriveClientStatus([done(d(9, 1))], AS_OF, S).status).toBe("Churned");
  });
  it("Lapsing: 15-20 days, nothing scheduled", () => {
    expect(deriveClientStatus([done(d(9, 24))], AS_OF, S).status).toBe("Lapsing");
  });
  it("Scheduled, not started / Never started", () => {
    expect(deriveClientStatus([sched(d(10, 14))], AS_OF, S).status).toBe("Scheduled, not started");
    expect(deriveClientStatus([cancel(d(2, 16))], AS_OF, S).status).toBe("Never started");
  });
  it("in-progress (Checked In) shifts after the as-of date count as future", () => {
    const s: ShiftLite[] = [done(d(9, 1)), { status: "Checked In", day: d(10, 12), actualHours: null, scheduledHours: 3 }];
    expect(deriveClientStatus(s, AS_OF, S).status).toBe("Active");
  });
});

describe("referral status", () => {
  const base = { contextDay: d(8, 1), referralDay: d(8, 1), asOf: AS_OF, settings: S };
  it("Converted / Scheduled come from the matched client", () => {
    expect(deriveReferralStatus({ ...base, notes: "", linked: [{ completedCount: 3, futureCount: 0 }] }).status).toBe("Converted");
    expect(deriveReferralStatus({ ...base, notes: "", linked: [{ completedCount: 0, futureCount: 5 }] }).status).toBe("Scheduled");
  });
  it("matched client who canceled everything is Lost", () => {
    const r = deriveReferralStatus({ ...base, notes: "2/17 - went to assisted living", linked: [{ completedCount: 0, futureCount: 0 }] });
    expect(r).toMatchObject({ status: "Lost", lostReason: "Moved to AL/facility" });
  });
  it("an upcoming follow-up keeps a referral open", () => {
    const r = deriveReferralStatus({ ...base, notes: "9/28 - follow-up in mid or late October; relatives helping for now", linked: [] });
    expect(r.status).toBe("Open");
    expect(r.followUp?.date).toBe("2026-10-15");
  });
  it("hard stops win over follow-ups", () => {
    expect(deriveReferralStatus({ ...base, notes: "10/8 moving to hospice - 10/4 - follow up on 10/14", linked: [] }).lostReason).toBe("Hospice");
  });
  it("newer activity after a lost note keeps it open", () => {
    const r = deriveReferralStatus({ ...base, contextDay: d(9, 18), referralDay: d(9, 18), notes: "10/4 - texted Jory 9/20 - no needs", linked: [] });
    expect(r.status).toBe("Open");
  });
  it("no activity for 60+ days = Lost (Unreachable)", () => {
    const r = deriveReferralStatus({ ...base, contextDay: d(4, 1), referralDay: d(4, 1), notes: "4/21 - voicemail", linked: [] });
    expect(r).toMatchObject({ status: "Lost", lostReason: "Unreachable" });
  });
});
