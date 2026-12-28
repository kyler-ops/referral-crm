"use client";
import { useActionState } from "react";
import { acceptInviteAction, loginAction } from "./actions";

const input = "mt-0.5 h-9 w-full rounded-md border border-line bg-surface px-2.5 text-[14px] outline-none focus:border-accent";
const button = "mt-2 h-9 w-full rounded-md bg-accent text-[13px] font-medium text-white disabled:opacity-50";

export function LoginForm() {
  const [error, action, pending] = useActionState(loginAction, null);
  return (
    <form action={action} className="space-y-3">
      <h1 className="text-[15px] font-semibold">Sign in</h1>
      <label className="block text-xs text-ink-2">
        Email
        <input name="email" type="email" autoComplete="username" required className={input} />
      </label>
      <label className="block text-xs text-ink-2">
        Password
        <input name="password" type="password" autoComplete="current-password" required className={input} />
      </label>
      {error && <p className="text-xs text-critical">{error}</p>}
      <button disabled={pending} className={button}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
      <p className="text-[11px] text-muted">No account? Ask the owner for an invite link.</p>
    </form>
  );
}

export function InviteForm({ token }: { token: string }) {
  const [error, action, pending] = useActionState(acceptInviteAction, null);
  return (
    <form action={action} className="space-y-3">
      <h1 className="text-[15px] font-semibold">Create your account</h1>
      <input type="hidden" name="token" value={token} />
      <label className="block text-xs text-ink-2">
        Your name
        <input name="name" autoComplete="name" required className={input} />
      </label>
      <label className="block text-xs text-ink-2">
        Email (used to sign in)
        <input name="email" type="email" autoComplete="username" required className={input} />
      </label>
      <label className="block text-xs text-ink-2">
        Password (10+ characters)
        <input name="password" type="password" autoComplete="new-password" minLength={10} required className={input} />
      </label>
      <label className="block text-xs text-ink-2">
        Confirm password
        <input name="confirm" type="password" autoComplete="new-password" minLength={10} required className={input} />
      </label>
      {error && <p className="text-xs text-critical">{error}</p>}
      <button disabled={pending} className={button}>
        {pending ? "Creating…" : "Create account"}
      </button>
    </form>
  );
}
