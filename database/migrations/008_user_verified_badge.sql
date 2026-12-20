-- Admin-granted verified blue badge for trusted accounts (admins/owners always verified by default).
ALTER TABLE users ADD COLUMN is_verified_badge TINYINT(1) NOT NULL DEFAULT 0 AFTER role;
