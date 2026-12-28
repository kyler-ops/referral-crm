// Writes a single interactive HTML snapshot (contains client data; share privately).
//   npm run snapshot   ->  data/reports/CRM_Snapshot_<as-of>.html
import fs from "node:fs";
import path from "node:path";
import { dataDir, openDb } from "../src/lib/db";
import { buildModel } from "../src/lib/model/build";
import { snapshotFileName, snapshotHtml } from "../src/lib/snapshot";

async function main() {
  const db = await openDb();
  const m = await buildModel(db);
  const out = path.join(dataDir(), "reports", snapshotFileName(m));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, await snapshotHtml(db, m));
  console.log(`Wrote ${out} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
