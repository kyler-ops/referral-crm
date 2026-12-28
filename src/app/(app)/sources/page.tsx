import { getModel } from "@/lib/server";
import { sourceStats } from "@/lib/model/stats";
import { PageTitle, Note } from "@/components/ui";
import { SourcesTable, type OrgRow } from "./SourcesTable";

export default async function SourcesPage() {
  const m = await getModel();
  const { orgs, categories } = sourceStats(m);
  const clientById = new Map(m.clients.map((c) => [c.id, c]));
  const refById = new Map(m.referrals.map((r) => [r.id, r]));
  const clientsOf = (ids: number[]) =>
    ids
      .map((id) => clientById.get(id)!)
      .map((c) => ({ id: c.id, name: c.name, status: c.status, billing: c.snapshot?.totalBilling ?? null, firstShift: c.firstShift, lastShift: c.lastShift, contact: c.attribution.contactName }))
      .sort((a, b) => (b.billing ?? -1) - (a.billing ?? -1));
  const refsOf = (ids: number[]) =>
    ids
      .map((id) => refById.get(id)!)
      .map((r) => ({ id: r.id, name: r.name || "(no name)", date: r.referralDate, status: r.status, lostReason: r.lostReason, contact: r.contactName, clients: r.accepted.map((a) => a.clientName).join(", "), pending: r.suggestions.length > 0 && !r.accepted.length }))
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  const strip = <T extends { clientIds: number[]; referralIds: number[] }>(s: T) => ({ ...s, clients: clientsOf(s.clientIds), refs: refsOf(s.referralIds) });
  const orgRows: OrgRow[] = orgs.map((o) => ({ ...strip(o), contacts: o.contacts.map(strip) }));
  const catRows: OrgRow[] = categories.map((c) => ({ ...strip(c), contacts: [] }));

  return (
    <div className="space-y-4">
      <PageTitle
        title="Referral Sources"
        subtitle="Where clients and revenue come from. Click a row to see its contacts, clients and referrals. YTD billing follows each client's attributed source; referral counts follow the tracker."
      />
      <SourcesTable orgs={orgRows} categories={catRows} />
      <Note>
        Conversion % = converted ÷ referrals sent. &quot;Active now&quot; = active or at-risk clients. Median days = referral date to first completed shift (converted referrals only). Compound
        sources (e.g. &quot;Sam Ortiz/Jamie Lee&quot;) credit the first-listed source; the second shows as secondary on the Data Quality page. &quot;Unattributed&quot; = billing clients
        with no matched referral yet.
      </Note>
    </div>
  );
}
