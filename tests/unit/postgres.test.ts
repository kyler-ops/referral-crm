// Runs the real import / edit / model code against Postgres (PGlite, in-process)
// to prove the SQL works on the hosted database, not just SQLite.
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { PG_SCHEMA, seedOrgs, toPg, type DB } from "../../src/lib/db";
import { decideMatch, editClient, editSourceAlias, createOrg, setSetting } from "../../src/lib/edits";
import { runImport } from "../../src/lib/import/commit";
import { buildModel } from "../../src/lib/model/build";
import { hashPassword, verifyPassword } from "../../src/lib/authCore";
import { metricsFile, metricsRow, shift, shiftsFile, trackerText } from "../fixtures";

type Q = Pick<PGlite, "query" | "exec">;

function adapter(pg: Q, root?: PGlite): DB {
  const db: DB = {
    dialect: "pg",
    async all<T>(sql: string, params?: unknown[]) {
      return (await pg.query<T>(toPg(sql), params ?? [])).rows;
    },
    async get<T>(sql: string, params?: unknown[]) {
      return (await pg.query<T>(toPg(sql), params ?? [])).rows[0];
    },
    async run(sql: string, params?: unknown[]) {
      return (await pg.query(toPg(sql), params ?? [])).affectedRows ?? 0;
    },
    async insertMany(table, cols, rows) {
      for (const r of rows) await pg.query(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`, r);
    },
    async tx(fn) {
      if (!root) return fn(db);
      return root.transaction((t) => fn(adapter(t)));
    },
    async close() {},
  };
  return db;
}

async function openPg(): Promise<DB> {
  const pg = new PGlite();
  await pg.exec(PG_SCHEMA);
  const db = adapter(pg, pg);
  await seedOrgs(db);
  return db;
}

describe("Postgres dialect", () => {
  it("imports, edits, re-imports and builds the model", async () => {
    const db = await openPg();
    await runImport(db, metricsFile([metricsRow(101, "Ann", "Able", 40, 36), metricsRow(102, "Bob", "Baker", 20, 35)]), "m.xlsx", { commit: true });
    await runImport(
      db,
      shiftsFile([shift("Completed", "Ann Able", "Cg One", 2026, 10, 5, 8, 4), shift("Scheduled", "Ann Able", "Cg One", 2026, 10, 20, 8, 4), shift("Completed", "Bob Baker", "Cg Two", 2026, 6, 1, 8, 4)]),
      "s.xlsx",
      { commit: true },
    );
    await runImport(
      db,
      trackerText([
        ["starting service 10/5", "Bright Path - Pat Rivera", "09/15/26", "Ann Able", "555-0100", "son"],
        ["5/20 - starting 6/1", "Mystery Source", "05/10/26", "Bob Baker", "555-0101", ""],
      ]),
      "attachment.txt",
      { commit: true },
    );
    let m = await buildModel(db);
    expect(m.clients).toHaveLength(2);
    expect(m.clients.find((c) => c.name === "Ann Able")!.attribution.orgName).toBe("Bright Path Placement");
    expect(m.contacts.some((c) => typeof c.orgId === "number")).toBe(true); // quoted alias survives Postgres lowercasing

    const bob = m.clients.find((c) => c.name === "Bob Baker")!;
    const orgId = await createOrg(db, "Mystery Partner", "Other");
    await editClient(db, bob.id, { statusOverride: "Churned", churnReason: "Cost" });
    await editSourceAlias(db, m.sourceAliases.find((s) => s.raw === "Mystery Source")!.id, { orgId, contactName: "Pat" });
    await decideMatch(db, m.referrals[0].key, m.clients[0].id, "accepted");
    await setSetting(db, "churn_days", 25);

    const preview = await runImport(db, metricsFile([metricsRow(101, "Ann", "Able", 52, 36)]), "m2.xlsx", { commit: false });
    expect(preview.diff.billingDeltas.length).toBeGreaterThan(0);
    expect(await db.get("SELECT CAST(count(*) AS INTEGER) AS n FROM imports")).toEqual({ n: 3 }); // preview rolled back

    await runImport(db, metricsFile([metricsRow(101, "Ann", "Able", 52, 36), metricsRow(102, "Bob", "Baker", 20, 35)]), "m2.xlsx", { commit: true });
    m = await buildModel(db);
    expect(m.settings.churn_days).toBe(25);
    const bob2 = m.clients.find((c) => c.id === bob.id)!;
    expect(bob2).toMatchObject({ statusOverride: "Churned", churnReason: "Cost" });
    expect(m.referrals.find((r) => r.name === "Bob Baker")!).toMatchObject({ orgName: "Mystery Partner", contactName: "Pat" });
    expect(m.clients.find((c) => c.name === "Ann Able")!.snapshot!.billedHours).toBe(52);
  });

  it("creates the auth tables and hashes passwords", async () => {
    const db = await openPg();
    const h = hashPassword("correct horse battery");
    await db.run("INSERT INTO app_users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)", ["a@b.co", "A", h, new Date().toISOString()]);
    const u = await db.get<{ password_hash: string }>("SELECT password_hash FROM app_users WHERE email = ?", ["a@b.co"]);
    expect(verifyPassword("correct horse battery", u!.password_hash)).toBe(true);
    expect(verifyPassword("wrong password!", u!.password_hash)).toBe(false);
  });
});
