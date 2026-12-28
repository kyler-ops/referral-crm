import { getModel } from "@/lib/server";
import { churnByOrg, cohorts, heatmap, tenure } from "@/lib/model/stats";
import { Card, Note, PageTitle } from "@/components/ui";
import { Heatmap } from "./Heatmap";
import { TenureChart } from "./TenureChart";
import { money, monthLabel, pct } from "@/lib/format";

export default async function RetentionPage() {
  const m = await getModel();
  const h = heatmap(m);
  const co = cohorts(m);
  const ch = churnByOrg(m);
  const te = tenure(m);
  const shade = (r: number | null) => (r === null ? "transparent" : `color-mix(in oklab, var(--s1) ${Math.round(r * 70) + 8}%, var(--surface))`);
  return (
    <div className="space-y-4">
      <PageTitle title="Retention" subtitle="Who kept going and who dropped off. Rows are clients sorted by first shift; columns are weeks of the year." />
      <Card title="Weekly completed hours by client" subtitle="Darker = more hours. Dashed cells right of the data date are scheduled (projection). Hover a cell for details; click a name to open the client.">
        <Heatmap data={h} />
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Start-month cohorts" subtitle="Share of clients still being served N days after their first shift (counted only once that many days have passed).">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b border-line text-ink-2">
                <th className="py-1 text-left font-medium">Started</th>
                <th className="py-1 text-right font-medium">Clients</th>
                <th className="py-1 text-right font-medium">Active now</th>
                {co.checkpoints.map((k) => (
                  <th key={k} className="py-1 text-right font-medium">
                    {k} d
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {co.rows.map((r) => (
                <tr key={r.month} className="border-b border-line last:border-0">
                  <td className="py-1">{monthLabel(r.month)}</td>
                  <td className="py-1 text-right num">{r.size}</td>
                  <td className="py-1 text-right num">{r.stillActive}</td>
                  {r.points.map((p) => (
                    <td key={p.k} className="py-0.5 text-right num">
                      {p.rate === null ? (
                        <span className="text-muted">–</span>
                      ) : (
                        <span className="inline-block min-w-[52px] rounded px-1.5 py-0.5" style={{ background: shade(p.rate) }} title={`${p.retained} of ${p.eligible}`}>
                          {pct(p.rate)}
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2">
            <Note>Hover a cell for counts. Small cohorts swing a lot: one client is 20–50% of a month.</Note>
          </div>
        </Card>

        <Card title="Tenure distribution" subtitle="Clients by length of service. Ended = churned; ongoing = active, at risk or lapsing.">
          <TenureChart rows={te} />
          <table className="mt-2 w-full text-[12px]">
            <thead>
              <tr className="border-b border-line text-ink-2">
                <th className="py-1 text-left font-medium">Tenure</th>
                <th className="py-1 text-right font-medium">Ongoing</th>
                <th className="py-1 text-right font-medium">Ended</th>
                <th className="py-1 text-right font-medium">YTD billing</th>
              </tr>
            </thead>
            <tbody>
              {te.map((t) => (
                <tr key={t.bucket} className="border-b border-line last:border-0">
                  <td className="py-1">{t.bucket}</td>
                  <td className="py-1 text-right num">{t.ongoing}</td>
                  <td className="py-1 text-right num">{t.ended}</td>
                  <td className="py-1 text-right num">{money(t.billing)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <Card title="Churn reasons by referral org" subtitle="Churned clients only. Uses the reason you set, else one suggested from referral notes (confirm in each client's drawer). Unknown until set.">
        <div className="overflow-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b border-line text-ink-2">
                <th className="py-1 text-left font-medium">Referral org</th>
                {ch.reasons.map((r) => (
                  <th key={r} className="px-2 py-1 text-right font-medium">
                    {r}
                  </th>
                ))}
                <th className="px-2 py-1 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {ch.rows.map((r) => (
                <tr key={r.org} className="border-b border-line last:border-0">
                  <td className="py-1">{r.org}</td>
                  {ch.reasons.map((k) => (
                    <td key={k} className="px-2 py-1 text-right num">
                      {r.counts[k] ?? ""}
                    </td>
                  ))}
                  <td className="px-2 py-1 text-right num font-medium">{r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
