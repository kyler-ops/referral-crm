import { getModel } from "@/lib/server";
import { lostByOrg } from "@/lib/model/stats";
import { Card, PageTitle } from "@/components/ui";
import { PipelineTable, type PipeRow } from "./PipelineTable";
import { isoToDay } from "@/lib/domain/dates";

export default async function PipelinePage() {
  const m = await getModel();
  const toRow = (r: (typeof m.referrals)[number]): PipeRow => ({
    id: r.id,
    key: r.key,
    name: r.name || "(no name)",
    org: r.orgName,
    contactName: r.contactName,
    sourceRaw: r.sourceRaw,
    phone: r.phone,
    family: r.contact,
    referralDate: r.referralDate,
    lastActivity: r.lastActivity,
    nextFollowUp: r.nextFollowUp,
    followUpPhrase: r.followUpPhrase,
    overdue: r.overdue,
    lastNote: r.lastNote,
    notes: r.notes,
    status: r.status,
    statusOverride: r.statusOverride,
    lostReason: r.lostReason,
    lostReasonOverride: r.lostReasonOverride,
    lostEvidence: r.lostEvidence,
    followUpOverride: r.followUpOverride,
    userNotes: r.userNotes,
    pendingMatch: r.suggestions.length > 0 && !r.accepted.length,
    clients: r.accepted.map((a) => a.clientName).join(", "),
    daysOpen: r.referralDate ? m.asOfDay - isoToDay(r.referralDate) : null,
  });
  const open = m.referrals.filter((r) => (r.status === "Open" || r.status === "Scheduled") && !r.missingFromLatest).map(toRow);
  const lost = m.referrals.filter((r) => r.status === "Lost" && !r.missingFromLatest).map(toRow);
  const lb = lostByOrg(m);
  return (
    <div className="space-y-4">
      <PageTitle
        title="Pipeline"
        subtitle={`${open.filter((r) => r.status === "Open").length} open referrals, ${open.filter((r) => r.overdue).length} overdue for follow-up, ${open.filter((r) => r.status === "Scheduled").length} scheduled to start. Follow-up dates are read from the notes; the phrase is shown so you can check it.`}
      />
      <PipelineTable open={open} lost={lost} asOf={m.asOf} />
      <Card title="Why referrals were lost, by organization" subtitle="Lost reasons are read from note keywords (overridable per referral). 'Unreachable' includes leads with no activity for 60+ days.">
        <div className="overflow-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b border-line text-ink-2">
                <th className="py-1 text-left font-medium">Organization</th>
                {lb.reasons.map((r) => (
                  <th key={r} className="px-2 py-1 text-right font-medium" style={{ minWidth: 70 }}>
                    {r}
                  </th>
                ))}
                <th className="px-2 py-1 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {lb.rows.map((r) => (
                <tr key={r.org} className="border-b border-line">
                  <td className="py-1">{r.org}</td>
                  {lb.reasons.map((k) => (
                    <td key={k} className="px-2 py-1 text-right num">
                      {r.counts[k] ?? ""}
                    </td>
                  ))}
                  <td className="px-2 py-1 text-right num font-medium">{r.total}</td>
                </tr>
              ))}
              <tr className="font-medium">
                <td className="py-1">All</td>
                {lb.reasons.map((k) => (
                  <td key={k} className="px-2 py-1 text-right num">
                    {lb.totals[k]}
                  </td>
                ))}
                <td className="px-2 py-1 text-right num">{Object.values(lb.totals).reduce((a, b) => a + b, 0)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
