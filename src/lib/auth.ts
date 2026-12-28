// Logins for the hosted app. Off for local use (localhost-only SQLite), on whenever
// DATABASE_URL is set (or AUTH_REQUIRED=1).
//  - Passwords: scrypt (node:crypto), salted, never stored or logged in clear.
//  - Sessions: random 32-byte token in an httpOnly cookie; only its SHA-256 is stored.
//  - Access: by one-time invite link (created by a signed-in user); no public sign-up.
//  - Lockout: 8 failed logins locks the account for 15 minutes.

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb, isHosted, isServerless, nowIso, type DB } from "./db";
import { hashPassword, inviteStatus, newToken as randomToken, sha256, validatePassword, verifyPassword } from "./authCore";

export { createInvite, hashPassword, inviteStatus, listPeople, removeUser, revokeInvite, sha256, validatePassword, verifyPassword } from "./authCore";

export const SESSION_COOKIE = "hcrm_session";
const SESSION_DAYS = 30;
const MAX_FAILS = 8;
const LOCK_MINUTES = 15;

export interface User {
  id: number;
  email: string;
  name: string;
}

export const authEnabled = () => isHosted() || isServerless() || process.env.AUTH_REQUIRED === "1";
const LOCAL_USER: User = { id: 0, email: "local", name: "Local" };

async function setSessionCookie(db: DB, userId: number) {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.run("INSERT INTO app_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)", [sha256(token), userId, nowIso(), expires.toISOString()]);
  (await cookies()).set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires });
}

export async function getCurrentUser(): Promise<User | null> {
  if (!authEnabled()) return LOCAL_USER;
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const row = await db.get<{ id: number; email: string; name: string; expires_at: string }>(
    "SELECT u.id, u.email, u.name, s.expires_at FROM app_sessions s JOIN app_users u ON u.id = s.user_id WHERE s.token_hash = ?",
    [sha256(token)],
  );
  if (!row || row.expires_at < nowIso()) return null;
  return { id: row.id, email: row.email, name: row.name };
}

/** Call at the top of every protected page/action. */
export async function requireUser(): Promise<User> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  return u;
}

export async function login(email: string, password: string): Promise<string | null> {
  const db = await getDb();
  const e = email.trim().toLowerCase();
  const u = await db.get<{ id: number; password_hash: string; failed_logins: number; locked_until: string | null }>("SELECT id, password_hash, failed_logins, locked_until FROM app_users WHERE email = ?", [e]);
  const generic = "That email and password don't match.";
  if (!u) {
    verifyPassword(password, hashPassword("timing-equalizer")); // keep response time similar
    return generic;
  }
  if (u.locked_until && u.locked_until > nowIso()) return `Too many attempts. Try again after ${new Date(u.locked_until).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}.`;
  if (!verifyPassword(password, u.password_hash)) {
    const fails = u.failed_logins + 1;
    const lock = fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
    await db.run("UPDATE app_users SET failed_logins = ?, locked_until = ? WHERE id = ?", [lock ? 0 : fails, lock, u.id]);
    return generic;
  }
  await db.run("UPDATE app_users SET failed_logins = 0, locked_until = NULL, last_login_at = ? WHERE id = ?", [nowIso(), u.id]);
  await db.run("DELETE FROM app_sessions WHERE expires_at < ?", [nowIso()]);
  await setSessionCookie(db, u.id);
  return null;
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await (await getDb()).run("DELETE FROM app_sessions WHERE token_hash = ?", [sha256(token)]);
  jar.delete(SESSION_COOKIE);
}

// ---------------------------------------------------------------- invites & people

export async function siteOrigin(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export async function acceptInvite(token: string, email: string, name: string, password: string): Promise<string | null> {
  const db = await getDb();
  const status = await inviteStatus(db, token);
  if (status !== "ok") return status === "used" ? "This invite link was already used." : status === "expired" ? "This invite link has expired. Ask for a new one." : "This invite link isn't valid.";
  const e = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return "Enter a valid email address.";
  if (!name.trim()) return "Enter your name.";
  const bad = validatePassword(password);
  if (bad) return bad;
  if (await db.get("SELECT id FROM app_users WHERE email = ?", [e])) return "An account with that email already exists. Sign in instead.";
  let userId = 0;
  await db.tx(async (t) => {
    userId = (await t.get<{ id: number }>("INSERT INTO app_users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?) RETURNING id", [e, name.trim(), hashPassword(password), nowIso()]))!.id;
    const n = await t.run("UPDATE app_invites SET used_at = ?, used_by = ? WHERE token_hash = ? AND used_at IS NULL", [nowIso(), userId, sha256(token)]);
    if (n !== 1) throw new Error("This invite link was already used.");
  });
  await setSessionCookie(db, userId);
  return null;
}

