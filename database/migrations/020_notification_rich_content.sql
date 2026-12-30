-- Rich formatting support for owner system-wide announcements (additive expand-only)
ALTER TABLE notifications
  ADD COLUMN content_format ENUM('plain', 'markdown', 'html') NOT NULL DEFAULT 'plain' AFTER body,
  ADD COLUMN rich_body MEDIUMTEXT NULL AFTER content_format;
