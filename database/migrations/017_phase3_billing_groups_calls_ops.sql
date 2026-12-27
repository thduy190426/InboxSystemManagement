-- Phase 3 (additive expand-only): payment intents/gateways/refunds/proration/coupons, group invite limits/bans, edited message comments, and hidden call log entries.
CREATE TABLE payment_intents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  provider ENUM('sandbox', 'vnpay', 'momo', 'stripe') NOT NULL,
  status ENUM('pending', 'succeeded', 'failed', 'canceled', 'expired', 'refunded') NOT NULL DEFAULT 'pending',
  plan_tier ENUM('plus', 'pro') NOT NULL,
  billing_cycle ENUM('monthly', 'yearly') NOT NULL,
  amount DECIMAL(12, 0) NOT NULL DEFAULT 0,
  original_amount DECIMAL(12, 0) NOT NULL DEFAULT 0,
  discount_amount DECIMAL(12, 0) NOT NULL DEFAULT 0,
  proration_credit DECIMAL(12, 0) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'VND',
  promotion_id BIGINT UNSIGNED NULL,
  promotion_name VARCHAR(120) NULL,
  coupon_code VARCHAR(40) NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  external_tx_id VARCHAR(128) NULL,
  checkout_url VARCHAR(1000) NULL,
  failure_reason VARCHAR(500) NULL,
  metadata_json JSON NULL,
  transaction_id BIGINT UNSIGNED NULL,
  expires_at DATETIME NULL,
  completed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_intents_public_id (public_id),
  UNIQUE KEY uq_payment_intents_idempotency (idempotency_key),
  KEY idx_payment_intents_user_status (user_id, status, created_at),
  KEY idx_payment_intents_provider_ext (provider, external_tx_id),
  KEY idx_payment_intents_promotion (promotion_id),
  KEY idx_payment_intents_tx (transaction_id),
  CONSTRAINT fk_payment_intents_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_payment_intents_promotion
    FOREIGN KEY (promotion_id) REFERENCES subscription_promotions (id)
    ON DELETE SET NULL,
  CONSTRAINT fk_payment_intents_tx
    FOREIGN KEY (transaction_id) REFERENCES subscription_transactions (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE subscription_transactions
  ADD COLUMN gateway_provider VARCHAR(32) NULL AFTER provider,
  ADD COLUMN external_tx_id VARCHAR(128) NULL AFTER gateway_provider,
  ADD COLUMN proration_credit DECIMAL(12, 0) NOT NULL DEFAULT 0 AFTER discount_amount,
  ADD COLUMN coupon_code VARCHAR(40) NULL AFTER promotion_name,
  ADD COLUMN refunded_at DATETIME NULL AFTER created_at,
  ADD COLUMN refunded_by BIGINT UNSIGNED NULL AFTER refunded_at,
  ADD COLUMN refund_reason VARCHAR(500) NULL AFTER refunded_by,
  ADD KEY idx_subscription_tx_external_tx (gateway_provider, external_tx_id),
  ADD KEY idx_subscription_tx_refunded_by (refunded_by),
  ADD CONSTRAINT fk_subscription_tx_refunded_by
    FOREIGN KEY (refunded_by) REFERENCES users (id)
    ON DELETE SET NULL;

CREATE TABLE subscription_coupons (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  code VARCHAR(40) NOT NULL,
  description_vi VARCHAR(200) NULL,
  description_en VARCHAR(200) NULL,
  discount_type ENUM('percent', 'fixed') NOT NULL DEFAULT 'percent',
  discount_value DECIMAL(12, 0) NOT NULL,
  max_discount_amount DECIMAL(12, 0) NULL,
  min_order_amount DECIMAL(12, 0) NOT NULL DEFAULT 0,
  target_plans_json JSON NOT NULL,
  target_cycles_json JSON NOT NULL,
  stackable TINYINT(1) NOT NULL DEFAULT 0,
  max_uses INT UNSIGNED NULL,
  uses_count INT UNSIGNED NOT NULL DEFAULT 0,
  per_user_limit INT UNSIGNED NOT NULL DEFAULT 1,
  starts_at DATETIME NULL,
  ends_at DATETIME NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sub_coupons_public_id (public_id),
  UNIQUE KEY uq_sub_coupons_code (code),
  KEY idx_sub_coupons_active_window (is_active, starts_at, ends_at),
  KEY idx_sub_coupons_created_by (created_by),
  KEY idx_sub_coupons_updated_by (updated_by),
  CONSTRAINT fk_sub_coupons_created_by
    FOREIGN KEY (created_by) REFERENCES users (id)
    ON DELETE SET NULL,
  CONSTRAINT fk_sub_coupons_updated_by
    FOREIGN KEY (updated_by) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE subscription_coupon_usages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  coupon_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  transaction_id BIGINT UNSIGNED NULL,
  discount_amount DECIMAL(12, 0) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sub_coupon_usages_coupon_user (coupon_id, user_id),
  KEY idx_sub_coupon_usages_user (user_id),
  KEY idx_sub_coupon_usages_tx (transaction_id),
  CONSTRAINT fk_sub_coupon_usages_coupon
    FOREIGN KEY (coupon_id) REFERENCES subscription_coupons (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_sub_coupon_usages_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_sub_coupon_usages_tx
    FOREIGN KEY (transaction_id) REFERENCES subscription_transactions (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE group_invite_tokens
  ADD COLUMN expires_at DATETIME NULL AFTER revoked_at,
  ADD COLUMN max_uses INT UNSIGNED NULL AFTER expires_at,
  ADD COLUMN uses_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER max_uses;

CREATE TABLE group_banned_users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversation_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  banned_by BIGINT UNSIGNED NULL,
  reason VARCHAR(300) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_group_banned_conv_user (conversation_id, user_id),
  KEY idx_group_banned_user (user_id),
  KEY idx_group_banned_by (banned_by),
  CONSTRAINT fk_group_banned_conv
    FOREIGN KEY (conversation_id) REFERENCES conversations (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_group_banned_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_group_banned_by
    FOREIGN KEY (banned_by) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE message_comments
  ADD COLUMN edited_at DATETIME NULL AFTER updated_at;

CREATE TABLE call_log_hidden_entries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  call_log_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_call_log_hidden_entry (call_log_id, user_id),
  KEY idx_call_log_hidden_user (user_id),
  CONSTRAINT fk_call_log_hidden_call
    FOREIGN KEY (call_log_id) REFERENCES call_logs (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_call_log_hidden_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
