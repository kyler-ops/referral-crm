import os from "node:os";
import path from "node:path";

/**
 * Where client data lives: raw exports, the SQLite database, reports, name mappings.
 * Default: ~/ReferralCRMData (e.g. C:\Users\<you>\ReferralCRMData), deliberately OUTSIDE the
 * synced project folder. Override with CRM_DATA_DIR.
 * Built at runtime so the bundler's file tracer never pulls local data into a deploy.
 */
export function dataDir(): string {
  const dir = process.env.CRM_DATA_DIR ?? path.join(os.homedir(), "ReferralCRMData");
  return path.resolve(dir);
}
