// Apply a batch of updates (e.g. relayed from chat) to the local CRM in one transaction-safe pass.
//   npm run crm:update -- path\to\updates.json
// The file is an array of operations:
//   { "op": "touch", "prospect": "General Hospital", "day": "2026-10-20", "kind": "Visit", "note": "...",
//     "stage": "Met", "nextStep": "...", "nextDate": "2026-10-27" }        stage/next* optional
//   { "op": "prospect", "name": "...", "type": "Home health", ... }        add or update a source
//   { "op": "review", "client": "Full Name", "stage": "Asked", "askedOn": "2026-10-20", "channel": "Text", "note": "..." }
//   { "op": "batch", "weekOf": "2026-10-19", "n": 8 }                      pull the next n backlog sources into that week
// Names match case-insensitively; an unknown name stops the run before anything is written.
import fs from "node:fs";
import { openDb } from "../src/lib/db";
import { assignBatch, createProspect, listProspects, logTouch, updateProspect, type ProspectInput } from "../src/lib/prospects";
import { setReviewAsk } from "../src/lib/reviews";

type Op =
  | ({ op: "touch"; prospect: string; day: string; kind: string; note?: string } & Pick<ProspectInput, "stage" | "nextStep" | "nextDate">)
  | ({ op: "prospect"; name: string } & ProspectInput)
  | { op: "review"; client: string; stage: string; askedOn?: string; channel?: string; note?: string }
  | { op: "batch"; weekOf: string; n: number };

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("Usage: npm run crm:update -- updates.json");
  const ops = JSON.parse(fs.readFileSync(file, "utf8")) as Op[];
  const db = await openDb();
  const prospects = await listProspects(db);
  const pid = (name: string) => prospects.find((p) => p.name.toLowerCase() === name.toLowerCase())?.id;
  const clients = await db.all<{ id: number; canonical_name: string }>("SELECT id, canonical_name FROM clients");
  const cid = (name: string) => clients.find((c) => c.canonical_name.toLowerCase() === name.toLowerCase())?.id;

  // validate every reference first
  const adding = new Set(ops.flatMap((o) => (o.op === "prospect" ? [o.name.toLowerCase()] : [])));
  const missing = ops.flatMap((o) => (o.op === "touch" && !pid(o.prospect) && !adding.has(o.prospect.toLowerCase()) ? [`prospect "${o.prospect}"`] : o.op === "review" && !cid(o.client) ? [`client "${o.client}"`] : []));
  if (missing.length) throw new Error(`Not found, nothing written: ${missing.join(", ")}`);

  const log: string[] = [];
  await db.tx(async (t) => {
    for (const o of ops) {
      if (o.op === "touch") {
        const id = pid(o.prospect) ?? (await t.get<{ id: number }>("SELECT id FROM prospects WHERE lower(name) = lower(?)", [o.prospect]))!.id;
        await logTouch(t, id, o.day, o.kind, o.note ?? null);
        const rest: ProspectInput = { stage: o.stage, nextStep: o.nextStep, nextDate: o.nextDate };
        if (Object.values(rest).some((v) => v !== undefined)) await updateProspect(t, id, rest);
        log.push(`touch: ${o.prospect} (${o.kind} ${o.day})`);
      } else if (o.op === "prospect") {
        const { op: _op, ...fields } = o;
        const id = pid(o.name);
        if (id) await updateProspect(t, id, fields);
        else await createProspect(t, fields);
        log.push(`${id ? "updated" : "added"}: ${o.name}`);
      } else if (o.op === "review") {
        await setReviewAsk(t, cid(o.client)!, o);
        log.push(`review ask: client #${cid(o.client)} -> ${o.stage}`);
      } else if (o.op === "batch") {
        const ids = await assignBatch(t, o.weekOf, o.n);
        const names = (await listProspects(t)).filter((p) => ids.includes(p.id)).map((p) => p.name);
        log.push(`batch for week of ${o.weekOf}: ${names.length} sources`, ...names.map((n) => `  - ${n}`));
      }
    }
  });
  console.log(log.join("\n"));
  await db.close();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
