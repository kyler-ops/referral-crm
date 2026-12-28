// Match-review output (Phase 2 checkpoint): accepted pairs with confidence + evidence,
// review queue, unmatched referrals, unattributed billing clients, source mapping.
// Writes data/reports/match-review.md (gitignored: contains client names).
import fs from "node:fs";
import path from "node:path";
import { dataDir, openDb } from "../src/lib/db";
import { fmtDate } from "../src/lib/domain/dates";
import { buildModel } from "../src/lib/model/build";

async function main() {
  const db = await openDb();
  const m = await buildModel(db);
  const L: string[] = [];
  const money = (n: number | null | undefined) => (n == null ? "" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const cById = new Map(m.clients.map((c) => [c.id, c]));

  L.push(`# Match review (data as of ${m.asOf})`, "");
  const acc = m.referrals.flatMap((r) => r.accepted.map((a) => ({ r, a })));
  L.push(`## Accepted referral -> client links (${acc.length})`, "", "| Tracker name | Client | Source | Conf | Evidence |", "|---|---|---|---|---|");
  for (const { r, a } of acc.sort((x, y) => x.a.source.localeCompare(y.a.source) || x.r.name.localeCompare(y.r.name)))
    L.push(`| ${r.name} | ${a.clientName} | ${a.source} | ${(a.confidence * 100).toFixed(0)}% | ${a.evidence.replace(/\|/g, "/")} |`);

  const queue = m.referrals.filter((r) => r.suggestions.length && !r.noClient);
  L.push("", `## Review queue (${queue.length} referrals with suggestions)`, "", "| Tracker name | Source | Ref date | Status now | Suggested client | Conf | Kind | Evidence |", "|---|---|---|---|---|---|---|---|");
  for (const r of queue)
    for (const s of r.suggestions)
      L.push(`| ${r.name} | ${r.sourceRaw} | ${fmtDate(r.referralDate)} | ${r.status} | ${s.clientName} | ${(s.confidence * 100).toFixed(0)}% | ${s.source} | ${s.evidence.replace(/\|/g, "/")} |`);

  const unattributed = m.clients.filter((c) => c.attribution.via === "none" && c.snapshot);
  const total = m.clients.reduce((a, c) => a + (c.snapshot?.totalBilling ?? 0), 0);
  const uTotal = unattributed.reduce((a, c) => a + (c.snapshot?.totalBilling ?? 0), 0);
  L.push("", `## Billing clients with no accepted referral (${unattributed.length}; ${money(uTotal)} = ${((uTotal / total) * 100).toFixed(1)}% of YTD)`, "", "| Client | YTD billing | First shift | Pending suggestion from |", "|---|---|---|---|");
  for (const c of unattributed.sort((a, b) => (b.snapshot?.totalBilling ?? 0) - (a.snapshot?.totalBilling ?? 0)))
    L.push(`| ${c.name} | ${money(c.snapshot?.totalBilling)} | ${fmtDate(c.firstShift)} | ${c.pendingReferralIds.map((id) => m.referrals.find((r) => r.id === id)!.name).join(", ")} |`);

  const shiftOnly = m.clients.filter((c) => !c.snapshot);
  L.push("", `## Shift-file clients with no billing (${shiftOnly.length})`, "");
  for (const c of shiftOnly) L.push(`- ${c.name}: ${c.status} (${c.statusWhy}); referral: ${c.referralIds.map((id) => m.referrals.find((r) => r.id === id)!.name).join(", ") || "none"}`);

  L.push("", "## Client statuses", "");
  const byStatus = new Map<string, string[]>();
  m.clients.forEach((c) => byStatus.set(c.status, [...(byStatus.get(c.status) ?? []), `${c.name}${c.suggestedChurnReason ? ` [${c.suggestedChurnReason}: ${c.churnEvidence}]` : ""}`]));
  for (const [s, names] of byStatus) L.push(`- **${s}** (${names.length}): ${names.join("; ")}`);
  L.push("", "### At risk / lapsing detail", "");
  m.clients.filter((c) => c.status === "At risk" || c.status === "Lapsing").forEach((c) => L.push(`- ${c.name}: ${c.statusWhy}`));

  L.push("", "## Referral statuses", "");
  const rs = new Map<string, number>();
  m.referrals.forEach((r) => rs.set(r.status, (rs.get(r.status) ?? 0) + 1));
  L.push([...rs].map(([k, v]) => `${k}: ${v}`).join(" · "), "", "| # | Name | Source -> Org / Contact | Status | Lost reason | Evidence | Next f/u | F/u phrase | Stated start |", "|---|---|---|---|---|---|---|---|---|");
  for (const r of m.referrals)
    L.push(`| ${r.rowNum} | ${r.name} | ${r.sourceRaw} -> ${r.orgName}${r.contactName ? ` / ${r.contactName}` : ""}${r.subChannel ? ` (${r.subChannel})` : ""}${r.secondaryOrgName ? ` + ${r.secondaryOrgName}${r.secondaryContactName ? `/${r.secondaryContactName}` : ""}` : ""} | ${r.status} | ${r.lostReason ?? ""} | ${(r.lostEvidence ?? "").replace(/\|/g, "/")} | ${fmtDate(r.nextFollowUp)} | ${(r.followUpPhrase ?? "").replace(/\|/g, "/")} | ${fmtDate(r.statedStart)} ${r.statedStartPhrase ? `("${r.statedStartPhrase}")` : ""} |`);

  L.push("", "## Source mapping", "", "| Raw | Org | Contact | Sub-channel | Secondary | Review | Count |", "|---|---|---|---|---|---|---|");
  for (const s of m.sourceAliases) L.push(`| ${s.raw || "(blank)"} | ${s.orgName ?? "UNMAPPED"} | ${s.contactName ?? ""} | ${s.subChannel ?? ""} | ${s.secondaryOrgName ?? ""}${s.secondaryContactName ? `/${s.secondaryContactName}` : ""} | ${s.needsReview ? s.reviewReason : ""} | ${s.referralCount} |`);

  const dir = path.join(dataDir(), "reports");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "match-review.md"), L.join("\n"));
  console.log(L.join("\n"));
  void cById;

}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
