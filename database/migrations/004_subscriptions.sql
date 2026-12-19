-- Subscription tiers (free / plus / pro), active subscription state, and immutable billing transaction ledger.
ALTER TABLE users ADD COLUMN plan_tier ENUM('free', 'plus', 'pro') NOT NULL DEFAULT 'free' AFTER role;
ALTER TABLE users ADD KEY idx_users_plan_tier (plan_tier);

CREATE TABLE user_subscriptions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  plan_tier ENUM('free', 'plus', 'pro') NOT NULL DEFAULT 'free',
  billing_cycle ENUM('monthly', 'yearly', 'lifetime') NOT NULL DEFAULT 'monthly',
  status ENUM('active', 'canceled', 'expired') NOT NULL DEFAULT 'active',
  current_period_start DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  current_period_end DATETIME NULL,
  cancel_at_period_end TINYINT(1) NOT NULL DEFAULT 0,
  source ENUM('sandbox', 'admin', 'system') NOT NULL DEFAULT 'sandbox',
  canceled_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_subscriptions_public_id (public_id),
  KEY idx_user_subscriptions_user_status (user_id, status),
  KEY idx_user_subscriptions_status_end (status, current_period_end),
  CONSTRAINT fk_user_subscriptions_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE subscription_transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  subscription_id BIGINT UNSIGNED NULL,
  plan_tier ENUM('free', 'plus', 'pro') NOT NULL,
  billing_cycle ENUM('monthly', 'yearly', 'lifetime') NOT NULL,
  amount DECIMAL(12, 0) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'VND',
  provider ENUM('sandbox', 'manual_admin') NOT NULL DEFAULT 'sandbox',
  idempotency_key VARCHAR(128) NOT NULL,
  status ENUM('succeeded', 'failed', 'refunded') NOT NULL DEFAULT 'succeeded',
  note VARCHAR(500) NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_subscription_tx_public_id (public_id),
  UNIQUE KEY uq_subscription_tx_idempotency (idempotency_key),
  KEY idx_subscription_tx_user_created (user_id, created_at),
  KEY idx_subscription_tx_status_created (status, created_at),
  KEY idx_subscription_tx_subscription (subscription_id),
  KEY idx_subscription_tx_created_by (created_by),
  CONSTRAINT fk_subscription_tx_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_subscription_tx_subscription
    FOREIGN KEY (subscription_id) REFERENCES user_subscriptions (id)
    ON DELETE SET NULL,
  CONSTRAINT fk_subscription_tx_created_by
    FOREIGN KEY (created_by) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
