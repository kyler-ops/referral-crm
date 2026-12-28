// Try the app with made-up data. Nothing here touches your real data folder.
//   npm run demo                 build synthetic exports in .demo-data/, import them, start the app
//   npm run demo -- --data-only  build and import only
// Every person and organization is invented, and the numbers come from a seeded random generator.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";

const DIR = path.resolve(".demo-data");
process.env.CRM_DATA_DIR = DIR;
delete process.env.DATABASE_URL; // the demo never writes to a hosted database
process.env.NEXT_PUBLIC_AGENCY_NAME = "Demo Home Care";
process.env.NEXT_PUBLIC_AGENCY_TERRITORY = "Example County";
process.env.NEXT_PUBLIC_SENDER_NAME = "Alex";

let seed = 20260101;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
const weighted = (xs: [string, number][]) => {
  let r = rnd() * xs.reduce((a, x) => a + x[1], 0);
  for (const [v, w] of xs) if ((r -= w) <= 0) return v;
  return xs[0][0];
};

const FIRST = ["Ada", "Basil", "Clementine", "Desmond", "Effie", "Fitzgerald", "Greta", "Hollis", "Imogen", "Jasper", "Keziah", "Lionel", "Mabel", "Nigel", "Opal", "Percival", "Quentin", "Rosalind", "Silas", "Tabitha", "Ulysses", "Verity", "Winifred", "Xavier", "Yolanda", "Zelda"];
const LAST = ["Applethwaite", "Bramblewood", "Copperfield", "Dovetail", "Elderberry", "Foxglove", "Gooseberry", "Huckabee", "Inkwell", "Juniperson", "Kettleburn", "Larkspur", "Marigold", "Nettleship", "Oakenshaw", "Pumphrey", "Quillfeather", "Rosethorn", "Snapdragon", "Thistledown", "Umberfield", "Violetta", "Willowby", "Yarrow"];
const CAREGIVERS = ["Avery One", "Blake Two", "Casey Three", "Devon Four", "Emery Five", "Finley Six", "Harper Seven", "Jules Eight", "Kendall Nine", "Logan Ten", "Marlow Eleven", "Noel Twelve"];
const SOURCES: [string, number][] = [
  ["Bright Path - Pat Rivera", 18], ["Bright Path - Morgan Hale", 9], ["Harbor - Jamie Lee", 9], ["Lakeside Rehab - Dana Brooks", 10],
  ["General Hospital", 7], ["Maple Grove - Robin", 6], ["Riverbend Hospice", 4], ["Northside Family Medicine", 3], ["Elder Law Group", 3],
  ["Sam Ortiz/Jamie Lee", 2], ["website", 8], ["previous client", 4], ["Cedar Point Clinic", 2],
];
const LOST = ["went with another agency", "moving to assisted living", "insufficient funds", "all set, not needed", "family covering for now", "wrong number"];

const DAY = 86400000;
const now = new Date();
const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
// Calendar year to date, but always at least ~5 months of history so the charts have something to show.
const start = Math.min(Date.UTC(now.getFullYear(), 0, 5), today - 150 * DAY);
const span = Math.round((today - start) / DAY);
const serial = (ms: number, h: number) => ms / DAY + 25569 + h / 24;
const md = (ms: number) => `${new Date(ms).getUTCMonth() + 1}/${new Date(ms).getUTCDate()}`;
const mdy = (ms: number) => `${String(new Date(ms).getUTCMonth() + 1).padStart(2, "0")}/${String(new Date(ms).getUTCDate()).padStart(2, "0")}/${String(new Date(ms).getUTCFullYear()).slice(2)}`;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function book(rows: unknown[][]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Export");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

function build() {
  const used = new Set<string>();
  const person = () => {
    for (;;) {
      const f = pick(FIRST), l = pick(LAST);
      if (!used.has(f + l)) return used.add(f + l), { f, l };
    }
  };
  const metrics: unknown[][] = [["Id", "Franchisee", "Last Name", "First Name", "Billed Hours", "Billing/ Hr", "Total Billing", "Caregiver Fees", "OvertureXL Fees", "Client Gross Margin", "Client Gross Margin %", "Payer Type", "Inservice Days", "Registry Days"]];
  const shifts: unknown[][] = [["Franchisee", "Shift Status", "Scheduled Start", "Actual Start", "Checked In/Out", "Scheduled End", "Actual End", "Disposition Date", "Disposition", "Invoice Hold", "Caregiver Name", "Client Name"]];
  const tracker: string[][] = [];
  const phone = () => `555-555-01${String(int(0, 99)).padStart(2, "0")}`;
  let id = 1000;

  for (let i = 0; i < 46; i++) {
    const { f, l } = person();
    const name = `${f} ${l}`;
    const begin = start + int(0, Math.max(1, span - 10)) * DAY;
    const ongoing = rnd() < 0.5;
    const end = ongoing ? today + 21 * DAY : Math.min(today - 25 * DAY, begin + int(14, 170) * DAY);
    const perWeek = int(2, 6), hours = pick([3, 4, 4, 6, 8]), rate = int(32, 40), cg = pick(CAREGIVERS), hour = pick([8, 9, 13]);
    let billed = 0;
    for (let d = begin; d <= Math.max(end, begin); d += DAY) {
      if (rnd() > perWeek / 7) continue;
      const s = serial(d, hour), future = d >= today, canceled = !future && rnd() < 0.05;
      const worked = hours + (rnd() < 0.2 ? 0.25 : 0);
      shifts.push(["Demo", future ? "Scheduled" : canceled ? "Client Canceled" : "Completed", s, future || canceled ? null : s, future || canceled ? null : "Checked-in + Out", s + hours / 24, future || canceled ? null : s + worked / 24, null, "No", "No", cg, name]);
      if (!future && !canceled) billed += worked;
    }
    if (billed) {
      const total = +(billed * rate).toFixed(2), fees = +(total * 0.62).toFixed(2), plat = +(total * 0.03).toFixed(2), gm = +(total - fees - plat).toFixed(2);
      metrics.push([++id, "Demo", l, f, billed, rate, total, fees, plat, gm, gm / total, pick(["Private Pay", "Private Pay", "LTC Insurance"]), 100, 100]);
    }
    const referred = begin - int(3, 14) * DAY;
    tracker.push([`starting service ${md(begin)}`, weighted(SOURCES), mdy(referred), name, phone(), pick(["daughter", "son", "self"]), "", pick(["Northtown", "Easton", "Southport"]), "", ""]);
  }
  for (let i = 0; i < 58; i++) {
    const { f, l } = person();
    const referred = start + int(0, span) * DAY;
    const recent = today - referred < 35 * DAY;
    const note = recent
      ? `${md(referred + DAY)} - talked with family, reach out ${md(today + int(1, 12) * DAY)}`
      : `${md(referred + int(2, 9) * DAY)} - ${pick(LOST)}`;
    tracker.push([note, weighted(SOURCES), mdy(referred), `${f} ${l}`, phone(), pick(["daughter", "son", "self"]), "", pick(["Northtown", "Easton", "Southport"]), "", ""]);
  }
  return { metrics: book(metrics), shifts: book(shifts), tracker: Buffer.from(tracker.map((r) => r.join("\t")).join("\n"), "utf8") };
}

const PROSPECTS = [
  ["Juniper Home Health", "Home health", "North zone", "Contacted"], ["Stonebridge Rehab", "Rehab / SNF", "Home county", "Met"],
  ["Fern & Fable Law", "Elder law / estate attorney", "Home county", "Relationship"], ["Windmill Senior Center", "Senior center / adult day", "East zone", "Not contacted"],
  ["Clearwater Hearing", "Hearing / vision care", "South zone", "Not contacted"], ["Lantern Hospice", "Hospice", "West zone", "Contacted"],
  ["Orchard Trust Company", "Fiduciary / guardian / trust", "North zone", "Not contacted"], ["Tall Pines Living", "Senior living", "South zone", "Met"],
] as const;

// name, kind, zone, partner in the tracker, visits so far, days since the last one, lat, lon (an arbitrary grid, not real places)
const STOPS: [string, string, string, string | null, number, number, number, number][] = [
  ["Bright Path Placement", "Office", "Northtown", "Bright Path Placement", 9, 16, 40.09, -89.02], ["Lakeside Rehab", "Health facility", "Northtown", "Lakeside Rehab", 7, 15, 40.11, -89.05],
  ["Maple Grove Senior Living", "Health facility", "Easton", "Maple Grove Senior Living", 6, 9, 40.03, -88.9], ["General Hospital", "Health facility", "Easton", "General Hospital", 8, 20, 40.05, -88.88],
  ["Fern & Fable Law", "Office", "Northtown", null, 2, 18, 40.1, -89.0], ["Stonebridge Rehab", "Health facility", "Northtown", null, 1, 21, 40.13, -89.03],
  ["Tall Pines Living", "Health facility", "Southport", null, 5, 33, 39.93, -89.0], ["Old Mill Care Center", "Health facility", "Southport", null, 11, 25, 39.91, -88.97],
  ["Windmill Senior Center", "Other", "Easton", null, 0, 0, 40.02, -88.93], ["Orchard Trust Company", "Office", "Northtown", null, 0, 0, 40.08, -89.04],
];

async function main() {
  // Only the generated folder is ever cleared.
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIR, "raw"), { recursive: true });
  const { openDb } = await import("../src/lib/db");
  const { runImport } = await import("../src/lib/import/commit");
  const { createProspect, logTouch } = await import("../src/lib/prospects");
  const { planningWeek } = await import("../src/lib/domain/prospects");

  const f = build();
  const db = await openDb();
  for (const [name, buf, kind] of [["client_metrics_demo.xlsx", f.metrics, "metrics"], ["shift_details_demo.xlsx", f.shifts, "shifts"], ["referral_tracker_demo.tsv", f.tracker, "referrals"]] as const) {
    fs.writeFileSync(path.join(DIR, "raw", name), buf);
    const s = await runImport(db, buf, name, { commit: true, kind });
    console.log(`${name}: ${s.rowCount} rows`);
  }
  for (const [i, [name, type, area, stage]] of PROSPECTS.entries()) {
    const pid = await createProspect(db, { name, type, area, stage, priority: (i % 3) + 1, weekOf: i < 5 ? planningWeek(iso(today)) : null, why: "Example: serves the same families you do.", approach: "Example: ask what a good referral looks like from their side." });
    if (stage !== "Not contacted") await logTouch(db, pid, iso(today - int(2, 20) * DAY), pick(["Visit", "Call", "Email"]), "Example touch");
  }
  const routes = await import("../src/lib/routes");
  await routes.setStart(db, "40.0, -89.0");
  for (const [name, kind, zone, partner, visits, last, lat, lon] of STOPS) {
    const org = partner ? await db.get<{ id: number }>("SELECT id FROM referral_orgs WHERE name = ?", [partner]) : undefined;
    const sid = await routes.saveStop(db, null, { name, kind, zone, orgId: org?.id ?? null, minutes: 15, location: `${lat}, ${lon}`, strategic: name === "General Hospital" });
    for (let v = 0; v < visits; v++) await routes.logVisit(db, sid, { day: iso(today - (last + v * 15) * DAY), outcome: pick(["Met the contact", "Left materials", "Nobody available"]), minutes: int(8, 30) });
  }
  await db.close();
  console.log(`\nDemo data ready in ${DIR}`);
  if (process.argv.includes("--data-only")) return;
  const port = process.env.PORT ?? "3000";
  console.log(`Starting http://localhost:${port} (Ctrl+C to stop)\n`);
  spawn(process.execPath, [path.resolve("node_modules/next/dist/bin/next"), "dev", "-p", port, "-H", "127.0.0.1"], { stdio: "inherit", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } }).on("exit", (c) => process.exit(c ?? 0));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
