"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DataTable, type Column } from "@/components/DataTable";
import { Seg } from "@/components/charts/RevenueChart";
import { Pill } from "@/components/ui";
import { addProspect, addTouch, pullBatch, removeProspect, removeTouch, saveProspect } from "@/app/actions";
import type { Prospect } from "@/lib/prospects";
import { PROSPECT_AREAS, PROSPECT_STAGES, PROSPECT_TYPES, TOUCH_KINDS } from "@/lib/domain/prospects";
import { date, money } from "@/lib/format";

export type ProspectRow = Prospect & {
  linked: { name: string; referrals: number; converted: number; billing: number; sinceAdded: number; firstSince: string | null } | null;
};
type View = "this" | "next" | "backlog" | "all";
const input = "h-7 rounded-md border border-line bg-surface px-2 text-[13px]";
const btn = "rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 hover:bg-surface-2 disabled:opacity-50";
const primary = "rounded-md bg-accent px-3 py-1 text-xs font-medium text-white disabled:opacity-50";

function useAction() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const go = (fn: () => Promise<{ ok: boolean; error?: string }>, ok = "Saved") =>
    start(async () => {
      const res = await fn();
      setMsg(res.ok ? ok : (res as { error: string }).error);
      if (res.ok) router.refresh();
    });
  return { pending, msg, go };
}

const stageTone = (s: string) => (s === "Referring" ? "accent" : s === "Not contacted" ? "warn" : s === "Not a fit" ? "neutral" : "neutral");

export function ProspectsBoard({ rows, orgs, thisMonday, nextMonday, today }: { rows: ProspectRow[]; orgs: { id: number; name: string }[]; thisMonday: string; nextMonday: string; today: string }) {
  const [view, setView] = useState<View>(rows.some((r) => r.weekOf === thisMonday) ? "this" : "backlog");
  const [adding, setAdding] = useState(false);
  const list = {
    this: rows.filter((r) => r.weekOf === thisMonday),
    next: rows.filter((r) => r.weekOf === nextMonday),
    backlog: rows.filter((r) => !r.weekOf && r.stage === "Not contacted"),
    all: rows,
  };
  const cols: Column<ProspectRow>[] = [
    { key: "p", header: "Pri.", value: (r) => r.priority, render: (r) => <span className={r.priority === 1 ? "font-semibold" : "text-ink-2"}>P{r.priority}</span>, align: "center", title: "1 = highest" },
    {
      key: "name",
      header: "Source",
      value: (r) => r.name,
      render: (r) => (
        <div className="min-w-[200px] max-w-[300px] whitespace-normal">
          <span className="font-medium">{r.name}</span>
          {r.contact && <div className="text-[11px] text-ink-2">{r.contact}</div>}
        </div>
      ),
    },
    { key: "type", header: "Type", value: (r) => r.type, facet: true },
    { key: "area", header: "Area", value: (r) => r.area, facet: true },
    {
      key: "stage",
      header: "Stage",
      value: (r) => r.stage,
      render: (r) => (
        <span className="whitespace-nowrap">
          <Pill tone={stageTone(r.stage)}>{r.stage}</Pill>
          {r.linked && r.linked.sinceAdded > 0 && <span className="ml-1 text-[11px] text-good">● referred {date(r.linked.firstSince)}</span>}
        </span>
      ),
      facet: true,
    },
    { key: "last", header: "Last touch", value: (r) => r.lastTouch, render: (r) => date(r.lastTouch), align: "right" },
    {
      key: "next",
      header: "Next step",
      value: (r) => r.nextDate ?? r.nextStep,
      render: (r) =>
        r.nextStep || r.nextDate ? (
          <div className="max-w-[220px] whitespace-normal">
            {r.nextDate && <span className={`num ${r.nextDate < today ? "font-semibold text-critical" : "font-medium"}`}>{date(r.nextDate)} </span>}
            <span className="text-ink-2">{r.nextStep}</span>
          </div>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    { key: "week", header: "Week", value: (r) => r.weekOf, render: (r) => (r.weekOf ? date(r.weekOf) : <span className="text-muted">backlog</span>), align: "right" },
    { key: "phone", header: "Phone", value: (r) => r.phone, render: (r) => <span className="whitespace-nowrap num">{r.phone}</span>, defaultHidden: true },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Seg
          value={view}
          onChange={setView}
          options={[
            ["this", `Week of ${date(thisMonday)} (${list.this.length})`],
            ["next", `Week of ${date(nextMonday)} (${list.next.length})`],
            ["backlog", `Backlog (${list.backlog.length})`],
            ["all", `All (${list.all.length})`],
          ]}
        />
        <PullBatch thisMonday={thisMonday} nextMonday={nextMonday} backlog={list.backlog.length} />
        <button onClick={() => setAdding((a) => !a)} className={btn}>
          {adding ? "Close" : "+ Add a source"}
        </button>
      </div>
      {adding && <AddForm onDone={() => setAdding(false)} />}
      <DataTable
        key={view}
        rows={list[view]}
        columns={cols}
        rowKey={(r) => r.id}
        csvName={`prospects-${view}`}
        initialSort={{ key: "p", dir: "asc" }}
        expandable={(r) => <Editor r={r} orgs={orgs} thisMonday={thisMonday} nextMonday={nextMonday} today={today} />}
        maxHeight="64vh"
        empty={view === "this" || view === "next" ? "No batch for this week yet: pull one from the backlog." : "Nothing here."}
      />
    </div>
  );
}

function PullBatch({ thisMonday, nextMonday, backlog }: { thisMonday: string; nextMonday: string; backlog: number }) {
  const [week, setWeek] = useState(thisMonday);
  const [n, setN] = useState(8);
  const { pending, msg, go } = useAction();
  return (
    <div className="flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-xs text-ink-2">
      Pull
      <select value={n} onChange={(e) => setN(Number(e.target.value))} className="h-6 rounded border border-line bg-surface px-1">
        {[5, 6, 7, 8, 9, 10].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      for
      <select value={week} onChange={(e) => setWeek(e.target.value)} className="h-6 rounded border border-line bg-surface px-1">
        <option value={thisMonday}>week of {date(thisMonday)}</option>
        <option value={nextMonday}>week of {date(nextMonday)}</option>
      </select>
      <button disabled={pending || backlog === 0} onClick={() => go(() => pullBatch(week, n), "Batch pulled")} className={primary}>
        Pull batch
      </button>
      {msg && <span>{msg}</span>}
    </div>
  );
}

function AddForm({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ name: "", type: "", area: "", contact: "", phone: "", address: "", website: "", why: "", priority: 2 });
  const { pending, msg, go } = useAction();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: k === "priority" ? Number(e.target.value) : e.target.value });
  return (
    <div className="grid gap-2 rounded-lg border border-line bg-surface p-3 text-xs text-ink-2 md:grid-cols-3">
      <label className="flex flex-col gap-0.5">
        Name *
        <input value={f.name} onChange={set("name")} className={input} />
      </label>
      <label className="flex flex-col gap-0.5">
        Type *
        <select value={f.type} onChange={set("type")} className={input}>
          <option value="">Choose…</option>
          {PROSPECT_TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-0.5">
        Area
        <select value={f.area} onChange={set("area")} className={input}>
          <option value="">—</option>
          {PROSPECT_AREAS.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-0.5">
        Contact (name, role)
        <input value={f.contact} onChange={set("contact")} className={input} />
      </label>
      <label className="flex flex-col gap-0.5">
        Phone
        <input value={f.phone} onChange={set("phone")} className={input} />
      </label>
      <label className="flex flex-col gap-0.5">
        Priority
        <select value={f.priority} onChange={set("priority")} className={input}>
          <option value={1}>P1 (highest)</option>
          <option value={2}>P2</option>
          <option value={3}>P3</option>
        </select>
      </label>
      <label className="flex flex-col gap-0.5">
        Address
        <input value={f.address} onChange={set("address")} className={input} />
      </label>
      <label className="flex flex-col gap-0.5">
        Website
        <input value={f.website} onChange={set("website")} className={input} />
      </label>
      <label className="flex flex-col gap-0.5">
        Why target them
        <input value={f.why} onChange={set("why")} className={input} />
      </label>
      <div className="flex items-center gap-2 md:col-span-3">
        <button
          disabled={pending || !f.name.trim() || !f.type}
          onClick={() =>
            go(async () => {
              const res = await addProspect({ ...f, area: f.area || null });
              if (res.ok) onDone();
              return res;
            }, "Added")
          }
          className={primary}
        >
          Add to backlog
        </button>
        {msg && <span>{msg}</span>}
      </div>
    </div>
  );
}

function Editor({ r, orgs, thisMonday, nextMonday, today }: { r: ProspectRow; orgs: { id: number; name: string }[]; thisMonday: string; nextMonday: string; today: string }) {
  const [e, setE] = useState({ stage: r.stage, priority: r.priority, weekOf: r.weekOf ?? "", nextStep: r.nextStep ?? "", nextDate: r.nextDate ?? "", orgId: r.orgId ? String(r.orgId) : "", notes: r.notes ?? "", contact: r.contact ?? "", phone: r.phone ?? "" });
  const [t, setT] = useState({ day: today, kind: "Visit", note: "" });
  const save = useAction();
  const touch = useAction();
  const weekOptions = [...new Set([thisMonday, nextMonday, ...(r.weekOf ? [r.weekOf] : [])])];
  return (
    <div className="grid gap-4 px-4 py-3 lg:grid-cols-[1.1fr_1fr_1fr]">
      <div className="space-y-1.5 text-[12px]">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted">About</div>
        {r.why && (
          <p>
            <span className="text-ink-2">Why: </span>
            {r.why}
          </p>
        )}
        {r.approach && (
          <p>
            <span className="text-ink-2">Opener: </span>
            {r.approach}
          </p>
        )}
        <p className="flex flex-wrap gap-x-3 text-ink-2">
          {r.address && <span>{r.address}</span>}
          {r.phone && <span className="num">{r.phone}</span>}
          {r.website && (
            <a href={r.website} target="_blank" rel="noreferrer" className="text-accent hover:underline">
              website
            </a>
          )}
          {r.sourceUrl && (
            <a href={r.sourceUrl} target="_blank" rel="noreferrer" className="text-accent hover:underline">
              where this came from
            </a>
          )}
        </p>
        {r.linked && (
          <p className="rounded-md bg-surface-2 px-2 py-1">
            Tracker source <span className="font-medium">{r.linked.name}</span>: {r.linked.referrals} referrals, {r.linked.converted} placements, {money(r.linked.billing)} YTD
            {r.linked.sinceAdded > 0 && <> · {r.linked.sinceAdded} since added</>}
          </p>
        )}
        <div className="pt-1 text-xs font-semibold uppercase tracking-wide text-muted">Touches ({r.touches.length})</div>
        {r.touches.length === 0 && <p className="text-xs text-muted">None logged yet.</p>}
        {r.touches.map((x) => (
          <div key={x.id} className="flex items-start justify-between gap-2 border-b border-line py-0.5 last:border-0">
            <span>
              <span className="num text-ink-2">{date(x.day)}</span> <span className="font-medium">{x.kind}</span> {x.note && <span className="text-ink-2">· {x.note}</span>}
            </span>
            <button onClick={() => touch.go(() => removeTouch(x.id), "Removed")} className="text-[11px] text-muted hover:text-critical" title="Delete this touch">
              ✕
            </button>
          </div>
        ))}
      </div>

      <div className="space-y-2 text-xs text-ink-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted">Log a touch</div>
        <div className="flex gap-2">
          <input type="date" value={t.day} onChange={(ev) => setT({ ...t, day: ev.target.value })} className={input} />
          <select value={t.kind} onChange={(ev) => setT({ ...t, kind: ev.target.value })} className={input}>
            {TOUCH_KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </div>
        <textarea value={t.note} onChange={(ev) => setT({ ...t, note: ev.target.value })} rows={2} placeholder="Who you saw, what they said, what's next" className="w-full rounded-md border border-line bg-surface px-2 py-1 text-[13px]" />
        <div className="flex items-center gap-2">
          <button
            disabled={touch.pending}
            onClick={() =>
              touch.go(async () => {
                const res = await addTouch(r.id, t.day, t.kind, t.note);
                if (res.ok) setT({ ...t, note: "" });
                return res;
              }, "Logged")
            }
            className={primary}
          >
            Log touch
          </button>
          {touch.msg && <span>{touch.msg}</span>}
        </div>
      </div>

      <div className="space-y-1.5 text-xs text-ink-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted">Status</div>
        <label className="flex items-center justify-between gap-2">
          Stage
          <select value={e.stage} onChange={(ev) => setE({ ...e, stage: ev.target.value })} className={input}>
            {PROSPECT_STAGES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2">
          Week
          <select value={e.weekOf} onChange={(ev) => setE({ ...e, weekOf: ev.target.value })} className={input}>
            <option value="">Backlog</option>
            {weekOptions.map((w) => (
              <option key={w} value={w}>
                Week of {date(w)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2">
          Priority
          <select value={e.priority} onChange={(ev) => setE({ ...e, priority: Number(ev.target.value) })} className={input}>
            {[1, 2, 3].map((p) => (
              <option key={p} value={p}>
                P{p}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2">
          Contact
          <input value={e.contact} onChange={(ev) => setE({ ...e, contact: ev.target.value })} className={`${input} w-44`} />
        </label>
        <label className="flex items-center justify-between gap-2">
          Phone
          <input value={e.phone} onChange={(ev) => setE({ ...e, phone: ev.target.value })} className={`${input} w-44`} />
        </label>
        <label className="flex items-center justify-between gap-2">
          Next step
          <input value={e.nextStep} onChange={(ev) => setE({ ...e, nextStep: ev.target.value })} className={`${input} w-44`} />
        </label>
        <label className="flex items-center justify-between gap-2">
          Next date
          <input type="date" value={e.nextDate} onChange={(ev) => setE({ ...e, nextDate: ev.target.value })} className={input} />
        </label>
        <label className="flex items-center justify-between gap-2">
          Tracker source
          <select value={e.orgId} onChange={(ev) => setE({ ...e, orgId: ev.target.value })} className={`${input} w-44`} title="Link once they send a referral, so Rankings credits them">
            <option value="">Not linked</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          Notes
          <textarea value={e.notes} onChange={(ev) => setE({ ...e, notes: ev.target.value })} rows={2} className="mt-0.5 w-full rounded-md border border-line bg-surface px-2 py-1 text-[13px]" />
        </label>
        <div className="flex items-center gap-2">
          <button
            disabled={save.pending}
            onClick={() => save.go(() => saveProspect(r.id, { ...e, weekOf: e.weekOf || null, orgId: e.orgId ? Number(e.orgId) : null, nextDate: e.nextDate || null }))}
            className={primary}
          >
            Save
          </button>
          <button
            disabled={save.pending}
            onClick={() => {
              if (confirm(`Delete "${r.name}" and its touch log? This can't be undone.`)) save.go(() => removeProspect(r.id), "Deleted");
            }}
            className={btn}
          >
            Delete
          </button>
          {save.msg && <span>{save.msg}</span>}
        </div>
      </div>
    </div>
  );
}
