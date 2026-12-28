"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { acceptMatch, getClientDetail, rejectMatch, updateClient } from "@/app/actions";
import { CHURN_REASONS } from "@/lib/domain/notes";
import { CLIENT_STATUSES } from "@/lib/domain/status";
import { date, money, num, pct, time } from "@/lib/format";
import { Pill, StatusBadge } from "./ui";

type Detail = NonNullable<Awaited<ReturnType<typeof getClientDetail>>>;

export function ClientDrawer({ clientId, onClose }: { clientId: number; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let live = true;
    getClientDetail(clientId).then((x) => live && setD(x));
    return () => {
      live = false;
    };
  }, [clientId, reload]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <aside className="h-full w-full max-w-[880px] overflow-y-auto border-l border-line bg-page shadow-xl" onClick={(e) => e.stopPropagation()}>
        {!d ? <div className="p-6 text-muted">Loading…</div> : <Body d={d} onClose={onClose} onChanged={() => setReload((x) => x + 1)} />}
      </aside>
    </div>
  );
}

function Body({ d, onClose, onChanged }: { d: Detail; onClose: () => void; onChanged: () => void }) {
  const c = d.client;
  const s = c.snapshot;
  const weekly = c.weekly.map((w) => ({ ...w, completed: +w.completed.toFixed(2), scheduled: +w.scheduled.toFixed(2) }));
  const asOfWeek = [...d.weeks].reverse().find((w) => w <= d.asOf);
  const cancels = d.shifts.filter((x) => /Cancel|No Show|Open Shift/.test(x.status));
  return (
    <div>
      <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-surface px-5 py-3">
        <div>
          <h2 className="text-lg font-semibold">{c.name}</h2>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
            <StatusBadge status={c.status} overridden={!!c.statusOverride} />
            <span>{c.statusWhy}</span>
            {c.overtureId ? <span>Client #{c.overtureId}</span> : <Pill>not in billing export</Pill>}
            {c.payerType && <span>{c.payerType}</span>}
          </div>
        </div>
        <button onClick={onClose} className="rounded-md border border-line px-2 py-1 text-xs hover:bg-surface-2">
          Close
        </button>
      </header>

      <div className="space-y-4 p-5">
        <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
          <Mini label="YTD billing" value={money(s?.totalBilling)} />
          <Mini label="Gross margin" value={s ? `${money(s.grossMargin)} · ${pct(s.grossMarginPct, 1)}` : ""} />
          <Mini label="Billed / actual hrs" value={s ? `${num(s.billedHours, 1)} / ${num(c.actualHours, 1)}` : num(c.actualHours, 1)} />
          <Mini label="$/hr" value={money(s?.billingPerHr, 2)} />
          <Mini label="First → last shift" value={`${date(c.firstShift) || "–"} → ${date(c.lastShift) || "–"}`} />
          <Mini label="Avg wk hrs (4 wk)" value={num(c.avgWeeklyHours4w, 1)} />
        </div>

        <section className="rounded-lg border border-line bg-surface p-4">
          <h3 className="mb-2 text-[13px] font-semibold">Weekly hours, whole year</h3>
          <div style={{ height: 170 }}>
            <ResponsiveContainer>
              <BarChart data={weekly} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap={1}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="week" tickFormatter={(w: string) => (w.slice(8, 10) <= "07" ? new Date(`${w}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) : "")} interval={0} tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} />
                <YAxis width={32} tickLine={false} axisLine={false} />
                <Tooltip
                  cursor={{ fill: "var(--surface-2)" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const p = payload[0].payload as { week: string; completed: number; scheduled: number };
                    return (
                      <div className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs shadow-sm">
                        <div className="font-medium">Week of {date(p.week)}</div>
                        {p.completed > 0 && <div>Completed: {num(p.completed, 1)} h</div>}
                        {p.scheduled > 0 && <div className="text-ink-2">Scheduled: {num(p.scheduled, 1)} h</div>}
                        {!p.completed && !p.scheduled && <div className="text-muted">No hours</div>}
                      </div>
                    );
                  }}
                />
                {asOfWeek && <ReferenceLine x={asOfWeek} stroke="var(--line-strong)" />}
                <Bar dataKey="completed" stackId="h" fill="var(--s1)" isAnimationActive={false} />
                <Bar dataKey="scheduled" stackId="h" fill="var(--ink)" fillOpacity={0.06} stroke="var(--ink-2)" strokeDasharray="2 2" strokeWidth={1} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 flex gap-4 text-xs text-ink-2">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: "var(--s1)" }} /> Completed (actual hours)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm border border-dashed border-ink-2" /> Scheduled (projection)
            </span>
            <span className="text-muted">Vertical line = data date</span>
          </div>
        </section>

        <EditForm d={d} onChanged={onChanged} />

        <section className="rounded-lg border border-line bg-surface p-4">
          <h3 className="mb-2 text-[13px] font-semibold">Referral</h3>
          {d.referrals.length === 0 && <p className="text-xs text-muted">No referral row matched. Set the source above, or link a tracker row from Data Quality.</p>}
          <div className="space-y-3">
            {d.referrals.map((r) => (
              <ReferralBlock key={r.id} r={r} clientId={c.id} onChanged={onChanged} />
            ))}
          </div>
        </section>

        <div className="grid gap-4 md:grid-cols-[1fr_1.6fr]">
          <section className="rounded-lg border border-line bg-surface p-4">
            <h3 className="mb-2 text-[13px] font-semibold">Caregivers ({c.caregivers.length})</h3>
            <table className="w-full text-[12px]">
              <tbody>
                {c.caregivers.map((g) => (
                  <tr key={g.name} className="border-b border-line last:border-0">
                    <td className="py-1">{g.name}</td>
                    <td className="py-1 text-right num">{g.shifts} shifts</td>
                    <td className="py-1 text-right num text-ink-2">{num(g.hours, 1)} h</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3 className="mb-2 mt-4 text-[13px] font-semibold">Cancellations &amp; unfilled ({cancels.length})</h3>
            <table className="w-full text-[12px]">
              <tbody>
                {cancels.map((x) => (
                  <tr key={x.id} className="border-b border-line last:border-0">
                    <td className="py-1 num">{date(x.scheduledStart)}</td>
                    <td className="py-1">{x.status}</td>
                    <td className="py-1 text-right num text-ink-2">{num(x.scheduledHours, 1)} h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="rounded-lg border border-line bg-surface p-4">
            <h3 className="mb-2 text-[13px] font-semibold">Shift log ({d.shifts.length})</h3>
            <div className="max-h-80 overflow-auto">
              <table className="w-full text-[12px]">
                <thead className="sticky top-0 bg-surface">
                  <tr className="border-b border-line text-ink-2">
                    <th className="py-1 text-left font-medium">Date</th>
                    <th className="py-1 text-left font-medium">Time</th>
                    <th className="py-1 text-left font-medium">Status</th>
                    <th className="py-1 text-left font-medium">Caregiver</th>
                    <th className="py-1 text-right font-medium">Hours</th>
                  </tr>
                </thead>
                <tbody>
                  {[...d.shifts].reverse().map((x) => (
                    <tr key={x.id} className={`border-b border-line last:border-0 ${x.status !== "Completed" && x.status !== "Scheduled" ? "text-ink-2" : ""}`}>
                      <td className="py-1 num">{date(x.scheduledStart)}</td>
                      <td className="py-1 num text-ink-2">
                        {time(x.actualStart ?? x.scheduledStart)}–{time(x.actualEnd ?? x.scheduledEnd)}
                      </td>
                      <td className="py-1">{x.status}</td>
                      <td className="py-1">{x.caregiver}</td>
                      <td className="py-1 text-right num">{num(x.status === "Completed" ? x.actualHours : x.scheduledHours, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-line bg-surface px-2.5 py-1.5">
      <div className="text-[11px] text-muted">{label}</div>
      <div className="text-[13px] font-medium num">{value || "–"}</div>
    </div>
  );
}

function EditForm({ d, onChanged }: { d: Detail; onChanged: () => void }) {
  const c = d.client;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [status, setStatus] = useState(c.statusOverride ?? "");
  const [reason, setReason] = useState(c.churnReason ?? "");
  const [notes, setNotes] = useState(c.notes ?? "");
  const [orgId, setOrgId] = useState<number | "">(c.attribution.via === "manual" ? c.attribution.orgId ?? "" : "");
  const [contactId, setContactId] = useState<number | "">(c.attribution.via === "manual" ? c.attribution.contactId ?? "" : "");
  const [attrNote, setAttrNote] = useState(c.attrNote ?? "");
  const contacts = d.contacts.filter((x) => x.orgId === orgId);
  const save = () =>
    start(async () => {
      const r = await updateClient(c.id, { statusOverride: status, churnReason: reason, notes, attrOrgId: orgId === "" ? null : orgId, attrContactId: contactId === "" ? null : contactId, attrNote });
      setMsg(r.ok ? "Saved" : r.error);
      if (r.ok) {
        onChanged();
        router.refresh();
      }
    });
  const input = "h-7 w-full rounded-md border border-line bg-surface px-2 text-[13px]";
  return (
    <section className="rounded-lg border border-line bg-surface p-4">
      <h3 className="mb-2 text-[13px] font-semibold">Edit (kept across imports)</h3>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block text-xs text-ink-2">
          Status override <span className="text-muted">(derived: {c.derivedStatus})</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={input}>
            <option value="">Use derived status</option>
            {CLIENT_STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-ink-2">
          Churn reason{" "}
          {c.suggestedChurnReason && !c.churnReason && (
            <span className="text-muted">
              (suggested: {c.suggestedChurnReason}, from {c.churnEvidence})
            </span>
          )}
          <select value={reason} onChange={(e) => setReason(e.target.value)} className={input}>
            <option value="">{c.suggestedChurnReason ? `Not set (suggested: ${c.suggestedChurnReason})` : "Not set"}</option>
            {CHURN_REASONS.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-ink-2">
          Referral source override{" "}
          <span className="text-muted">({c.attribution.via === "referral" ? `from tracker: ${c.attribution.orgName}` : c.attribution.via === "manual" ? "set manually" : "unattributed"})</span>
          <select value={orgId} onChange={(e) => (setOrgId(e.target.value ? Number(e.target.value) : ""), setContactId(""))} className={input}>
            <option value="">{c.attribution.via === "referral" ? "Use matched referral" : "Unattributed"}</option>
            {d.orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.category})
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-ink-2">
          Contact
          <select value={contactId} onChange={(e) => setContactId(e.target.value ? Number(e.target.value) : "")} className={input} disabled={orgId === ""}>
            <option value="">(not specified)</option>
            {contacts.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-ink-2 md:col-span-2">
          Source note <span className="text-muted">(how you know, e.g. &quot;Pat said she sent them&quot;)</span>
          <input value={attrNote} onChange={(e) => setAttrNote(e.target.value)} className={input} />
        </label>
        <label className="block text-xs text-ink-2 md:col-span-2">
          Notes
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className="w-full rounded-md border border-line bg-surface px-2 py-1 text-[13px]" />
        </label>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button disabled={pending} onClick={save} className="rounded-md bg-accent px-3 py-1 text-xs font-medium text-white disabled:opacity-50">
          {pending ? "Saving…" : "Save"}
        </button>
        {msg && <span className="text-xs text-ink-2">{msg}</span>}
      </div>
    </section>
  );
}

function ReferralBlock({ r, clientId, onChanged }: { r: Detail["referrals"][number]; clientId: number; onChanged: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ ok: boolean }>) =>
    start(async () => {
      await fn();
      onChanged();
      router.refresh();
    });
  return (
    <div className="rounded-md border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[13px]">
          <span className="font-medium">{r.name}</span> <span className="text-ink-2">· referred {date(r.referralDate) || "(no date)"} by</span> {r.orgName}
          {r.contactName && <span> / {r.contactName}</span>} <span className="text-muted">(&quot;{r.sourceRaw}&quot;)</span>
        </div>
        {r.accepted ? (
          <Pill tone="accent">linked</Pill>
        ) : (
          <div className="flex items-center gap-2">
            <Pill tone="warn">suggested · {pct(r.suggestion?.confidence ?? 0)}</Pill>
            <button disabled={pending} onClick={() => act(() => acceptMatch(r.key, clientId))} className="rounded border border-line px-2 py-0.5 text-xs hover:bg-surface-2">
              Accept
            </button>
            <button disabled={pending} onClick={() => act(() => rejectMatch(r.key, clientId))} className="rounded border border-line px-2 py-0.5 text-xs hover:bg-surface-2">
              Not this client
            </button>
          </div>
        )}
      </div>
      {r.suggestion && <p className="mt-1 text-xs text-muted">Evidence: {r.suggestion.evidence}</p>}
      <div className="mt-1 text-xs text-ink-2">
        {r.phone && <span className="mr-3">{r.phone}</span>}
        {r.contact && <span>{r.contact}</span>}
      </div>
      <ol className="mt-2 space-y-1 border-l border-line pl-3">
        {r.entries.map((e, i) => (
          <li key={i} className="text-xs">
            <span className="mr-2 text-muted num">{e.date ? date(e.date) : "undated"}</span>
            {e.text}
          </li>
        ))}
      </ol>
    </div>
  );
}
