"use client";
import { useState } from "react";
import { DataTable, type Column } from "@/components/DataTable";
import { Pill, StatusBadge } from "@/components/ui";
import { ClientDrawer } from "@/components/ClientDrawer";
import { date, money, num, pct } from "@/lib/format";

export interface ClientLite {
  id: number;
  name: string;
  status: string;
  overridden: boolean;
  statusWhy: string;
  org: string;
  contact: string | null;
  attrVia: string;
  pending: boolean;
  payer: string;
  firstShift: string | null;
  lastShift: string | null;
  tenureDays: number | null;
  ytdBilling: number | null;
  marginPct: number | null;
  billedHours: number | null;
  actualHours: number;
  avgWeekly: number;
  next4w: number;
  clientCancels: number;
  caregivers: number;
  churnReason: string | null;
  churnReasonSuggested: boolean;
}

const columns: Column<ClientLite>[] = [
  { key: "name", header: "Client", value: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
  { key: "status", header: "Status", value: (r) => r.status, render: (r) => <span title={r.statusWhy}><StatusBadge status={r.status} overridden={r.overridden} /></span>, facet: true },
  {
    key: "org",
    header: "Referral org",
    value: (r) => r.org,
    render: (r) => (
      <span className={r.org === "Unattributed" ? "text-muted" : ""}>
        {r.org}
        {r.attrVia === "manual" && <span className="text-muted"> (set manually)</span>} {r.pending && <Pill tone="accent">match pending</Pill>}
      </span>
    ),
    facet: true,
  },
  { key: "contact", header: "Contact", value: (r) => r.contact },
  { key: "payer", header: "Payer", value: (r) => r.payer, facet: true },
  { key: "first", header: "First shift", value: (r) => r.firstShift, render: (r) => date(r.firstShift), align: "right" },
  { key: "last", header: "Last shift", value: (r) => r.lastShift, render: (r) => date(r.lastShift), align: "right" },
  { key: "tenure", header: "Tenure (d)", value: (r) => r.tenureDays, align: "right", title: "First to last completed shift (or to the data date while active)" },
  { key: "billing", header: "YTD billing", value: (r) => r.ytdBilling, render: (r) => money(r.ytdBilling), align: "right" },
  { key: "margin", header: "Margin %", value: (r) => r.marginPct, render: (r) => pct(r.marginPct, 1), align: "right" },
  { key: "hours", header: "Billed hrs", value: (r) => r.billedHours, render: (r) => num(r.billedHours, 1), align: "right" },
  { key: "weekly", header: "Avg wk hrs (4 wk)", value: (r) => r.avgWeekly, render: (r) => num(r.avgWeekly, 1), align: "right" },
  { key: "next", header: "Sched. next 4 wk", value: (r) => r.next4w, render: (r) => num(r.next4w, 1), align: "right" },
  { key: "cancels", header: "Client cancels", value: (r) => r.clientCancels, align: "right" },
  { key: "cgs", header: "Caregivers", value: (r) => r.caregivers, align: "right" },
  {
    key: "churn",
    header: "Churn reason",
    value: (r) => r.churnReason,
    render: (r) => (r.churnReason ? <span className={r.churnReasonSuggested ? "italic text-ink-2" : ""} title={r.churnReasonSuggested ? "Suggested from referral notes: confirm in the client drawer" : undefined}>{r.churnReason}</span> : null),
  },
];

export function ClientsTable({ rows, initialId, initialStatus }: { rows: ClientLite[]; initialId: number | null; initialStatus: string | null }) {
  const [openId, setOpenId] = useState<number | null>(initialId);
  const filtered = initialStatus ? rows.filter((r) => r.status === initialStatus) : rows;
  return (
    <>
      <DataTable rows={filtered} columns={columns} rowKey={(r) => r.id} csvName="clients" initialSort={{ key: "billing", dir: "desc" }} onRowClick={(r) => setOpenId(r.id)} maxHeight="calc(100vh - 210px)" />
      {openId !== null && <ClientDrawer clientId={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}
