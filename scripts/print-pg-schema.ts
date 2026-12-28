// Prints the Postgres schema (applied once to the hosted database as a migration).
import { PG_SCHEMA } from "../src/lib/db";
const tables = [...PG_SCHEMA.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
console.log(PG_SCHEMA.trim());
console.log("\n-- Lock down: only the app's server connection (table owner) can read or write.");
for (const t of tables) console.log(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY;`);
console.log(`REVOKE ALL ON ${tables.join(", ")} FROM anon, authenticated;`);
console.log("REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;");
