// Date helpers. Everything here works in *wall-clock* time: OvertureXL exports
// local times with no zone, and we never want DST to add or drop an hour.
// Dates are "YYYY-MM-DD", timestamps are "YYYY-MM-DDTHH:MM:SS".
// A "day number" is days since 1970-01-01 and is what we do arithmetic on.

const MS_PER_DAY = 86_400_000;
const EXCEL_EPOCH_OFFSET = 25569; // serial for 1970-01-01

export const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

export function ymdToDay(y: number, m: number, d: number): number {
  return Math.round(Date.UTC(y, m - 1, d) / MS_PER_DAY);
}

export function dayToIso(day: number): string {
  const dt = new Date(day * MS_PER_DAY);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function isoToDay(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return ymdToDay(y, m, d);
}

export function isValidYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Excel serial (days since 1899-12-30, fractional = time of day) -> wall-clock ISO timestamp. */
export function serialToIso(serial: number): string {
  // Round to the nearest second to absorb float noise like .9999999.
  const totalSec = Math.round(serial * 86400);
  const days = Math.floor(totalSec / 86400);
  const sec = totalSec - days * 86400;
  const date = dayToIso(days - EXCEL_EPOCH_OFFSET);
  return `${date}T${pad(Math.floor(sec / 3600))}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
}

/** Wall-clock ISO timestamp -> fractional day number (for duration math). */
export function isoToDayFrac(iso: string): number {
  const day = isoToDay(iso);
  const t = iso.length > 10 ? iso.slice(11) : "00:00:00";
  const [h, mi, s] = t.split(":").map(Number);
  return day + ((h || 0) * 3600 + (mi || 0) * 60 + (s || 0)) / 86400;
}

function isoToSeconds(iso: string): number {
  const t = iso.length > 10 ? iso.slice(11) : "00:00:00";
  const [h, mi, s] = t.split(":").map(Number);
  return isoToDay(iso) * 86400 + (h || 0) * 3600 + (mi || 0) * 60 + (s || 0);
}

/** Wall-clock duration in hours (integer-second math, so 8:00-16:00 is exactly 8). */
export function hoursBetween(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  return (isoToSeconds(endIso) - isoToSeconds(startIso)) / 3600;
}

/**
 * Coerce a spreadsheet cell into a wall-clock ISO timestamp.
 * Accepts Excel serials (xlsx), JS Dates (if a caller used cellDates), and
 * common text forms ("10/11/2026 7:54 PM", "2026-10-11 19:54").
 */
export function cellToIso(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" && Number.isFinite(v)) return serialToIso(v);
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}T${pad(v.getHours())}:${pad(v.getMinutes())}:${pad(v.getSeconds())}`;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    return `${m[1]}-${m[2]}-${m[3]}T${pad(Number(m[4] ?? 0))}:${m[5] ?? "00"}:${pad(Number(m[6] ?? 0))}`;
  }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?)?$/);
  if (m) {
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    let h = Number(m[4] ?? 0);
    const ap = m[7]?.toLowerCase();
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (!isValidYmd(y, Number(m[1]), Number(m[2]))) return null;
    return `${y}-${pad(Number(m[1]))}-${pad(Number(m[2]))}T${pad(h)}:${m[5] ?? "00"}:${pad(Number(m[6] ?? 0))}`;
  }
  return null;
}

/** Tracker referral_date: "MM/DD/YY" (also tolerates M/D/YYYY). Returns ISO date or null. */
export function parseTrackerDate(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m) return null;
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  const mo = Number(m[1]);
  const d = Number(m[2]);
  return isValidYmd(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
}

/**
 * Notes write dates as "M/D" with no year. Pick the year so the date lands on or
 * after (context - lookbackDays): notes are written after the referral arrives,
 * and follow-ups point forward ("CHECK BACK IN JAN" written in Oct = next Jan).
 */
export function inferYear(month: number, day: number, contextDay: number, lookbackDays = 45): number | null {
  const ctxYear = Number(dayToIso(contextDay).slice(0, 4));
  for (const y of [ctxYear - 1, ctxYear, ctxYear + 1]) {
    if (!isValidYmd(y, month, day)) continue;
    if (ymdToDay(y, month, day) >= contextDay - lookbackDays) return y;
  }
  return null;
}

export function monthIndex(token: string): number | null {
  const t = token.toLowerCase().replace(/\./g, "");
  const i = MONTHS.findIndex((m) => t.startsWith(m));
  return i >= 0 ? i + 1 : null;
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${Number(m)}/${Number(d)}/${y.slice(2)}`;
}

/** Monday-based ISO week start for a day number. */
export function weekStart(day: number): number {
  const dow = (day + 3) % 7; // 1970-01-01 was a Thursday; Monday -> 0
  return day - ((dow + 7) % 7);
}
