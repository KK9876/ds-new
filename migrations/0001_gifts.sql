CREATE TABLE gifts (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  photo_keys TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX gifts_expiry ON gifts (expires_at);
