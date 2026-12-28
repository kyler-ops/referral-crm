// Framework-free auth pieces (hashing, invites, people). Safe to use from scripts.
import crypto from "node:crypto";
import { nowIso, type DB } from "./db";

const INVITE_DAYS = 7;

export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const randomToken = () => crypto.randomBytes(32).toString("base64url");

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltB64, keyB64] = stored.split("$");
  if (scheme !== "scrypt" || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, "base64");
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, "base64"), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, actual);
}

export function validatePassword(pw: string): string | null {
  if (pw.length < 10) return "Use at least 10 characters.";
  if (/^(.)\1+$/.test(pw)) return "Choose a less predictable password.";
  return null;
}

export const newToken = randomToken;

export async function createInvite(db: DB, createdBy: number | null, note: string | null): Promise<{ token: string; expiresAt: string }> {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86400_000).toISOString();
  await db.run("INSERT INTO app_invites (token_hash, note, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)", [sha256(token), note, createdBy, nowIso(), expiresAt]);
  return { token, expiresAt };
}

export async function inviteStatus(db: DB, token: string): Promise<"ok" | "used" | "expired" | "invalid"> {
  const inv = await db.get<{ expires_at: string; used_at: string | null }>("SELECT expires_at, used_at FROM app_invites WHERE token_hash = ?", [sha256(token)]);
  if (!inv) return "invalid";
  if (inv.used_at) return "used";
  if (inv.expires_at < nowIso()) return "expired";
  return "ok";
}

export async function listPeople(db: DB) {
  const users = await db.all<{ id: number; email: string; name: string; created_at: string; last_login_at: string | null }>("SELECT id, email, name, created_at, last_login_at FROM app_users ORDER BY created_at");
  const invites = await db.all<{ id: number; note: string | null; created_at: string; expires_at: string }>(
    "SELECT id, note, created_at, expires_at FROM app_invites WHERE used_at IS NULL AND expires_at > ? ORDER BY created_at DESC",
    [nowIso()],
  );
  return { users, invites };
}

export async function removeUser(db: DB, userId: number) {
  await db.tx(async (t) => {
    await t.run("DELETE FROM app_sessions WHERE user_id = ?", [userId]);
    await t.run("DELETE FROM app_users WHERE id = ?", [userId]);
  });
}

export async function revokeInvite(db: DB, inviteId: number) {
  await db.run("UPDATE app_invites SET expires_at = ? WHERE id = ?", [nowIso(), inviteId]);
}
