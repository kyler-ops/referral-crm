"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveSettings, setOrgCategory } from "@/app/actions";
import { CATEGORIES } from "@/lib/domain/sources";
import { DEFAULT_SETTINGS } from "@/lib/domain/seeds";

export function SettingsForm({ values, labels }: { values: Record<string, number>; labels: Record<string, string> }) {
  const router = useRouter();
  const [v, setV] = useState<Record<string, string>>(Object.fromEntries(Object.entries(values).map(([k, x]) => [k, String(x)])));
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <div className="grid gap-x-8 gap-y-2 md:grid-cols-2">
        {Object.keys(labels).map((k) => (
          <label key={k} className="flex items-center justify-between gap-3 border-b border-line py-1.5 text-[13px]">
            <span>
              {labels[k]} <span className="text-xs text-muted">(default {DEFAULT_SETTINGS[k as keyof typeof DEFAULT_SETTINGS]})</span>
            </span>
            <input value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} className="h-7 w-20 rounded-md border border-line bg-surface px-2 text-right num" inputMode="decimal" />
          </label>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const nums = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number(x)]));
              const r = await saveSettings(nums);
              setMsg(r.ok ? "Saved" : r.error);
              router.refresh();
            })
          }
          className="rounded-md bg-accent px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
        >
          Save
        </button>
        <button onClick={() => setV(Object.fromEntries(Object.entries(DEFAULT_SETTINGS).map(([k, x]) => [k, String(x)])))} className="rounded-md border border-line px-3 py-1 text-xs">
          Reset to defaults
        </button>
        {msg && <span className="text-xs text-ink-2">{msg}</span>}
      </div>
    </div>
  );
}

export function OrgCategories({ orgs }: { orgs: { id: number; name: string; category: string; referrals: number }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <table className="w-full text-[12.5px]">
      <thead>
        <tr className="border-b border-line text-ink-2">
          <th className="py-1 text-left font-medium">Organization</th>
          <th className="py-1 text-right font-medium">Referrals</th>
          <th className="py-1 pl-4 text-left font-medium">Channel</th>
        </tr>
      </thead>
      <tbody>
        {orgs.map((o) => (
          <tr key={o.id} className="border-b border-line last:border-0">
            <td className="py-1">{o.name}</td>
            <td className="py-1 text-right num">{o.referrals}</td>
            <td className="py-1 pl-4">
              <select
                disabled={pending}
                defaultValue={o.category}
                onChange={(e) =>
                  start(async () => {
                    await setOrgCategory(o.id, e.target.value);
                    router.refresh();
                  })
                }
                className="h-7 rounded-md border border-line bg-surface px-1.5 text-[13px]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
