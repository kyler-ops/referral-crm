// Database access behind one small async interface, with two adapters:
//  - SQLite (better-sqlite3): local use and tests. File: <data dir>/crm.db (gitignored).
//  - Postgres (postgres.js): hosted use, when DATABASE_URL is set (Supabase pooler).
// SQL is written once in a portable subset: `?` placeholders, ON CONFLICT, RETURNING.
//
// Imported tables (shifts, billing_snapshots, raw referral fields) are refreshed
// by imports. Manual columns (*_override, churn_reason, notes, attr_*, aliases
// with source='manual', referral_matches) are never written by an import.

import fs from "node:fs";
import path from "node:path";
import { ORG_DEFS } from "../domain/sources";
import { DEFAULT_SETTINGS, type Settings } from "../domain/seeds";

export interface DB {
  dialect: "sqlite" | "pg";
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  /** returns affected row count */
  run(sql: string, params?: unknown[]): Promise<number>;
  insertMany(table: string, cols: string[], rows: unknown[][]): Promise<void>;
  tx<T>(fn: (db: DB) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// ---------------------------------------------------------------- schema

const SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, file_name TEXT NOT NULL, imported_at TEXT NOT NULL,
  row_count INTEGER NOT NULL, dropped_count INTEGER NOT NULL DEFAULT 0, as_of TEXT, summary_json TEXT
);
CREATE TABLE IF NOT EXISTS referral_orgs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, category TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'seed'
);
CREATE TABLE IF NOT EXISTS referral_contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, org_id INTEGER NOT NULL REFERENCES referral_orgs(id), name TEXT NOT NULL, UNIQUE (org_id, name)
);
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT, overture_id INTEGER UNIQUE, canonical_name TEXT NOT NULL, name_key TEXT NOT NULL,
  first_name TEXT, last_name TEXT, payer_type TEXT, derived_status TEXT,
  status_override TEXT, churn_reason TEXT, notes TEXT,
  attr_org_id INTEGER REFERENCES referral_orgs(id), attr_contact_id INTEGER REFERENCES referral_contacts(id), attr_note TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS clients_name_key ON clients(name_key);
CREATE TABLE IF NOT EXISTS client_aliases (
  id INTEGER PRIMARY KEY AUTOINCREMENT, alias_key TEXT NOT NULL UNIQUE, alias TEXT NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id),
  source TEXT NOT NULL CHECK (source IN ('seed','auto','manual')), confidence REAL, note TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS source_aliases (
  id INTEGER PRIMARY KEY AUTOINCREMENT, raw_key TEXT NOT NULL UNIQUE, raw TEXT NOT NULL,
  org_id INTEGER REFERENCES referral_orgs(id), contact_id INTEGER REFERENCES referral_contacts(id), sub_channel TEXT,
  secondary_org_id INTEGER REFERENCES referral_orgs(id), secondary_contact_id INTEGER REFERENCES referral_contacts(id),
  source TEXT NOT NULL CHECK (source IN ('seed','auto','manual')), needs_review INTEGER NOT NULL DEFAULT 0, review_reason TEXT, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS referrals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ref_key TEXT NOT NULL UNIQUE, row_num INTEGER, notes TEXT, referral_source TEXT,
  referral_date_raw TEXT, referral_date TEXT, name TEXT, phone TEXT, contact TEXT, address TEXT, city TEXT, flag TEXT, hourly TEXT,
  missing_from_latest INTEGER NOT NULL DEFAULT 0, first_import_id INTEGER, last_import_id INTEGER,
  status_override TEXT, lost_reason_override TEXT, followup_override TEXT, user_notes TEXT
);
CREATE TABLE IF NOT EXISTS referral_matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ref_key TEXT NOT NULL, client_id INTEGER REFERENCES clients(id),
  status TEXT NOT NULL CHECK (status IN ('accepted','rejected','no_client')), source TEXT NOT NULL DEFAULT 'manual', evidence TEXT, decided_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS referral_matches_key ON referral_matches(ref_key);
CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, import_id INTEGER NOT NULL REFERENCES imports(id), row_num INTEGER, franchisee TEXT, status TEXT NOT NULL,
  scheduled_start TEXT, actual_start TEXT, checked_in_out TEXT, scheduled_end TEXT, actual_end TEXT, disposition_date TEXT, disposition TEXT,
  invoice_hold TEXT, caregiver_name TEXT, client_name TEXT NOT NULL, client_id INTEGER REFERENCES clients(id), actual_hours REAL, scheduled_hours REAL
);
CREATE INDEX IF NOT EXISTS shifts_client ON shifts(client_id);
CREATE TABLE IF NOT EXISTS billing_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT, import_id INTEGER NOT NULL REFERENCES imports(id), snapshot_date TEXT NOT NULL,
  client_id INTEGER NOT NULL REFERENCES clients(id), overture_id INTEGER NOT NULL, franchisee TEXT, last_name TEXT, first_name TEXT,
  billed_hours REAL, billing_per_hr REAL, total_billing REAL, caregiver_fees REAL, overture_fees REAL, gross_margin REAL, gross_margin_pct REAL,
  payer_type TEXT, inservice_days REAL, registry_days REAL
);
CREATE INDEX IF NOT EXISTS billing_import ON billing_snapshots(import_id);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS app_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL,
  failed_logins INTEGER NOT NULL DEFAULT 0, locked_until TEXT, created_at TEXT NOT NULL, last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS app_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, token_hash TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT, token_hash TEXT NOT NULL UNIQUE, note TEXT, created_by INTEGER, created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL, used_at TEXT, used_by INTEGER
);
CREATE TABLE IF NOT EXISTS prospects (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, type TEXT NOT NULL, area TEXT, address TEXT, phone TEXT, website TEXT,
  contact TEXT, why TEXT, approach TEXT, source_url TEXT, priority INTEGER NOT NULL DEFAULT 2, week_of TEXT,
  stage TEXT NOT NULL DEFAULT 'Not contacted', next_step TEXT, next_date TEXT, org_id INTEGER REFERENCES referral_orgs(id), notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS prospect_touches (
  id INTEGER PRIMARY KEY AUTOINCREMENT, prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
  day TEXT NOT NULL, kind TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS prospect_touches_prospect ON prospect_touches(prospect_id);
CREATE TABLE IF NOT EXISTS route_stops (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, address TEXT, zone TEXT, contact TEXT,
  kind TEXT NOT NULL DEFAULT 'Other', minutes INTEGER NOT NULL DEFAULT 15, org_id INTEGER REFERENCES referral_orgs(id),
  strategic INTEGER NOT NULL DEFAULT 0, off_route INTEGER NOT NULL DEFAULT 0, lat REAL, lon REAL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS route_visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, stop_id INTEGER NOT NULL REFERENCES route_stops(id) ON DELETE CASCADE,
  day TEXT NOT NULL, outcome TEXT NOT NULL, minutes INTEGER, note TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS route_visits_stop ON route_visits(stop_id);
CREATE TABLE IF NOT EXISTS route_plan (
  id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, stop_id INTEGER NOT NULL REFERENCES route_stops(id) ON DELETE CASCADE,
  fixed_min INTEGER, UNIQUE (day, stop_id)
);
CREATE TABLE IF NOT EXISTS review_asks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER NOT NULL UNIQUE REFERENCES clients(id), stage TEXT NOT NULL,
  asked_on TEXT, channel TEXT, note TEXT, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_text (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

/** Postgres equivalent: applied once as a Supabase migration (see db/postgres-schema.sql). */
export const PG_SCHEMA = SQLITE_SCHEMA.replace(/INTEGER PRIMARY KEY AUTOINCREMENT/g, "SERIAL PRIMARY KEY").replace(/\bREAL\b/g, "DOUBLE PRECISION");

// ---------------------------------------------------------------- sqlite adapter

type SqliteDb = import("better-sqlite3").Database;

function sqliteAdapter(raw: SqliteDb): DB {
  let chain: Promise<unknown> = Promise.resolve();
  const norm = (p?: unknown[]) => (p ?? []).map((v) => (typeof v === "boolean" ? (v ? 1 : 0) : v));
  const base = {
    dialect: "sqlite" as const,
    async all<T>(sql: string, params?: unknown[]) {
      return raw.prepare(sql).all(...norm(params)) as T[];
    },
    async get<T>(sql: string, params?: unknown[]) {
      return raw.prepare(sql).get(...norm(params)) as T | undefined;
    },
    async run(sql: string, params?: unknown[]) {
      const stmt = raw.prepare(sql);
      return stmt.reader ? (stmt.all(...norm(params)).length) : stmt.run(...norm(params)).changes;
    },
    async insertMany(table: string, cols: string[], rows: unknown[][]) {
      const stmt = raw.prepare(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`);
      for (const r of rows) stmt.run(...norm(r));
    },
    async close() {
      raw.close();
    },
  };
  const db: DB = {
    ...base,
    // One transaction at a time on the single connection.
    tx<T>(fn: (d: DB) => Promise<T>) {
      const next = chain.then(async () => {
        raw.exec("BEGIN");
        const inner: DB = { ...base, tx: (f) => f(inner) };
        try {
          const out = await fn(inner);
          raw.exec("COMMIT");
          return out;
        } catch (e) {
          raw.exec("ROLLBACK");
          throw e;
        }
      });
      chain = next.catch(() => undefined);
      return next;
    },
  };
  return db;
}

// ---------------------------------------------------------------- postgres adapter

export const toPg = (sql: string) => {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
};

type PgSql = import("postgres").Sql | import("postgres").TransactionSql;

function pgAdapter(sql: PgSql, root?: import("postgres").Sql): DB {
  const q = <T>(text: string, params?: unknown[]) => sql.unsafe(toPg(text), (params ?? []) as never[]) as unknown as Promise<T[] & { count: number }>;
  const db: DB = {
    dialect: "pg",
    async all<T>(text: string, params?: unknown[]) {
      return [...(await q<T>(text, params))];
    },
    async get<T>(text: string, params?: unknown[]) {
      return (await q<T>(text, params))[0];
    },
    async run(text: string, params?: unknown[]) {
      return (await q(text, params)).count ?? 0;
    },
    async insertMany(table: string, cols: string[], rows: unknown[][]) {
      const per = Math.max(1, Math.floor(30000 / cols.length));
      for (let i = 0; i < rows.length; i += per) {
        const chunk = rows.slice(i, i + per);
        let n = 0;
        const values = chunk.map(() => `(${cols.map(() => `$${++n}`).join(", ")})`).join(", ");
        await sql.unsafe(`INSERT INTO ${table} (${cols.join(", ")}) VALUES ${values}`, chunk.flat() as never[]);
      }
    },
    async tx<T>(fn: (d: DB) => Promise<T>) {
      if (!root) return fn(db); // already inside a transaction
      return (await root.begin((t) => fn(pgAdapter(t)))) as T;
    },
    async close() {
      await root?.end();
    },
  };
  return db;
}

// ---------------------------------------------------------------- open / init

export const nowIso = () => new Date().toISOString();

export { dataDir } from "./paths";
import { dataDir } from "./paths";

export const isHosted = () => !!process.env.DATABASE_URL;
/** Running on a serverless host (Netlify/AWS) rather than this PC. */
export const isServerless = () => !!(process.env.NETLIFY || process.env.SITE_ID || process.env.AWS_LAMBDA_FUNCTION_NAME);

export async function seedOrgs(db: DB) {
  const have = await db.get<{ n: number }>("SELECT CAST(count(*) AS INTEGER) AS n FROM referral_orgs");
  if ((have?.n ?? 0) >= ORG_DEFS.length) return;
  await db.tx(async (t) => {
    for (const o of ORG_DEFS) {
      await t.run("INSERT INTO referral_orgs (name, category, source) VALUES (?, ?, 'seed') ON CONFLICT DO NOTHING", [o.name, o.category]);
      const id = (await t.get<{ id: number }>("SELECT id FROM referral_orgs WHERE name = ?", [o.name]))!.id;
      for (const c of o.contacts) await t.run("INSERT INTO referral_contacts (org_id, name) VALUES (?, ?) ON CONFLICT DO NOTHING", [id, c.name]);
    }
  });
}

/** Open SQLite (file or ":memory:"), create the schema and seed orgs. */
export async function openSqlite(file?: string): Promise<DB> {
  const { default: Database } = await import("better-sqlite3");
  const target = file ?? path.join(dataDir(), "crm.db");
  if (target !== ":memory:") fs.mkdirSync(path.dirname(target), { recursive: true });
  const raw = new Database(target);
  raw.pragma("journal_mode = WAL");
  raw.pragma("foreign_keys = ON");
  raw.exec(SQLITE_SCHEMA);
  const db = sqliteAdapter(raw);
  await seedOrgs(db);
  return db;
}

/** Open Postgres from DATABASE_URL. The schema is applied as a migration, not here. */
export async function openPostgres(url = process.env.DATABASE_URL!): Promise<DB> {
  const { default: postgres } = await import("postgres");
  // prepare:false for Supabase's transaction pooler; small pool for serverless.
  const sql = postgres(url, { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 10, onnotice: () => undefined });
  const db = pgAdapter(sql, sql);
  await seedOrgs(db);
  return db;
}

/** Back-compat for scripts/tests: `openDb()` = local SQLite, `openDb(":memory:")` = in-memory. */
export const openDb = (file?: string) => openSqlite(file);

const g = globalThis as unknown as { __crmDb?: Promise<DB> };
/** Process-wide connection (survives Next.js dev hot reloads). */
export function getDb(): Promise<DB> {
  if (!g.__crmDb) {
    // Never fall back to a local file database on a server: fail loudly instead.
    if (!isHosted() && isServerless()) return Promise.reject(new Error("DATABASE_URL is not set for this deployment."));
    g.__crmDb = (isHosted() ? openPostgres() : openSqlite()).catch((e) => {
      g.__crmDb = undefined;
      throw e;
    });
  }
  return g.__crmDb;
}

export async function getSettings(db: DB): Promise<Settings> {
  const rows = await db.all<{ key: string; value: string }>("SELECT key, value FROM settings");
  const s = { ...DEFAULT_SETTINGS } as Settings;
  for (const r of rows) if (r.key in s && Number.isFinite(Number(r.value))) (s as Record<string, number>)[r.key] = Number(r.value);
  return s;
}

export async function orgIdByName(db: DB, name: string | null): Promise<number | null> {
  if (!name) return null;
  return (await db.get<{ id: number }>("SELECT id FROM referral_orgs WHERE name = ?", [name]))?.id ?? null;
}

export async function contactId(db: DB, orgId: number | null, name: string | null): Promise<number | null> {
  if (!orgId || !name) return null;
  await db.run("INSERT INTO referral_contacts (org_id, name) VALUES (?, ?) ON CONFLICT DO NOTHING", [orgId, name]);
  return (await db.get<{ id: number }>("SELECT id FROM referral_contacts WHERE org_id = ? AND name = ?", [orgId, name]))?.id ?? null;
}
