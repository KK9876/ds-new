CREATE TABLE game_rooms (
  id TEXT PRIMARY KEY,
  game TEXT NOT NULL,
  host_hash TEXT NOT NULL,
  guest_hash TEXT,
  state TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);
CREATE INDEX game_rooms_expiry ON game_rooms(expires_at);
