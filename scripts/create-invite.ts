// Create a one-time invite link (valid 7 days) without signing in. Used for the very
// first account, or if everyone is locked out.
//   npm run create-invite -- "Alex"                 (local SQLite)
//   DATABASE_URL=... APP_URL=https://... npm run create-invite -- "Alex"   (hosted)
import { getDb } from "../src/lib/db";
import { createInvite } from "../src/lib/authCore";

async function main() {
  const note = process.argv.slice(2).join(" ") || null;
  const base = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const db = await getDb();
  const { token, expiresAt } = await createInvite(db, null, note);
  console.log(`Invite link (one use, expires ${expiresAt.slice(0, 10)}):\n${base}/invite/${token}`);
  await db.close();

}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
