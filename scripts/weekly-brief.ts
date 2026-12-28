// Data for the Monday brief.
//   npm run brief                 prints de-identified JSON (safe for Notion: no client names)
//   npm run brief -- --pull 8     also pulls the planning week's prospect batch if it's empty
// Writes the named version (follow-ups due, families to ask for reviews) to
// <data dir>/reports/briefs/brief-<week>.md, which stays on this PC.
import fs from "node:fs";
import path from "node:path";
import { dataDir, openDb } from "../src/lib/db";
import { addDays, planningWeek, todayIso } from "../src/lib/domain/prospects";
import { reviewTiming } from "../src/lib/domain/reviews";
import { buildModel } from "../src/lib/model/build";
import { effectiveChurnReason, fullWeeks, rankings, weeklyScorecard } from "../src/lib/model/stats";
import { assignBatch, listProspects } from "../src/lib/prospects";
import { listReviewAsks } from "../src/lib/reviews";

async function main() {
  const db = await openDb();
  const today = todayIso();
  const week = planningWeek(today);
  const weekEnd = addDays(week, 6);
  const pullIdx = process.argv.indexOf("--pull");
  let pulled: number[] = [];
  if (pullIdx > -1 && !(await listProspects(db)).some((p) => p.weekOf === week)) pulled = await assignBatch(db, week, Number(process.argv[pullIdx + 1] ?? 8));

  const m = await buildModel(db);
  const prospects = await listProspects(db);
  const lastWeek = addDays(week, -7);
  const batch = prospects.filter((p) => p.weekOf === week);
  const prevBatch = prospects.filter((p) => p.weekOf === lastWeek);
  const touchesLastWeek = prospects.flatMap((p) => p.touches.filter((t) => t.day >= lastWeek && t.day < week).map((t) => ({ source: p.name, ...t })));
  const sc = weeklyScorecard(m, fullWeeks(m, 1)[0]);
  const rk = rankings(m);

  // named items: local file only
  const due = m.referrals
    .filter((r) => !r.missingFromLatest && (r.status === "Open" || r.status === "Scheduled") && r.nextFollowUp && r.nextFollowUp <= weekEnd)
    .sort((a, b) => a.nextFollowUp!.localeCompare(b.nextFollowUp!));
  const asks = await listReviewAsks(db);
  const refById = new Map(m.referrals.map((r) => [r.id, r]));
  const reviewRows = m.clients
    .filter((c) => c.completedCount > 0)
    .map((c) => {
      const ref = c.referralIds.map((id) => refById.get(id)).find((r) => r && (r.contact || r.phone));
      const t = reviewTiming({ status: c.status, firstShift: c.firstShift, lastShift: c.lastShift, tenureDays: c.tenureDays, churnReason: c.status === "Churned" ? effectiveChurnReason(c) : null, hasContact: !!(ref?.phone || ref?.contact) }, today);
      return { c, ref, t, ask: asks.get(c.id) };
    });
  const toAsk = reviewRows
    .filter((x) => (x.ask?.stage ?? "Not asked") === "Not asked" && (x.t.timing === "Ask now" || x.t.timing === "Ask with care"))
    .sort((a, b) => (b.c.tenureDays ?? 0) - (a.c.tenureDays ?? 0))
    .slice(0, 10);
  const reminders = reviewRows.filter((x) => x.ask?.stage === "Asked" && x.ask.askedOn && x.ask.askedOn <= addDays(today, -7));

  const dir = path.join(dataDir(), "reports", "briefs");
  fs.mkdirSync(dir, { recursive: true });
  const local = [
    `# Weekly brief: week of ${week} (local, contains client names)`,
    "",
    `Data through ${m.asOf}.`,
    "",
    `## Referral follow-ups due by ${weekEnd} (${due.length})`,
    ...due.map((r) => `- ${r.nextFollowUp}${r.nextFollowUp! < today ? " (OVERDUE)" : ""}: ${r.name || "(no name)"} · ${r.orgName} · ${r.phone} · "${r.followUpPhrase ?? "set manually"}"`),
    "",
    `## Families to ask for a Google review this week (${toAsk.length})`,
    ...toAsk.map((x) => `- ${x.c.name} (${x.c.status}, ${x.c.tenureDays ?? "?"} days)${x.t.timing === "Ask with care" ? " — personal note first" : ""}: ${x.ref?.contact ?? ""} ${x.ref?.phone ?? ""}`.trim()),
    "",
    `## Review reminders due (${reminders.length})`,
    ...reminders.map((x) => `- ${x.c.name}: asked ${x.ask!.askedOn} by ${x.ask!.channel ?? "?"}`),
    "",
    "## Clients at risk",
    ...m.clients.filter((c) => c.status === "At risk").map((c) => `- ${c.name}: ${c.statusWhy}`),
  ].join("\n");
  const localPath = path.join(dir, `brief-${week}.md`);
  fs.writeFileSync(localPath, local);

  const out = {
    today,
    planningWeek: week,
    dataAsOf: m.asOf,
    dataAgeDays: Math.round((Date.parse(today) - Date.parse(m.asOf)) / 86400000),
    scorecard: sc,
    newSources: {
      pulledNow: pulled.length,
      thisWeek: batch.map((p) => ({ name: p.name, type: p.type, area: p.area, contact: p.contact, phone: p.phone, address: p.address, why: p.why, opener: p.approach, stage: p.stage, priority: p.priority })),
      lastWeek: { total: prevBatch.length, contacted: prevBatch.filter((p) => p.stage !== "Not contacted").length, met: prevBatch.filter((p) => ["Met", "Relationship", "Referring"].includes(p.stage)).length },
      touchesLastWeek,
      nextStepsDue: prospects.filter((p) => p.nextDate && p.nextDate <= weekEnd && p.stage !== "Not a fit").map((p) => ({ name: p.name, nextStep: p.nextStep, nextDate: p.nextDate })),
      backlogLeft: prospects.filter((p) => !p.weekOf && p.stage === "Not contacted").length,
    },
    followUps: { dueThisWeek: due.length, overdue: due.filter((r) => r.nextFollowUp! < today).length },
    reviews: {
      askThisWeek: toAsk.length,
      remindersDue: reminders.length,
      readyTotal: reviewRows.filter((x) => (x.ask?.stage ?? "Not asked") === "Not asked" && x.t.timing !== "Wait" && x.t.timing !== "Find contact").length,
      postedTotal: reviewRows.filter((x) => x.ask?.stage === "Reviewed").length,
      needContact: reviewRows.filter((x) => x.t.timing === "Find contact" && (x.ask?.stage ?? "Not asked") === "Not asked").length,
    },
    atRiskClients: m.clients.filter((c) => c.status === "At risk").length,
    hottestReferrers: rk.people.filter((p) => p.last90 > 0).sort((a, b) => b.last90 - a.last90).slice(0, 5).map((p) => ({ name: p.name, org: p.org, last90: p.last90, prior90: p.prior90 })),
    coolingOrgs: rk.orgs.filter((o) => o.prior90 >= 2 && o.last90 < o.prior90 / 2).map((o) => ({ name: o.name, last90: o.last90, prior90: o.prior90 })),
    localBriefWithNames: localPath,
  };
  console.log(JSON.stringify(out, null, 2));
  await db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
