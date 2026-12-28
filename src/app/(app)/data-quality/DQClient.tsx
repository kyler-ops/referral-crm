"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { acceptMatch, createOrg, markNoClient, rejectMatch, updateClient, updateSourceAlias } from "@/app/actions";
import { DataTable, type Column } from "@/components/DataTable";
import { Pill, StatusBadge } from "@/components/ui";
import { CATEGORIES } from "@/lib/domain/sources";
import { date, money, pct } from "@/lib/format";
import type { MatchLink } from "@/lib/domain/matching";
import type { Contact, Org, SourceAliasRow } from "@/lib/model/build";

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn();
      setErr(r.ok ? null : (r.error ?? "Failed"));
      router.refresh();
    });
  return { pending, act, err };
}

const btn = "rounded border border-line px-2 py-0.5 text-xs hover:bg-surface-2 disabled:opacity-50";
const btnPrimary = "rounded bg-accent px-2 py-0.5 text-xs font-medium text-white disabled:opacity-50";
const input = "h-7 rounded-md border border-line bg-surface px-2 text-[13px]";

// ---------------------------------------------------------------- review queue

interface QueueRow {
  key: string;
  id: number;
  name: string;
  sourceRaw: string;
  orgName: string;
  referralDate: string | null;
  notes: string;
  contact: string;
  statedStart: string | null;
  statedStartPhrase: string | null;
  status: string;
  suggestions: (MatchLink & { clientName: string })[];
}
interface ClientOpt {
  id: number;
  name: string;
  firstShift: string | null;
  billed: boolean;
}

export function ReviewQueue({ rows, clients }: { rows: QueueRow[]; clients: ClientOpt[] }) {
  if (!rows.length) return <p className="text-xs text-muted">Nothing waiting. Every tracker row is either linked or has no plausible client.</p>;
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <QueueItem key={r.key} r={r} clients={clients} />
      ))}
    </div>
  );
}

function QueueItem({ r, clients }: { r: QueueRow; clients: ClientOpt[] }) {
  const { pending, act, err } = useAct();
  const [other, setOther] = useState<number | "">("");
  return (
    <div className="rounded-md border border-line p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <span className="text-[14px] font-semibold">{r.name || "(no name)"}</span>
          <span className="text-ink-2">
            {" "}
            · {r.orgName} (&ldquo;{r.sourceRaw}&rdquo;) · referred {date(r.referralDate) || "(no date)"}
          </span>
          {r.statedStart && (
            <span className="text-ink-2">
              {" "}
              · stated start <span className="font-medium text-ink">{date(r.statedStart)}</span> (&ldquo;{r.statedStartPhrase}&rdquo;)
            </span>
          )}
        </div>
        <div className="text-xs text-muted">currently counted as {r.status}</div>
      </div>
      {r.contact && <div className="text-xs text-ink-2">Contact: {r.contact}</div>}
      <p className="mt-1 line-clamp-3 text-xs text-ink-2">{r.notes}</p>
      <table className="mt-2 w-full text-[12px]">
        <tbody>
          {r.suggestions.map((s) => (
            <tr key={s.clientId} className="border-t border-line">
              <td className="w-48 py-1.5 align-top">
                <span className="font-medium">{s.clientName}</span>
                <div className="mt-0.5">{s.source === "seed-probable" ? <Pill tone="accent">owner&apos;s probable list</Pill> : <Pill>suggested</Pill>}</div>
              </td>
              <td className="w-16 py-1.5 text-right align-top num">{pct(s.confidence)}</td>
              <td className="px-3 py-1.5 align-top text-ink-2">{s.evidence}</td>
              <td className="w-44 whitespace-nowrap py-1.5 text-right align-top">
                <button disabled={pending} onClick={() => act(() => acceptMatch(r.key, s.clientId))} className={btnPrimary}>
                  Accept
                </button>{" "}
                <button disabled={pending} onClick={() => act(() => rejectMatch(r.key, s.clientId))} className={btn}>
                  Not this
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2 text-xs">
        <span className="text-ink-2">Pick another client:</span>
        <select value={other} onChange={(e) => setOther(e.target.value ? Number(e.target.value) : "")} className={input}>
          <option value="">Choose…</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} {c.firstShift ? `(first shift ${date(c.firstShift)})` : "(no completed shift)"}
            </option>
          ))}
        </select>
        <button disabled={pending || other === ""} onClick={() => other !== "" && act(() => acceptMatch(r.key, other))} className={btn}>
          Link
        </button>
        <span className="mx-2 text-line-strong">|</span>
        <button disabled={pending} onClick={() => act(() => markNoClient(r.key))} className={btn}>
          Mark &ldquo;no client&rdquo;
        </button>
        {err && <span className="text-critical">{err}</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- unattributed

interface UnRow {
  id: number;
  name: string;
  billing: number;
  firstShift: string | null;
  lastShift: string | null;
  status: string;
  pending: string[];
}

export function Unattributed({ rows, orgs, contacts }: { rows: UnRow[]; orgs: Org[]; contacts: Contact[] }) {
  if (!rows.length) return <p className="text-xs text-muted">Every billing client has a source.</p>;
  return (
    <table className="w-full text-[12px]">
      <thead>
        <tr className="border-b border-line text-ink-2">
          <th className="py-1 text-left font-medium">Client</th>
          <th className="py-1 text-right font-medium">YTD billing</th>
          <th className="py-1 text-right font-medium">Served</th>
          <th className="py-1 pl-3 text-left font-medium">Status</th>
          <th className="py-1 pl-3 text-left font-medium">Set referral source</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <UnItem key={r.id} r={r} orgs={orgs} contacts={contacts} />
        ))}
      </tbody>
    </table>
  );
}

function UnItem({ r, orgs, contacts }: { r: UnRow; orgs: Org[]; contacts: Contact[] }) {
  const { pending, act, err } = useAct();
  const [org, setOrg] = useState<number | "">("");
  const [contact, setContact] = useState<number | "">("");
  const [note, setNote] = useState("");
  return (
    <tr className="border-b border-line align-top last:border-0">
      <td className="py-1.5">
        <Link href={`/clients?id=${r.id}`} className="font-medium hover:underline">
          {r.name}
        </Link>
        {r.pending.length > 0 && (
          <div className="mt-0.5">
            <Pill tone="accent">suggested from &ldquo;{r.pending.join(", ")}&rdquo;: see review queue</Pill>
          </div>
        )}
      </td>
      <td className="py-1.5 text-right num">{money(r.billing)}</td>
      <td className="py-1.5 text-right num text-ink-2">
        {date(r.firstShift)}–{date(r.lastShift)}
      </td>
      <td className="py-1.5 pl-3">
        <StatusBadge status={r.status} />
      </td>
      <td className="py-1.5 pl-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <select value={org} onChange={(e) => (setOrg(e.target.value ? Number(e.target.value) : ""), setContact(""))} className={input}>
            <option value="">Organization…</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <select value={contact} onChange={(e) => setContact(e.target.value ? Number(e.target.value) : "")} className={input} disabled={org === ""}>
            <option value="">Contact (optional)</option>
            {contacts
              .filter((c) => c.orgId === org)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="How you know (optional)" className={`${input} w-44`} />
          <button disabled={pending || org === ""} onClick={() => act(() => updateClient(r.id, { attrOrgId: org === "" ? null : org, attrContactId: contact === "" ? null : contact, attrNote: note }))} className={btnPrimary}>
            Save
          </button>
          {err && <span className="text-critical">{err}</span>}
        </div>
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------- source mapping

export function SourceMapping({ rows, orgs, contacts }: { rows: SourceAliasRow[]; orgs: Org[]; contacts: Contact[] }) {
  const sorted = useMemo(() => [...rows].sort((a, b) => Number(b.needsReview || !b.orgId) - Number(a.needsReview || !a.orgId) || b.referralCount - a.referralCount), [rows]);
  const [newOrg, setNewOrg] = useState("");
  const [newCat, setNewCat] = useState<string>("Other");
  const { pending, act, err } = useAct();
  const cols: Column<SourceAliasRow>[] = [
    { key: "raw", header: "As written in tracker", value: (r) => r.raw || "(blank)", render: (r) => <span className="font-medium">{r.raw || <em className="text-muted">(blank)</em>}</span> },
    { key: "count", header: "Rows", value: (r) => r.referralCount, align: "right" },
    { key: "org", header: "Credited to", value: (r) => r.orgName ?? "UNMAPPED", render: (r) => (r.orgName ? r.orgName : <span className="font-medium text-critical">Unmapped</span>), facet: true },
    { key: "contact", header: "Contact", value: (r) => r.contactName },
    { key: "sub", header: "Sub-channel", value: (r) => r.subChannel },
    { key: "secondary", header: "Secondary (not credited)", value: (r) => [r.secondaryOrgName, r.secondaryContactName].filter(Boolean).join(" / ") },
    { key: "review", header: "Check", value: (r) => (r.needsReview ? r.reviewReason : r.source === "manual" ? "edited" : ""), render: (r) => (r.needsReview ? <Pill tone="warn">{r.reviewReason}</Pill> : r.source === "manual" ? <span className="text-muted">edited</span> : null) },
  ];
  return (
    <div className="space-y-3">
      <DataTable rows={sorted} columns={cols} rowKey={(r) => r.id} csvName="source-mapping" expandable={(r) => <AliasEditor r={r} orgs={orgs} contacts={contacts} />} maxHeight="520px" />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-ink-2">New organization:</span>
        <input value={newOrg} onChange={(e) => setNewOrg(e.target.value)} placeholder="e.g. Lakeside Rehab" className={`${input} w-56`} />
        <select value={newCat} onChange={(e) => setNewCat(e.target.value)} className={input}>
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button disabled={pending || !newOrg.trim()} onClick={() => act(() => createOrg(newOrg, newCat))} className={btn}>
          Add
        </button>
        {err && <span className="text-critical">{err}</span>}
      </div>
    </div>
  );
}

function AliasEditor({ r, orgs, contacts }: { r: SourceAliasRow; orgs: Org[]; contacts: Contact[] }) {
  const { pending, act, err } = useAct();
  const [org, setOrg] = useState<number | "">(r.orgId ?? "");
  const [contact, setContact] = useState(r.contactName ?? "");
  const [sub, setSub] = useState(r.subChannel ?? "");
  const [sec, setSec] = useState<number | "">(orgs.find((o) => o.name === r.secondaryOrgName)?.id ?? "");
  const [secContact, setSecContact] = useState(r.secondaryContactName ?? "");
  const listId = `contacts-${r.id}`;
  return (
    <div className="flex flex-wrap items-end gap-2 px-4 py-3 text-xs text-ink-2">
      <label className="flex flex-col">
        Organization
        <select value={org} onChange={(e) => setOrg(e.target.value ? Number(e.target.value) : "")} className={input}>
          <option value="">Unmapped</option>
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} ({o.category})
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col">
        Contact
        <input list={listId} value={contact} onChange={(e) => setContact(e.target.value)} className={`${input} w-40`} />
        <datalist id={listId}>
          {contacts
            .filter((c) => c.orgId === org)
            .map((c) => (
              <option key={c.id} value={c.name} />
            ))}
        </datalist>
      </label>
      <label className="flex flex-col">
        Sub-channel
        <select value={sub} onChange={(e) => setSub(e.target.value)} className={input}>
          {["", "Website", "NextDoor", "AI search", "Networking", "Word of mouth"].map((s) => (
            <option key={s} value={s}>
              {s || "(none)"}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col">
        Secondary org
        <select value={sec} onChange={(e) => setSec(e.target.value ? Number(e.target.value) : "")} className={input}>
          <option value="">None</option>
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col">
        Secondary contact
        <input value={secContact} onChange={(e) => setSecContact(e.target.value)} className={`${input} w-36`} />
      </label>
      <button
        disabled={pending}
        onClick={() => act(() => updateSourceAlias(r.id, { orgId: org === "" ? null : org, contactName: contact, subChannel: sub, secondaryOrgId: sec === "" ? null : sec, secondaryContactName: secContact }))}
        className={btnPrimary}
      >
        {r.needsReview ? "Confirm" : "Save"}
      </button>
      {err && <span className="text-critical">{err}</span>}
    </div>
  );
}

// ---------------------------------------------------------------- auto matches

export function AutoMatches({ rows }: { rows: { key: string; name: string; clientId: number; clientName: string; evidence: string; confidence: number }[] }) {
  const { pending, act } = useAct();
  return (
    <table className="w-full text-[12px]">
      <thead>
        <tr className="border-b border-line text-ink-2">
          <th className="py-1 text-left font-medium">Tracker name</th>
          <th className="py-1 text-left font-medium">Linked client</th>
          <th className="py-1 text-right font-medium">Conf.</th>
          <th className="py-1 pl-3 text-left font-medium">Evidence</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} className="border-b border-line last:border-0">
            <td className="py-1">{r.name}</td>
            <td className="py-1">
              <Link href={`/clients?id=${r.clientId}`} className="hover:underline">
                {r.clientName}
              </Link>
            </td>
            <td className="py-1 text-right num">{pct(r.confidence)}</td>
            <td className="py-1 pl-3 text-ink-2">{r.evidence}</td>
            <td className="py-1 text-right">
              <button disabled={pending} onClick={() => act(() => rejectMatch(r.key, r.clientId))} className={btn}>
                Unlink
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
