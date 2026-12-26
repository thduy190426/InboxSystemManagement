-- Multi-device client state sync, zero-knowledge E2EE vault backups, and subscription renewal reminder deduplication.
CREATE TABLE subscription_renewal_reminders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  subscription_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  period_end_at DATETIME NOT NULL,
  plan_tier VARCHAR(32) NOT NULL,
  billing_cycle VARCHAR(32) NOT NULL,
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_sub_period_reminder (subscription_id, period_end_at),
  KEY idx_sub_reminder_user (user_id),
  CONSTRAINT fk_sub_renewal_reminders_subscription
    FOREIGN KEY (subscription_id) REFERENCES user_subscriptions (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_sub_renewal_reminders_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_client_state (
  user_id BIGINT UNSIGNED NOT NULL,
  recent_searches_json TEXT NULL,
  chat_heads_json TEXT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_user_client_state_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE e2ee_vault_backups (
  user_id BIGINT UNSIGNED NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  header_json MEDIUMTEXT NOT NULL,
  records_json LONGTEXT NOT NULL,
  record_count INT UNSIGNED NOT NULL DEFAULT 0,
  device_label VARCHAR(120) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_e2ee_vault_backups_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
