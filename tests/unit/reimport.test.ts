import { describe, expect, it } from "vitest";
import { openDb, type DB } from "../../src/lib/db";
import { decideMatch, editClient, editReferral, editSourceAlias, createOrg } from "../../src/lib/edits";
import { runImport } from "../../src/lib/import/commit";
import { buildModel } from "../../src/lib/model/build";
import { metricsFile, metricsRow, shift, shiftsFile, trackerText } from "../fixtures";

function seedFiles(version: 1 | 2) {
  const metrics = metricsFile([
    metricsRow(101, "Ann", "Able", version === 1 ? 40 : 52, 36),
    metricsRow(102, "Bob", "Baker", 20, 35),
    ...(version === 2 ? [metricsRow(103, "Cy", "Cole", 6, 37)] : []),
  ]);
  const shifts = shiftsFile([
    shift("Completed", "Ann Able", "Cg One", 2026, 9, 28, 8, 4),
    shift("Completed", "Ann Able", "Cg One", 2026, 10, 5, 8, 4),
    shift("Scheduled", "Ann Able", "Cg One", 2026, 10, 20, 8, 4),
    shift("Completed", "Bob Baker", "Cg Two", 2026, 6, 1, 8, 4),
    shift("Client Canceled", "Dee Dunn", "Cg Two", 2026, 3, 1, 8, 4),
  ]);
  const tracker = trackerText([
    [version === 1 ? "starting service 9/28" : "10/10 - going well | starting service 9/28", "Bright Path - Pat Rivera", "09/15/26", "Ann Able", "555-0100", "son"],
    ["5/20 - starting 6/1", "Mystery Source", "05/10/26", "Bob Baker", "555-0101", ""],
    ["3/2 - went to assisted living", "Lakeside", "02/10/26", "Dot Dunn", "555-0102", ""],
    ...(version === 2 ? [["10/9 - reach out 10/20", "organic", "10/09/26", "Eve Evans", "555-0103", ""]] : []),
  ]);
  return { metrics, shifts, tracker };
}

async function importAll(db: DB, v: 1 | 2) {
  const f = seedFiles(v);
  await runImport(db, f.metrics, "Client_Metrics_Table.xlsx", { commit: true });
  await runImport(db, f.shifts, "Shift_Details.xlsx", { commit: true });
  return runImport(db, f.tracker, "attachment.txt", { commit: true });
}

describe("re-import keeps manual edits", () => {
  it("does not clobber overrides, decisions, source fixes or attribution", async () => {
    const db = await openDb(":memory:");
    await importAll(db, 1);
    let m = await buildModel(db);
    const ann = m.clients.find((c) => c.name === "Ann Able")!;
    const bob = m.clients.find((c) => c.name === "Bob Baker")!;
    const dee = m.clients.find((c) => c.name === "Dee Dunn")!;
    const dotRef = m.referrals.find((r) => r.name === "Dot Dunn")!;
    const bobRef = m.referrals.find((r) => r.name === "Bob Baker")!;
    expect(ann.referralIds).toHaveLength(1); // exact name auto-matched

    // manual edits
    const orgId = await createOrg(db, "Mystery Partner", "Other");
    await editClient(db, bob.id, { statusOverride: "Churned", churnReason: "Cost", notes: "moved in with daughter" });
    await decideMatch(db, dotRef.key, dee.id, "accepted");
    await editReferral(db, bobRef.id, { userNotes: "called twice", lostReasonOverride: null });
    const sa = m.sourceAliases.find((s) => s.raw === "Mystery Source")!;
    await editSourceAlias(db, sa.id, { orgId, contactName: "Pat Partner" });
    await editClient(db, ann.id, { attrOrgId: orgId });

    // re-import changed files
    const summary = await importAll(db, 2);
    expect(summary.diff.newReferrals).toHaveLength(1);
    expect(summary.diff.updatedReferralNotes).toBe(1);

    m = await buildModel(db);
    const bob2 = m.clients.find((c) => c.id === bob.id)!;
    expect(bob2.statusOverride).toBe("Churned");
    expect(bob2.churnReason).toBe("Cost");
    expect(bob2.notes).toBe("moved in with daughter");
    expect(m.clients.find((c) => c.id === ann.id)!.attribution).toMatchObject({ via: "manual", orgName: "Mystery Partner" });
    const dot2 = m.referrals.find((r) => r.key === dotRef.key)!;
    expect(dot2.accepted.map((a) => a.clientId)).toEqual([dee.id]);
    expect(dot2.status).toBe("Lost");
    const bobRef2 = m.referrals.find((r) => r.key === bobRef.key)!;
    expect(bobRef2.userNotes).toBe("called twice");
    expect(bobRef2.orgName).toBe("Mystery Partner");
    expect(bobRef2.contactName).toBe("Pat Partner");
    // billing snapshots accumulate; the new one is used
    expect(await db.get("SELECT CAST(count(DISTINCT import_id) AS INTEGER) AS n FROM billing_snapshots")).toEqual({ n: 2 });
    expect(m.clients.find((c) => c.id === ann.id)!.snapshot!.billedHours).toBe(52);
    expect(m.clients.some((c) => c.name === "Cy Cole")).toBe(true);
  });

  it("carries decisions over when a tracker row's date is corrected", async () => {
    const db = await openDb(":memory:");
    await importAll(db, 1);
    const m = await buildModel(db);
    const dee = m.clients.find((c) => c.name === "Dee Dunn")!;
    const dotRef = m.referrals.find((r) => r.name === "Dot Dunn")!;
    await decideMatch(db, dotRef.key, dee.id, "accepted");
    const fixed = trackerText([["3/2 - went to assisted living", "Lakeside", "02/11/26", "Dot Dunn", "555-0102", ""]]);
    await runImport(db, fixed, "attachment.txt", { commit: true });
    const m2 = await buildModel(db);
    const dot2 = m2.referrals.find((r) => r.name === "Dot Dunn" && !r.missingFromLatest)!;
    expect(dot2.referralDate).toBe("2026-02-11");
    expect(dot2.accepted.map((a) => a.clientId)).toEqual([dee.id]);
  });

  it("preview rolls back completely", async () => {
    const db = await openDb(":memory:");
    const f = seedFiles(1);
    const s = await runImport(db, f.metrics, "m.xlsx", { commit: false });
    expect(s.diff.newClients).toHaveLength(2);
    expect(await db.get("SELECT CAST(count(*) AS INTEGER) AS n FROM clients")).toEqual({ n: 0 });
    expect(await db.get("SELECT CAST(count(*) AS INTEGER) AS n FROM imports")).toEqual({ n: 0 });
  });
});
