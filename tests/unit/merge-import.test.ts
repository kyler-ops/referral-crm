import { describe, expect, it } from "vitest";
import { openDb } from "../../src/lib/db";
import { runImport } from "../../src/lib/import/commit";
import { buildModel } from "../../src/lib/model/build";
import { metricsFile, metricsRow, shift, shiftsFile } from "../fixtures";

const count = async (db: Awaited<ReturnType<typeof openDb>>, where = "1=1") =>
  (await db.get<{ n: number }>(`SELECT CAST(count(*) AS INTEGER) AS n FROM shifts WHERE ${where}`))!.n;

describe("imports merge instead of replacing", () => {
  it("a shift file replaces only the dates it covers", async () => {
    const db = await openDb(":memory:");
    await runImport(db, shiftsFile([
      shift("Completed", "Ann Able", "Cg One", 2026, 3, 2, 8, 4),
      shift("Completed", "Ann Able", "Cg One", 2026, 9, 28, 8, 4),
      shift("Scheduled", "Ann Able", "Cg One", 2026, 10, 12, 8, 4),
      shift("Scheduled", "Bob Baker", "Cg Two", 2026, 10, 20, 8, 4),
    ]), "Shift_Details.xlsx", { commit: true });

    // October-only export: the 10/12 shift happened, 10/20 was canceled, a new 10/27 shift was booked
    const s = await runImport(db, shiftsFile([
      shift("Completed", "Ann Able", "Cg One", 2026, 10, 12, 8, 4),
      shift("Client Canceled", "Bob Baker", "Cg Two", 2026, 10, 20, 8, 4),
      shift("Scheduled", "Bob Baker", "Cg Two", 2026, 10, 27, 8, 4),
    ]), "Shift_Details.xlsx", { commit: true });

    expect(await count(db)).toBe(5);
    expect(await count(db, "substr(scheduled_start,1,10) < '2026-10-12'")).toBe(2); // March and September kept
    expect(await count(db, "status = 'Scheduled' AND substr(scheduled_start,1,10) = '2026-10-20'")).toBe(0);
    expect(s.diff.totals).toMatchObject({ prevShifts: 4, shifts: 5 });
    expect(s.warnings.some((w) => w.includes("kept 2 shifts"))).toBe(true);

    // as-of is the latest completed shift across everything stored, even after importing an older window
    await runImport(db, shiftsFile([shift("Completed", "Ann Able", "Cg One", 2026, 3, 2, 8, 5)]), "Shift_Details.xlsx", { commit: true });
    expect((await buildModel(db)).asOf).toBe("2026-10-12");
    expect(await count(db)).toBe(5);
  });

  it("clients missing from a metrics file keep their last numbers, and a shorter period is flagged", async () => {
    const db = await openDb(":memory:");
    await runImport(db, metricsFile([metricsRow(101, "Ann", "Able", 40, 36), metricsRow(102, "Bob", "Baker", 20, 35), metricsRow(103, "Cy", "Cole", 30, 35), metricsRow(104, "Di", "Dale", 30, 35)]), "Client_Metrics_Table.xlsx", { commit: true });
    const s = await runImport(db, metricsFile([metricsRow(101, "Ann", "Able", 52, 36)]), "Client_Metrics_Table.xlsx", { commit: true });
    const m = await buildModel(db);
    expect(m.clients.find((c) => c.name === "Ann Able")!.snapshot!.billedHours).toBe(52);
    expect(m.clients.find((c) => c.name === "Bob Baker")!.snapshot!.billedHours).toBe(20);
    expect(s.diff.totals.billing).toBeCloseTo(52 * 36 + 20 * 35 + 30 * 35 * 2, 2);
    expect(s.warnings).toHaveLength(0);

    const short = await runImport(db, metricsFile([metricsRow(101, "Ann", "Able", 5, 36), metricsRow(102, "Bob", "Baker", 4, 35), metricsRow(103, "Cy", "Cole", 3, 35)]), "Client_Metrics_Table.xlsx", { commit: false });
    expect(short.warnings.some((w) => w.includes("shorter reporting period"))).toBe(true);
  });

  it("matches a last-name-first export to the clients and caregivers already stored", async () => {
    const db = await openDb(":memory:");
    await runImport(db, shiftsFile([shift("Completed", "Ann Able", "Cg One", 2026, 9, 28, 8, 4)]), "Shift_Details.xlsx", { commit: true });
    const s = await runImport(db, shiftsFile([shift("Completed", "Able, Ann", "One Cg", 2026, 10, 5, 8, 4)]), "Shift_Details.xlsx", { commit: true });
    expect(s.diff.newClients).toHaveLength(0);
    expect(await db.all("SELECT DISTINCT client_name, caregiver_name FROM shifts")).toEqual([{ client_name: "Ann Able", caregiver_name: "Cg One" }]);
    const m = await buildModel(db);
    expect(m.clients.filter((c) => c.name === "Ann Able")).toHaveLength(1);
  });
});
