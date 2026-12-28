// Connection health check. Reports only the *kind* of problem, never hosts or credentials,
// so it's safe without sign-in. Useful when the free Supabase project has paused.
import { getDb, isHosted } from "@/lib/db";

export const dynamic = "force-dynamic";

function describeUrl(raw: string | undefined) {
  if (!raw) return { set: false };
  const placeholder = /\[YOUR-PASSWORD\]|YOUR-PASSWORD/i.test(raw);
  try {
    const u = new URL(raw);
    const host = u.hostname;
    const kind = /pooler\.supabase\.com$/.test(host) ? "supabase-pooler" : /^db\.[a-z0-9]+\.supabase\.co$/.test(host) ? "supabase-direct" : "other";
    return { set: true, scheme: u.protocol.replace(":", ""), hostKind: kind, port: u.port || "default", hasPassword: !!u.password, passwordPlaceholderLeftIn: placeholder, userHasProjectRef: u.username.includes(".") };
  } catch {
    return { set: true, parseable: false, passwordPlaceholderLeftIn: placeholder };
  }
}

export async function GET() {
  const started = Date.now();
  const config = describeUrl(process.env.DATABASE_URL);
  try {
    const db = await getDb();
    await db.get("SELECT 1 AS ok");
    return Response.json({ db: "ok", hosted: isHosted(), ms: Date.now() - started });
  } catch (e) {
    const err = e as { code?: string; message?: string };
    const msg = String(err.message ?? "");
    const hint =
      !config.set ? "DATABASE_URL is not set on this deployment"
      : /password authentication failed|28P01/i.test(msg) || err.code === "28P01" ? "wrong database password"
      : /Tenant or user not found/i.test(msg) ? "username/project ref in the connection string is wrong"
      : /ENOTFOUND|EAI_AGAIN/.test(msg + err.code) ? "host name not found (direct db.* hosts are IPv6-only; use the Transaction pooler string)"
      : /ETIMEDOUT|timeout/i.test(msg + err.code) ? "connection timed out (project paused, or direct host from an IPv4-only network)"
      : /paused|not available|restoring/i.test(msg) ? "database project is paused or restoring"
      : "unknown";
    return Response.json({ db: "error", code: err.code ?? null, hint, config, ms: Date.now() - started }, { status: 503 });
  }
}
