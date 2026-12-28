// Bulk-load researched referral sources into the Prospecting backlog.
//   npm run prospects:import                 (reads <data dir>/config/prospects.json)
//   npm run prospects:import -- path\to.json
// Matches on name: new sources are added; existing ones only get blank research fields
// filled, so stages, weeks, notes and touches are never overwritten.
import fs from "node:fs";
import path from "node:path";
import { dataDir, openDb } from "../src/lib/db";
import { upsertProspects, type ProspectInput } from "../src/lib/prospects";

async function main() {
  const file = process.argv[2] ?? path.join(dataDir(), "config", "prospects.json");
  const items = JSON.parse(fs.readFileSync(file, "utf8")) as ProspectInput[];
  const db = await openDb();
  const r = await upsertProspects(db, items);
  console.log(`${file}: ${items.length} sources read, ${r.added} added, ${r.updated} filled in.`);
  await db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
