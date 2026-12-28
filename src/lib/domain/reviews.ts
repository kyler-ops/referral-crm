// Google review outreach: when to ask each client's family. Timing and sensitivity
// only, never sentiment: Google prohibits selectively soliciting positive reviews.

export const REVIEW_STAGES = ["Not asked", "Asked", "Reminder sent", "Reviewed", "Declined", "Do not ask"] as const;
export type ReviewStage = (typeof REVIEW_STAGES)[number];
export const REVIEW_CHANNELS = ["Text", "Email", "In person", "Phone", "Card / letter"] as const;

export type ReviewTiming = "Ask now" | "Ask with care" | "Wait" | "Find contact";

export interface ReviewClientInput {
  status: string;
  firstShift: string | null;
  lastShift: string | null;
  tenureDays: number | null;
  churnReason: string | null; // effective (manual or suggested)
  hasContact: boolean;
}

const plus = (iso: string, n: number) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** Suggested timing for asking a family for a review, relative to `today` (YYYY-MM-DD). */
export function reviewTiming(c: ReviewClientInput, today: string): { timing: ReviewTiming; askFrom: string | null; why: string } {
  const ongoing = c.status === "Active" || c.status === "At risk" || c.status === "Lapsing";
  const loss = c.churnReason === "Deceased" || c.churnReason === "Hospice";
  let askFrom: string | null = null;
  let why: string;
  if (ongoing) {
    askFrom = c.firstShift ? plus(c.firstShift, 30) : null;
    why = "Current client: ask once they have about 30 days of service.";
  } else if (loss) {
    askFrom = c.lastShift ? plus(c.lastShift, 60) : null;
    why = `Service ended (${c.churnReason?.toLowerCase()}). Send a personal note first; ask gently, no sooner than 60 days after the last shift.`;
  } else {
    askFrom = c.lastShift ?? null;
    why = "Past client: ask now, while the experience is recent.";
  }
  if (!c.hasContact) return { timing: "Find contact", askFrom, why: `${why} No family phone or contact on file yet.` };
  if (askFrom && askFrom > today) return { timing: "Wait", askFrom, why };
  return { timing: loss ? "Ask with care" : "Ask now", askFrom, why };
}
