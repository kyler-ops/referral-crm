// Scans the project folder for client names, phone numbers and
// emails taken from the local database, so client data doesn't creep into code or docs.
//   npm run pii-scan
import fs from "node:fs";
import path from "node:path";
import { dataDir, openDb } from "../src/lib/db";

// Very common surnames and placeholder words that would flag ordinary code and docs.
// Don't add real clients' names here. Put your own exceptions in <data dir>/config/pii-ignore.json (a JSON array).
const COMMON = new Set(["smith", "johnson", "williams", "brown", "jones", "miller", "davis", "wilson", "anderson", "taylor", "thomas", "moore", "unknown", "husband", "wife", "mother", "father"]);
try {
  for (const w of JSON.parse(fs.readFileSync(path.join(dataDir(), "config", "pii-ignore.json"), "utf8")) as string[]) COMMON.add(w.toLowerCase());
} catch {
  /* no ignore file: fine */
}
const SKIP = /node_modules|[\\/]\.demo-data|[\\/]\.next|[\\/]\.git[\\/]|package-lock\.json|pii-scan\.ts$/;
const EXT = /\.(ts|tsx|js|mjs|md|json|sql|css|toml|txt|html)$/;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function main() {
  const db = await openDb();
  const terms = new Set<string>();
  for (const r of await db.all<{ canonical_name: string; last_name: string | null }>("SELECT canonical_name, last_name FROM clients")) {
    terms.add(r.canonical_name);
    if (r.last_name && r.last_name.length > 4 && !COMMON.has(r.last_name.toLowerCase())) terms.add(r.last_name);
  }
  const phones = new Set<string>();
  for (const r of await db.all<{ name: string | null; phone: string | null; contact: string | null }>("SELECT name, phone, contact FROM referrals")) {
    const n = (r.name ?? "").replace(/\([^)]*\)/g, "").trim();
    if (n.length > 5 && n.includes(" ") && !COMMON.has(n.toLowerCase())) terms.add(n);
    const digits = (r.phone ?? "").replace(/\D/g, "");
    if (digits.length >= 10) phones.add(digits.slice(-7));
  }
  const res = [...terms].map((t) => ({ t, re: new RegExp(`\\b${esc(t)}\\b`, "i") }));
  const hits: Record<string, string[]> = {};
  const walk = (dir: string) => {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (SKIP.test(p)) continue;
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else if (EXT.test(p)) {
        const text = fs.readFileSync(p, "utf8");
        const digits = text.replace(/\D/g, "");
        const found = res.filter((x) => x.re.test(text)).map((x) => x.t);
        for (const ph of phones) if (digits.includes(ph)) found.push(`phone …${ph.slice(-4)}`);
        const emails = (text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g) ?? []).filter((e) => !/example\.|^a@b\.co$|anthropic|noreply|sheetjs|@types|@netlify|@tailwindcss|@electric/.test(e));
        found.push(...emails.map((e) => `email ${e}`));
        if (found.length) hits[path.relative(process.cwd(), p)] = found;
      }
    }
  };
  walk(process.cwd());
  const files = Object.keys(hits);
  if (!files.length) console.log("Clean: no client names, phones or emails found in the project folder.");
  for (const f of files) console.log(`${f}: ${hits[f].slice(0, 12).join(", ")}${hits[f].length > 12 ? ` …+${hits[f].length - 12}` : ""}`);
  await db.close();
  process.exitCode = files.length ? 1 : 0;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
