import { getModel } from "@/lib/server";
import { getDb } from "@/lib/db";
import { Note, PageTitle } from "@/components/ui";
import { addDays, mondayOf, todayIso } from "@/lib/domain/prospects";
import { cadence, planDay, suggestStops, typicalMinutes, type DayStop } from "@/lib/domain/routes";
import { getStart, listStops, planFor, plannedNearby } from "@/lib/routes";
import { listProspects } from "@/lib/prospects";
import { RoutesBoard, type StopRow } from "./RoutesBoard";

export default async function RoutesPage({ searchParams }: { searchParams: Promise<{ day?: string; zone?: string }> }) {
  const m = await getModel();
  const db = await getDb();
  const sp = await searchParams;
  const today = todayIso();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(sp.day ?? "") && !Number.isNaN(Date.parse(sp.day!)) ? sp.day! : today;
  const [stops, planned, start, prospects] = await Promise.all([listStops(db), planFor(db, day), getStart(db), listProspects(db)]);
  const monday = mondayOf(day);
  const booked = new Set(await plannedNearby(db, day, monday, addDays(monday, 6)));

  const rows: StopRow[] = stops.map((s) => {
    const refs = s.orgId ? m.referrals.filter((r) => r.orgId === s.orgId && !r.missingFromLatest && r.referralDate).map((r) => r.referralDate!) : [];
    const c = cadence({ visits: s.visits.map((v) => v.day), referrals: refs, strategic: s.strategic, off: s.off }, today);
    const logged = s.visits.flatMap((v) => (v.minutes ? [v.minutes] : []));
    return { ...s, ...c, referrals: refs.length, lastReferral: refs.sort().at(-1) ?? null, allow: typicalMinutes(logged, s.minutes), learnedMinutes: logged.length >= 2 };
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const dayStops: DayStop[] = planned.flatMap((p) => {
    const r = byId.get(p.stopId);
    return r ? [{ id: r.id, kind: r.kind, minutes: r.allow, point: r.point, fixed: p.fixed }] : [];
  });
  const plan = planDay(dayStops, start);
  const zones = [...new Set(rows.flatMap((r) => (r.zone ? [r.zone] : [])))].sort();
  const zone = sp.zone && zones.includes(sp.zone) ? sp.zone : null;
  const already = rows.filter((r) => dayStops.some((d) => d.id === r.id));
  const suggested = suggestStops(rows.filter((r) => !booked.has(r.id)), day, Math.max(0, 6 - already.length), zone, already).map((r) => r.id);
  const known = new Set(rows.map((r) => r.name.toLowerCase()));

  return (
    <div className="space-y-4">
      <PageTitle title="Routes" subtitle="Add the places you visit and log each visit. How often each stop comes up follows what it produces: referrals move it up, visits with no referrals move it down." />
      <RoutesBoard
        rows={rows}
        day={day}
        today={today}
        plan={plan}
        appointments={Object.fromEntries(planned.map((p) => [p.stopId, p.fixed]))}
        suggested={suggested}
        zones={zones}
        zone={zone}
        start={start}
        orgs={m.orgs.map((o) => ({ id: o.id, name: o.name })).sort((a, b) => a.name.localeCompare(b.name))}
        prospects={prospects.filter((p) => p.stage !== "Not a fit" && !known.has(p.name.toLowerCase())).map((p) => ({ id: p.id, name: p.name, address: p.address, contact: p.contact, zone: p.area, orgId: p.orgId }))}
      />
      <Note>
        Drive times are estimates from straight-line distance, so check traffic before you leave. Health facilities start at 11:15 because mornings are often meetings, and offices go first. Those
        rules and the visit schedule are in <code>src/lib/domain/routes.ts</code>. &ldquo;Find on map&rdquo; sends that one business address to the US Census geocoder, and &ldquo;Open in Google Maps&rdquo; sends the
        day&apos;s stops to Google. Nothing is sent until you press them. Only add business addresses here, never a client&apos;s home.
      </Note>
    </div>
  );
}
