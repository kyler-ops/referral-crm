// Field routes: how often to visit each stop (from results, not habit) and what order to drive them in.
// Pure functions only. Change the numbers here to fit your territory.

export const STOP_KINDS = ["Health facility", "Office", "Other"] as const;
export type StopKind = (typeof STOP_KINDS)[number];
export const VISIT_OUTCOMES = ["Met the contact", "Left materials", "Nobody available"] as const;

export interface StopHistory {
  visits: string[]; // days visited, YYYY-MM-DD
  referrals: string[]; // days they sent a referral, YYYY-MM-DD
  strategic: boolean;
  off: boolean;
}
export type Tier = "Anchor" | "Producer" | "Develop" | "Prove" | "Stalled" | "Dormant" | "Off";

/** Days between visits (null = keep it off the route) and how hard the planner pulls it in. */
export const TIERS: Record<Tier, { every: number | null; weight: number; why: string }> = {
  Anchor: { every: 14, weight: 3, why: "Referring now. See them every two weeks." },
  Producer: { every: 14, weight: 2, why: "Referred in the last six months." },
  Develop: { every: 14, weight: 1.5, why: "Marked as strategic and still building access." },
  Prove: { every: 14, weight: 1.5, why: "Fewer than four visits. Give it a fair shot." },
  Stalled: { every: 30, weight: 1, why: "Several visits, nothing recent. Change the pitch, not the frequency." },
  Dormant: { every: null, weight: 0, why: "Ten or more visits and never a referral. Call or email instead." },
  Off: { every: null, weight: 0, why: "You took this one off routes." },
};

const DAY = 86400000;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** The tier comes from what happened: every visit logged and referral imported can move a stop up or down. */
export function tierOf(h: StopHistory, today: string): Tier {
  if (h.off) return "Off";
  const refs = h.referrals.filter((d) => d <= today).sort();
  const recent = refs.filter((d) => daysBetween(d, today) <= 182).length;
  const last = refs.at(-1);
  const visits = h.visits.filter((d) => d <= today).length;
  if (recent >= 3 || (last && daysBetween(last, today) <= 45)) return "Anchor";
  if (recent > 0) return "Producer";
  if (h.strategic && visits < 10) return "Develop";
  if (visits < 4) return "Prove";
  if (visits >= 10 && refs.length === 0) return "Dormant";
  return "Stalled";
}

export interface Cadence {
  tier: Tier;
  why: string;
  lastVisit: string | null;
  nextDue: string | null; // null = not routed
}
export function cadence(h: StopHistory, today: string): Cadence {
  const tier = tierOf(h, today);
  const { every, why } = TIERS[tier];
  const lastVisit = h.visits.filter((d) => d <= today).sort().at(-1) ?? null;
  return { tier, why, lastVisit, nextDue: every === null ? null : lastVisit ? plusDays(lastVisit, every) : today };
}

/** Minutes to allow at a stop: your own typical time there once you've logged two, otherwise the default. */
export function typicalMinutes(logged: number[], fallback: number): number {
  if (logged.length < 2) return fallback;
  const s = [...logged].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}

// ---------------------------------------------------------------- distance

export interface Point {
  lat: number;
  lon: number;
}
/** Estimated road miles: straight-line distance plus 30%. Calculated here, so no address goes to a map service. */
export function roadMiles(a: Point, b: Point): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h))) * 1.3;
}
/** Estimated drive: about 32 mph on average, plus 3 minutes to park. */
export const driveMinutes = (a: Point, b: Point) => {
  const mi = roadMiles(a, b);
  return mi < 0.02 ? 0 : (mi / 32) * 60 + 3;
};

// ---------------------------------------------------------------- one day

export const RULES = {
  leave: 10 * 60, // leave home at 10:00
  healthEarliest: 11 * 60 + 15, // health facilities tend to hold morning meetings
  officeBy: 11 * 60 + 15, // offices go first
  lunchAfter: 12 * 60,
  lunchMinutes: 40,
  homeBy: 17 * 60,
};
export interface DayStop {
  id: number;
  kind: string;
  minutes: number;
  point: Point | null;
  fixed?: number | null; // appointment, minutes after midnight
}
export interface Leg {
  id: number;
  arrive: number;
  drive: number;
}
export interface DayPlan {
  legs: Leg[];
  lunch: number | null;
  home: number;
  miles: number;
  late: number[]; // appointments this order can't reach on time
}

export function simulate(order: DayStop[], start: Point | null, leave = RULES.leave) {
  let t = leave, at = start, lunch: number | null = null, wait = 0, lateMin = 0, officeLate = 0, miles = 0, driving = 0;
  const legs: Leg[] = [];
  const late: number[] = [];
  for (const s of order) {
    const lunchFits = s.fixed == null || s.fixed - t >= RULES.lunchMinutes + 30;
    if (lunch === null && t >= RULES.lunchAfter && lunchFits) {
      lunch = t;
      t += RULES.lunchMinutes;
    }
    const d = at && s.point ? driveMinutes(at, s.point) : 0;
    if (at && s.point) miles += roadMiles(at, s.point);
    driving += d;
    t += d;
    const earliest = s.fixed ?? (s.kind === "Health facility" ? RULES.healthEarliest : 0);
    if (s.fixed != null && t > s.fixed + 1) {
      late.push(s.id);
      lateMin += t - s.fixed;
    }
    if (t < earliest) {
      wait += earliest - t;
      t = earliest;
    }
    if (s.kind === "Office" && s.fixed == null) officeLate += Math.max(0, t - RULES.officeBy);
    legs.push({ id: s.id, arrive: Math.round(t), drive: Math.round(d) });
    t += s.minutes;
    at = s.point ?? at;
  }
  if (at && start) {
    const d = order.length ? driveMinutes(at, start) : 0;
    driving += d;
    miles += roadMiles(at, start);
    t += d;
  }
  const cost = driving + lateMin * 100 + wait * 0.4 + officeLate * 0.25 + Math.max(0, t - RULES.homeBy) * 2;
  return { legs, lunch: lunch === null ? null : Math.round(lunch), home: Math.round(t), miles: Math.round(miles), late, cost };
}

/** Best driving order found by cheapest insertion, then moving and reversing until nothing improves. */
export function orderDay(stops: DayStop[], start: Point | null, leave = RULES.leave): DayStop[] {
  const cost = (o: DayStop[]) => simulate(o, start, leave).cost;
  const improve = (from: DayStop[]) => {
    let best = from, c = cost(from), changed = true;
    const consider = (o: DayStop[]) => {
      const k = cost(o);
      if (k < c - 1e-6) (best = o), (c = k), (changed = true);
    };
    while (changed) {
      changed = false;
      for (let i = 0; i < best.length; i++) {
        for (let j = 0; j < best.length; j++) {
          if (i === j) continue;
          const rest = best.filter((_, k) => k !== i);
          consider([...rest.slice(0, j), best[i], ...rest.slice(j)]);
          if (j > i) consider([...best.slice(0, i), ...best.slice(i, j + 1).reverse(), ...best.slice(j + 1)]);
        }
      }
    }
    return { best, c };
  };
  const insertion = (seq: DayStop[]) =>
    seq.reduce<DayStop[]>((o, s) => {
      const tries = Array.from({ length: o.length + 1 }, (_, k) => [...o.slice(0, k), s, ...o.slice(k)]);
      return tries.reduce((a, b) => (cost(b) < cost(a) ? b : a));
    }, []);
  // Stops with no map location can't be ordered by distance; they still get a place that fits the clock.
  const starts = stops.length ? stops.map((_, k) => insertion([...stops.slice(k), ...stops.slice(0, k)])) : [[]];
  return starts.map(improve).reduce((a, b) => (b.c < a.c ? b : a)).best;
}

export function planDay(stops: DayStop[], start: Point | null, leave = RULES.leave): DayPlan {
  const { legs, lunch, home, miles, late } = simulate(orderDay(stops, start, leave), start, leave);
  return { legs, lunch, home, miles, late };
}

// ---------------------------------------------------------------- picking stops

export interface Candidate {
  id: number;
  tier: Tier;
  nextDue: string | null;
  zone: string | null;
  point: Point | null;
}
/** Suggest stops for a day: the most overdue, highest-value stop first, then others that are due and close by. */
export function suggestStops<T extends Candidate>(all: T[], day: string, n: number, zone: string | null, already: T[] = []): T[] {
  const taken = new Set(already.map((s) => s.id));
  const pool = all.filter((s) => !taken.has(s.id) && s.nextDue !== null && s.nextDue <= day && (!zone || s.zone === zone));
  const urgency = (s: T) => TIERS[s.tier].weight * (1 + Math.min(60, daysBetween(s.nextDue!, day)) / 14);
  const picked: T[] = [];
  while (picked.length < n && pool.length) {
    const near = [...already, ...picked].filter((s) => s.point);
    const score = (s: T) => {
      if (!near.length || !s.point) return urgency(s);
      return urgency(s) - Math.min(...near.map((p) => roadMiles(p.point!, s.point!))) / 4;
    };
    const best = pool.reduce((a, b) => (score(b) > score(a) ? b : a));
    picked.push(best);
    pool.splice(pool.indexOf(best), 1);
  }
  return picked;
}

export const clock = (min: number) => `${((Math.floor(min / 60) + 11) % 12) + 1}:${String(Math.floor(min % 60)).padStart(2, "0")} ${min >= 720 ? "PM" : "AM"}`;
export function parseClock(v: string | null | undefined): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((v ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
