"use client";
// Dense sortable/filterable table with CSV export. Columns are defined by the
// caller (client components), rows are plain objects from the server.

import { useMemo, useState, type ReactNode } from "react";

export interface Column<T> {
  key: string;
  header: string;
  value: (row: T) => string | number | null | undefined;
  render?: (row: T) => ReactNode;
  align?: "left" | "right" | "center";
  width?: string;
  title?: string;
  /** include in CSV (default true) */
  csv?: boolean;
  /** column offers a dropdown filter of its distinct values */
  facet?: boolean;
  defaultHidden?: boolean;
}

interface Props<T> {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  csvName: string;
  initialSort?: { key: string; dir: "asc" | "desc" };
  onRowClick?: (row: T) => void;
  rowClass?: (row: T) => string;
  toolbar?: ReactNode;
  maxHeight?: string;
  search?: boolean;
  footer?: ReactNode;
  expandable?: (row: T) => ReactNode | null;
  empty?: string;
}

function toCsv<T>(rows: T[], cols: Column<T>[]) {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.map((c) => esc(c.header)).join(","), ...rows.map((r) => cols.map((c) => esc(c.value(r))).join(","))].join("\n");
}

export function downloadCsv(name: string, csv: string) {
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${name}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function DataTable<T>({ rows, columns, rowKey, csvName, initialSort, onRowClick, rowClass, toolbar, maxHeight, search = true, footer, expandable, empty }: Props<T>) {
  const [sort, setSort] = useState(initialSort ?? null);
  const [q, setQ] = useState("");
  const [facets, setFacets] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Set<string | number>>(new Set());

  const facetCols = columns.filter((c) => c.facet);
  const facetOptions = useMemo(
    () => Object.fromEntries(facetCols.map((c) => [c.key, [...new Set(rows.map((r) => String(c.value(r) ?? "")))].filter(Boolean).sort()])),
    [rows, facetCols],
  );

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = rows.filter((r) => {
      for (const [k, v] of Object.entries(facets)) {
        if (!v) continue;
        const col = columns.find((c) => c.key === k)!;
        if (String(col.value(r) ?? "") !== v) return false;
      }
      if (!needle) return true;
      return columns.some((c) => String(c.value(r) ?? "").toLowerCase().includes(needle));
    });
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col) {
        out = [...out].sort((a, b) => {
          const va = col.value(a);
          const vb = col.value(b);
          const na = va === null || va === undefined || va === "";
          const nb = vb === null || vb === undefined || vb === "";
          if (na && nb) return 0;
          if (na) return 1; // blanks always last
          if (nb) return -1;
          const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true });
          return sort.dir === "asc" ? cmp : -cmp;
        });
      }
    }
    return out;
  }, [rows, columns, q, facets, sort]);

  const csvCols = columns.filter((c) => c.csv !== false);

  return (
    <div className="rounded-lg border border-line bg-surface">
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        {search && (
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search…"
            className="h-7 w-52 rounded-md border border-line bg-surface px-2 text-[13px] outline-none focus:border-accent"
          />
        )}
        {facetCols.map((c) => (
          <select
            key={c.key}
            value={facets[c.key] ?? ""}
            onChange={(e) => setFacets({ ...facets, [c.key]: e.target.value })}
            className="h-7 rounded-md border border-line bg-surface px-1.5 text-[13px]"
            aria-label={`Filter ${c.header}`}
          >
            <option value="">All {c.header.toLowerCase()}</option>
            {facetOptions[c.key].map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        ))}
        {toolbar}
        <span className="ml-auto text-xs text-muted num">
          {shown.length === rows.length ? `${rows.length} rows` : `${shown.length} of ${rows.length}`}
        </span>
        <button onClick={() => downloadCsv(csvName, toCsv(shown, csvCols))} className="h-7 rounded-md border border-line px-2 text-xs text-ink-2 hover:bg-surface-2">
          Export CSV
        </button>
      </div>
      <div className="overflow-auto" style={{ maxHeight }}>
        <table className="w-full border-collapse text-[12.5px]">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr>
              {expandable && <th className="w-6 border-b border-line" />}
              {columns.map((c) => (
                <th
                  key={c.key}
                  title={c.title}
                  onClick={() => setSort(sort?.key === c.key ? { key: c.key, dir: sort.dir === "asc" ? "desc" : "asc" } : { key: c.key, dir: c.align === "right" ? "desc" : "asc" })}
                  className={`cursor-pointer select-none whitespace-nowrap border-b border-line px-2.5 py-1.5 font-medium text-ink-2 hover:text-ink ${c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left"}`}
                  style={{ width: c.width }}
                >
                  {c.header}
                  <span className="ml-0.5 inline-block w-2 text-muted">{sort?.key === c.key ? (sort.dir === "asc" ? "▲" : "▼") : ""}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={columns.length + (expandable ? 1 : 0)} className="px-3 py-6 text-center text-muted">
                  {empty ?? "Nothing to show."}
                </td>
              </tr>
            )}
            {shown.map((r) => {
              const k = rowKey(r);
              const detail = expandable ? expandable(r) : null;
              const isOpen = open.has(k);
              return (
                <FragmentRow key={k}>
                  <tr
                    onClick={onRowClick ? () => onRowClick(r) : detail ? () => setOpen((s) => toggle(s, k)) : undefined}
                    className={`border-b border-line last:border-0 ${onRowClick || detail ? "cursor-pointer hover:bg-surface-2" : ""} ${rowClass?.(r) ?? ""}`}
                  >
                    {expandable && <td className="pl-2 text-muted">{detail ? (isOpen ? "▾" : "▸") : ""}</td>}
                    {columns.map((c) => (
                      <td key={c.key} className={`whitespace-nowrap px-2.5 py-1.5 align-top ${c.align === "right" ? "text-right num" : c.align === "center" ? "text-center" : ""}`}>
                        {c.render ? c.render(r) : (c.value(r) ?? "")}
                      </td>
                    ))}
                  </tr>
                  {detail && isOpen && (
                    <tr className="border-b border-line bg-page">
                      <td colSpan={columns.length + 1} className="p-0">
                        {detail}
                      </td>
                    </tr>
                  )}
                </FragmentRow>
              );
            })}
          </tbody>
          {footer && <tfoot className="sticky bottom-0 bg-surface">{footer}</tfoot>}
        </table>
      </div>
    </div>
  );
}

function toggle<K>(s: Set<K>, k: K) {
  const n = new Set(s);
  if (n.has(k)) n.delete(k);
  else n.add(k);
  return n;
}

function FragmentRow({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
