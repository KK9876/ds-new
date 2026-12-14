CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  phone TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE profile_sessions (
  token_hash TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id),
  expires_at INTEGER NOT NULL
);
CREATE INDEX profile_sessions_expiry ON profile_sessions(expires_at);

CREATE TABLE profile_email_links (
  email TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  phone TEXT,
  sent_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX profile_email_links_expiry ON profile_email_links(expires_at);

CREATE TABLE profile_email_rate (
  client_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX profile_email_rate_expiry ON profile_email_rate(expires_at);

CREATE TABLE profile_gifts (
  gift_id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES profiles(id),
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX profile_gifts_history ON profile_gifts(profile_id, created_at DESC, gift_id DESC);
