import { describe, expect, it } from "vitest";
import { ymdToDay } from "../../src/lib/domain/dates";
import { matchReferrals, type Decision, type MatchClient, type MatchReferral } from "../../src/lib/domain/matching";
import { nameCandidates, jaroWinkler } from "../../src/lib/domain/names";

const S = { auto_accept: 0.92, review_min: 0.55, proximity_days: 7 };
const day = (m: number, d: number) => ymdToDay(2026, m, d);
const client = (id: number, first: string, last: string, start: number | null): MatchClient => ({ id, first, last, name: `${first} ${last}`, startDay: start, startKind: start === null ? "none" : "completed" });
const ref = (key: string, name: string, extra: Partial<MatchReferral> = {}): MatchReferral => ({ key, name, contact: null, source: "organic", referralDay: day(5, 1), statedStart: null, hasLostSignal: false, ...extra });
const run = (refs: MatchReferral[], clients: MatchClient[], aliases = new Map<string, { clientId: number; source: "seed" | "manual" | "auto" }>(), decisions = new Map<string, Decision[]>()) =>
  Object.fromEntries(matchReferrals(refs, clients, aliases, decisions, S).map((r) => [r.key, r]));

describe("name normalization", () => {
  it("splits couples and distributes the shared surname", () => {
    expect(nameCandidates("Hal/Ida Pembrook").map((c) => c.key)).toEqual(["hal pembrook", "ida pembrook"]);
    expect(nameCandidates("Wanda and Otis Fairbrother").map((c) => c.key)).toEqual(["wanda fairbrother", "otis fairbrother"]);
    expect(nameCandidates("Alvin Tressel and Bea Quarry").map((c) => c.key)).toEqual(["alvin tressel", "bea quarry"]);
  });
  it("takes a surname hint from a relationship or the contact column", () => {
    expect(nameCandidates("dad of Amy Lindqvist")[0]).toMatchObject({ kind: "last", last: "lindqvist" });
    expect(nameCandidates("husband", "Jo Ellerby")[0]).toMatchObject({ kind: "last", last: "ellerby" });
    expect(nameCandidates("mom", "sarah@example.com")).toEqual([]);
  });
  it("strips parentheticals", () => {
    expect(nameCandidates("Vic Darnell (Pam)")[0].key).toBe("vic darnell");
  });
  it("Jaro-Winkler sanity", () => {
    expect(jaroWinkler("haverty", "haverrty")).toBeGreaterThan(0.95);
    // unrelated surnames stay under the 0.85 surname gate used by the matcher
    expect(jaroWinkler("whalen", "pask")).toBeLessThan(0.85);
    expect(jaroWinkler("grey", "gray")).toBeGreaterThanOrEqual(0.85);
  });
});

describe("matching", () => {
  const clients = [client(1, "William", "Brisco", day(6, 7)), client(2, "Gus", "Tolliver", day(2, 26)), client(3, "Fern", "Wexley", day(4, 13)), client(4, "Ann", "Able", day(6, 8))];

  it("exact alias wins", () => {
    const r = run([ref("a", "Billy B.")], clients, new Map([["billy b.", { clientId: 1, source: "seed" }]]));
    expect(r.a.accepted[0]).toMatchObject({ clientId: 1, source: "seed" });
  });

  it("nickname + matching start date auto-accepts", () => {
    const r = run([ref("a", "Billy Brisco", { statedStart: { day: day(6, 8), precision: "day", phrase: "week of June 8" } })], clients);
    expect(r.a.accepted[0]).toMatchObject({ clientId: 1, source: "auto" });
  });

  it("a different first name is never auto-accepted, but a lined-up start date makes it a suggestion", () => {
    const r = run([ref("a", "Wilma Tolliver", { statedStart: { day: day(2, 26), precision: "day", phrase: "servicing as of 2/26" } })], clients);
    expect(r.a.accepted).toEqual([]);
    expect(r.a.suggestions[0].clientId).toBe(2);
  });

  it("date proximity alone surfaces an unclaimed client for review (never auto)", () => {
    const r = run([ref("a", "Zed Quill", { statedStart: { day: day(4, 13), precision: "day", phrase: "starting April 13th" } })], clients);
    expect(r.a.accepted).toEqual([]);
    expect(r.a.suggestions.map((s) => s.clientId)).toContain(3);
  });

  it("date-only suggestions skip clients already claimed by another referral", () => {
    const r = run(
      [ref("a", "Fern Wexley"), ref("b", "Zed Quill", { statedStart: { day: day(4, 13), precision: "day", phrase: "starting 4/13" } })],
      clients,
    );
    expect(r.a.accepted[0].clientId).toBe(3);
    expect(r.b.suggestions.map((s) => s.clientId)).not.toContain(3);
  });

  it("nickname match with a contradicting note goes to review", () => {
    const r = run([ref("a", "Will Brisco", { hasLostSignal: true, referralDay: day(1, 2) })], clients);
    expect(r.a.accepted).toEqual([]);
    expect(r.a.suggestions[0].clientId).toBe(1);
  });

  it("an identical full name is accepted even with odd dates (flagged elsewhere)", () => {
    const r = run([ref("a", "Ann Able", { referralDay: day(9, 1), hasLostSignal: true })], clients);
    expect(r.a.accepted[0]).toMatchObject({ clientId: 4, source: "auto" });
  });

  it("owner's probable list is suggested, never auto-accepted", () => {
    const cl = [client(9, "Rob", "Merriwether", day(4, 9))];
    const seeds = [{ name: "Lu Meriwether", client: "Rob Merriwether", evidence: "start 4/9, first shift 4/9" }];
    const r = Object.fromEntries(matchReferrals([ref("a", "Lu Meriwether", { statedStart: { day: day(4, 9), precision: "day", phrase: "starting service 4/9" } })], cl, new Map(), new Map(), S, seeds).map((x) => [x.key, x]));
    expect(r.a.accepted).toEqual([]);
    expect(r.a.suggestions[0]).toMatchObject({ clientId: 9, source: "seed-probable" });
  });

  it("respects stored decisions: rejected and no-client", () => {
    const decisions = new Map<string, Decision[]>([
      ["a", [{ clientId: 4, status: "rejected" }]],
      ["b", [{ clientId: null, status: "no_client" }]],
    ]);
    const r = run([ref("a", "Ann Able"), ref("b", "Ann Able")], clients, undefined, decisions);
    expect(r.a.accepted).toEqual([]);
    expect(r.b.accepted).toEqual([]);
    expect(r.b.noClient).toBe(true);
  });

  it("two referrals auto-claiming one client: neither is silently doubled", () => {
    const r = run([ref("a", "Ann Able"), ref("b", "Ann Able", { referralDay: day(5, 20) })], clients);
    const accepted = [...r.a.accepted, ...r.b.accepted];
    expect(accepted.length).toBeLessThanOrEqual(1);
    expect([...r.a.suggestions, ...r.b.suggestions].some((s) => s.clientId === 4)).toBe(true);
  });
});
