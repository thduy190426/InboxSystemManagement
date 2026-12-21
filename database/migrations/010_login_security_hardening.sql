-- Login security hardening: atomic outbox claims, dedup uniqueness, and DB-backed step-up OTP challenges.
ALTER TABLE notifications ADD UNIQUE KEY uq_notifications_user_security_event (user_id, security_event_id);

ALTER TABLE login_activity_events ADD UNIQUE KEY uq_login_activity_user_dedup (user_id, dedup_key);

ALTER TABLE security_alert_deliveries ADD COLUMN locked_at DATETIME NULL AFTER next_retry_at;

CREATE TABLE security_reauth_challenges (
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  KEY idx_security_reauth_expires_at (expires_at),
  CONSTRAINT fk_security_reauth_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
