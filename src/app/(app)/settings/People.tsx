"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelInvite, newInviteLink, removePerson } from "@/app/actions";
import { date } from "@/lib/format";

interface Props {
  me: number;
  users: { id: number; email: string; name: string; created_at: string; last_login_at: string | null }[];
  invites: { id: number; note: string | null; created_at: string; expires_at: string }[];
}

export function People({ me, users, invites }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [link, setLink] = useState<{ link: string; expiresAt: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const btn = "rounded border border-line px-2 py-0.5 text-xs hover:bg-surface-2 disabled:opacity-50";
  return (
    <div className="space-y-4 text-[13px]">
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className="border-b border-line text-ink-2">
            <th className="py-1 text-left font-medium">Name</th>
            <th className="py-1 text-left font-medium">Email</th>
            <th className="py-1 text-left font-medium">Added</th>
            <th className="py-1 text-left font-medium">Last sign-in</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className="border-b border-line last:border-0">
              <td className="py-1">
                {u.name}
                {u.id === me && <span className="text-muted"> (you)</span>}
              </td>
              <td className="py-1">{u.email}</td>
              <td className="py-1 num">{date(u.created_at)}</td>
              <td className="py-1 num">{u.last_login_at ? date(u.last_login_at) : "never"}</td>
              <td className="py-1 text-right">
                {u.id !== me && (
                  <button
                    disabled={pending}
                    className={btn}
                    onClick={() => {
                      if (!confirm(`Remove ${u.name}'s access? They'll be signed out immediately.`)) return;
                      start(async () => {
                        const r = await removePerson(u.id);
                        setMsg(r.ok ? `${u.name} removed.` : r.error);
                        router.refresh();
                      });
                    }}
                  >
                    Remove access
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="rounded-md border border-line p-3">
        <div className="mb-1 font-medium">Invite someone</div>
        <p className="mb-2 text-xs text-muted">Creates a one-time link (valid 7 days). Send it privately; whoever opens it first sets their own email and password. Everyone has full access.</p>
        <div className="flex flex-wrap items-center gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Who it's for (e.g. Dad)" className="h-7 w-56 rounded-md border border-line bg-surface px-2 text-[13px]" />
          <button
            disabled={pending}
            className="rounded-md bg-accent px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
            onClick={() =>
              start(async () => {
                const r = await newInviteLink(note);
                if (r.ok) {
                  setLink({ link: r.link, expiresAt: r.expiresAt });
                  setNote("");
                } else setMsg(r.error);
                router.refresh();
              })
            }
          >
            Create invite link
          </button>
        </div>
        {link && (
          <div className="mt-2 rounded-md bg-surface-2 p-2 text-xs">
            <div className="mb-1 text-ink-2">Copy this now; it won&apos;t be shown again (expires {date(link.expiresAt)}):</div>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded bg-surface px-2 py-1">{link.link}</code>
              <button className={btn} onClick={() => navigator.clipboard.writeText(link.link).then(() => setMsg("Link copied."))}>
                Copy
              </button>
            </div>
          </div>
        )}
      </div>

      {invites.length > 0 && (
        <div>
          <div className="mb-1 font-medium">Unused invite links</div>
          <ul className="text-xs">
            {invites.map((i) => (
              <li key={i.id} className="flex items-center justify-between border-b border-line py-1 last:border-0">
                <span>
                  {i.note || "(no note)"} · created {date(i.created_at)} · expires {date(i.expires_at)}
                </span>
                <button
                  disabled={pending}
                  className={btn}
                  onClick={() =>
                    start(async () => {
                      await cancelInvite(i.id);
                      router.refresh();
                    })
                  }
                >
                  Cancel link
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {msg && <p className="text-xs text-ink-2">{msg}</p>}
    </div>
  );
}
