import { describe, expect, it } from "vitest";
import { cellToIso, hoursBetween, inferYear, parseTrackerDate, serialToIso, ymdToDay } from "../../src/lib/domain/dates";
import { detectKind, parseMetrics, parseReferrals, parseShifts, readSheetRows } from "../../src/lib/import/parse";
import { METRICS_HEADER, metricsFile, metricsRow, serial, shift, shiftsFile, trackerText, xlsxBuffer } from "../fixtures";

describe("footer stripping", () => {
  it("drops the blank spacer and 'Applied filters' footer without hardcoded indexes", () => {
    const buf = metricsFile([metricsRow(1, "Ann", "Able", 10, 35), metricsRow(2, "Bob", "Baker", 20, 36)]);
    const r = parseMetrics(readSheetRows(buf));
    expect(r.rows.map((x) => x.overtureId)).toEqual([1, 2]);
    expect(r.dropped.some((d) => d.reason.includes("footer"))).toBe(true);
    expect(r.warnings).toEqual([]);
  });

  it("reports (does not silently drop) a malformed row in the middle", () => {
    const buf = xlsxBuffer([METRICS_HEADER, metricsRow(1, "Ann", "Able", 10, 35), [null, "x", null], metricsRow(2, "Bob", "Baker", 20, 36), ["Applied filters: x"]]);
    const r = parseMetrics(readSheetRows(buf));
    expect(r.rows).toHaveLength(2);
    expect(r.warnings.join(" ")).toMatch(/Row 3 skipped/);
  });

  it("strips shift-file footers and detects file kinds", () => {
    const buf = shiftsFile([shift("Completed", "Ann Able", "Cg One", 2026, 3, 2, 8, 4)]);
    expect(detectKind(buf, "Shift_Details.xlsx")).toBe("shifts");
    expect(detectKind(metricsFile([metricsRow(1, "A", "B", 1, 1)]), "x.xlsx")).toBe("metrics");
    expect(detectKind(Buffer.from("a\tb"), "attachment.txt")).toBe("referrals");
    expect(parseShifts(readSheetRows(buf)).rows).toHaveLength(1);
  });
});

describe("dates", () => {
  it("parses tracker MM/DD/YY and rejects junk", () => {
    expect(parseTrackerDate("01/05/26")).toBe("2026-01-05");
    expect(parseTrackerDate("12/02/25")).toBe("2025-12-02");
    expect(parseTrackerDate("")).toBeNull();
    expect(parseTrackerDate("13/40/26")).toBeNull();
  });

  it("reads Excel serials as wall-clock time", () => {
    expect(serialToIso(serial(2026, 10, 11, 19, 54))).toBe("2026-10-11T19:54:00");
    expect(cellToIso("10/11/2026 7:54 PM")).toBe("2026-10-11T19:54:00");
  });

  it("infers note years forward from the referral date", () => {
    const ref = ymdToDay(2025, 12, 10);
    expect(inferYear(7, 16, ref)).toBe(2026); // written months after a December referral
    expect(inferYear(11, 10, ymdToDay(2025, 11, 8))).toBe(2025);
  });
});

describe("hours", () => {
  it("computes completed hours from actual times, ignoring DST", () => {
    // 2026-03-08 is the US spring-forward day; wall-clock 00:00-08:00 is 8 billed hours.
    expect(hoursBetween("2026-03-08T00:00:00", "2026-03-08T08:00:00")).toBe(8);
    const r = parseShifts(
      readSheetRows(
        shiftsFile([
          shift("Completed", "Ann Able", "Cg One", 2026, 3, 8, 0, 8),
          shift("Scheduled", "Ann Able", "Cg One", 2026, 10, 20, 9, 3),
          shift("Client Canceled", "Ann Able", "Cg One", 2026, 10, 1, 9, 3),
        ]),
      ),
    );
    expect(r.rows[0].actualHours).toBeCloseTo(8, 6);
    expect(r.rows[1].actualHours).toBeNull();
    expect(r.rows[1].scheduledHours).toBeCloseTo(3, 6);
  });

  it("uses the latest *completed* actual start as the as-of date (not in-progress shifts)", () => {
    const r = parseShifts(
      readSheetRows(
        shiftsFile([
          shift("Completed", "Ann Able", "Cg", 2026, 10, 11, 18, 2),
          shift("Checked In", "Ann Able", "Cg", 2026, 10, 12, 8, 4, true),
          shift("Scheduled", "Ann Able", "Cg", 2026, 12, 17, 8, 4),
        ]),
      ),
    );
    expect(r.asOf).toBe("2026-10-11");
  });
});

describe("referral tracker", () => {
  it("reads a headerless tab file, pads short rows, and builds unique keys", () => {
    const buf = trackerText([
      ["starting service 5/7", "Bright Path - Pat Rivera", "04/21/26", "Ann Able", "212-555-0100", "son"],
      ["", "organic", "", "mom", "", "Denise"],
      ["left vm", "Harbor", "04/21/26", "Ann Able", "212-555-0199"],
    ]);
    const r = parseReferrals(buf, "attachment.txt");
    expect(r.rows).toHaveLength(3);
    expect(r.rows[1].date).toBeNull();
    expect(r.rows[1].city).toBe("");
    expect(new Set(r.rows.map((x) => x.key)).size).toBe(3);
  });

  it("accepts CSV with quoted commas", () => {
    const csv = Buffer.from('"5/1 - spoke, will call",organic,05/01/26,Bea Cole,212-555-0101,self\n', "utf8");
    const r = parseReferrals(csv, "tracker.csv");
    expect(r.rows[0].notes).toBe("5/1 - spoke, will call");
    expect(r.rows[0].name).toBe("Bea Cole");
  });
});
