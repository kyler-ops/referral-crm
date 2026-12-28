// Review-ask tracking (manual table; imports never touch it) and small text settings.

import { nowIso, type DB } from "./db";
import { REVIEW_CHANNELS, REVIEW_STAGES } from "./domain/reviews";

export interface ReviewAsk {
  clientId: number;
  stage: string;
  askedOn: string | null;
  channel: string | null;
  note: string | null;
  updatedAt: string;
}

export async function listReviewAsks(db: DB): Promise<Map<number, ReviewAsk>> {
  const rows = await db.all<Record<string, unknown>>("SELECT client_id, stage, asked_on, channel, note, updated_at FROM review_asks");
  return new Map(
    rows.map((r) => [
      Number(r.client_id),
      { clientId: Number(r.client_id), stage: String(r.stage), askedOn: r.asked_on ? String(r.asked_on) : null, channel: r.channel ? String(r.channel) : null, note: r.note ? String(r.note) : null, updatedAt: String(r.updated_at) },
    ]),
  );
}

export async function setReviewAsk(db: DB, clientId: number, e: { stage: string; askedOn?: string | null; channel?: string | null; note?: string | null }) {
  if (!REVIEW_STAGES.includes(e.stage as (typeof REVIEW_STAGES)[number])) throw new Error(`Invalid review stage: ${e.stage}`);
  if (e.channel && !REVIEW_CHANNELS.includes(e.channel as (typeof REVIEW_CHANNELS)[number])) throw new Error(`Invalid channel: ${e.channel}`);
  const v = (x: string | null | undefined) => (x == null || x.trim() === "" ? null : x.trim());
  await db.run(
    `INSERT INTO review_asks (client_id, stage, asked_on, channel, note, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (client_id) DO UPDATE SET stage = excluded.stage, asked_on = excluded.asked_on, channel = excluded.channel, note = excluded.note, updated_at = excluded.updated_at`,
    [clientId, e.stage, v(e.askedOn), v(e.channel), v(e.note), nowIso()],
  );
}

export async function getText(db: DB, key: string): Promise<string | null> {
  return (await db.get<{ value: string }>("SELECT value FROM app_text WHERE key = ?", [key]))?.value ?? null;
}

export async function setText(db: DB, key: string, value: string | null) {
  if (value == null || value.trim() === "") await db.run("DELETE FROM app_text WHERE key = ?", [key]);
  else await db.run("INSERT INTO app_text (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [key, value.trim()]);
}
