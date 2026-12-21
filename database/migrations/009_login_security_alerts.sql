-- Login anomaly alerts: session device/geo columns, trusted devices, confirmed locations, login activity ledger, and async delivery outbox.
ALTER TABLE user_sessions ADD COLUMN device_key_hash CHAR(64) NULL AFTER device_name;
ALTER TABLE user_sessions ADD COLUMN browser_name VARCHAR(64) NULL AFTER device_key_hash;
ALTER TABLE user_sessions ADD COLUMN os_name VARCHAR(64) NULL AFTER browser_name;
ALTER TABLE user_sessions ADD COLUMN geo_country VARCHAR(64) NULL AFTER ip_address;
ALTER TABLE user_sessions ADD COLUMN geo_region VARCHAR(80) NULL AFTER geo_country;
ALTER TABLE user_sessions ADD COLUMN geo_city VARCHAR(80) NULL AFTER geo_region;
ALTER TABLE user_sessions ADD COLUMN geo_source VARCHAR(32) NULL AFTER geo_city;
ALTER TABLE user_sessions ADD INDEX idx_user_sessions_user_device (user_id, device_key_hash);

ALTER TABLE notifications ADD COLUMN security_event_id CHAR(36) NULL AFTER milestone_event_date;

CREATE TABLE trusted_devices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  device_key_hash CHAR(64) NOT NULL,
  device_label VARCHAR(120) NULL,
  browser_name VARCHAR(64) NULL,
  os_name VARCHAR(64) NULL,
  last_ip_address VARCHAR(45) NULL,
  last_geo_country VARCHAR(64) NULL,
  last_geo_region VARCHAR(80) NULL,
  last_geo_city VARCHAR(80) NULL,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  confirmed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_trusted_devices_user_key (user_id, device_key_hash),
  KEY idx_trusted_devices_user_active (user_id, revoked_at, last_seen_at),
  CONSTRAINT fk_trusted_devices_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_known_locations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  location_key CHAR(64) NOT NULL,
  geo_country VARCHAR(64) NOT NULL,
  geo_region VARCHAR(80) NOT NULL DEFAULT '',
  geo_city VARCHAR(80) NOT NULL DEFAULT '',
  first_confirmed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_known_locations_user_key (user_id, location_key),
  KEY idx_known_locations_user_seen (user_id, last_seen_at),
  CONSTRAINT fk_known_locations_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE login_activity_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NULL,
  auth_method ENUM('password', 'google', 'facebook', '2fa', 'recovery') NOT NULL,
  outcome ENUM('success', 'failed_password', 'failed_2fa', 'blocked') NOT NULL,
  is_anomaly TINYINT(1) NOT NULL DEFAULT 0,
  severity ENUM('info', 'warning', 'high', 'critical') NOT NULL DEFAULT 'info',
  reasons_json JSON NULL,
  attempt_count INT UNSIGNED NOT NULL DEFAULT 1,
  window_started_at DATETIME NULL,
  window_ended_at DATETIME NULL,
  dedup_key VARCHAR(160) NULL,
  device_key_hash CHAR(64) NULL,
  device_name VARCHAR(120) NULL,
  browser_name VARCHAR(64) NULL,
  os_name VARCHAR(64) NULL,
  user_agent VARCHAR(500) NULL,
  ip_address VARCHAR(45) NULL,
  geo_country VARCHAR(64) NULL,
  geo_region VARCHAR(80) NULL,
  geo_city VARCHAR(80) NULL,
  geo_source VARCHAR(32) NULL,
  resolution_status ENUM('none', 'pending', 'confirmed', 'rejected', 'acknowledged') NOT NULL DEFAULT 'none',
  resolved_at DATETIME NULL,
  resolved_by_session_id BIGINT UNSIGNED NULL,
  remember_device TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_login_activity_public_id (public_id),
  KEY idx_login_activity_user_created (user_id, created_at DESC, id DESC),
  KEY idx_login_activity_user_outcome_created (user_id, outcome, created_at DESC),
  KEY idx_login_activity_user_anomaly_status (user_id, is_anomaly, resolution_status, created_at DESC),
  KEY idx_login_activity_dedup (user_id, dedup_key),
  KEY idx_login_activity_session (session_id),
  CONSTRAINT fk_login_activity_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_login_activity_session
    FOREIGN KEY (session_id) REFERENCES user_sessions (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE security_alert_deliveries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  channel ENUM('in_app', 'trusted_push', 'email') NOT NULL,
  dedup_key VARCHAR(160) NOT NULL,
  status ENUM('pending', 'sent', 'failed', 'skipped') NOT NULL DEFAULT 'pending',
  attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  max_attempts SMALLINT UNSIGNED NOT NULL DEFAULT 3,
  last_error VARCHAR(255) NULL,
  next_retry_at DATETIME NULL,
  sent_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_security_alert_delivery_dedup (dedup_key),
  KEY idx_security_alert_delivery_retry (status, next_retry_at),
  KEY idx_security_alert_delivery_event (event_id),
  KEY idx_security_alert_delivery_user (user_id),
  CONSTRAINT fk_security_alert_delivery_event
    FOREIGN KEY (event_id) REFERENCES login_activity_events (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_security_alert_delivery_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
