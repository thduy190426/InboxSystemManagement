-- Subscription holiday / special-occasion promotions and transaction discount snapshots.
CREATE TABLE subscription_promotions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  name_vi VARCHAR(120) NOT NULL,
  name_en VARCHAR(120) NULL,
  occasion VARCHAR(80) NULL,
  discount_type ENUM('percent', 'fixed') NOT NULL DEFAULT 'percent',
  discount_value DECIMAL(12, 0) NOT NULL,
  target_plans_json JSON NOT NULL,
  target_cycles_json JSON NOT NULL,
  starts_at DATETIME NOT NULL,
  ends_at DATETIME NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sub_promotions_public_id (public_id),
  KEY idx_sub_promotions_active_window (is_active, starts_at, ends_at),
  KEY idx_sub_promotions_created_by (created_by),
  KEY idx_sub_promotions_updated_by (updated_by),
  CONSTRAINT fk_sub_promotions_created_by
    FOREIGN KEY (created_by) REFERENCES users (id)
    ON DELETE SET NULL,
  CONSTRAINT fk_sub_promotions_updated_by
    FOREIGN KEY (updated_by) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE subscription_transactions
  ADD COLUMN original_amount DECIMAL(12, 0) NULL AFTER amount,
  ADD COLUMN discount_amount DECIMAL(12, 0) NOT NULL DEFAULT 0 AFTER original_amount,
  ADD COLUMN promotion_id BIGINT UNSIGNED NULL AFTER note,
  ADD COLUMN promotion_name VARCHAR(120) NULL AFTER promotion_id,
  ADD KEY idx_subscription_tx_promotion (promotion_id),
  ADD CONSTRAINT fk_subscription_tx_promotion
    FOREIGN KEY (promotion_id) REFERENCES subscription_promotions (id)
    ON DELETE SET NULL;
