-- Social milestones: annual birthday and friendship anniversary notification preferences & idempotency ledger.
CREATE TABLE user_milestone_preferences (
  user_id BIGINT UNSIGNED NOT NULL,
  birthday_notifications_enabled TINYINT(1) NOT NULL DEFAULT 1,
  anniversary_notifications_enabled TINYINT(1) NOT NULL DEFAULT 1,
  notify_on_day TINYINT(1) NOT NULL DEFAULT 1,
  days_before TINYINT UNSIGNED NOT NULL DEFAULT 1,
  reminder_hour TINYINT UNSIGNED NOT NULL DEFAULT 9,
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  share_birthday_milestone TINYINT(1) NOT NULL DEFAULT 1,
  share_friendship_anniversary TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_user_milestone_prefs_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE milestone_notification_deliveries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  recipient_user_id BIGINT UNSIGNED NOT NULL,
  peer_user_id BIGINT UNSIGNED NOT NULL,
  event_type ENUM('birthday', 'friendship_anniversary') NOT NULL,
  milestone_year SMALLINT UNSIGNED NOT NULL,
  lead_days TINYINT UNSIGNED NOT NULL DEFAULT 0,
  event_date DATE NOT NULL,
  notification_id BIGINT UNSIGNED NULL,
  delivered_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_milestone_delivery (recipient_user_id, peer_user_id, event_type, milestone_year, lead_days),
  KEY idx_milestone_delivery_recipient_year (recipient_user_id, milestone_year, delivered_at),
  KEY idx_milestone_delivery_peer (peer_user_id),
  KEY idx_milestone_delivery_notification (notification_id),
  CONSTRAINT fk_milestone_delivery_recipient
    FOREIGN KEY (recipient_user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_milestone_delivery_peer
    FOREIGN KEY (peer_user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_milestone_delivery_notification
    FOREIGN KEY (notification_id) REFERENCES notifications (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE notifications ADD COLUMN event_type ENUM('birthday', 'friendship_anniversary') NULL AFTER type;
ALTER TABLE notifications ADD COLUMN milestone_year SMALLINT UNSIGNED NULL AFTER event_type;
ALTER TABLE notifications ADD COLUMN milestone_lead_days TINYINT UNSIGNED NULL AFTER milestone_year;
ALTER TABLE notifications ADD COLUMN milestone_event_date DATE NULL AFTER milestone_lead_days;
