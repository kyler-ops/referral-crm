import { getModel } from "@/lib/server";
import { getDb } from "@/lib/db";
import { effectiveChurnReason } from "@/lib/model/stats";
import { getText, listReviewAsks } from "@/lib/reviews";
import { reviewTiming } from "@/lib/domain/reviews";
import { todayIso } from "@/lib/domain/prospects";
import { Card, Note, PageTitle, Stat } from "@/components/ui";
import { ReviewsTable, ReviewLink, Templates, type ReviewRow } from "./ReviewsTable";

export default async function ReviewsPage() {
  const m = await getModel();
  const db = await getDb();
  const asks = await listReviewAsks(db);
  const link = await getText(db, "google_review_link");
  const today = todayIso();
  const refById = new Map(m.referrals.map((r) => [r.id, r]));
  const rows: ReviewRow[] = m.clients
    .filter((c) => c.completedCount > 0)
    .map((c) => {
      const ref = c.referralIds.map((id) => refById.get(id)).find((r) => r && (r.contact || r.phone));
      const churnReason = c.status === "Churned" ? effectiveChurnReason(c) : null;
      const t = reviewTiming({ status: c.status, firstShift: c.firstShift, lastShift: c.lastShift, tenureDays: c.tenureDays, churnReason, hasContact: !!(ref?.phone || ref?.contact) }, today);
      const a = asks.get(c.id);
      return {
        id: c.id,
        name: c.name,
        status: c.status,
        firstShift: c.firstShift,
        lastShift: c.lastShift,
        tenureDays: c.tenureDays,
        churnReason,
        source: c.attribution.orgName,
        family: ref?.contact ?? "",
        phone: ref?.phone ?? "",
        timing: t.timing,
        askFrom: t.askFrom,
        why: t.why,
        stage: a?.stage ?? "Not asked",
        askedOn: a?.askedOn ?? null,
        channel: a?.channel ?? null,
        note: a?.note ?? null,
      };
    });
  const by = (f: (r: ReviewRow) => boolean) => rows.filter(f).length;
  const notAsked = (r: ReviewRow) => r.stage === "Not asked";
  return (
    <div className="space-y-4">
      <PageTitle
        title="Google Reviews"
        subtitle="Every family whose loved one started service, with when to ask and where each ask stands. Client names stay on this PC: none of this goes to Notion or HubSpot."
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Ready to ask" value={by((r) => notAsked(r) && r.timing === "Ask now")} sub="Current (30+ days) and past clients" />
        <Stat label="Ask with care" value={by((r) => notAsked(r) && r.timing === "Ask with care")} sub="Loss or hospice: personal note first" />
        <Stat label="Not yet" value={by((r) => notAsked(r) && r.timing === "Wait")} sub="Too soon: date shown per family" />
        <Stat label="Asked, waiting" value={by((r) => r.stage === "Asked" || r.stage === "Reminder sent")} sub="One reminder after 7 days, then stop" />
        <Stat label="Reviews posted" value={by((r) => r.stage === "Reviewed")} sub={`${by((r) => r.timing === "Find contact" && notAsked(r))} still need a contact`} />
      </div>
      <ReviewLink current={link} />
      <ReviewsTable rows={rows} today={today} />
      <Card title="What to send" subtitle="Fill in the family member's name. Keep it personal, short, and the same for every family.">
        <Templates link={link} />
      </Card>
      <Note>
        Rules: ask every family the same way, whatever you expect them to say. Google prohibits selectively asking happy customers, and the FTC bans rewards tied to reviews, so never offer a
        gift, discount or entry for one. Use &ldquo;Do not ask&rdquo; only for a real reason (the family asked not to be contacted, an open dispute, no responsible party). When you reply to a
        review, never confirm that someone is a client or mention care details.
      </Note>
    </div>
  );
}
