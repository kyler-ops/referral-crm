// Prospecting: new referral sources to work each week. Pure helpers (no DB).

export const PROSPECT_TYPES = [
  "Home health",
  "Hospice",
  "Hospital / LTACH",
  "Rehab / SNF",
  "In-home therapy",
  "Outpatient therapy",
  "Concierge / primary care physician",
  "Specialist physician",
  "Elder law / estate attorney",
  "Fiduciary / guardian / trust",
  "Wealth / financial advisor",
  "Care manager",
  "Senior living",
  "Senior move manager",
  "Hearing / vision care",
  "Home modification / equipment",
  "Senior center / adult day",
  "Support group / community",
  "Other",
] as const;

export const PROSPECT_AREAS = [
  // Example territory zones: replace with your own route areas.
  "Home county",
  "North zone",
  "South zone",
  "East zone",
  "West zone",
  "Out of territory",
  "Regional / multiple",
] as const;

export const PROSPECT_STAGES = ["Not contacted", "Contacted", "Met", "Relationship", "Referring", "Not a fit"] as const;
export type ProspectStage = (typeof PROSPECT_STAGES)[number];

export const TOUCH_KINDS = ["Visit", "Call", "Email", "Meeting", "Lunch / in-service", "Event", "Other"] as const;

/** Local calendar date as YYYY-MM-DD (prospect weeks follow the real calendar, not the data as-of date). */
export function todayIso(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Monday of the week containing `iso` (YYYY-MM-DD). */
export function mondayOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const dow = (t.getUTCDay() + 6) % 7; // Monday = 0
  t.setUTCDate(t.getUTCDate() - dow);
  return t.toISOString().slice(0, 10);
}

/** The week being planned: the current week on weekdays, the coming week on Saturday and Sunday. */
export function planningWeek(today: string): string {
  const [y, m, d] = today.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return dow === 0 || dow === 6 ? addDays(mondayOf(today), 7) : mondayOf(today);
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export interface BatchCandidate {
  id: number;
  type: string;
  priority: number;
}

/**
 * Pick the next weekly batch from the backlog: highest priority first, and within a
 * priority level rotate across types so a week isn't all one channel.
 */
export function pickBatch<T extends BatchCandidate>(backlog: T[], n: number): T[] {
  const out: T[] = [];
  const tiers = [...new Set(backlog.map((p) => p.priority))].sort((a, b) => a - b);
  for (const tier of tiers) {
    const byType = new Map<string, T[]>();
    for (const p of backlog.filter((x) => x.priority === tier).sort((a, b) => a.id - b.id)) byType.set(p.type, [...(byType.get(p.type) ?? []), p]);
    const queues = [...byType.values()];
    while (out.length < n && queues.some((q) => q.length)) {
      for (const q of queues) {
        if (out.length >= n) break;
        const next = q.shift();
        if (next) out.push(next);
      }
    }
    if (out.length >= n) break;
  }
  return out;
}
