// Import the newest export of each kind in <data dir>/raw (metrics, then shifts, then referrals) and commit.
// Usage: npm run import:raw                     (add --preview to roll back instead)
//        npm run import:raw -- --from-downloads  first move OvertureXL exports / tracker files
//                                                found in ~/Downloads into the protected raw folder
// Older files of the same kind are moved to raw/archive so a re-run never imports stale data.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dataDir, openDb } from "../src/lib/db";
import { runImport } from "../src/lib/import/commit";
import { detectKind } from "../src/lib/import/parse";

const EXPORT_NAME = /^(client[ _]metrics[ _]table|shift[ _]details|attachment|referral|tracker).*\.(xlsx|xls|txt|tsv|csv)$/i;

/** Move recognised export files out of Downloads (which OneDrive and other apps can reach) into raw/. */
function pullFromDownloads(raw: string): string[] {
  const dl = path.join(os.homedir(), "Downloads");
  if (!fs.existsSync(dl)) return [];
  const moved: string[] = [];
  for (const f of fs.readdirSync(dl).filter((x) => EXPORT_NAME.test(x))) {
    const src = path.join(dl, f);
    let kind: string;
    try {
      kind = detectKind(fs.readFileSync(src), f);
    } catch {
      continue; // not an export we understand: leave it alone
    }
    const stamp = fs.statSync(src).mtime.toISOString().slice(0, 10);
    const dest = path.join(raw, `${stamp}_${f.replace(/[()]/g, "").replace(/\s+/g, "_")}`);
    fs.renameSync(src, fs.existsSync(dest) ? `${dest}.${Date.now()}` : dest);
    moved.push(`${f} (${kind})`);
  }
  return moved;
}

async function main() {
  const raw = path.join(dataDir(), "raw");
  const commit = !process.argv.includes("--preview");
  fs.mkdirSync(raw, { recursive: true });
  if (process.argv.includes("--from-downloads")) {
    const moved = pullFromDownloads(raw);
    console.log(moved.length ? `Moved from Downloads into the data folder: ${moved.join(", ")}` : "No new exports in Downloads.");
  }
  const files = fs.readdirSync(raw).filter((f) => /\.(xlsx|xls|txt|tsv|csv)$/i.test(f) && fs.statSync(path.join(raw, f)).isFile());
  if (!files.length) {
    console.log(`No files in ${raw}`);
    return;
  }
  const order = { metrics: 0, shifts: 1, referrals: 2 } as const;
  const typed = files
    .map((f) => ({ f, buf: fs.readFileSync(path.join(raw, f)), mtime: fs.statSync(path.join(raw, f)).mtimeMs }))
    .map((x) => ({ ...x, kind: detectKind(x.buf, x.f) }));
  // newest file per kind; archive the rest
  const newest = new Map<string, (typeof typed)[number]>();
  for (const t of typed) if (!newest.has(t.kind) || t.mtime > newest.get(t.kind)!.mtime) newest.set(t.kind, t);
  const archive = path.join(raw, "archive");
  for (const t of typed.filter((x) => newest.get(x.kind) !== x)) {
    fs.mkdirSync(archive, { recursive: true });
    fs.renameSync(path.join(raw, t.f), path.join(archive, t.f));
    console.log(`Archived older ${t.kind} file: ${t.f}`);
  }
  const db = await openDb();
  for (const { f, buf, kind } of [...newest.values()].sort((a, b) => order[a.kind] - order[b.kind])) {
    const s = await runImport(db, buf, f, { commit, kind });
    console.log(`\n[${kind}] ${f}: ${s.rowCount} rows, dropped ${s.dropped.length} (${s.dropped.map((d) => `row ${d.row}: ${d.reason}`).join("; ")})`);
    if (s.asOf) console.log(`  as-of: ${s.asOf}`);
    s.warnings.forEach((w) => console.log(`  warning: ${w}`));
    const d = s.diff;
    if (d.newClients.length) console.log(`  new clients: ${d.newClients.length}`);
    if (d.newReferrals.length) console.log(`  new referrals: ${d.newReferrals.length}`);
    if (d.updatedReferralNotes) console.log(`  referral notes updated: ${d.updatedReferralNotes}`);
    if (d.missingReferrals.length) console.log(`  referrals missing from file: ${d.missingReferrals.length}`);
    if (d.statusChanges.length) console.log(`  client status changes: ${d.statusChanges.length}`);
    if (d.totals.billing !== null) console.log(`  billing total: ${d.totals.billing.toFixed(2)} (prev ${d.totals.prevBilling?.toFixed(2) ?? "none"})`);
  }
  console.log(commit ? "\nCommitted." : "\nPreview only (rolled back).");
  await db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
