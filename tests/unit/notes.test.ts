import { describe, expect, it } from "vitest";
import { dayToIso, ymdToDay } from "../../src/lib/domain/dates";
import { classifyLostReason, parseFollowUp, parseStatedStart, suggestChurnReason } from "../../src/lib/domain/notes";

const ctx = (m: number, d: number, y = 2026) => ymdToDay(y, m, d);
const fu = (notes: string, ref = ctx(9, 25)) => {
  const f = parseFollowUp(notes, ref);
  return f ? { date: f.date, phrase: f.phrase } : null;
};

describe("follow-up date parsing", () => {
  it.each([
    ["10/6 - talked to Corinne, reach out 10/14 | 10/1- Tess touring options", "2026-10-14", "reach out 10/14"],
    ["10/3 - rehab stay extended. check back in on 10/20 | 9/28 met at office", "2026-10-20", "check back in on 10/20"],
    ["9/30 - f/u in early November; Tamsin away through late Oct", "2026-11-01", "f/u in early November"],
    ["9/28 - follow-up in mid or late October; relatives helping for now", "2026-10-15", "follow-up in mid or late October"],
    ["10/4 - texted Jory 9/20 - no rush, check back on 10/4 call on 9/20", "2026-10-04", "check back on 10/4"],
  ])("%s", (notes, date, phrase) => {
    expect(fu(notes)).toEqual({ date, phrase });
  });

  it("CHECK BACK IN JAN means next January", () => {
    expect(fu("CHECK BACK IN JAN 10/11 - Called Odette", ctx(10, 12))?.date).toBe("2027-01-01");
  });

  it("a bare month takes its year from the nearest date written before it", () => {
    expect(fu("7/9 - no change, Greta says; 6/3 . Managing for now; check back in July", ctx(2, 24))?.date).toBe("2026-07-01");
  });

  it("relative phrases count from the entry date", () => {
    expect(fu("4/28 (emailed) | 3/31 - same plan, Kit says; contact in 1 month", ctx(2, 1))?.date).toBe("2026-04-30");
  });

  it("ignores their promises to call us", () => {
    expect(fu("9/27 - Trudy will call us if anything comes up", ctx(9, 4))).toBeNull();
  });
});

describe("stated start parsing", () => {
  it.each([
    ["servicing as of 2/27; emailed 2/19 for an update", ctx(2, 10), "2026-02-27"],
    ["5/29 passed away. starting service 4/8", ctx(3, 28), "2026-04-08"],
    ["starting April 12th", ctx(3, 23), "2026-04-12"],
    ["scheduled Fri Sept 25-Monday Sept 28", ctx(8, 17), "2026-09-25"],
    ["starting 24/7 care 1/20/26", ctx(1, 13), "2026-01-20"],
    ["10/6 - stopped after one visit 9/30 - starting service OCT 6 9/27 -intro", ctx(9, 18), "2026-10-06"],
  ])("%s", (notes, ref, date) => {
    expect(dayToIso(parseStatedStart(notes, ref)!.day)).toBe(date);
  });
});

describe("lost-reason classification", () => {
  it.each([
    ["10/1 - voicemail and text - insufficient funds", "No funds / won't private pay"],
    ["Insurer will not approve the claim", "Insurance/LTC denied"],
    ["9/10 - picked another agency;", "Chose another agency"],
    ["9/3 - moved to Gardens of Maple Ridge", "Moved to AL/facility"],
    ["10/8 moving to hospice - 10/4 - follow up on 10/5", "Hospice"],
    ["DECEASED 6/4 - Odette sending contact info", "Deceased"],
    ["8/6 - church helping with dinners", "Family covering care"],
    ["7/3 - not ready yet", "Not ready / declined"],
    ["9/4 - \"wrong number\"; asked Jamie for another", "Unreachable"],
    ["9/23 - outside our territory", "Out of territory"],
    ["4/16 - don't contact, Morgan says; hospice may step in", "Do not contact"],
    // newest entry wins; within it, the more specific reason wins
    ["8/16 - no needs, using another provider; lm;8/12 - lm", "Chose another agency"],
    ["8/28 - all set, thanks; 8/17 - here until fall (moving to AL)", "Not ready / declined"],
  ])("%s", (notes, reason) => {
    expect(classifyLostReason(notes, ctx(6, 1))?.reason).toBe(reason);
  });

  it("returns null when nothing indicates a loss", () => {
    expect(classifyLostReason("10/10 - voicemail; 10/7 - voicemail", ctx(9, 25))).toBeNull();
  });
});

describe("churn reason pre-fill", () => {
  it("only uses entries written on/after the first shift", () => {
    const notes = "9/20 - begins 9/23 after Lakeside Rehab. 9/7 - in hospital";
    expect(suggestChurnReason(notes, ctx(8, 6), ctx(9, 23))).toBeNull();
    expect(suggestChurnReason("5/29 passed away. starting service 4/8", ctx(3, 28), ctx(4, 8))?.reason).toBe("Deceased");
  });
});
