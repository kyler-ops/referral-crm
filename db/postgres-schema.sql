CREATE TABLE IF NOT EXISTS imports (
  id SERIAL PRIMARY KEY, kind TEXT NOT NULL, file_name TEXT NOT NULL, imported_at TEXT NOT NULL,
  row_count INTEGER NOT NULL, dropped_count INTEGER NOT NULL DEFAULT 0, as_of TEXT, summary_json TEXT
);
CREATE TABLE IF NOT EXISTS referral_orgs (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, category TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'seed'
);
CREATE TABLE IF NOT EXISTS referral_contacts (
  id SERIAL PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES referral_orgs(id), name TEXT NOT NULL, UNIQUE (org_id, name)
);
CREATE TABLE IF NOT EXISTS clients (
  id SERIAL PRIMARY KEY, overture_id INTEGER UNIQUE, canonical_name TEXT NOT NULL, name_key TEXT NOT NULL,
  first_name TEXT, last_name TEXT, payer_type TEXT, derived_status TEXT,
  status_override TEXT, churn_reason TEXT, notes TEXT,
  attr_org_id INTEGER REFERENCES referral_orgs(id), attr_contact_id INTEGER REFERENCES referral_contacts(id), attr_note TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS clients_name_key ON clients(name_key);
CREATE TABLE IF NOT EXISTS client_aliases (
  id SERIAL PRIMARY KEY, alias_key TEXT NOT NULL UNIQUE, alias TEXT NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id),
  source TEXT NOT NULL CHECK (source IN ('seed','auto','manual')), confidence DOUBLE PRECISION, note TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS source_aliases (
  id SERIAL PRIMARY KEY, raw_key TEXT NOT NULL UNIQUE, raw TEXT NOT NULL,
  org_id INTEGER REFERENCES referral_orgs(id), contact_id INTEGER REFERENCES referral_contacts(id), sub_channel TEXT,
  secondary_org_id INTEGER REFERENCES referral_orgs(id), secondary_contact_id INTEGER REFERENCES referral_contacts(id),
  source TEXT NOT NULL CHECK (source IN ('seed','auto','manual')), needs_review INTEGER NOT NULL DEFAULT 0, review_reason TEXT, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS referrals (
  id SERIAL PRIMARY KEY, ref_key TEXT NOT NULL UNIQUE, row_num INTEGER, notes TEXT, referral_source TEXT,
  referral_date_raw TEXT, referral_date TEXT, name TEXT, phone TEXT, contact TEXT, address TEXT, city TEXT, flag TEXT, hourly TEXT,
  missing_from_latest INTEGER NOT NULL DEFAULT 0, first_import_id INTEGER, last_import_id INTEGER,
  status_override TEXT, lost_reason_override TEXT, followup_override TEXT, user_notes TEXT
);
CREATE TABLE IF NOT EXISTS referral_matches (
  id SERIAL PRIMARY KEY, ref_key TEXT NOT NULL, client_id INTEGER REFERENCES clients(id),
  status TEXT NOT NULL CHECK (status IN ('accepted','rejected','no_client')), source TEXT NOT NULL DEFAULT 'manual', evidence TEXT, decided_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS referral_matches_key ON referral_matches(ref_key);
CREATE TABLE IF NOT EXISTS shifts (
  id SERIAL PRIMARY KEY, import_id INTEGER NOT NULL REFERENCES imports(id), row_num INTEGER, franchisee TEXT, status TEXT NOT NULL,
  scheduled_start TEXT, actual_start TEXT, checked_in_out TEXT, scheduled_end TEXT, actual_end TEXT, disposition_date TEXT, disposition TEXT,
  invoice_hold TEXT, caregiver_name TEXT, client_name TEXT NOT NULL, client_id INTEGER REFERENCES clients(id), actual_hours DOUBLE PRECISION, scheduled_hours DOUBLE PRECISION
);
CREATE INDEX IF NOT EXISTS shifts_client ON shifts(client_id);
CREATE TABLE IF NOT EXISTS billing_snapshots (
  id SERIAL PRIMARY KEY, import_id INTEGER NOT NULL REFERENCES imports(id), snapshot_date TEXT NOT NULL,
  client_id INTEGER NOT NULL REFERENCES clients(id), overture_id INTEGER NOT NULL, franchisee TEXT, last_name TEXT, first_name TEXT,
  billed_hours DOUBLE PRECISION, billing_per_hr DOUBLE PRECISION, total_billing DOUBLE PRECISION, caregiver_fees DOUBLE PRECISION, overture_fees DOUBLE PRECISION, gross_margin DOUBLE PRECISION, gross_margin_pct DOUBLE PRECISION,
  payer_type TEXT, inservice_days DOUBLE PRECISION, registry_days DOUBLE PRECISION
);
CREATE INDEX IF NOT EXISTS billing_import ON billing_snapshots(import_id);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS app_users (
  id SERIAL PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password_hash TEXT NOT NULL,
  failed_logins INTEGER NOT NULL DEFAULT 0, locked_until TEXT, created_at TEXT NOT NULL, last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS app_sessions (
  id SERIAL PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_invites (
  id SERIAL PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, note TEXT, created_by INTEGER, created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL, used_at TEXT, used_by INTEGER
);
CREATE TABLE IF NOT EXISTS prospects (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, type TEXT NOT NULL, area TEXT, address TEXT, phone TEXT, website TEXT,
  contact TEXT, why TEXT, approach TEXT, source_url TEXT, priority INTEGER NOT NULL DEFAULT 2, week_of TEXT,
  stage TEXT NOT NULL DEFAULT 'Not contacted', next_step TEXT, next_date TEXT, org_id INTEGER REFERENCES referral_orgs(id), notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS prospect_touches (
  id SERIAL PRIMARY KEY, prospect_id INTEGER NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
  day TEXT NOT NULL, kind TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS prospect_touches_prospect ON prospect_touches(prospect_id);
CREATE TABLE IF NOT EXISTS route_stops (
  id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, address TEXT, zone TEXT, contact TEXT,
  kind TEXT NOT NULL DEFAULT 'Other', minutes INTEGER NOT NULL DEFAULT 15, org_id INTEGER REFERENCES referral_orgs(id),
  strategic INTEGER NOT NULL DEFAULT 0, off_route INTEGER NOT NULL DEFAULT 0, lat DOUBLE PRECISION, lon DOUBLE PRECISION, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS route_visits (
  id SERIAL PRIMARY KEY, stop_id INTEGER NOT NULL REFERENCES route_stops(id) ON DELETE CASCADE,
  day TEXT NOT NULL, outcome TEXT NOT NULL, minutes INTEGER, note TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS route_visits_stop ON route_visits(stop_id);
CREATE TABLE IF NOT EXISTS route_plan (
  id SERIAL PRIMARY KEY, day TEXT NOT NULL, stop_id INTEGER NOT NULL REFERENCES route_stops(id) ON DELETE CASCADE,
  fixed_min INTEGER, UNIQUE (day, stop_id)
);
CREATE TABLE IF NOT EXISTS review_asks (
  id SERIAL PRIMARY KEY, client_id INTEGER NOT NULL UNIQUE REFERENCES clients(id), stage TEXT NOT NULL,
  asked_on TEXT, channel TEXT, note TEXT, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_text (key TEXT PRIMARY KEY, value TEXT NOT NULL);

-- Lock down: only the app's server connection (table owner) can read or write.
ALTER TABLE imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE referral_orgs ENABLE ROW LEVEL SECURITY;
ALTER TABLE referral_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE client_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE source_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE referral_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE prospects ENABLE ROW LEVEL SECURITY;
ALTER TABLE prospect_touches ENABLE ROW LEVEL SECURITY;
ALTER TABLE route_stops ENABLE ROW LEVEL SECURITY;
ALTER TABLE route_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE route_plan ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_asks ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_text ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON imports, referral_orgs, referral_contacts, clients, client_aliases, source_aliases, referrals, referral_matches, shifts, billing_snapshots, settings, app_users, app_sessions, app_invites, prospects, prospect_touches, route_stops, route_visits, route_plan, review_asks, app_text FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
