// Synthetic fixtures (fake names only, no real PII).
import * as XLSX from "xlsx";
import { ymdToDay } from "../src/lib/domain/dates";

export const serial = (y: number, m: number, d: number, h = 0, min = 0) => ymdToDay(y, m, d) + 25569 + (h * 60 + min) / 1440;

export function xlsxBuffer(rows: unknown[][], sheet = "Export"): Buffer {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export const METRICS_HEADER = ["Id", "Franchisee", "Last Name", "First Name", "Billed Hours", "Billing/ Hr", "Total Billing", "Caregiver Fees", "OvertureXL Fees", "Client Gross Margin", "Client Gross Margin %", "Payer Type", "Inservice Days", "Registry Days"];
export const SHIFT_HEADER = ["Franchisee", "Shift Status", "Scheduled Start", "Actual Start", "Checked In/Out", "Scheduled End", "Actual End", "Disposition Date", "Disposition", "Invoice Hold", "Caregiver Name", "Client Name"];

export function metricsRow(id: number, first: string, last: string, hours: number, rate: number, payer = "Private Pay") {
  const total = +(hours * rate).toFixed(2);
  const cg = +(total * 0.62).toFixed(2);
  const fee = +(total * 0.03).toFixed(2);
  return [id, "Test Franchise", last, first, hours, rate, total, cg, fee, +(total - cg - fee).toFixed(2), (total - cg - fee) / total, payer, 100, 100];
}

export function metricsFile(rows: unknown[][]) {
  return xlsxBuffer([METRICS_HEADER, ...rows, [], ["Applied filters:\nRange is Cal Year\nPeriod is To Date"]]);
}

/** A completed shift: [y,m,d,startHour,hours] */
export function shift(status: string, client: string, caregiver: string, y: number, m: number, d: number, startH: number, hours: number, actual = status === "Completed") {
  const s = serial(y, m, d, startH);
  const e = s + hours / 24;
  return ["Test Franchise", status, s, actual ? s : null, actual ? "Checked-in + Out" : null, e, actual ? e : null, null, "No", "No", caregiver, client];
}

export function shiftsFile(rows: unknown[][]) {
  return xlsxBuffer([SHIFT_HEADER, ...rows, [], ["Applied filters:\nShift Date is Start"]]);
}

/** Tracker row in column order: notes, source, date, name, phone, contact, address, city, flag, hourly */
export function trackerText(rows: string[][]) {
  return Buffer.from(rows.map((r) => r.join("\t")).join("\n"), "utf8");
}
