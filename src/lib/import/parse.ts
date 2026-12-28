// Parsers for the three exports. Pure: buffer in, typed rows out, plus a list
// of rows that were dropped and why (so nothing disappears silently).

import * as XLSX from "xlsx";
import { cellToIso, hoursBetween, parseTrackerDate } from "../domain/dates";
import { rawKey } from "../domain/seeds";

export type FileKind = "metrics" | "shifts" | "referrals";

export interface Dropped {
  row: number; // 1-based spreadsheet row
  reason: string;
  preview: string;
}

export interface ParseResult<T> {
  kind: FileKind;
  rows: T[];
  dropped: Dropped[];
  warnings: string[];
}

export function readSheetRows(buf: Buffer | Uint8Array): unknown[][] {
  const wb = XLSX.read(buf, { type: "buffer", cellDates: false });
  const ws = wb.Sheets["Export"] ?? wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });
}

const hkey = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9%]/g, "");

function findHeader(rows: unknown[][], required: string[]): { index: number; col: (name: string) => number } | null {
  const req = required.map(hkey);
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const keys = (rows[i] ?? []).map(hkey);
    if (req.every((r) => keys.includes(r))) return { index: i, col: (name: string) => keys.indexOf(hkey(name)) };
  }
  return null;
}

const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === "";
const str = (v: unknown) => (blank(v) ? null : String(v).trim());
const num = (v: unknown): number | null => {
  if (blank(v)) return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[$,%\s]/g, ""));
  return Number.isFinite(n) ? n : null;
};
const preview = (r: unknown[]) => r.filter((v) => !blank(v)).map(String).join(" | ").slice(0, 120);

/**
 * Split body rows into data vs. dropped. A row that fails `isData` at the end of
 * the sheet (blank spacer, "Applied filters:" footer) is a footer; one in the
 * middle is reported as a warning so it can't vanish unnoticed.
 */
function splitBody(rows: unknown[][], headerIndex: number, isData: (r: unknown[]) => boolean) {
  const body = rows.slice(headerIndex + 1);
  let lastData = -1;
  body.forEach((r, i) => {
    if (isData(r)) lastData = i;
  });
  const data: { r: unknown[]; rowNum: number }[] = [];
  const dropped: Dropped[] = [];
  const warnings: string[] = [];
  body.forEach((r, i) => {
    const rowNum = headerIndex + 2 + i;
    if (isData(r)) data.push({ r, rowNum });
    else if (i > lastData) dropped.push({ row: rowNum, reason: r.every(blank) ? "blank footer row" : "footer row", preview: preview(r) });
    else if (r.every(blank)) dropped.push({ row: rowNum, reason: "blank row", preview: "" });
    else {
      dropped.push({ row: rowNum, reason: "malformed row (missing key fields)", preview: preview(r) });
      warnings.push(`Row ${rowNum} skipped: missing key fields (${preview(r)})`);
    }
  });
  return { data, dropped, warnings };
}

// ---------------------------------------------------------------- metrics

export const METRICS_COLUMNS = [
  "Id", "Franchisee", "Last Name", "First Name", "Billed Hours", "Billing/ Hr", "Total Billing", "Caregiver Fees",
  "OvertureXL Fees", "Client Gross Margin", "Client Gross Margin %", "Payer Type", "Inservice Days", "Registry Days",
] as const;

export interface MetricsRow {
  overtureId: number;
  franchisee: string | null;
  lastName: string;
  firstName: string;
  billedHours: number;
  billingPerHr: number | null;
  totalBilling: number;
  caregiverFees: number | null;
  overtureFees: number | null;
  grossMargin: number | null;
  grossMarginPct: number | null;
  payerType: string | null;
  inserviceDays: number | null;
  registryDays: number | null;
}

export function parseMetrics(rows: unknown[][]): ParseResult<MetricsRow> {
  const h = findHeader(rows, ["Id", "Last Name", "First Name", "Total Billing"]);
  if (!h) throw new Error("Client Metrics: header row with Id / Last Name / First Name / Total Billing not found");
  const missing = METRICS_COLUMNS.filter((c) => h.col(c) < 0);
  const c = (r: unknown[], name: string) => (h.col(name) >= 0 ? r[h.col(name)] : null);
  const { data, dropped, warnings } = splitBody(rows, h.index, (r) => num(c(r, "Id")) !== null && !blank(c(r, "Last Name")));
  if (missing.length) warnings.unshift(`Missing columns (stored as blank): ${missing.join(", ")}`);
  const out = data.map(({ r }) => ({
    overtureId: num(c(r, "Id")) as number,
    franchisee: str(c(r, "Franchisee")),
    lastName: str(c(r, "Last Name")) ?? "",
    firstName: str(c(r, "First Name")) ?? "",
    billedHours: num(c(r, "Billed Hours")) ?? 0,
    billingPerHr: num(c(r, "Billing/ Hr")),
    totalBilling: num(c(r, "Total Billing")) ?? 0,
    caregiverFees: num(c(r, "Caregiver Fees")),
    overtureFees: num(c(r, "OvertureXL Fees")),
    grossMargin: num(c(r, "Client Gross Margin")),
    grossMarginPct: num(c(r, "Client Gross Margin %")),
    payerType: str(c(r, "Payer Type")),
    inserviceDays: num(c(r, "Inservice Days")),
    registryDays: num(c(r, "Registry Days")),
  }));
  const ids = new Set<number>();
  out.forEach((m) => {
    if (ids.has(m.overtureId)) warnings.push(`Duplicate client Id ${m.overtureId}`);
    ids.add(m.overtureId);
  });
  return { kind: "metrics", rows: out, dropped, warnings };
}

// ---------------------------------------------------------------- shifts

export interface ShiftRow {
  rowNum: number;
  franchisee: string | null;
  status: string;
  scheduledStart: string | null;
  actualStart: string | null;
  checkedInOut: string | null;
  scheduledEnd: string | null;
  actualEnd: string | null;
  dispositionDate: string | null;
  disposition: string | null;
  invoiceHold: string | null;
  caregiverName: string | null;
  clientName: string;
  actualHours: number | null;
  scheduledHours: number | null;
}

/** Some Shift Details exports list names as "Last, First"; store everything as "First Last". */
export function firstLast(name: string | null): string | null {
  if (name === null) return null;
  const n = name.replace(/\s+/g, " ").trim();
  const i = n.indexOf(",");
  return i < 0 ? n : `${n.slice(i + 1).trim()} ${n.slice(0, i).trim()}`.trim();
}

export function parseShifts(rows: unknown[][]): ParseResult<ShiftRow> & { asOf: string | null } {
  const h = findHeader(rows, ["Shift Status", "Scheduled Start", "Client Name"]);
  if (!h) throw new Error("Shift Details: header row with Shift Status / Scheduled Start / Client Name not found");
  const c = (r: unknown[], name: string) => (h.col(name) >= 0 ? r[h.col(name)] : null);
  const { data, dropped, warnings } = splitBody(rows, h.index, (r) => !blank(c(r, "Shift Status")) && !blank(c(r, "Client Name")) && cellToIso(c(r, "Scheduled Start")) !== null);
  const out: ShiftRow[] = data.map(({ r, rowNum }) => {
    const scheduledStart = cellToIso(c(r, "Scheduled Start"));
    const scheduledEnd = cellToIso(c(r, "Scheduled End"));
    const actualStart = cellToIso(c(r, "Actual Start"));
    const actualEnd = cellToIso(c(r, "Actual End"));
    const status = str(c(r, "Shift Status")) as string;
    const actualHours = status === "Completed" ? hoursBetween(actualStart, actualEnd) : null;
    return {
      rowNum,
      franchisee: str(c(r, "Franchisee")),
      status,
      scheduledStart,
      actualStart,
      checkedInOut: str(c(r, "Checked In/Out")),
      scheduledEnd,
      actualEnd,
      dispositionDate: cellToIso(c(r, "Disposition Date")),
      disposition: str(c(r, "Disposition")),
      invoiceHold: str(c(r, "Invoice Hold")),
      caregiverName: firstLast(str(c(r, "Caregiver Name"))),
      clientName: firstLast(str(c(r, "Client Name"))) as string,
      actualHours,
      scheduledHours: hoursBetween(scheduledStart, scheduledEnd),
    };
  });
  out.forEach((s) => {
    if (s.status === "Completed" && (s.actualHours === null || s.actualHours < 0))
      warnings.push(`Row ${s.rowNum}: completed shift for ${s.clientName} has missing/negative actual times; scheduled hours used`);
    if (s.status === "Completed" && (s.actualHours === null || s.actualHours < 0)) s.actualHours = s.scheduledHours;
  });
  // As-of = the latest *completed* actual start (in-progress "Checked In" shifts are today's work, not history).
  const completedStarts = out.filter((s) => s.status === "Completed" && s.actualStart).map((s) => s.actualStart as string);
  const asOf = completedStarts.length ? completedStarts.sort().at(-1)!.slice(0, 10) : null;
  return { kind: "shifts", rows: out, dropped, warnings, asOf };
}

// ---------------------------------------------------------------- referral tracker

export interface ReferralRow {
  rowNum: number;
  key: string;
  notes: string;
  source: string;
  dateRaw: string;
  date: string | null;
  name: string;
  phone: string;
  contact: string;
  address: string;
  city: string;
  flag: string;
  hourly: string;
}

function splitDelimited(text: string): string[][] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (text.includes("\t")) return lines.map((l) => l.split("\t"));
  // CSV: let SheetJS handle quoting.
  const wb = XLSX.read(text, { type: "string", raw: true });
  return XLSX.utils.sheet_to_json<string[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "", blankrows: true });
}

export function parseReferrals(buf: Buffer | Uint8Array, fileName: string): ParseResult<ReferralRow> {
  const isSheet = /\.xlsx?$/i.test(fileName);
  const grid: string[][] = isSheet
    ? readSheetRows(buf).map((r) => r.map((v, col) => (blank(v) ? "" : col === 2 && typeof v === "number" ? (cellToIso(v) ?? "").slice(0, 10) : String(v))))
    : splitDelimited(Buffer.from(buf).toString("utf8"));
  const dropped: Dropped[] = [];
  const warnings: string[] = [];
  const rows: ReferralRow[] = [];
  grid.forEach((cells, i) => {
    const r = cells.map((v) => (v ?? "").toString());
    if (r.every((v) => v.trim() === "")) return;
    // Tolerate a header row if someone adds one.
    if (i === 0 && /^(notes?|status)$/i.test(r[0]?.trim() ?? "") && /source/i.test(r[1] ?? "")) {
      dropped.push({ row: i + 1, reason: "header row", preview: r.join(" | ").slice(0, 120) });
      return;
    }
    while (r.length < 10) r.push("");
    let dateRaw = r[2].trim();
    // xlsx trackers give ISO dates
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateRaw)) dateRaw = `${dateRaw.slice(5, 7)}/${dateRaw.slice(8, 10)}/${dateRaw.slice(2, 4)}`;
    const date = parseTrackerDate(dateRaw);
    if (dateRaw && !date) warnings.push(`Row ${i + 1}: unreadable referral date "${dateRaw}"`);
    if (r.length > 10 && r.slice(10).some((v) => v.trim())) warnings.push(`Row ${i + 1}: extra columns beyond 10 kept in notes`);
    rows.push({
      rowNum: i + 1,
      key: "",
      notes: r[0].trim() + (r.length > 10 && r.slice(10).some((v) => v.trim()) ? ` [extra: ${r.slice(10).join(" ").trim()}]` : ""),
      source: r[1].replace(/\s+/g, " ").trim(),
      dateRaw,
      date,
      name: r[3].replace(/\s+/g, " ").trim(),
      phone: r[4].trim(),
      contact: r[5].trim(),
      address: r[6].trim(),
      city: r[7].trim(),
      flag: r[8].trim(),
      hourly: r[9].trim(),
    });
  });
  assignKeys(rows);
  return { kind: "referrals", rows, dropped, warnings };
}

/**
 * Stable identity for a tracker row (there is no ID column): name + referral date,
 * widened with source and then phone only when needed to stay unique.
 */
export function assignKeys(rows: ReferralRow[]) {
  const ident = (r: ReferralRow) => rawKey(r.name) || `phone:${r.phone.replace(/\D/g, "")}` || `row:${r.rowNum}`;
  const k1 = (r: ReferralRow) => `${ident(r)}|${r.date ?? r.dateRaw}`;
  const count = new Map<string, number>();
  rows.forEach((r) => count.set(k1(r), (count.get(k1(r)) ?? 0) + 1));
  const used = new Set<string>();
  rows.forEach((r) => {
    let k = k1(r);
    if ((count.get(k) ?? 0) > 1) k = `${k}|${rawKey(r.source)}`;
    let n = 2;
    const base = k;
    while (used.has(k)) k = `${base}#${n++}`;
    used.add(k);
    r.key = k;
  });
}

// ---------------------------------------------------------------- detection

export function detectKind(buf: Buffer | Uint8Array, fileName: string): FileKind {
  if (/\.(txt|tsv|csv)$/i.test(fileName)) return "referrals";
  const rows = readSheetRows(buf);
  if (findHeader(rows, ["Id", "Last Name", "Total Billing"])) return "metrics";
  if (findHeader(rows, ["Shift Status", "Client Name"])) return "shifts";
  return "referrals";
}
