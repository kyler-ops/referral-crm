// Owner-provided name mappings (tracker name -> OvertureXL client). They contain client
// names, so they are NOT in the code: they live in <data dir>/config/name-mappings.json
// (outside OneDrive, owner-only permissions). Server-only: never bundled for the browser.
// Keys are the tracker / shift-file strings exactly as they appear; matching uses
// rawKey() so spacing/case don't matter.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "../db/paths";

import type { ProbableSeed } from "./matching";
export type { ProbableSeed };

export interface NameMappings {
  /** High confidence: loaded as client_aliases with source = 'seed'. */
  aliases: { tracker: string; client: string }[];
  /** Confirmed by the owner: loaded as 'manual'. */
  confirmed: { tracker: string; client: string; note: string }[];
  /** Probable: pre-suggested in the review queue, never auto-accepted. */
  probable: ProbableSeed[];
}

const EMPTY: NameMappings = { aliases: [], confirmed: [], probable: [] };

export const nameMappingsPath = () => path.join(dataDir(), "config", "name-mappings.json");

export function loadNameMappings(): NameMappings {
  try {
    const raw = JSON.parse(fs.readFileSync(nameMappingsPath(), "utf8")) as Partial<NameMappings>;
    return { aliases: raw.aliases ?? [], confirmed: raw.confirmed ?? [], probable: raw.probable ?? [] };
  } catch {
    return EMPTY; // no file yet (fresh install, tests, hosted): nothing to seed
  }
}
