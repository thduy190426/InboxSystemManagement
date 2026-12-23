-- Admin-editable subscription plan catalog overrides (names, descriptions, pricing, entitlements).
CREATE TABLE subscription_plan_configs (
  plan_tier ENUM('free', 'plus', 'pro') NOT NULL,
  display_name_vi VARCHAR(80) NULL,
  display_name_en VARCHAR(80) NULL,
  description_vi VARCHAR(240) NULL,
  description_en VARCHAR(240) NULL,
  price_monthly DECIMAL(12, 0) NOT NULL DEFAULT 0,
  price_yearly DECIMAL(12, 0) NOT NULL DEFAULT 0,
  yearly_discount_percent TINYINT UNSIGNED NOT NULL DEFAULT 0,
  highlighted TINYINT(1) NOT NULL DEFAULT 0,
  entitlements_json JSON NOT NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (plan_tier),
  KEY idx_subscription_plan_configs_updated_by (updated_by),
  CONSTRAINT fk_subscription_plan_configs_updated_by
    FOREIGN KEY (updated_by) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
