// Referral -> client matching. Pure function: the caller supplies clients (with
// their first shift), aliases, seeds and stored decisions; we return accepted
// links and review-queue suggestions, each with evidence text.
//
// Pass 1 decides accepted links (manual decisions, aliases, safe auto-matches).
// Pass 2 builds suggestions; "date only" suggestions only consider clients that
// no referral has claimed, so they point at genuinely unexplained starts.

import { fmtDate, dayToIso } from "./dates";
import { nameCandidates, personKey, scoreCandidate, type NameCandidate } from "./names";
import { rawKey } from "./seeds";

export interface ProbableSeed {
  name: string;
  sourceIncludes?: string;
  contactIncludes?: string;
  client: string;
  evidence: string;
}

export interface MatchClient {
  id: number;
  first: string;
  last: string;
  name: string;
  /** first completed shift, else first future scheduled shift (day number) */
  startDay: number | null;
  startKind: "completed" | "scheduled" | "none";
}

export interface MatchReferral {
  key: string;
  name: string;
  contact: string | null;
  source: string | null;
  referralDay: number | null;
  statedStart: { day: number; precision: "day" | "month"; phrase: string } | null;
  hasLostSignal: boolean;
}

export interface Decision {
  clientId: number | null; // null with status 'no_client'
  status: "accepted" | "rejected" | "no_client";
}

export interface MatchSettings {
  auto_accept: number;
  review_min: number;
  proximity_days: number;
}

export type MatchSource = "seed" | "manual" | "auto" | "seed-probable" | "suggested";

export interface MatchLink {
  clientId: number;
  confidence: number;
  source: MatchSource;
  evidence: string;
}

export interface MatchResult {
  key: string;
  accepted: MatchLink[];
  suggestions: MatchLink[];
  noClient: boolean;
}

interface Scored extends MatchLink {
  firstOk: boolean;
  exact: boolean;
  dateConfirmed: boolean;
  candidate: NameCandidate | null;
}

function dateSignal(r: MatchReferral, c: MatchClient, proximity: number): { bonus: number; text: string; confirmed: boolean; stated: boolean } {
  if (c.startDay === null) return { bonus: 0, text: "client has no shifts", confirmed: false, stated: false };
  const startTxt = `${c.startKind === "completed" ? "first shift" : "first scheduled shift"} ${fmtDate(dayToIso(c.startDay))}`;
  if (r.statedStart) {
    const delta = Math.abs(r.statedStart.day - c.startDay);
    const said = `notes "${r.statedStart.phrase}"`;
    if (r.statedStart.precision === "month") {
      const same = dayToIso(r.statedStart.day).slice(0, 7) === dayToIso(c.startDay).slice(0, 7);
      return same
        ? { bonus: 0.08, text: `${said}; ${startTxt} (same month)`, confirmed: false, stated: true }
        : { bonus: -0.05, text: `${said}; ${startTxt}`, confirmed: false, stated: true };
    }
    if (delta <= 2) return { bonus: 0.3, text: `${said}; ${startTxt} (${delta === 0 ? "same day" : `${delta}d apart`})`, confirmed: true, stated: true };
    if (delta <= proximity) return { bonus: 0.2, text: `${said}; ${startTxt} (${delta}d apart)`, confirmed: true, stated: true };
    if (delta > 60) return { bonus: -0.1, text: `${said}; ${startTxt} (${delta}d apart)`, confirmed: false, stated: true };
    return { bonus: 0, text: `${said}; ${startTxt} (${delta}d apart)`, confirmed: false, stated: true };
  }
  if (r.referralDay !== null) {
    const lag = c.startDay - r.referralDay;
    const t = `referred ${fmtDate(dayToIso(r.referralDay))}; ${startTxt}`;
    if (lag < -30) return { bonus: -0.15, text: `${t} (client started ${-lag}d before referral)`, confirmed: false, stated: false };
    if (lag >= -14 && lag <= 60) return { bonus: 0.05, text: `${t} (${lag}d later)`, confirmed: true, stated: false };
    if (lag > 180) return { bonus: -0.1, text: `${t} (${lag}d later)`, confirmed: false, stated: false };
    return { bonus: 0, text: `${t} (${lag}d later)`, confirmed: false, stated: false };
  }
  return { bonus: 0, text: startTxt, confirmed: false, stated: false };
}

/** Name-based scores (plus date signal) for every client worth considering. */
function scoreByName(r: MatchReferral, clients: MatchClient[], s: MatchSettings): Scored[] {
  const cands = nameCandidates(r.name, r.contact);
  const best = new Map<number, Scored>();
  for (const c of clients) {
    for (const cand of cands) {
      const { score, firstOk } = scoreCandidate(cand, c);
      if (score < 0.4) continue;
      const d = dateSignal(r, c, s.proximity_days);
      // A different first name (e.g. a daughter named in the tracker vs. the parent in OvertureXL) is a relative, not the client:
      // only worth suggesting when the stated start date lines up.
      if (cand.kind === "full" && !firstOk && !(d.confirmed && d.stated)) continue;
      const confidence = Math.max(0, Math.min(1, score + d.bonus));
      const exact = cand.kind === "full" && personKey(cand.first, cand.last).replace(/\s/g, "") === personKey(c.first, c.last).replace(/\s/g, "");
      const label = cand.kind === "full" ? `name ${(score * 100).toFixed(0)}%` : cand.kind === "last" ? `surname only ${(score * 100).toFixed(0)}%` : `first name only`;
      const sc: Scored = { clientId: c.id, confidence, source: "suggested", evidence: `${label}; ${d.text}`, firstOk, exact, dateConfirmed: d.confirmed, candidate: cand };
      const prev = best.get(c.id);
      if (!prev || sc.confidence > prev.confidence) best.set(c.id, sc);
    }
  }
  return [...best.values()].sort((a, b) => b.confidence - a.confidence);
}

/** Date only: the referral says when service starts and an unclaimed client started within 3 days. */
function scoreByDate(r: MatchReferral, clients: MatchClient[], claimed: Set<number>, s: MatchSettings): Scored[] {
  if (!r.statedStart || r.statedStart.precision !== "day") return [];
  const near = clients.filter((c) => c.startDay !== null && !claimed.has(c.id) && Math.abs((c.startDay as number) - r.statedStart!.day) <= 3);
  return near.map((c) => {
    const d = dateSignal(r, c, s.proximity_days);
    return {
      clientId: c.id,
      confidence: near.length === 1 ? 0.5 : 0.4,
      source: "suggested" as const,
      evidence: `date only (no name overlap); ${d.text}${near.length > 1 ? `; ${near.length} unattributed clients started that week` : ""}`,
      firstOk: false,
      exact: false,
      dateConfirmed: true,
      candidate: null,
    };
  });
}

function probableFor(r: MatchReferral, seeds: ProbableSeed[]) {
  return seeds.filter(
    (p) =>
      rawKey(p.name) === rawKey(r.name) &&
      (!p.sourceIncludes || rawKey(r.source).includes(p.sourceIncludes)) &&
      (!p.contactIncludes || rawKey(r.contact).includes(p.contactIncludes)),
  );
}

export function matchReferrals(
  referrals: MatchReferral[],
  clients: MatchClient[],
  aliases: Map<string, { clientId: number; source: "seed" | "manual" | "auto" }>,
  decisions: Map<string, Decision[]>,
  settings: MatchSettings,
  probableSeeds: ProbableSeed[] = [],
): MatchResult[] {
  const byName = new Map(clients.map((c) => [personKey(c.first, c.last), c]));

  // ---------- pass 1: accepted links
  const work = referrals.map((r) => {
    const dec = decisions.get(r.key) ?? [];
    const rejected = new Set(dec.filter((d) => d.status === "rejected").map((d) => d.clientId));
    const noClient = dec.some((d) => d.status === "no_client");
    const accepted: MatchLink[] = dec
      .filter((d) => d.status === "accepted" && d.clientId !== null)
      .map((d) => ({ clientId: d.clientId as number, confidence: 1, source: "manual" as const, evidence: "accepted in review" }));
    const alias = aliases.get(rawKey(r.name));
    if (alias && !rejected.has(alias.clientId) && !accepted.some((a) => a.clientId === alias.clientId)) {
      accepted.push({ clientId: alias.clientId, confidence: 1, source: alias.source, evidence: `alias "${r.name}" (${alias.source})` });
    }
    const probable = noClient ? [] : probableFor(r, probableSeeds);
    const scored = noClient ? [] : scoreByName(r, clients, settings).filter((x) => !rejected.has(x.clientId));
    if (!noClient && !accepted.length && !probable.length) {
      const top = scored[0];
      // Auto-accept only when identity is clear:
      //  - identical full name (same person; odd dates become a data-quality flag), or
      //  - high confidence + compatible first name (nickname/typo) + nothing contradicting.
      const autoOk =
        top?.candidate?.kind === "full" &&
        (top.exact
          ? top.confidence >= settings.auto_accept - 0.15
          : top.firstOk && top.confidence >= settings.auto_accept && (top.dateConfirmed || !r.hasLostSignal));
      if (autoOk) accepted.push({ clientId: top.clientId, confidence: top.confidence, source: "auto", evidence: top.evidence });
    }
    return { r, accepted, rejected, noClient, probable, scored, demoted: [] as MatchLink[] };
  });

  // Two referrals auto-claiming one client: keep a clear winner, send the rest to review.
  const claims = new Map<number, { w: (typeof work)[number]; link: MatchLink }[]>();
  work.forEach((w) => w.accepted.filter((a) => a.source === "auto").forEach((link) => claims.set(link.clientId, [...(claims.get(link.clientId) ?? []), { w, link }])));
  for (const arr of claims.values()) {
    const clientId = arr[0].link.clientId;
    const firm = work.some((w) => w.accepted.some((a) => a.source !== "auto" && a.clientId === clientId));
    const sorted = [...arr].sort((a, b) => b.link.confidence - a.link.confidence);
    const clearWinner = !firm && (sorted.length === 1 || sorted[0].link.confidence - sorted[1].link.confidence >= 0.1);
    sorted.forEach(({ w, link }, i) => {
      if (clearWinner && i === 0) return;
      w.accepted = w.accepted.filter((a) => a !== link);
      w.demoted.push({ ...link, source: "suggested", evidence: `${link.evidence} | another referral also matches this client` });
    });
  }
  const claimed = new Set(work.flatMap((w) => w.accepted.map((a) => a.clientId)));

  // ---------- pass 2: review-queue suggestions (only for referrals with no accepted link)
  return work.map((w) => {
    const suggestions: MatchLink[] = [...w.demoted];
    if (!w.accepted.length && !w.noClient) {
      for (const p of w.probable) {
        const c = byName.get(personKey(p.client));
        if (!c || w.rejected.has(c.id)) continue;
        const algo = w.scored.find((x) => x.clientId === c.id) ?? scoreByDate(w.r, [c], new Set(), settings)[0];
        suggestions.push({
          clientId: c.id,
          confidence: Math.max(algo?.confidence ?? 0, 0.6),
          source: "seed-probable",
          evidence: `owner list: ${p.evidence} | algorithm: ${algo ? algo.evidence : "no independent signal"}`,
        });
      }
      const pool = [...w.scored, ...(w.scored.some((x) => x.confidence >= 0.5) ? [] : scoreByDate(w.r, clients, claimed, settings))];
      for (const x of pool) {
        if (suggestions.some((sg) => sg.clientId === x.clientId) || w.rejected.has(x.clientId)) continue;
        if (x.confidence < settings.review_min && x.candidate !== null) continue;
        if (suggestions.length >= 4) break;
        suggestions.push({ clientId: x.clientId, confidence: x.confidence, source: "suggested", evidence: x.evidence });
      }
    }
    return { key: w.r.key, accepted: w.accepted, suggestions, noClient: w.noClient };
  });
}
