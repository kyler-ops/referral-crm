import { getModel, getUser } from "@/lib/server";
import { Card, PageTitle } from "@/components/ui";
import { SettingsForm, OrgCategories } from "./SettingsForm";
import { People } from "./People";
import { SETTING_LABELS } from "@/lib/domain/seeds";
import { authEnabled, listPeople } from "@/lib/auth";
import { getDb } from "@/lib/db";

export default async function SettingsPage() {
  const m = await getModel();
  const me = await getUser();
  const people = authEnabled() ? await listPeople(await getDb()) : null;
  const usage = new Map<number, number>();
  m.referrals.forEach((r) => r.orgId && usage.set(r.orgId, (usage.get(r.orgId) ?? 0) + 1));
  return (
    <div className="space-y-4">
      <PageTitle title="Settings" subtitle="Who has access, thresholds for status and matching rules, and how organizations roll up." />
      {people && (
        <Card title="People with access" subtitle="Everyone listed can see and change everything, including importing new data.">
          <People me={me.id} users={people.users} invites={people.invites} />
        </Card>
      )}
      <Card title="Thresholds" subtitle="Changes apply immediately to every page.">
        <SettingsForm values={m.settings} labels={SETTING_LABELS} />
      </Card>
      <Card title="Organizations & channels" subtitle="The channel decides how an org rolls up on Referral Sources (placement agency vs. rehab vs. organic…).">
        <OrgCategories orgs={m.orgs.map((o) => ({ ...o, referrals: usage.get(o.id) ?? 0 }))} />
      </Card>
    </div>
  );
}
