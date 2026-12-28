import Link from "next/link";
import { redirect } from "next/navigation";
import { authEnabled, inviteStatus } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { InviteForm } from "../../AuthForms";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  if (!authEnabled()) redirect("/");
  const { token } = await params;
  const status = await inviteStatus(await getDb(), token);
  if (status !== "ok")
    return (
      <div className="space-y-2 text-[13px]">
        <h1 className="text-[15px] font-semibold">Invite link {status === "used" ? "already used" : status === "expired" ? "expired" : "not valid"}</h1>
        <p className="text-ink-2">Ask whoever sent it for a new link. If you already have an account, sign in.</p>
        <Link href="/login" className="text-accent hover:underline">
          Go to sign in
        </Link>
      </div>
    );
  return <InviteForm token={token} />;
}
