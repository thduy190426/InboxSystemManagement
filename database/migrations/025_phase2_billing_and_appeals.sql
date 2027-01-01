-- Migration 025: Phase 2 SaaS Billing (VAT profiles, scheduled plan/cycle switches, cancel survey, self-service refund requests)

ALTER TABLE user_subscriptions
  ADD COLUMN scheduled_plan_tier ENUM('free', 'plus', 'pro') NULL DEFAULT NULL AFTER cancel_at_period_end,
  ADD COLUMN scheduled_billing_cycle ENUM('monthly', 'yearly') NULL DEFAULT NULL AFTER scheduled_plan_tier,
  ADD COLUMN cancel_reason VARCHAR(64) NULL DEFAULT NULL AFTER canceled_at,
  ADD COLUMN cancel_feedback VARCHAR(500) NULL DEFAULT NULL AFTER cancel_reason;

CREATE TABLE user_billing_profiles (
  user_id BIGINT UNSIGNED NOT NULL,
  company_name VARCHAR(180) NULL,
  tax_id VARCHAR(64) NULL,
  billing_address VARCHAR(320) NULL,
  billing_email VARCHAR(190) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_user_billing_profiles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE subscription_refund_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  transaction_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(500) NOT NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  admin_note VARCHAR(500) NULL,
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sub_refund_req_public_id (public_id),
  KEY idx_sub_refund_req_user_tx (user_id, transaction_id, status),
  KEY idx_sub_refund_req_status_created (status, created_at),
  CONSTRAINT fk_sub_refund_req_tx FOREIGN KEY (transaction_id) REFERENCES subscription_transactions (id) ON DELETE CASCADE,
  CONSTRAINT fk_sub_refund_req_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_sub_refund_req_reviewer FOREIGN KEY (reviewed_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
