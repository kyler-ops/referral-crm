import { getModel } from "@/lib/server";
import { dataQuality, overview } from "@/lib/model/stats";
import { Card, Note, PageTitle, Pill } from "@/components/ui";
import { date, money, num, pct } from "@/lib/format";
import Link from "next/link";
import { AutoMatches, ReviewQueue, SourceMapping, Unattributed } from "./DQClient";

export default async function DataQualityPage() {
  const m = await getModel();
  const dq = dataQuality(m);
  const o = overview(m);
  const clientOptions = m.clients.map((c) => ({ id: c.id, name: c.name, firstShift: c.firstShift, billed: !!c.snapshot })).sort((a, b) => a.name.localeCompare(b.name));
  const orgs = m.orgs;
  const contacts = m.contacts;

  const queue = dq.reviewQueue.map((r) => ({
    key: r.key,
    id: r.id,
    name: r.name,
    sourceRaw: r.sourceRaw,
    orgName: r.orgName,
    referralDate: r.referralDate,
    notes: r.notes,
    contact: r.contact,
    statedStart: r.statedStart,
    statedStartPhrase: r.statedStartPhrase,
    status: r.status,
    suggestions: r.suggestions,
  }));
  const unattributed = dq.unattributed.map((c) => ({
    id: c.id,
    name: c.name,
    billing: c.snapshot!.totalBilling,
    firstShift: c.firstShift,
    lastShift: c.lastShift,
    status: c.status,
    pending: c.pendingReferralIds.map((id) => m.referrals.find((r) => r.id === id)!.name || "(no name)"),
  }));
  const sources = m.sourceAliases.map((s) => ({ ...s }));
  const autos = dq.autoMatches.map(({ referral, link }) => ({ key: referral.key, name: referral.name, clientId: link.clientId, clientName: link.clientName, evidence: link.evidence, confidence: link.confidence }));

  return (
    <div className="space-y-4">
      <PageTitle title="Data Quality" subtitle="Everything that needs a human decision. Every decision here is saved and survives future imports." />
      <nav className="no-print flex flex-wrap gap-2 text-xs">
        {[
          ["#review", `Match review (${queue.length})`],
          ["#unattributed", `No referral source (${unattributed.length})`],
          ["#sources", `Source mapping (${dq.sourceReview.length} to check)`],
          ["#starting", `"Starting" with no shifts (${dq.startingNoShifts.length})`],
          ["#hours", `Hours vs billed (${dq.hoursMismatch.length})`],
          ["#auto", `Auto-matches (${autos.length})`],
          ["#other", "Other checks"],
        ].map(([href, label]) => (
          <a key={href} href={href} className="rounded-md border border-line bg-surface px-2 py-1 hover:bg-surface-2">
            {label}
          </a>
        ))}
      </nav>

      <section id="review">
        <Card
          title="Name-match review queue"
          subtitle="Tracker rows that probably belong to a billing client but weren't auto-accepted. Owner-listed pairs are marked; the algorithm's independent evidence is shown beside them."
        >
          <ReviewQueue rows={queue} clients={clientOptions} />
        </Card>
      </section>

      <section id="unattributed">
        <Card
          title={`Billing clients with no referral source: ${money(o.unattributedBilling)} (${pct(o.unattributedBilling / o.ytdBilling, 1)} of YTD)`}
          subtitle="Closing this gap is the point of the app. Set the source directly when there's no tracker row (e.g. from HubSpot or memory); add a note saying how you know."
        >
          <Unattributed rows={unattributed} orgs={orgs} contacts={contacts} />
        </Card>
      </section>

      <section id="sources">
        <Card title="Referral source mapping" subtitle="Every distinct source string in the tracker and the organization/contact it's credited to. Rows flagged for review first. Edits stick for future imports.">
          <SourceMapping rows={sources} orgs={orgs} contacts={contacts} />
        </Card>
      </section>

      <section id="starting">
        <Card title='Referrals that say "starting service" but have no shifts' subtitle="A start was planned but no client with shifts is linked. Either the start fell through, or the client is in OvertureXL under another name (check the review queue).">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="border-b border-line text-ink-2">
                <th className="py-1 text-left font-medium">Referral</th>
                <th className="py-1 text-left font-medium">Source</th>
                <th className="py-1 text-left font-medium">Stated start</th>
                <th className="py-1 text-left font-medium">Status</th>
                <th className="py-1 text-left font-medium">Latest note</th>
              </tr>
            </thead>
            <tbody>
              {dq.startingNoShifts.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0">
                  <td className="py-1">
                    {r.name || "(no name)"} {r.suggestions.length > 0 && <Pill tone="accent">in review queue</Pill>}
                  </td>
                  <td className="py-1">{r.orgName}</td>
                  <td className="py-1">{r.statedStart ? `${date(r.statedStart)} ("${r.statedStartPhrase}")` : <span className="text-muted">no date</span>}</td>
                  <td className="py-1">
                    {r.status}
                    {r.lostReason && <span className="text-muted"> · {r.lostReason}</span>}
                  </td>
                  <td className="max-w-[420px] py-1 text-ink-2">{r.lastNote}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <section id="hours">
        <Card
          title={`Clients whose actual hours differ from billed hours by more than ${m.settings.hours_diff_pct}%`}
          subtitle="Actual = completed shift hours + today's in-progress shifts (the billing export already includes those). Overall the two reconcile within 0.2%."
        >
          {dq.hoursMismatch.length === 0 ? (
            <p className="text-xs text-muted">None.</p>
          ) : (
            <table className="w-full text-[12px]">
              <thead>
                <tr className="border-b border-line text-ink-2">
                  <th className="py-1 text-left font-medium">Client</th>
                  <th className="py-1 text-right font-medium">Billed hrs</th>
                  <th className="py-1 text-right font-medium">Actual + in progress</th>
                  <th className="py-1 text-right font-medium">Gap</th>
                  <th className="py-1 pl-4 text-left font-medium">Likely explanation</th>
                </tr>
              </thead>
              <tbody>
                {dq.hoursMismatch.map(({ client: c, gap, note }) => (
                  <tr key={c.id} className="border-b border-line last:border-0">
                    <td className="py-1">
                      <Link href={`/clients?id=${c.id}`} className="hover:underline">
                        {c.name}
                      </Link>
                    </td>
                    <td className="py-1 text-right num">{num(c.snapshot!.billedHours, 2)}</td>
                    <td className="py-1 text-right num">{num(c.actualHours + c.inProgressHours, 2)}</td>
                    <td className="py-1 text-right num">
                      {gap > 0 ? "+" : ""}
                      {num(gap, 2)} ({pct(c.hoursDiffPct === null ? null : -c.hoursDiffPct, 1)})
                    </td>
                    <td className="py-1 pl-4 text-ink-2">{note ?? "Unknown: compare the shift log with the billing system"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </section>

      <section id="auto">
        <Card title="Auto-accepted matches (spot-check)" subtitle="Exact or near-exact names the system linked on its own. Unlink any that are wrong; the unlink is remembered.">
          <AutoMatches rows={autos} />
        </Card>
      </section>

      <section id="other">
        <Card title="Other checks">
          <div className="grid gap-5 lg:grid-cols-2">
            <div>
              <h3 className="mb-1 text-[13px] font-semibold">Referral dated well after the client&apos;s first shift ({dq.referralBeforeStart.length})</h3>
              <Note>Usually a returning client re-entered in the tracker. The revenue is still credited to this referral&apos;s source; change it in the client drawer if that&apos;s wrong.</Note>
              <ul className="mt-1 text-[12px]">
                {dq.referralBeforeStart.map((x) => (
                  <li key={x.referral.id + "-" + x.client.id}>
                    {x.client.name}: first shift {date(x.client.firstShift)}, referral &ldquo;{x.referral.sourceRaw}&rdquo; dated {date(x.referral.referralDate)} ({x.days} days later)
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-1 text-[13px] font-semibold">Clients in the shift file but not the billing export ({dq.shiftOnly.length})</h3>
              <ul className="text-[12px]">
                {dq.shiftOnly.map((c) => (
                  <li key={c.id}>
                    <Link href={`/clients?id=${c.id}`} className="hover:underline">
                      {c.name}
                    </Link>
                    : {c.status} ({c.statusWhy})
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-1 text-[13px] font-semibold">Same name entered more than once ({dq.duplicates.length})</h3>
              <ul className="text-[12px]">
                {dq.duplicates.map((rs) => (
                  <li key={rs[0].id}>
                    {rs[0].name}: {rs.map((r) => `${date(r.referralDate) || "no date"} via ${r.sourceRaw || "?"} (${r.status})`).join("; ")}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-1 text-[13px] font-semibold">Tracker rows with blank name, source or date ({dq.blanks.length})</h3>
              <ul className="text-[12px]">
                {dq.blanks.map((r) => (
                  <li key={r.id}>
                    Row {r.rowNum}: {r.name || <em>no name</em>} · {r.sourceRaw || <em>no source</em>} · {r.referralDate ? date(r.referralDate) : <em>no date</em>}
                  </li>
                ))}
              </ul>
            </div>
            {dq.missing.length > 0 && (
              <div>
                <h3 className="mb-1 text-[13px] font-semibold">In an earlier import but not the latest tracker ({dq.missing.length})</h3>
                <Note>Kept (with any decisions) so nothing silently disappears. Excluded from counts.</Note>
                <ul className="text-[12px]">
                  {dq.missing.map((r) => (
                    <li key={r.id}>
                      {r.name} ({r.sourceRaw}, {date(r.referralDate)})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Card>
      </section>
    </div>
  );
}
