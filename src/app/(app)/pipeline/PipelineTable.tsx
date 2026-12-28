"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DataTable, type Column } from "@/components/DataTable";
import { Seg } from "@/components/charts/RevenueChart";
import { Pill, StatusBadge } from "@/components/ui";
import { updateReferral } from "@/app/actions";
import { LOST_REASONS } from "@/lib/domain/notes";
import { REFERRAL_STATUSES } from "@/lib/domain/status";
import { date } from "@/lib/format";

export interface PipeRow {
  id: number;
  key: string;
  name: string;
  org: string;
  contactName: string | null;
  sourceRaw: string;
  phone: string;
  family: string;
  referralDate: string | null;
  lastActivity: string | null;
  nextFollowUp: string | null;
  followUpPhrase: string | null;
  overdue: boolean;
  lastNote: string;
  notes: string;
  status: string;
  statusOverride: string | null;
  lostReason: string | null;
  lostReasonOverride: string | null;
  lostEvidence: string | null;
  followUpOverride: string | null;
  userNotes: string | null;
  pendingMatch: boolean;
  clients: string;
  daysOpen: number | null;
}

const openCols: Column<PipeRow>[] = [
  {
    key: "fu",
    header: "Next follow-up",
    value: (r) => r.nextFollowUp,
    render: (r) =>
      r.nextFollowUp ? (
        <div>
          <span className={r.overdue ? "font-semibold text-critical" : "font-medium"}>
            {r.overdue && "⚠ "}
            {date(r.nextFollowUp)}
          </span>
          <div className="max-w-[200px] whitespace-normal text-[11px] text-muted">&ldquo;{r.followUpPhrase}&rdquo;</div>
        </div>
      ) : (
        <span className="text-muted">none set</span>
      ),
  },
  {
    key: "name",
    header: "Referral",
    value: (r) => r.name,
    render: (r) => (
      <div>
        <span className="font-medium">{r.name}</span> {r.pendingMatch && <Pill tone="accent">match pending</Pill>}
        <div className="text-[11px] text-ink-2">{r.status === "Scheduled" ? <StatusBadge status="Scheduled" /> : null}</div>
      </div>
    ),
  },
  { key: "org", header: "Source", value: (r) => r.org, render: (r) => <div>{r.org}{r.contactName && <div className="text-[11px] text-ink-2">{r.contactName}</div>}</div>, facet: true },
  { key: "phone", header: "Phone", value: (r) => r.phone, render: (r) => <span className="whitespace-nowrap num">{r.phone}</span> },
  { key: "family", header: "Family contact", value: (r) => r.family, render: (r) => <span className="line-clamp-2 block max-w-[160px] whitespace-normal">{r.family}</span> },
  { key: "last", header: "Last activity", value: (r) => r.lastActivity, render: (r) => date(r.lastActivity), align: "right" },
  { key: "note", header: "Latest note", value: (r) => r.lastNote, render: (r) => <span className="line-clamp-2 block min-w-[260px] max-w-[380px] whitespace-normal text-ink-2">{r.lastNote}</span> },
  { key: "ref", header: "Referred", value: (r) => r.referralDate, render: (r) => date(r.referralDate), align: "right" },
];

const lostCols: Column<PipeRow>[] = [
  { key: "name", header: "Referral", value: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
  { key: "org", header: "Source", value: (r) => r.org, facet: true },
  { key: "reason", header: "Lost reason", value: (r) => r.lostReason, render: (r) => <span>{r.lostReason}{r.lostReasonOverride && <span className="text-muted"> (manual)</span>}</span>, facet: true },
  { key: "evidence", header: "Why (from notes)", value: (r) => r.lostEvidence, render: (r) => <span className="line-clamp-2 block min-w-[220px] max-w-[340px] whitespace-normal text-ink-2">{r.lostEvidence}</span> },
  { key: "last", header: "Last activity", value: (r) => r.lastActivity, render: (r) => date(r.lastActivity), align: "right" },
  { key: "ref", header: "Referred", value: (r) => r.referralDate, render: (r) => date(r.referralDate), align: "right" },
];

export function PipelineTable({ open, lost }: { open: PipeRow[]; lost: PipeRow[]; asOf: string }) {
  const [tab, setTab] = useState<"open" | "lost">("open");
  return (
    <DataTable
      key={tab}
      rows={tab === "open" ? open : lost}
      columns={tab === "open" ? openCols : lostCols}
      rowKey={(r) => r.id}
      csvName={tab === "open" ? "pipeline-open" : "pipeline-lost"}
      initialSort={tab === "open" ? { key: "fu", dir: "asc" } : { key: "last", dir: "desc" }}
      rowClass={(r) => (r.overdue ? "bg-[color-mix(in_oklab,var(--critical)_7%,transparent)]" : "")}
      toolbar={<Seg value={tab} onChange={setTab} options={[["open", `Open & scheduled (${open.length})`], ["lost", `Lost (${lost.length})`]]} />}
      expandable={(r) => <Editor r={r} />}
      maxHeight="62vh"
    />
  );
}

function Editor({ r }: { r: PipeRow }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [status, setStatus] = useState(r.statusOverride ?? "");
  const [reason, setReason] = useState(r.lostReasonOverride ?? "");
  const [fu, setFu] = useState(r.followUpOverride ?? "");
  const [notes, setNotes] = useState(r.userNotes ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const input = "h-7 rounded-md border border-line bg-surface px-2 text-[13px]";
  return (
    <div className="grid gap-4 px-4 py-3 lg:grid-cols-[1.3fr_1fr]">
      <div>
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Tracker notes</div>
        <p className="whitespace-pre-wrap text-[12px] leading-relaxed">{r.notes || <span className="text-muted">No notes.</span>}</p>
        <div className="mt-2 text-xs text-ink-2">
          Source as written: &ldquo;{r.sourceRaw}&rdquo;
          {r.clients && <> · linked client: {r.clients}</>}
          {r.lostEvidence && <> · status evidence: {r.lostEvidence}</>}
        </div>
      </div>
      <div className="space-y-2 text-xs text-ink-2">
        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Corrections (kept across imports)</div>
        <label className="flex items-center justify-between gap-2">
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={input}>
            <option value="">Derived ({r.statusOverride ? "overridden" : r.status})</option>
            {REFERRAL_STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2">
          Lost reason
          <select value={reason} onChange={(e) => setReason(e.target.value)} className={input}>
            <option value="">From notes{r.lostReason && !r.lostReasonOverride ? ` (${r.lostReason})` : ""}</option>
            {LOST_REASONS.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2">
          Follow-up date
          <input type="date" value={fu} onChange={(e) => setFu(e.target.value)} className={input} />
        </label>
        <label className="block">
          My notes
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="mt-0.5 w-full rounded-md border border-line bg-surface px-2 py-1 text-[13px]" />
        </label>
        <div className="flex items-center gap-2">
          <button
            disabled={pending}
            onClick={() =>
              start(async () => {
                const res = await updateReferral(r.id, { statusOverride: status, lostReasonOverride: reason, followUpOverride: fu, userNotes: notes });
                setMsg(res.ok ? "Saved" : res.error);
                if (res.ok) router.refresh();
              })
            }
            className="rounded-md bg-accent px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
          >
            Save
          </button>
          {msg && <span>{msg}</span>}
        </div>
      </div>
    </div>
  );
}
