import { getModel } from "@/lib/server";
import { PageTitle } from "@/components/ui";
import { ClientsTable, type ClientLite } from "./ClientsTable";

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ id?: string; status?: string }> }) {
  const sp = await searchParams;
  const m = await getModel();
  const rows: ClientLite[] = m.clients.map((c) => ({
    id: c.id,
    name: c.name,
    status: c.status,
    overridden: !!c.statusOverride,
    statusWhy: c.statusWhy,
    org: c.attribution.orgName,
    contact: c.attribution.contactName,
    attrVia: c.attribution.via,
    pending: c.pendingReferralIds.length > 0 && c.attribution.via === "none",
    payer: c.payerType ?? (c.snapshot ? "" : "Not billed"),
    firstShift: c.firstShift,
    lastShift: c.lastShift,
    tenureDays: c.tenureDays,
    ytdBilling: c.snapshot?.totalBilling ?? null,
    marginPct: c.snapshot?.grossMarginPct ?? null,
    billedHours: c.snapshot?.billedHours ?? null,
    actualHours: c.actualHours,
    avgWeekly: c.avgWeeklyHours4w,
    next4w: c.schedHoursNext4w,
    clientCancels: c.clientCancels,
    caregivers: c.caregivers.length,
    churnReason: c.churnReason ?? c.suggestedChurnReason,
    churnReasonSuggested: !c.churnReason && !!c.suggestedChurnReason,
  }));
  return (
    <div className="space-y-4">
      <PageTitle title="Clients" subtitle="Every client in the billing export this year, plus shift-only clients not billed yet. Click a client for weekly hours, shifts, caregivers, referral notes and edits." />
      <ClientsTable rows={rows} initialId={sp.id ? Number(sp.id) : null} initialStatus={sp.status ?? null} />
    </div>
  );
}
