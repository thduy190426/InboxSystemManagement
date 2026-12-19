-- Account lifecycle: 30-day scheduled deletion grace period and explicit recovery challenges.
ALTER TABLE users ADD COLUMN deletion_scheduled_at DATETIME NULL DEFAULT NULL AFTER deactivated_at;
ALTER TABLE users ADD COLUMN deletion_requested_at DATETIME NULL DEFAULT NULL AFTER deletion_scheduled_at;
ALTER TABLE users ADD COLUMN deletion_reason VARCHAR(255) NULL DEFAULT NULL AFTER deletion_requested_at;
ALTER TABLE users ADD KEY idx_users_deletion_scheduled (deleted_at, deletion_scheduled_at);

CREATE TABLE account_recovery_challenges (
  challenge_key VARCHAR(128) NOT NULL,
  kind ENUM('reactivate', 'cancel_deletion') NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (challenge_key),
  KEY idx_account_recovery_user_kind (user_id, kind),
  KEY idx_account_recovery_expires_at (expires_at),
  CONSTRAINT fk_account_recovery_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
