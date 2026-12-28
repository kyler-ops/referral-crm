"use client";
import { useState } from "react";
import { DataTable, type Column } from "@/components/DataTable";
import { Seg } from "@/components/charts/RevenueChart";
import type { RankRow } from "@/lib/model/stats";
import { date, money, num, pct } from "@/lib/format";

type Level = "people" | "orgs" | "channels";

function Trend({ r }: { r: RankRow }) {
  const d = r.last90 - r.prior90;
  const arrow = d > 0 ? "▲" : d < 0 ? "▼" : "–";
  const tone = d > 0 ? "text-good" : d < 0 ? "text-critical" : "text-muted";
  return (
    <span className="whitespace-nowrap num" title={`${r.last90} referrals in the last 90 days vs ${r.prior90} in the 90 days before`}>
      <span className={tone}>{arrow}</span> {r.last90} <span className="text-muted">vs {r.prior90}</span>
    </span>
  );
}

const cols = (level: Level): Column<RankRow & { rank: number }>[] => [
  { key: "rank", header: "#", value: (r) => r.rank, align: "right", title: "Rank by YTD billing" },
  { key: "name", header: level === "people" ? "Person" : level === "orgs" ? "Organization" : "Channel", value: (r) => r.name, render: (r) => <span className="font-medium">{r.name}</span> },
  ...(level === "people" ? [{ key: "org", header: "Organization", value: (r: RankRow) => r.org, facet: true } as Column<RankRow & { rank: number }>] : []),
  ...(level !== "channels" ? [{ key: "channel", header: "Channel", value: (r: RankRow) => r.channel, facet: true } as Column<RankRow & { rank: number }>] : []),
  { key: "referrals", header: "Referrals", value: (r) => r.referrals, align: "right" },
  { key: "converted", header: "Placements", value: (r) => r.converted, align: "right", title: "Referrals that started service (at least one completed shift)" },
  { key: "conversion", header: "Conv. %", value: (r) => r.conversion, render: (r) => pct(r.conversion), align: "right" },
  { key: "billing", header: "YTD billing", value: (r) => r.ytdBilling, render: (r) => money(r.ytdBilling), align: "right" },
  { key: "per", header: "$ / referral", value: (r) => r.perReferral, render: (r) => money(r.perReferral), align: "right", title: "YTD billing ÷ referrals sent" },
  { key: "active", header: "Active now", value: (r) => r.activeNow, align: "right" },
  { key: "trend", header: "Last 90 d", value: (r) => r.last90 - r.prior90, render: (r) => <Trend r={r} />, align: "right", title: "Referrals in the last 90 days vs the 90 days before" },
  { key: "days", header: "Median days to start", value: (r) => r.medianDaysToStart, render: (r) => num(r.medianDaysToStart), align: "right" },
  { key: "early", header: "Early ends", value: (r) => r.earlyEnds, align: "right", title: "Clients who ended within 4 weeks of starting" },
  { key: "last", header: "Last referral", value: (r) => r.lastReferral, render: (r) => date(r.lastReferral), align: "right" },
];

const ranked = (rows: RankRow[]) => [...rows].sort((a, b) => b.ytdBilling - a.ytdBilling || b.converted - a.converted || b.referrals - a.referrals).map((r, i) => ({ ...r, rank: i + 1 }));

export function RankingsTable({ people, orgs, channels }: { people: RankRow[]; orgs: RankRow[]; channels: RankRow[] }) {
  const [level, setLevel] = useState<Level>("people");
  const rows = ranked(level === "people" ? people : level === "orgs" ? orgs : channels);
  return (
    <DataTable
      key={level}
      rows={rows}
      columns={cols(level)}
      rowKey={(r) => r.key}
      csvName={`rankings-${level}`}
      initialSort={{ key: "billing", dir: "desc" }}
      toolbar={
        <Seg
          value={level}
          onChange={setLevel}
          options={[
            ["people", `People (${people.length})`],
            ["orgs", `Organizations (${orgs.length})`],
            ["channels", `Channels (${channels.length})`],
          ]}
        />
      }
      maxHeight="60vh"
    />
  );
}
