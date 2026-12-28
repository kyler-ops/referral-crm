// Display formatting shared by server and client components.

export const money = (n: number | null | undefined, digits = 0) =>
  n == null || !Number.isFinite(n) ? "" : n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });

export const moneyCompact = (n: number | null | undefined) => {
  if (n == null || !Number.isFinite(n)) return "";
  const a = Math.abs(n);
  if (a >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (a >= 10_000) return `$${Math.round(n / 1000)}K`;
  if (a >= 1_000) return `$${(n / 1000).toFixed(1)}K`;
  return `$${Math.round(n)}`;
};

export const num = (n: number | null | undefined, digits = 0) =>
  n == null || !Number.isFinite(n) ? "" : n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const pct = (n: number | null | undefined, digits = 0) => (n == null || !Number.isFinite(n) ? "" : `${(n * 100).toFixed(digits)}%`);

/** "2026-10-11" -> "10/11/26" */
export const date = (iso: string | null | undefined) => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${Number(m)}/${Number(d)}/${y.slice(2)}`;
};

export const longDate = (iso: string | null | undefined) => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
};

export const monthLabel = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
};

export const time = (iso: string | null | undefined) => {
  if (!iso || iso.length < 16) return "";
  const h = Number(iso.slice(11, 13));
  const mi = iso.slice(14, 16);
  return `${((h + 11) % 12) + 1}:${mi}${h < 12 ? "a" : "p"}`;
};
