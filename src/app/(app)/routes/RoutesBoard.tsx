"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DataTable, type Column } from "@/components/DataTable";
import { Card, Pill } from "@/components/ui";
import { addRouteStops, addRouteVisit, lookUpRouteStop, removeRoutePlanStop, removeRouteStop, removeRouteVisit, saveRouteStart, saveRouteStop, setRouteAppointment } from "@/app/actions";
import type { RouteStop } from "@/lib/routes";
import { STOP_KINDS, VISIT_OUTCOMES, clock, type Cadence, type DayPlan, type Point } from "@/lib/domain/routes";
import { date, longDate } from "@/lib/format";

export type StopRow = RouteStop & Cadence & { referrals: number; lastReferral: string | null; allow: number; learnedMinutes: boolean };
type ProspectPick = { id: number; name: string; address: string | null; contact: string | null; zone: string | null; orgId: number | null };
type Org = { id: number; name: string };

const input = "h-7 rounded-md border border-line bg-surface px-2 text-[13px]";
const btn = "rounded-md border border-line px-2.5 py-1 text-xs text-ink-2 hover:bg-surface-2 disabled:opacity-50";
const primary = "rounded-md bg-accent px-3 py-1 text-xs font-medium text-white disabled:opacity-50";
const hhmm = (min: number | null | undefined) => (min == null ? "" : `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`);
const coords = (p: Point | null) => (p ? `${p.lat}, ${p.lon}` : "");

function useAction() {
  const router = useRouter();
  const [pending, begin] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const go = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, ok = "Saved", then?: () => void) =>
    begin(async () => {
      const res = await fn();
      setMsg(res.ok ? ok : res.error);
      if (res.ok) {
        then?.();
        router.refresh();
      }
    });
  return { pending, msg, go };
}

interface Props {
  rows: StopRow[];
  day: string;
  today: string;
  plan: DayPlan;
  appointments: Record<number, number | null>;
  suggested: number[];
  zones: string[];
  zone: string | null;
  start: Point | null;
  orgs: Org[];
  prospects: ProspectPick[];
}

export function RoutesBoard(p: Props) {
  const [adding, setAdding] = useState(p.rows.length === 0);
  const due = p.rows.filter((r) => r.nextDue !== null && r.nextDue <= p.today).length;
  const cols: Column<StopRow>[] = [
    { key: "name", header: "Stop", value: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
    { key: "zone", header: "Area", value: (r) => r.zone, facet: true },
    { key: "tier", header: "Tier", value: (r) => r.tier, render: (r) => <span title={r.why}><Pill tone={r.tier === "Anchor" ? "accent" : r.tier === "Stalled" ? "warn" : "neutral"}>{r.tier}</Pill></span>, facet: true },
    { key: "visits", header: "Visits", value: (r) => r.visits.length, align: "right" },
    { key: "refs", header: "Referrals", value: (r) => r.referrals, align: "right" },
    { key: "last", header: "Last visit", value: (r) => r.lastVisit, render: (r) => (r.lastVisit ? date(r.lastVisit) : <span className="text-muted">never</span>), align: "right" },
    { key: "due", header: "Next due", value: (r) => r.nextDue, render: (r) => (r.nextDue === null ? <span className="text-muted">not routed</span> : r.nextDue <= p.today ? <span className="font-semibold text-critical">due</span> : date(r.nextDue)), align: "right" },
    { key: "map", header: "Map", value: (r) => (r.point ? "yes" : "no"), render: (r) => (r.point ? "✓" : <span className="text-warn">missing</span>), align: "center" },
  ];
  return (
    <div className="space-y-4">
      {/* key: a new day or a changed plan starts with fresh form state */}
      <DayCard key={p.day} {...p} />
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[14px] font-semibold">Your stops</h2>
        <span className="text-xs text-muted">{p.rows.length} stops, {due} due</span>
        <button onClick={() => setAdding((a) => !a)} className={btn}>{adding ? "Close" : "+ Add a stop"}</button>
        <StartPoint start={p.start} />
      </div>
      {adding && (
        <Card title="Add a stop" subtitle="Link it to its referral source so referrals count toward its schedule.">
          <StopForm orgs={p.orgs} prospects={p.prospects} onDone={() => setAdding(false)} />
        </Card>
      )}
      <DataTable rows={p.rows} columns={cols} rowKey={(r) => r.id} csvName="route-stops" initialSort={{ key: "due", dir: "asc" }} expandable={(r) => <StopDetail r={r} orgs={p.orgs} today={p.today} />} empty="No stops yet. Add the places you already visit." />
    </div>
  );
}

function DayCard({ rows, day, today, plan, appointments, suggested, zones, zone, start }: Props) {
  const router = useRouter();
  const act = useAction();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const open = (d: string, z: string | null) => d && router.push(`/routes?day=${d}${z ? `&zone=${encodeURIComponent(z)}` : ""}`);
  const mapped = plan.legs.flatMap((l) => byId.get(l.id)?.point ?? []);
  const at = (q: Point) => `${q.lat},${q.lon}`;
  const maps = mapped.length ? `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${at(mapped.at(-1)!)}${mapped.length > 1 ? `&waypoints=${mapped.slice(0, -1).map(at).join("%7C")}` : ""}` : null;
  const unmapped = plan.legs.filter((l) => !byId.get(l.id)?.point).length;
  const rest = rows.filter((r) => !plan.legs.some((l) => l.id === r.id) && !r.off);
  const lunchBefore = plan.lunch === null ? null : (plan.legs.find((l) => l.arrive >= plan.lunch!)?.id ?? null);
  const lunch = plan.lunch !== null && <li className="py-1.5 pl-[88px] text-xs text-muted">Lunch around {clock(plan.lunch)}</li>;
  return (
    <Card
      title={`Route for ${longDate(day)}`}
      subtitle={plan.legs.length ? `${plan.legs.length} stops, about ${plan.miles} miles. Leave 10:00 AM, home around ${clock(plan.home)}.` : "Nothing planned yet."}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" aria-label="Route day" value={day} onChange={(e) => open(e.target.value, zone)} className={input} />
          <select aria-label="Area" value={zone ?? ""} onChange={(e) => open(day, e.target.value || null)} className={input}>
            <option value="">Any area</option>
            {zones.map((z) => <option key={z}>{z}</option>)}
          </select>
          <button disabled={act.pending || !suggested.length} onClick={() => act.go(() => addRouteStops(day, suggested), "Added")} className={primary} title="Due stops, highest value first, that sit close together">
            {suggested.length ? `Suggest ${suggested.length} stop${suggested.length === 1 ? "" : "s"}` : plan.legs.length >= 6 ? "Route is full" : "Nothing else due"}
          </button>
          {maps && <a href={maps} target="_blank" rel="noreferrer" className={btn}>Open in Google Maps</a>}
        </div>
      }
    >
      <ol className="divide-y divide-line">
        {plan.legs.map((l) => {
          const r = byId.get(l.id)!;
          return (
            <div key={l.id} className="contents">
              {lunchBefore === l.id && lunch}
              <PlanRow r={r} leg={l} day={day} today={today} appointment={appointments[l.id] ?? null} late={plan.late.includes(l.id)} />
            </div>
          );
        })}
        {plan.lunch !== null && lunchBefore === null && lunch}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-ink-2">
        <select aria-label="Add one of your stops" value="" disabled={act.pending || !rest.length} onChange={(e) => e.target.value && act.go(() => addRouteStops(day, [Number(e.target.value)]), "Added")} className={input}>
          <option value="">+ Add one of your stops</option>
          {rest.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        {!start && <span className="text-warn">Set your starting point below to include the drive out and home.</span>}
        {unmapped > 0 && <span className="text-warn">{unmapped} without a map location, so its drive isn&apos;t counted.</span>}
        {plan.late.length > 0 && <span className="text-critical">Can&apos;t reach every appointment on time. Drop a stop or move one.</span>}
        {act.msg && <span role="status">{act.msg}</span>}
      </div>
    </Card>
  );
}

function PlanRow({ r, leg, day, today, appointment, late }: { r: StopRow; leg: { arrive: number; drive: number }; day: string; today: string; appointment: number | null; late: boolean }) {
  const act = useAction();
  const [outcome, setOutcome] = useState<string>(VISIT_OUTCOMES[0]);
  const [minutes, setMinutes] = useState("");
  const [note, setNote] = useState("");
  const done = r.visits.find((v) => v.day === day);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <span className={`w-[76px] text-right num ${late ? "font-semibold text-critical" : "font-medium"}`}>{clock(leg.arrive)}</span>
      <div className="min-w-[200px] flex-1">
        <span className={`font-medium ${done ? "text-muted line-through" : ""}`}>{r.name}</span> <Pill tone={r.tier === "Anchor" ? "accent" : "neutral"}>{r.tier}</Pill>
        <div className="text-[11px] text-muted">
          {leg.drive ? `${leg.drive} min drive, ` : ""}{r.allow} min there{r.learnedMinutes ? " (your usual)" : ""}{r.contact ? `, ${r.contact}` : ""}{r.address ? `, ${r.address}` : ""}
        </div>
      </div>
      {done ? (
        <span className="text-xs text-good">✓ {done.outcome}</span>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
          <label className="flex items-center gap-1">Appt.
            <input type="time" defaultValue={hhmm(appointment)} onBlur={(e) => e.target.value !== hhmm(appointment) && act.go(() => setRouteAppointment(day, r.id, e.target.value || null))} className={input} />
          </label>
          {day <= today && (
            <>
              <select aria-label={`Outcome at ${r.name}`} value={outcome} onChange={(e) => setOutcome(e.target.value)} className={input}>{VISIT_OUTCOMES.map((o) => <option key={o}>{o}</option>)}</select>
              <input aria-label="Minutes there" placeholder="min" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value.replace(/\D/g, ""))} className={`${input} w-14`} />
              <input aria-label="Visit note" placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} className={`${input} w-36`} />
              <button disabled={act.pending} onClick={() => act.go(() => addRouteVisit(r.id, { day, outcome, minutes: minutes ? Number(minutes) : null, note }), "Logged")} className={primary}>Done</button>
            </>
          )}
          <button disabled={act.pending} aria-label={`Take ${r.name} off this route`} onClick={() => act.go(() => removeRoutePlanStop(day, r.id), "Removed")} className={btn}>Remove</button>
        </div>
      )}
      {act.msg && <span role="status" className="text-xs text-ink-2">{act.msg}</span>}
    </li>
  );
}

function StartPoint({ start }: { start: Point | null }) {
  const act = useAction();
  const [v, setV] = useState(coords(start));
  return (
    <div className="ml-auto flex items-center gap-1.5 text-xs text-ink-2">
      <label className="flex items-center gap-1.5" title="In Google Maps, right-click the spot and click the numbers to copy them. A nearby intersection works as well as your home.">
        Starting point
        <input value={v} onChange={(e) => setV(e.target.value)} placeholder="lat, lon" className={`${input} w-44`} />
      </label>
      <button disabled={act.pending} onClick={() => act.go(() => saveRouteStart(v))} className={btn}>Save</button>
      {act.msg && <span role="status">{act.msg}</span>}
    </div>
  );
}

function StopForm({ r, orgs, prospects = [], onDone }: { r?: StopRow; orgs: Org[]; prospects?: ProspectPick[]; onDone?: () => void }) {
  const act = useAction();
  const [e, setE] = useState({
    name: r?.name ?? "", address: r?.address ?? "", zone: r?.zone ?? "", contact: r?.contact ?? "", kind: r?.kind ?? "Other",
    minutes: String(r?.minutes ?? 15), orgId: r?.orgId ? String(r.orgId) : "", location: coords(r?.point ?? null), strategic: r?.strategic ?? false, off: r?.off ?? false,
  });
  const set = (k: string, v: string | boolean) => setE((x) => ({ ...x, [k]: v }));
  const text = (k: "name" | "address" | "zone" | "contact" | "location" | "minutes", label: string, placeholder = "") => (
    <label className="flex flex-col gap-0.5 text-xs text-ink-2">{label}
      <input value={e[k]} placeholder={placeholder} onChange={(ev) => set(k, ev.target.value)} className={input} />
    </label>
  );
  const save = () => act.go(() => saveRouteStop(r?.id ?? null, { ...e, minutes: Number(e.minutes), orgId: e.orgId ? Number(e.orgId) : null }), "Saved", onDone);
  return (
    <div className="space-y-3">
      {!r && prospects.length > 0 && (
        <select
          aria-label="Copy from Prospecting"
          value=""
          onChange={(ev) => {
            const p = prospects.find((x) => x.id === Number(ev.target.value));
            if (p) setE((x) => ({ ...x, name: p.name, address: p.address ?? "", contact: p.contact ?? "", zone: p.zone ?? "", orgId: p.orgId ? String(p.orgId) : "" }));
          }}
          className={input}
        >
          <option value="">Copy from Prospecting</option>
          {prospects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {text("name", "Name")}
        {text("address", "Business address", "Street, city, state, ZIP")}
        {text("zone", "Area")}
        {text("contact", "Contact")}
        <label className="flex flex-col gap-0.5 text-xs text-ink-2">Kind
          <select value={e.kind} onChange={(ev) => set("kind", ev.target.value)} className={input}>{STOP_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
        </label>
        {text("minutes", "Minutes to allow")}
        <label className="flex flex-col gap-0.5 text-xs text-ink-2">Referral source
          <select value={e.orgId} onChange={(ev) => set("orgId", ev.target.value)} className={input}>
            <option value="">Not linked</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        {text("location", "Map location", "lat, lon")}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-ink-2">
        <label className="flex items-center gap-1"><input type="checkbox" checked={e.strategic} onChange={(ev) => set("strategic", ev.target.checked)} /> Strategic (worth more tries)</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={e.off} onChange={(ev) => set("off", ev.target.checked)} /> Keep off routes</label>
        <button disabled={act.pending} onClick={save} className={primary}>{r ? "Save" : "Add stop"}</button>
        {r && <button disabled={act.pending || !r.address} onClick={() => act.go(() => lookUpRouteStop(r.id), "Found")} className={btn} title="Sends this business address to the US Census geocoder">Find on map</button>}
        {r && <button disabled={act.pending} onClick={() => confirm(`Delete "${r.name}" and its visits? This can't be undone.`) && act.go(() => removeRouteStop(r.id), "Deleted")} className={btn}>Delete</button>}
        {act.msg && <span role="status">{act.msg}</span>}
      </div>
    </div>
  );
}

function StopDetail({ r, orgs, today }: { r: StopRow; orgs: Org[]; today: string }) {
  const act = useAction();
  const [v, setV] = useState({ day: today, outcome: VISIT_OUTCOMES[0] as string, minutes: "", note: "" });
  return (
    <div className="space-y-4 p-2">
      <p className="text-xs text-ink-2"><b>{r.tier}:</b> {r.why}{r.lastReferral && ` Last referral ${date(r.lastReferral)}.`}</p>
      {/* key: refresh the form when the saved map location changes */}
      <StopForm key={coords(r.point)} r={r} orgs={orgs} />
      <div>
        <div className="mb-1 text-xs font-semibold">Visits</div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input type="date" aria-label="Visit date" max={today} value={v.day} onChange={(e) => setV({ ...v, day: e.target.value })} className={input} />
          <select aria-label="Outcome" value={v.outcome} onChange={(e) => setV({ ...v, outcome: e.target.value })} className={input}>{VISIT_OUTCOMES.map((o) => <option key={o}>{o}</option>)}</select>
          <input aria-label="Minutes there" placeholder="min" value={v.minutes} onChange={(e) => setV({ ...v, minutes: e.target.value.replace(/\D/g, "") })} className={`${input} w-14`} />
          <input aria-label="Note" placeholder="Note" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} className={`${input} w-56`} />
          <button disabled={act.pending} onClick={() => act.go(() => addRouteVisit(r.id, { ...v, minutes: v.minutes ? Number(v.minutes) : null }), "Logged", () => setV({ ...v, minutes: "", note: "" }))} className={btn}>Log a visit</button>
          {act.msg && <span role="status" className="text-xs text-ink-2">{act.msg}</span>}
        </div>
        <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-xs text-ink-2">
          {r.visits.map((x) => (
            <li key={x.id} className="flex items-center gap-2">
              <span className="w-16 num">{date(x.day)}</span> {x.outcome}{x.minutes ? `, ${x.minutes} min` : ""}{x.note ? `: ${x.note}` : ""}
              <button aria-label={`Delete visit on ${date(x.day)}`} onClick={() => confirm("Delete this visit?") && act.go(() => removeRouteVisit(x.id), "Deleted")} className="text-muted hover:text-critical">×</button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
