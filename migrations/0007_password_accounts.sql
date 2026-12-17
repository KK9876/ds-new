ALTER TABLE profiles ADD COLUMN password_salt TEXT;
ALTER TABLE profiles ADD COLUMN password_hash TEXT;
CREATE UNIQUE INDEX profiles_password_email ON profiles(signup_email)
WHERE password_hash IS NOT NULL;
