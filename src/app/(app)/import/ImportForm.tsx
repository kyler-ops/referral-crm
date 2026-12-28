"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { commitImport, previewImport, type StagedFile } from "@/app/actions";
import { money, num } from "@/lib/format";
import { Pill } from "@/components/ui";

const KIND_LABEL: Record<string, string> = { metrics: "Client Metrics (billing)", shifts: "Shift Details", referrals: "Referral tracker" };

export function ImportForm() {
  const router = useRouter();
  const [staged, setStaged] = useState<StagedFile[] | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <div>
      <form
        ref={formRef}
        action={(fd) =>
          start(async () => {
            setDone(null);
            setStaged(await previewImport(fd));
          })
        }
        className="flex flex-wrap items-center gap-3"
      >
        <input name="files" type="file" multiple onChange={() => setStaged(null)} accept=".xlsx,.xls,.txt,.tsv,.csv" className="text-[13px] file:mr-3 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:py-1 file:text-[13px]" />
        <button disabled={pending} className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
          {pending && !staged ? "Reading…" : "Preview changes"}
        </button>
      </form>

      {done && <div className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-[13px]">{done}</div>}

      {staged && (
        <div className="mt-4 space-y-3">
          {staged.map((s) => (
            <Preview key={s.fileName} s={s} />
          ))}
          <div className="flex items-center gap-3">
            <button
              disabled={pending || staged.every((s) => s.error)}
              onClick={() =>
                start(async () => {
                  const r = await commitImport(new FormData(formRef.current!));
                  setStaged(null);
                  formRef.current?.reset();
                  setDone(r.ok ? `Imported ${r.results.length} file(s).` : `Some files failed: ${r.results.map((x) => ("error" in x ? x.error : "")).filter(Boolean).join("; ")}`);
                  router.refresh();
                })
              }
              className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
            >
              {pending ? "Importing…" : "Commit import"}
            </button>
            <button onClick={() => setStaged(null)} className="rounded-md border border-line px-3 py-1.5 text-xs">
              Cancel
            </button>
            {staged.length > 1 && <span className="text-xs text-muted">Each preview is computed against current data; files are committed in order billing → shifts → tracker.</span>}
          </div>
        </div>
      )}
    </div>
  );
}

function Preview({ s }: { s: StagedFile }) {
  if (s.error)
    return (
      <div className="rounded-md border border-line p-3 text-[13px]">
        <b>{s.fileName}</b>: <span className="text-critical">{s.error}</span>
      </div>
    );
  const sum = s.summary!;
  const d = sum.diff;
  const list = (title: string, items: string[], max = 12) =>
    items.length > 0 && (
      <div>
        <div className="font-medium">
          {title} ({items.length})
        </div>
        <div className="text-ink-2">
          {items.slice(0, max).join(", ")}
          {items.length > max && ` … +${items.length - max} more`}
        </div>
      </div>
    );
  return (
    <div className="rounded-md border border-line p-3 text-[12px]">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
        <b>{s.fileName}</b> <Pill tone="accent">{KIND_LABEL[sum.kind]}</Pill>
        <span className="text-ink-2">
          {num(sum.rowCount)} rows{sum.dropped.length ? `; ${sum.dropped.length} footer/blank rows dropped` : ""}
          {sum.asOf && `; data as of ${sum.asOf}`}
        </span>
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        {sum.warnings.length > 0 && <div className="md:col-span-2 text-warn">{sum.warnings.slice(0, 8).join(" · ")}</div>}
        {list("New clients", d.newClients)}
        {list("New referrals", d.newReferrals)}
        {d.updatedReferralNotes > 0 && <div><div className="font-medium">Referral notes updated</div><div className="text-ink-2">{d.updatedReferralNotes}</div></div>}
        {list("Referrals no longer in tracker (kept, flagged)", d.missingReferrals)}
        {list("Client status changes", d.statusChanges.map((x) => `${x.name}: ${x.from} → ${x.to}`))}
        {list("Referral status changes", d.referralStatusChanges.map((x) => `${x.name}: ${x.from} → ${x.to}`))}
        {list("New source strings", d.newSources)}
        {sum.kind === "metrics" && (
          <div className="md:col-span-2">
            <div className="font-medium">
              Billing vs last snapshot: {d.totals.prevBilling === null ? "first snapshot" : `${money(d.totals.prevBilling)} → ${money(d.totals.billing)} (${money((d.totals.billing ?? 0) - d.totals.prevBilling)})`}
            </div>
            <div className="text-ink-2">
              {d.billingDeltas
                .slice(0, 10)
                .map((x) => `${x.name} ${x.prev === null ? "new" : `${x.delta >= 0 ? "+" : ""}${money(x.delta)}`}`)
                .join(", ")}
              {d.billingDeltas.length > 10 && ` … +${d.billingDeltas.length - 10} more`}
            </div>
          </div>
        )}
        {sum.kind === "shifts" && (
          <div>
            <div className="font-medium">Shifts</div>
            <div className="text-ink-2">
              {num(d.totals.prevShifts)} → {num(d.totals.shifts)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
