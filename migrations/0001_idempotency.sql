CREATE TABLE IF NOT EXISTS idempotency_records (
  key_hash   TEXT PRIMARY KEY,
  operation  TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('pending','done')),
  result_ref TEXT,
  claimed_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
