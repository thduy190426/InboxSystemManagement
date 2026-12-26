-- Add optional admin reply and reply metadata columns to support_tickets.
ALTER TABLE support_tickets
  ADD COLUMN admin_reply TEXT NULL AFTER status,
  ADD COLUMN replied_by BIGINT UNSIGNED NULL AFTER admin_reply,
  ADD COLUMN replied_at DATETIME NULL AFTER replied_by,
  ADD KEY idx_support_tickets_replied_by (replied_by),
  ADD CONSTRAINT fk_support_tickets_replied_by
    FOREIGN KEY (replied_by) REFERENCES users (id)
    ON DELETE SET NULL;
