"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { date } from "@/lib/format";

export function WeekPicker({ weeks, value }: { weeks: string[]; value: string }) {
  const router = useRouter();
  return (
    <select value={value} onChange={(e) => router.push(`/week?w=${e.target.value}`)} className="h-7 rounded-md border border-line bg-surface px-2 text-xs" aria-label="Scorecard week">
      {weeks.map((w, i) => (
        <option key={w} value={w}>
          Week of {date(w)}
          {i === 0 ? " (latest)" : ""}
        </option>
      ))}
    </select>
  );
}

export function CopyScorecard({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="h-7 rounded-md border border-line px-2 text-xs text-ink-2 hover:bg-surface-2"
    >
      {done ? "Copied" : "Copy numbers"}
    </button>
  );
}
