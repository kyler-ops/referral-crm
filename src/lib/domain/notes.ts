// Free-text referral notes: entries are usually newest-first, each led by an
// inline "M/D - ..." date. Everything here returns the phrase it matched so the
// UI can show *why* a date or reason was inferred.

import { dayToIso, inferYear, isValidYmd, monthIndex, ymdToDay } from "./dates";

export interface Segment {
  day: number | null; // null = undated head text (treated as newest)
  text: string;
  start: number;
}

export interface DateHit {
  day: number;
  precision: "day" | "month";
  phrase: string;
  index: number;
}

const MONTH_RE =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

/** Fix common typing slips: "/9/29" -> "9/29", collapse whitespace. */
export function cleanNotes(raw: string | null | undefined): string {
  return (raw ?? "")
    .replace(/(^|[\s|;])\/(\d{1,2}\/\d{1,2})/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

function numericDate(m: RegExpExecArray, contextDay: number): number | null {
  const mo = Number(m[1]);
  const d = Number(m[2]);
  let y: number | null = m[3] ? Number(m[3]) : null;
  if (y !== null && y < 100) y += 2000;
  if (y === null) y = inferYear(mo, d, contextDay);
  if (y === null || !isValidYmd(y, mo, d)) return null;
  return ymdToDay(y, mo, d);
}

/** Split notes into entries at "M/D -" style markers (and a leading "M/D "). */
export function segmentNotes(notes: string, contextDay: number): Segment[] {
  const text = cleanNotes(notes);
  const marker = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?![\d/])/g;
  const cuts: { idx: number; day: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = marker.exec(text))) {
    const rest = text.slice(m.index + m[0].length);
    // "10/5 - spoke..." / "10/2- Called..." / "1/12/26 : Texted..." start an entry;
    // a date at the very start followed by text ("8/24 VM left") does too.
    const hasDash = /^\s*[-–:](?!\d)/.test(rest);
    const isLeading = m.index === 0 && /^\s+[A-Za-z(]/.test(rest);
    if (!isLeading && !hasDash) continue;
    const day = numericDate(m, contextDay);
    if (day !== null) cuts.push({ idx: m.index, day });
  }
  const segs: Segment[] = [];
  if (cuts.length === 0 || cuts[0].idx > 0) {
    const end = cuts.length ? cuts[0].idx : text.length;
    const head = text.slice(0, end).trim();
    if (head) segs.push({ day: null, text: head, start: 0 });
  }
  cuts.forEach((c, i) => {
    const end = i + 1 < cuts.length ? cuts[i + 1].idx : text.length;
    segs.push({ day: c.day, text: text.slice(c.idx, end).trim(), start: c.idx });
  });
  return segs;
}

/** Every date mention in a string (numeric, "Sept 24", "early November", "JAN"). */
/**
 * Numeric and "Sept 24" dates take their year from `contextDay` (the referral date):
 * notes are written after the referral, so the date lands on/after it.
 * Bare months ("early November", "JAN") mean the next one after `monthCtx` (the entry date).
 */
export function findDates(text: string, contextDay: number, opts: { monthOnly?: boolean; monthCtx?: number } = {}): DateHit[] {
  const hits: DateHit[] = [];
  const num = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?![\d/])/g;
  let m: RegExpExecArray | null;
  while ((m = num.exec(text))) {
    const day = numericDate(m, contextDay);
    if (day !== null) hits.push({ day, precision: "day", phrase: m[0], index: m.index });
  }
  const md = new RegExp(`\\b${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "gi");
  while ((m = md.exec(text))) {
    const mo = monthIndex(m[1]);
    const d = Number(m[2]);
    if (!mo) continue;
    const y = inferYear(mo, d, contextDay);
    if (y !== null) hits.push({ day: ymdToDay(y, mo, d), precision: "day", phrase: m[0], index: m.index });
  }
  if (opts.monthOnly !== false) {
    // Month without a day: "early November", "mid-Sept", "in July", "JAN". Skip "may" (verb).
    const mo = new RegExp(`\\b(?:(early|mid|late|end of)[\\s-]+(?:or late\\s+)?)?${MONTH_RE}\\b(?!\\.?\\s+\\d)`, "gi");
    while ((m = mo.exec(text))) {
      if (/^may$/i.test(m[2])) continue;
      const month = monthIndex(m[2]);
      if (!month) continue;
      const q = (m[1] ?? "").toLowerCase();
      const d = q === "mid" ? 15 : q === "late" ? 25 : q === "end of" ? 28 : 1;
      const mctx = opts.monthCtx ?? contextDay;
      const y = inferYear(month, d, mctx, 0) ?? inferYear(month, d, mctx);
      if (y !== null) hits.push({ day: ymdToDay(y, month, d), precision: q ? "day" : "month", phrase: m[0], index: m.index });
    }
  }
  return hits.sort((a, b) => a.index - b.index);
}

function relativeHit(text: string, baseDay: number): DateHit | null {
  const m = text.match(/\bin\s+(?:in\s+)?(\d+|a|an|one|two|three)\s+(day|week|month)s?\b/i);
  if (!m) return null;
  const n = /^(a|an|one)$/i.test(m[1]) ? 1 : /^two$/i.test(m[1]) ? 2 : /^three$/i.test(m[1]) ? 3 : Number(m[1]);
  const unit = m[2].toLowerCase();
  const days = unit === "day" ? n : unit === "week" ? n * 7 : n * 30;
  return { day: baseDay + days, precision: "day", phrase: m[0], index: m.index ?? 0 };
}

/** Window of text after a keyword, stopping at the next entry separator. */
function windowAfter(text: string, from: number, len: number): string {
  const w = text.slice(from, from + len);
  const stop = w.search(/[;|]|(?<![\d/])\d{1,2}\/\d{1,2}\s*[-–]\s/);
  return stop >= 0 ? w.slice(0, stop) : w;
}

function segmentFor(segs: Segment[], index: number): Segment | undefined {
  let found: Segment | undefined;
  for (const s of segs) if (s.start <= index) found = s;
  return found ?? segs[0];
}

export interface FollowUp {
  day: number;
  date: string;
  phrase: string;
}

const FU_RE =
  /\b(reach (?:back )?out|call(?: back| again)?|follow[- ]?(?:back[- ]?)?up|f\/u|check(?:ing)? back(?: in)?|check(?:ing)? in|touch base|contact|circle back)\b(?!\s+(?:us|me)\b)/gi;

/** Parse explicit follow-up instructions and return the latest one. */
export function parseFollowUp(notes: string, contextDay: number): FollowUp | null {
  const text = cleanNotes(notes);
  const segs = segmentNotes(text, contextDay);
  let best: FollowUp | null = null;
  let m: RegExpExecArray | null;
  FU_RE.lastIndex = 0;
  while ((m = FU_RE.exec(text))) {
    const seg = segmentFor(segs, m.index);
    const entryDay = seg?.day ?? contextDay;
    // "6/3 . No change; check back in July" -> July after the nearest date written before it.
    const before = findDates(text.slice(seg?.start ?? 0, m.index), contextDay, { monthOnly: false });
    const monthCtx = before.length ? before[before.length - 1].day : entryDay;
    const after = m.index + m[0].length;
    const win = windowAfter(text, after, 42);
    const dates = findDates(win, contextDay, { monthCtx });
    const rel = relativeHit(win, entryDay);
    const pick = dates[0] && (!rel || dates[0].index <= rel.index) ? dates[0] : rel;
    if (!pick) continue;
    const phrase = text.slice(m.index, after + pick.index + pick.phrase.length).trim();
    if (!best || pick.day > best.day) best = { day: pick.day, date: dayToIso(pick.day), phrase };
  }
  return best;
}

export interface StatedStart {
  day: number;
  date: string;
  precision: "day" | "month";
  phrase: string;
}

const START_RE = /\b(start\w*|begin\w*|began|servicing as of|scheduled|intro)\b/gi;

/** "starting service 7/8/26", "servicing as of 2/27", "starting in a week", "began in Sept". */
export function parseStatedStart(notes: string, contextDay: number): StatedStart | null {
  const text = cleanNotes(notes);
  const segs = segmentNotes(text, contextDay);
  let m: RegExpExecArray | null;
  START_RE.lastIndex = 0;
  while ((m = START_RE.exec(text))) {
    const seg = segmentFor(segs, m.index);
    const entryDay = seg?.day ?? contextDay;
    const after = m.index + m[0].length;
    const win = windowAfter(text, after, 34);
    const dates = findDates(win, contextDay, { monthCtx: entryDay });
    const rel = relativeHit(win, entryDay);
    const pick = dates[0] && (!rel || dates[0].index <= rel.index) ? dates[0] : rel;
    if (!pick) continue;
    return {
      day: pick.day,
      date: dayToIso(pick.day),
      precision: pick.precision,
      phrase: text.slice(m.index, after + pick.index + pick.phrase.length).trim(),
    };
  }
  return null;
}

// ---------------------------------------------------------------- lost reasons

export const LOST_REASONS = [
  "No funds / won't private pay",
  "Insurance/LTC denied",
  "Chose another agency",
  "Moved to AL/facility",
  "Hospice",
  "Deceased",
  "Family covering care",
  "Not ready / declined",
  "Unreachable",
  "Out of territory",
  "Do not contact",
] as const;
export type LostReason = (typeof LOST_REASONS)[number];

export const CHURN_REASONS = [
  "Deceased",
  "Hospice",
  "Moved to AL/facility",
  "Family taking over",
  "Cost",
  "Chose another agency",
  "Hospital/rehab",
  "Dissatisfied",
  "Short-term/respite ended",
  "Other",
] as const;
export type ChurnReason = (typeof CHURN_REASONS)[number];

interface Rule<R> {
  reason: R;
  re: RegExp;
}

// Order = priority when two matches sit in the same phrase.
const LOST_RULES: Rule<LostReason>[] = [
  { reason: "Do not contact", re: /do not (?:proactively )?(?:contact|reach out)|don'?t (?:reach out|contact|text|keep calling)|asked not to|take off list|not to proactively contact/i },
  { reason: "Deceased", re: /deceased|passed away|client passed|\bdied\b/i },
  { reason: "Hospice", re: /hospice/i },
  { reason: "Moved to AL/facility", re: /assisted living|\b(?:to|into|in) al\b|\(al\)|\bfacility|memory care|nursing home|never came home|\bcommunity\b|gardens of/i },
  { reason: "Insurance/LTC denied", re: /will not approve|not approve|not covered by insurance|\bdenied\b/i },
  { reason: "Chose another agency", re: /other (?:agency|agencies|company|companies|provider)|another (?:agency|company|provider|direction)|went with|picked another|chose(?:n)? another|\bchoose\b|found (?:care|another)|already found|using (?:other|another)|using \w+ services|senior helpers|seniors helping/i },
  { reason: "No funds / won't private pay", re: /no funds|(?:not|n'?t) have funds|insufficient funds|not want to pay|won'?t pay|will not pay|not pay for|concerned about \$|\bcosts?\b|credit card/i },
  { reason: "Out of territory", re: /territory|passed on to|out of (?:our )?area/i },
  { reason: "Family covering care", re: /family (?:likely )?(?:covering|can fill|is covering)|family and friends|friends (?:helping|are still helping)|church helping|care covered|doing (?:ok|okay) with son|living with mom/i },
  { reason: "Unreachable", re: /wrong number|mailbox full|no answer yet|closing out lead/i },
  { reason: "Not ready / declined", re: /othe ?r ?plans|can close out|closed? out|not ready|not interested|(?:do|does|did)(?: not|n'?t) (?:want|need)|don'?t (?:want|need)|no needs|no services needed|not needed|all set|all (?:is )?good|all ok|doing (?:ok|okay|fine)|will not be using|won'?t be needing|refusing|on hold|put a hold|stepped away|will call us if|will contact me if|wants to wait|trying to convince|close lead/i },
];

export interface ReasonHit<R> {
  reason: R;
  phrase: string;
  index: number;
  segmentIndex: number;
  segmentDay: number | null;
}

function classify<R>(rules: Rule<R>[], notes: string, contextDay: number, minSegmentDay?: number): ReasonHit<R> | null {
  const text = cleanNotes(notes);
  const segs = segmentNotes(text, contextDay);
  const hits: (ReasonHit<R> & { prio: number })[] = [];
  rules.forEach((rule, prio) => {
    const re = new RegExp(rule.re.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const seg = segmentFor(segs, m.index);
      const segmentIndex = seg ? segs.indexOf(seg) : 0;
      if (minSegmentDay !== undefined && seg?.day != null && seg.day < minSegmentDay) continue;
      const a = Math.max(0, m.index - 12);
      const phrase = text.slice(a, m.index + m[0].length + 18).trim();
      hits.push({ reason: rule.reason, phrase, index: m.index, segmentIndex, segmentDay: seg?.day ?? null, prio });
    }
  });
  if (!hits.length) return null;
  // Newest entry first (entries are newest-first); within one entry, rule priority decides.
  hits.sort((x, y) => x.segmentIndex - y.segmentIndex || x.prio - y.prio || x.index - y.index);
  const { prio: _p, ...best } = hits[0];
  return best;
}

export function classifyLostReason(notes: string, contextDay: number): ReasonHit<LostReason> | null {
  return classify(LOST_RULES, notes, contextDay);
}

const CHURN_RULES: Rule<ChurnReason>[] = [
  { reason: "Deceased", re: /deceased|passed away|client passed|\bdied\b/i },
  { reason: "Hospice", re: /hospice/i },
  { reason: "Moved to AL/facility", re: /assisted living|\b(?:to|into|in) al\b|went to al|\(al\)|\bfacility|memory care|nursing home|never came home/i },
  { reason: "Short-term/respite ended", re: /respite|short[- ]term/i },
  { reason: "Hospital/rehab", re: /hospital|rehab|\bsnf\b/i },
  { reason: "Chose another agency", re: /other (?:agency|company|provider)|another (?:agency|company|provider)|went with|chose another/i },
  { reason: "Cost", re: /no funds|have funds|insufficient funds|won'?t pay|\bcosts?\b/i },
  { reason: "Family taking over", re: /family (?:taking over|covering|is covering)|family and friends/i },
  { reason: "Dissatisfied", re: /dissatisf|not happy|unhappy|complain/i },
];

/** Churn reason from referral notes, only using entries written on/after the client's first shift. */
export function suggestChurnReason(notes: string, contextDay: number, firstShiftDay: number | null): ReasonHit<ChurnReason> | null {
  return classify(CHURN_RULES, notes, contextDay, firstShiftDay ?? undefined);
}

/** Latest dated entry on or before asOf (+1 day of slack). */
export function lastActivityDay(notes: string, contextDay: number, asOfDay: number): number | null {
  const segs = segmentNotes(notes, contextDay).filter((s) => s.day !== null && s.day <= asOfDay + 1);
  if (!segs.length) return null;
  return Math.max(...segs.map((s) => s.day as number));
}

export function newestSegmentDay(notes: string, contextDay: number): number | null {
  const segs = segmentNotes(notes, contextDay);
  const dated = segs.filter((s) => s.day !== null);
  return dated.length ? (dated[0].day as number) : null;
}
