"use client";
import Link from "next/link";
import { useState } from "react";
import { DataTable, type Column } from "@/components/DataTable";
import { Seg } from "@/components/charts/RevenueChart";
import { Pill, StatusBadge } from "@/components/ui";
import type { SourceStat } from "@/lib/model/stats";
import { date, money, num, pct } from "@/lib/format";

interface ClientLite {
  id: number;
  name: string;
  status: string;
  billing: number | null;
  firstShift: string | null;
  lastShift: string | null;
  contact: string | null;
}
interface RefLite {
  id: number;
  name: string;
  date: string | null;
  status: string;
  lostReason: string | null;
  contact: string | null;
  clients: string;
  pending: boolean;
}
type Row = Omit<SourceStat, "clientIds" | "referralIds"> & { clients: ClientLite[]; refs: RefLite[] };
export type OrgRow = Row & { contacts: Row[] };

const columns = (first: string): Column<Row>[] => [
  { key: "name", header: first, value: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
  { key: "category", header: "Category", value: (r) => r.category, facet: first === "Organization" },
  { key: "referrals", header: "Referrals", value: (r) => r.referrals, align: "right" },
  { key: "converted", header: "Converted", value: (r) => r.converted, align: "right", title: "Referrals matched to a client with at least one completed shift" },
  { key: "conversion", header: "Conv. %", value: (r) => r.conversion, render: (r) => pct(r.conversion), align: "right" },
  { key: "open", header: "Open", value: (r) => r.open + r.scheduled, align: "right", title: "Open + scheduled-not-started referrals" },
  { key: "billing", header: "YTD billing", value: (r) => r.ytdBilling, render: (r) => money(r.ytdBilling), align: "right" },
  { key: "gm", header: "Gross margin", value: (r) => r.grossMargin, render: (r) => money(r.grossMargin), align: "right" },
  { key: "avg", header: "Avg / client", value: (r) => r.avgBillingPerClient, render: (r) => money(r.avgBillingPerClient), align: "right", title: "YTD billing ÷ billed clients attributed to this source" },
  { key: "active", header: "Active now", value: (r) => r.activeNow, align: "right" },
  { key: "next", header: "Next 30d (proj.)", value: (r) => r.projectedNext, render: (r) => money(r.projectedNext), align: "right", title: "Scheduled hours × client $/hr" },
  { key: "days", header: "Median days to start", value: (r) => r.medianDaysToStart, render: (r) => num(r.medianDaysToStart), align: "right" },
  { key: "last", header: "Last referral", value: (r) => r.lastReferral, render: (r) => date(r.lastReferral), align: "right" },
];

function Detail({ row, contacts }: { row: Row; contacts: Row[] }) {
  return (
    <div className="grid gap-4 px-4 py-3 lg:grid-cols-2">
      {contacts.length > 0 && (
        <div className="lg:col-span-2">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Contacts</h3>
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b border-line text-ink-2">
                {["Contact", "Referrals", "Converted", "Conv. %", "YTD billing", "Gross margin", "Active now", "Median days", "Last referral"].map((h, i) => (
                  <th key={h} className={`py-1 font-medium ${i ? "text-right" : "text-left"}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {contacts.map((c) => (
                <tr key={c.key} className="border-b border-line last:border-0">
                  <td className="py-1">{c.name}</td>
                  <td className="py-1 text-right num">{c.referrals}</td>
                  <td className="py-1 text-right num">{c.converted}</td>
                  <td className="py-1 text-right num">{pct(c.conversion)}</td>
                  <td className="py-1 text-right num">{money(c.ytdBilling)}</td>
                  <td className="py-1 text-right num">{money(c.grossMargin)}</td>
                  <td className="py-1 text-right num">{c.activeNow}</td>
                  <td className="py-1 text-right num">{num(c.medianDaysToStart)}</td>
                  <td className="py-1 text-right num">{date(c.lastReferral)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Clients ({row.clients.length})</h3>
        {row.clients.length === 0 ? (
          <p className="text-xs text-muted">No clients yet.</p>
        ) : (
          <table className="w-full text-[12px]">
            <tbody>
              {row.clients.map((c) => (
                <tr key={c.id} className="border-b border-line last:border-0">
                  <td className="py-1">
                    <Link href={`/clients?id=${c.id}`} className="hover:underline">
                      {c.name}
                    </Link>
                    {c.contact && <span className="text-muted"> · {c.contact}</span>}
                  </td>
                  <td className="py-1">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="py-1 text-right num text-ink-2">
                    {date(c.firstShift)}–{date(c.lastShift)}
                  </td>
                  <td className="py-1 text-right num">{money(c.billing)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Referrals ({row.refs.length})</h3>
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-[12px]">
            <tbody>
              {row.refs.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0">
                  <td className="py-1 num text-ink-2">{date(r.date)}</td>
                  <td className="py-1">
                    {r.name}
                    {r.clients && <span className="text-muted"> → {r.clients}</span>} {r.pending && <Pill tone="accent">match pending</Pill>}
                  </td>
                  <td className="py-1 text-ink-2">{r.contact}</td>
                  <td className="py-1">
                    <StatusBadge status={r.status} />
                    {r.lostReason && <span className="text-muted"> · {r.lostReason}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function SourcesTable({ orgs, categories }: { orgs: OrgRow[]; categories: OrgRow[] }) {
  const [mode, setMode] = useState<"org" | "category">("org");
  const rows = mode === "org" ? orgs : categories;
  const total = (k: "referrals" | "converted" | "ytdBilling" | "grossMargin" | "activeNow" | "open" | "scheduled" | "projectedNext") => rows.reduce((a, r) => a + r[k], 0);
  return (
    <DataTable
      rows={rows}
      columns={mode === "org" ? columns("Organization") : columns("Channel").filter((c) => c.key !== "category")}
      rowKey={(r) => r.key}
      csvName={mode === "org" ? "referral-sources-by-org" : "referral-sources-by-channel"}
      initialSort={{ key: "billing", dir: "desc" }}
      toolbar={<Seg value={mode} onChange={setMode} options={[["org", "Organizations"], ["category", "Channels"]]} />}
      expandable={(r) => <Detail row={r} contacts={(r as OrgRow).contacts ?? []} />}
      footer={
        <tr className="border-t border-line-strong font-medium">
          <td />
          <td className="px-2.5 py-1.5">Total</td>
          {mode === "org" && <td />}
          <td className="px-2.5 py-1.5 text-right num">{total("referrals")}</td>
          <td className="px-2.5 py-1.5 text-right num">{total("converted")}</td>
          <td className="px-2.5 py-1.5 text-right num">{pct(total("converted") / total("referrals"))}</td>
          <td className="px-2.5 py-1.5 text-right num">{total("open") + total("scheduled")}</td>
          <td className="px-2.5 py-1.5 text-right num">{money(total("ytdBilling"))}</td>
          <td className="px-2.5 py-1.5 text-right num">{money(total("grossMargin"))}</td>
          <td />
          <td className="px-2.5 py-1.5 text-right num">{total("activeNow")}</td>
          <td className="px-2.5 py-1.5 text-right num">{money(total("projectedNext"))}</td>
          <td colSpan={2} />
        </tr>
      }
    />
  );
}
