// Shared constants (safe for browser code). Client-name seed lists live in
// ownerSeeds.ts, which is server-only.

export const rawKey = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();

export const DEFAULT_SETTINGS = {
  active_days: 14,
  churn_days: 21,
  at_risk_window_days: 28,
  at_risk_drop_pct: 40,
  at_risk_cancels: 3,
  cancel_window_days: 14,
  auto_accept: 0.92,
  review_min: 0.55,
  proximity_days: 7,
  stale_referral_days: 60,
  recent_activity_days: 14,
  hours_diff_pct: 5,
  projection_days: 30,
} as const;
export type Settings = { -readonly [K in keyof typeof DEFAULT_SETTINGS]: number };

export const SETTING_LABELS: Record<keyof Settings, string> = {
  active_days: "Active: completed shift within N days",
  churn_days: "Churned: no completed shift in N+ days (and nothing scheduled)",
  at_risk_window_days: "At risk: comparison window (days)",
  at_risk_drop_pct: "At risk: scheduled hours drop vs trailing window (%)",
  at_risk_cancels: "At risk: client cancellations in window",
  cancel_window_days: "At risk: cancellation window (days)",
  auto_accept: "Name match: auto-accept confidence (0-1)",
  review_min: "Name match: minimum confidence to suggest (0-1)",
  proximity_days: "Name match: start-date proximity (days)",
  stale_referral_days: "Referral: no activity for N days = lost (unreachable)",
  recent_activity_days: "Referral: activity within N days keeps it open",
  hours_diff_pct: "Data quality: actual vs billed hours difference (%)",
  projection_days: "Projected revenue window (days)",
};
