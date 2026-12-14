export const STALE_MS = 60_000;
const TTL_MS = 7 * 24 * 3600_000;

export type ClaimResult =
  | { kind: "won" }
  | { kind: "done"; ref: string }
  | { kind: "in_progress" }
  | { kind: "stale" };

/** Claim the key before any side effect (plan Fix 2). */
export async function claim(db: D1Database, keyHash: string, op: string, now = Date.now()): Promise<ClaimResult> {
  const ins = await db
    .prepare("INSERT INTO idempotency_records (key_hash, operation, status, claimed_at, expires_at) VALUES (?1, ?2, 'pending', ?3, ?4) ON CONFLICT(key_hash) DO NOTHING")
    .bind(keyHash, op, now, now + TTL_MS)
    .run();
  if (ins.meta.changes === 1) return { kind: "won" };
  const row = await db.prepare("SELECT status, result_ref, claimed_at FROM idempotency_records WHERE key_hash = ?1").bind(keyHash).first<{ status: string; result_ref: string | null; claimed_at: number }>();
  if (!row) return claim(db, keyHash, op, now);
  if (row.status === "done" && row.result_ref) return { kind: "done", ref: row.result_ref };
  return now - row.claimed_at < STALE_MS ? { kind: "in_progress" } : { kind: "stale" };
}

/** Take over a stale claim atomically; only one caller succeeds. */
export async function takeOver(db: D1Database, keyHash: string, now = Date.now()): Promise<boolean> {
  const r = await db
    .prepare("UPDATE idempotency_records SET claimed_at = ?2 WHERE key_hash = ?1 AND status = 'pending' AND claimed_at < ?3")
    .bind(keyHash, now, now - STALE_MS)
    .run();
  return r.meta.changes === 1;
}

export async function complete(db: D1Database, keyHash: string, ref: string): Promise<void> {
  await db.prepare("UPDATE idempotency_records SET status = 'done', result_ref = ?2 WHERE key_hash = ?1").bind(keyHash, ref).run();
}

export async function release(db: D1Database, keyHash: string): Promise<void> {
  await db.prepare("DELETE FROM idempotency_records WHERE key_hash = ?1 AND status = 'pending'").bind(keyHash).run();
}
