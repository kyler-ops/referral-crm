import { getModel } from "@/lib/server";
import { Card, Note, PageTitle } from "@/components/ui";
import { ImportForm } from "./ImportForm";
import type { ImportSummary } from "@/lib/import/commit";

export default async function ImportPage() {
  const m = await getModel();
  return (
    <div className="space-y-4">
      <PageTitle
        title="Import"
        subtitle="Drop in any of the three exports. You'll see what changes before anything is saved. Manual edits (matches, sources, statuses, reasons, notes) are never overwritten."
      />
      <Card title="Upload">
        <ImportForm />
        <div className="mt-3">
          <Note>
            Accepted: OvertureXL <b>Client Metrics Table</b> (.xlsx), OvertureXL <b>Shift Details</b> (.xlsx), and the referral tracker (.txt / .tsv / .csv / .xlsx, no header row, same column
            order). The file type is detected from its columns. Billing imports are stored as dated snapshots; a client missing from a new file keeps their last numbers. A shift file updates only the dates it covers, so a one-month export keeps the rest of the year. Tracker rows
            are matched by name + referral date, and rows that disappear are kept and flagged, never deleted.
          </Note>
        </div>
      </Card>
      <Card title="Import history">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="border-b border-line text-ink-2">
              <th className="py-1 text-left font-medium">When</th>
              <th className="py-1 text-left font-medium">Type</th>
              <th className="py-1 text-left font-medium">File</th>
              <th className="py-1 text-right font-medium">Rows</th>
              <th className="py-1 text-right font-medium">Footer rows dropped</th>
              <th className="py-1 pl-4 text-left font-medium">Changes</th>
            </tr>
          </thead>
          <tbody>
            {m.imports.map((i) => {
              const s = i.summary as ImportSummary | null;
              const d = s?.diff;
              const bits = d
                ? [
                    d.newClients.length && `${d.newClients.length} new clients`,
                    d.newReferrals.length && `${d.newReferrals.length} new referrals`,
                    d.updatedReferralNotes && `${d.updatedReferralNotes} referral notes updated`,
                    d.missingReferrals.length && `${d.missingReferrals.length} referrals missing`,
                    d.statusChanges.length && `${d.statusChanges.length} client status changes`,
                    d.billingDeltas.length && i.kind === "metrics" && `${d.billingDeltas.length} billing changes`,
                    d.newSources.length && `${d.newSources.length} new source strings`,
                  ].filter(Boolean)
                : [];
              return (
                <tr key={i.id} className="border-b border-line last:border-0">
                  <td className="py-1 num">{new Date(i.importedAt).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td className="py-1">{i.kind}</td>
                  <td className="py-1">{i.fileName}</td>
                  <td className="py-1 text-right num">{i.rowCount}</td>
                  <td className="py-1 text-right num">{i.droppedCount}</td>
                  <td className="py-1 pl-4 text-ink-2">{bits.join(" · ") || "no changes"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
