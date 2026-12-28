"use client";
import { AGENCY_NAME, AGENCY_TERRITORY, SENDER_NAME } from "@/lib/brand";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DataTable, type Column } from "@/components/DataTable";
import { Seg } from "@/components/charts/RevenueChart";
import { Pill, StatusBadge } from "@/components/ui";
import { saveReviewAsk, saveReviewLink } from "@/app/actions";
import { REVIEW_CHANNELS, REVIEW_STAGES } from "@/lib/domain/reviews";
import { date } from "@/lib/format";

export interface ReviewRow {
  id: number;
  name: string;
  status: string;
  firstShift: string | null;
  lastShift: string | null;
  tenureDays: number | null;
  churnReason: string | null;
  source: string;
  family: string;
  phone: string;
  timing: string;
  askFrom: string | null;
  why: string;
  stage: string;
  askedOn: string | null;
  channel: string | null;
  note: string | null;
}

const input = "h-7 rounded-md border border-line bg-surface px-2 text-[13px]";
const primary = "rounded-md bg-accent px-3 py-1 text-xs font-medium text-white disabled:opacity-50";
type View = "todo" | "waiting" | "done" | "all";
const timingTone = (t: string) => (t === "Ask now" ? "accent" : t === "Ask with care" ? "warn" : "neutral");
const TIMING_ORDER: Record<string, number> = { "Ask now": 0, "Ask with care": 1, "Find contact": 2, Wait: 3 };

export function ReviewsTable({ rows, today }: { rows: ReviewRow[]; today: string }) {
  const [view, setView] = useState<View>("todo");
  const sets: Record<View, ReviewRow[]> = {
    todo: rows.filter((r) => r.stage === "Not asked" && r.timing !== "Wait"),
    waiting: rows.filter((r) => r.stage === "Asked" || r.stage === "Reminder sent" || (r.stage === "Not asked" && r.timing === "Wait")),
    done: rows.filter((r) => r.stage === "Reviewed" || r.stage === "Declined" || r.stage === "Do not ask"),
    all: rows,
  };
  const cols: Column<ReviewRow>[] = [
    {
      key: "timing",
      header: "When",
      value: (r) => `${TIMING_ORDER[r.timing] ?? 9}-${r.askFrom ?? ""}`,
      render: (r) => (
        <div className="whitespace-nowrap">
          <Pill tone={timingTone(r.timing)}>{r.timing}</Pill>
          {r.timing === "Wait" && r.askFrom && <div className="text-[11px] text-muted">from {date(r.askFrom)}</div>}
        </div>
      ),
    },
    {
      key: "name",
      header: "Client",
      value: (r) => r.name,
      render: (r) => (
        <Link href={`/clients?id=${r.id}`} className="font-medium hover:underline">
          {r.name}
        </Link>
      ),
    },
    { key: "status", header: "Status", value: (r) => r.status, render: (r) => <StatusBadge status={r.status} />, facet: true },
    { key: "served", header: "Served", value: (r) => r.firstShift, render: (r) => <span className="whitespace-nowrap num text-ink-2">{date(r.firstShift)}–{date(r.lastShift)}</span> },
    { key: "end", header: "Ended because", value: (r) => r.churnReason, facet: true },
    { key: "family", header: "Family contact", value: (r) => r.family, render: (r) => <span className="line-clamp-2 block max-w-[180px] whitespace-normal">{r.family}</span> },
    { key: "phone", header: "Phone", value: (r) => r.phone, render: (r) => <span className="whitespace-nowrap num">{r.phone}</span> },
    { key: "source", header: "Source", value: (r) => r.source, facet: true, defaultHidden: true },
    {
      key: "stage",
      header: "Ask",
      value: (r) => r.stage,
      render: (r) => (
        <span className="whitespace-nowrap">
          {r.stage}
          {r.askedOn && <span className="text-muted"> · {date(r.askedOn)}</span>}
          {r.stage === "Asked" && r.askedOn && r.askedOn <= addDays(today, -7) && <span className="ml-1 text-[11px] text-warn">reminder due</span>}
        </span>
      ),
      facet: true,
    },
  ];
  return (
    <DataTable
      key={view}
      rows={sets[view]}
      columns={cols}
      rowKey={(r) => r.id}
      csvName={`review-asks-${view}`}
      initialSort={{ key: "timing", dir: "asc" }}
      toolbar={
        <Seg
          value={view}
          onChange={setView}
          options={[
            ["todo", `To ask (${sets.todo.length})`],
            ["waiting", `Waiting (${sets.waiting.length})`],
            ["done", `Done (${sets.done.length})`],
            ["all", `All (${sets.all.length})`],
          ]}
        />
      }
      expandable={(r) => <Editor r={r} today={today} />}
      maxHeight="60vh"
    />
  );
}

function addDays(iso: string, n: number) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function Editor({ r, today }: { r: ReviewRow; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [e, setE] = useState({ stage: r.stage, askedOn: r.askedOn ?? "", channel: r.channel ?? "", note: r.note ?? "" });
  const save = (v = e) =>
    start(async () => {
      const res = await saveReviewAsk(r.id, v);
      setMsg(res.ok ? "Saved" : res.error);
      if (res.ok) router.refresh();
    });
  return (
    <div className="grid gap-4 px-4 py-3 lg:grid-cols-[1fr_1.2fr] text-xs text-ink-2">
      <div className="space-y-1">
        <p>{r.why}</p>
        {r.tenureDays !== null && <p>Served {r.tenureDays} days. Source: {r.source}.</p>}
        <div className="flex gap-2 pt-1">
          <button disabled={pending} onClick={() => save({ ...e, stage: "Asked", askedOn: today, channel: e.channel || "Text" })} className={primary}>
            Mark asked today
          </button>
          <button disabled={pending} onClick={() => save({ ...e, stage: "Reviewed" })} className="rounded-md border border-line px-2.5 py-1 hover:bg-surface-2">
            They posted it
          </button>
        </div>
      </div>
      <div className="grid gap-1.5 sm:grid-cols-2">
        <label className="flex items-center justify-between gap-2">
          Stage
          <select value={e.stage} onChange={(ev) => setE({ ...e, stage: ev.target.value })} className={input}>
            {REVIEW_STAGES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2">
          Asked on
          <input type="date" value={e.askedOn} onChange={(ev) => setE({ ...e, askedOn: ev.target.value })} className={input} />
        </label>
        <label className="flex items-center justify-between gap-2">
          How
          <select value={e.channel} onChange={(ev) => setE({ ...e, channel: ev.target.value })} className={input}>
            <option value="">—</option>
            {REVIEW_CHANNELS.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2 sm:col-span-2">
          Note
          <input value={e.note} onChange={(ev) => setE({ ...e, note: ev.target.value })} className={`${input} flex-1`} />
        </label>
        <div className="flex items-center gap-2">
          <button disabled={pending} onClick={() => save()} className={primary}>
            Save
          </button>
          {msg && <span>{msg}</span>}
        </div>
      </div>
    </div>
  );
}

export function ReviewLink({ current }: { current: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState(current ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2.5 text-xs text-ink-2">
      <span className="font-medium text-ink">Google review link</span>
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder="https://g.page/r/… (Business Profile → Ask for reviews)" className={`${input} min-w-[320px] flex-1`} />
      <button
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await saveReviewLink(v);
            setMsg(res.ok ? "Saved" : res.error);
            if (res.ok) router.refresh();
          })
        }
        className={primary}
      >
        Save
      </button>
      {msg && <span>{msg}</span>}
      {!current && <span className="text-warn">Not set: the templates below need it.</span>}
    </div>
  );
}

const TEMPLATES = (link: string) => [
  {
    label: "Text (current family)",
    body: `Hi [Name], it's ${SENDER_NAME} with ${AGENCY_NAME}. Thank you for trusting us to match your family with a caregiver. If you have two minutes, an honest Google review helps other families in the area find the right help: ${link}`,
  },
  {
    label: "Text (past family)",
    body: `Hi [Name], it's ${SENDER_NAME} with ${AGENCY_NAME}. I hope you and your family are doing well. If you're willing, an honest Google review of your experience with us would help other local families who are looking for help at home: ${link}`,
  },
  {
    label: "Email",
    body: `Subject: A quick favor\n\nHi [Name],\n\nThank you again for letting ${AGENCY_NAME} help your family. Families searching for care at home lean heavily on reviews from people who've been through it, so an honest Google review of your experience would mean a lot. It takes about two minutes:\n\n${link}\n\nWhatever you share, we read every one.\n\n${SENDER_NAME}\n${AGENCY_NAME}`,
  },
  {
    label: "Reminder (once, 7+ days later)",
    body: `Hi [Name], just a gentle follow-up on my note last week. If you have a moment for a Google review, here's the link: ${link}. No worries at all if not. Thank you!`,
  },
  {
    label: "Personal note first (after a loss)",
    body: `Hi [Name], I've been thinking of you and your family. It was an honor to help during that time. Please don't hesitate to reach out if there's anything we can do.\n\n(Only weeks later, and only if it feels right: "If you ever feel up to sharing your experience, a Google review helps other families find help: ${link}")`,
  },
];

export function Templates({ link }: { link: string | null }) {
  const [copied, setCopied] = useState<string | null>(null);
  const items = TEMPLATES(link ?? "[review link]");
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {items.map((t) => (
        <div key={t.label} className="rounded-md border border-line p-3">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-xs font-semibold">{t.label}</span>
            <button
              onClick={async () => {
                await navigator.clipboard.writeText(t.body);
                setCopied(t.label);
                setTimeout(() => setCopied(null), 1500);
              }}
              className="rounded border border-line px-1.5 py-0.5 text-[11px] text-ink-2 hover:bg-surface-2"
            >
              {copied === t.label ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="whitespace-pre-wrap text-[12px] leading-relaxed text-ink-2">{t.body}</p>
        </div>
      ))}
    </div>
  );
}
