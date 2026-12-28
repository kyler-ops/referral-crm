import { describe, expect, it } from "vitest";
import { openDb } from "../../src/lib/db";
import { todayIso } from "../../src/lib/domain/prospects";
import { buildModel } from "../../src/lib/model/build";
import { logVisit, saveStop, setStart } from "../../src/lib/routes";
import { snapshotHtml, snapshotRoutes } from "../../src/lib/snapshot";
import { runImport } from "../../src/lib/import/commit";
import { shift, shiftsFile } from "../fixtures";

describe("routes in the shareable copy", () => {
  it("includes stops and a suggested day per area, but never the starting point", async () => {
    const db = await openDb(":memory:");
    await runImport(db, shiftsFile([shift("Completed", "Ann Able", "Cg One", 2026, 3, 2, 8, 4)]), "Shift_Details.xlsx", { commit: true });
    await setStart(db, "40.1234, -89.4321");
    const a = await saveStop(db, null, { name: "Example Office", kind: "Office", zone: "North", location: "40.2, -89.4" });
    await saveStop(db, null, { name: "Example Rehab", kind: "Health facility", zone: "South", location: "40.0, -89.4" });
    await logVisit(db, a, { day: todayIso(), outcome: "Met the contact" });
    const m = await buildModel(db);
    const r = await snapshotRoutes(db, m);
    expect(r.days.map((d) => d.zone)).toEqual([null, "North", "South"]);
    expect(r.days[0].plan.legs).toHaveLength(1); // the office was visited today, so only the rehab is due
    expect(r.days[1].plan.legs).toHaveLength(0);
    const html = await snapshotHtml(db, m);
    expect(html).toContain("Example Rehab");
    expect(html).not.toContain("40.1234");
  });
});
