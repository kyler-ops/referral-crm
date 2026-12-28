// Client and referral status rules. All "recent" windows key off the data
// as-of day (latest completed shift), never the system clock.

import { dayToIso, fmtDate } from "./dates";
import {
  classifyLostReason,
  lastActivityDay,
  newestSegmentDay,
  parseFollowUp,
  type FollowUp,
  type LostReason,
} from "./notes";
import type { Settings } from "./seeds";

export const CLIENT_STATUSES = ["Active", "At risk", "Lapsing", "Churned", "Scheduled, not started", "Never started"] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

export interface ShiftLite {
  status: string;
  day: number; // scheduled start day
  actualHours: number | null;
  scheduledHours: number | null;
}

export interface ClientStatusResult {
  status: ClientStatus;
  why: string;
  firstCompletedDay: number | null;
  lastCompletedDay: number | null;
  completedCount: number;
  futureCount: number;
  trailingHours: number;
  nextHours: number;
  recentClientCancels: number;
}

/** Scheduled after the as-of day, or checked in (in progress) on/after it. */
export const isFuture = (s: ShiftLite, asOf: number) =>
  (s.status === "Scheduled" && s.day > asOf) || (s.status === "Checked In" && s.day >= asOf);

export function deriveClientStatus(shifts: ShiftLite[], asOf: number, st: Settings): ClientStatusResult {
  const completed = shifts.filter((s) => s.status === "Completed" && s.day <= asOf);
  const future = shifts.filter((s) => isFuture(s, asOf));
  const days = completed.map((s) => s.day);
  const firstCompletedDay = days.length ? Math.min(...days) : null;
  const lastCompletedDay = days.length ? Math.max(...days) : null;
  const w = st.at_risk_window_days;
  const trailingHours = completed.filter((s) => s.day > asOf - w).reduce((a, s) => a + (s.actualHours ?? 0), 0);
  const nextHours = future.filter((s) => s.day <= asOf + w).reduce((a, s) => a + (s.scheduledHours ?? 0), 0);
  const recentClientCancels = shifts.filter((s) => s.status === "Client Canceled" && s.day <= asOf && s.day > asOf - st.cancel_window_days).length;
  const base = { firstCompletedDay, lastCompletedDay, completedCount: completed.length, futureCount: future.length, trailingHours, nextHours, recentClientCancels };

  if (!completed.length) {
    if (future.length) return { ...base, status: "Scheduled, not started", why: `${future.length} future shifts, none completed yet` };
    return { ...base, status: "Never started", why: shifts.length ? `${shifts.length} shifts, all canceled/unfilled` : "no shifts" };
  }
  const since = asOf - (lastCompletedDay as number);
  const active = since <= st.active_days || future.length > 0;
  if (active) {
    const drop = trailingHours > 0 && nextHours <= trailingHours * (1 - st.at_risk_drop_pct / 100);
    const cancels = recentClientCancels >= st.at_risk_cancels;
    if (drop || cancels) {
      const parts = [];
      if (drop) parts.push(`next ${w}d scheduled ${nextHours.toFixed(1)}h vs last ${w}d ${trailingHours.toFixed(1)}h`);
      if (cancels) parts.push(`${recentClientCancels} client cancellations in last ${st.cancel_window_days}d`);
      return { ...base, status: "At risk", why: parts.join("; ") };
    }
    return { ...base, status: "Active", why: future.length ? `${future.length} future shifts` : `last shift ${since}d ago` };
  }
  if (since >= st.churn_days) return { ...base, status: "Churned", why: `last shift ${fmtDate(dayToIso(lastCompletedDay as number))} (${since}d ago), nothing scheduled` };
  return { ...base, status: "Lapsing", why: `last shift ${since}d ago, nothing scheduled (churns at ${st.churn_days}d)` };
}

// ---------------------------------------------------------------- referrals

export const REFERRAL_STATUSES = ["Converted", "Scheduled", "Open", "Lost"] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

export interface ReferralStatusInput {
  notes: string;
  contextDay: number; // referral date, or a fallback, for reading M/D years
  referralDay?: number | null;
  statedStartDay?: number | null;
  asOf: number;
  linked: { completedCount: number; futureCount: number }[];
  settings: Settings;
}

export interface ReferralStatusResult {
  status: ReferralStatus;
  lostReason: LostReason | null;
  evidence: string | null;
  followUp: FollowUp | null;
  lastActivityDay: number | null;
}

const HARD_STOPS: LostReason[] = ["Do not contact", "Deceased", "Hospice"];

export function deriveReferralStatus(i: ReferralStatusInput): ReferralStatusResult {
  const followUp = parseFollowUp(i.notes, i.contextDay);
  // Last activity: newest dated note entry, the referral date, or a stated start that has passed.
  const signals = [lastActivityDay(i.notes, i.contextDay, i.asOf), i.referralDay ?? null, i.statedStartDay != null && i.statedStartDay <= i.asOf ? i.statedStartDay : null].filter((d): d is number => d !== null);
  const lastAct = signals.length ? Math.max(...signals) : i.contextDay;
  const base = { followUp, lastActivityDay: lastAct };

  if (i.linked.some((l) => l.completedCount > 0)) return { ...base, status: "Converted", lostReason: null, evidence: null };
  if (i.linked.some((l) => l.futureCount > 0)) return { ...base, status: "Scheduled", lostReason: null, evidence: null };

  const hit = classifyLostReason(i.notes, i.contextDay);
  if (i.linked.length) {
    // Matched to a client who never had a completed or future shift: canceled before start.
    return { ...base, status: "Lost", lostReason: hit?.reason ?? "Not ready / declined", evidence: hit ? `"${hit.phrase}"` : "client canceled every scheduled shift" };
  }
  const upcoming = followUp && followUp.day >= i.asOf;
  if (hit && HARD_STOPS.includes(hit.reason)) return { ...base, status: "Lost", lostReason: hit.reason, evidence: `"${hit.phrase}"` };
  if (upcoming) return { ...base, status: "Open", lostReason: null, evidence: hit ? `note mentions "${hit.phrase}" but follow-up is scheduled` : null };
  if (hit) {
    const newest = newestSegmentDay(i.notes, i.contextDay);
    const recentLaterEntry = hit.segmentIndex > 0 && newest !== null && newest >= i.asOf - i.settings.recent_activity_days;
    if (recentLaterEntry) return { ...base, status: "Open", lostReason: null, evidence: `newer activity ${fmtDate(dayToIso(newest as number))} after "${hit.phrase}"` };
    return { ...base, status: "Lost", lostReason: hit.reason, evidence: `"${hit.phrase}"` };
  }
  if (lastAct < i.asOf - i.settings.stale_referral_days) {
    return { ...base, status: "Lost", lostReason: "Unreachable", evidence: `no activity since ${fmtDate(dayToIso(lastAct))} (${i.asOf - lastAct}d; stale after ${i.settings.stale_referral_days}d)` };
  }
  return { ...base, status: "Open", lostReason: null, evidence: null };
}
