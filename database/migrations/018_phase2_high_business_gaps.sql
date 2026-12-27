-- Phase 2 (additive expand-only): content reports, moderation actions, per-user view-once views,
-- support ticket threads & priority/closed, OAuth account links, and verified email/phone change requests.
CREATE TABLE content_reports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  target_type ENUM('post', 'comment', 'story') NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  reporter_id BIGINT UNSIGNED NOT NULL,
  reported_user_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(500) NOT NULL,
  status ENUM('pending', 'reviewed', 'resolved', 'dismissed') NOT NULL DEFAULT 'pending',
  action_taken VARCHAR(64) NULL,
  admin_note VARCHAR(500) NULL,
  resolved_by BIGINT UNSIGNED NULL,
  resolved_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_content_reports_public_id (public_id),
  UNIQUE KEY uq_content_reports_target_reporter (target_type, target_id, reporter_id),
  KEY idx_content_reports_status_created (status, created_at),
  KEY idx_content_reports_reported_user (reported_user_id),
  KEY idx_content_reports_reporter (reporter_id),
  KEY idx_content_reports_resolved_by (resolved_by),
  CONSTRAINT fk_content_reports_reporter
    FOREIGN KEY (reporter_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_content_reports_reported_user
    FOREIGN KEY (reported_user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_content_reports_resolved_by
    FOREIGN KEY (resolved_by) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_moderation_actions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  action_type ENUM('warn', 'mute', 'temp_ban') NOT NULL,
  reason VARCHAR(500) NOT NULL,
  expires_at DATETIME NULL,
  source_report_type ENUM('message', 'user', 'post', 'comment', 'story') NULL,
  source_report_id VARCHAR(64) NULL,
  issued_by BIGINT UNSIGNED NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user_mod_actions_user_active (user_id, action_type, revoked_at, expires_at),
  KEY idx_user_mod_actions_issued_by (issued_by),
  CONSTRAINT fk_user_mod_actions_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_user_mod_actions_issued_by
    FOREIGN KEY (issued_by) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE message_attachment_views (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  attachment_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  viewed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_msg_att_view_user (attachment_id, user_id),
  KEY idx_msg_att_views_user (user_id),
  CONSTRAINT fk_msg_att_views_att
    FOREIGN KEY (attachment_id) REFERENCES message_attachments (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_msg_att_views_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE support_tickets
  ADD COLUMN priority ENUM('normal', 'high') NOT NULL DEFAULT 'normal' AFTER status,
  ADD COLUMN closed_at DATETIME NULL,
  ADD COLUMN assigned_to BIGINT UNSIGNED NULL,
  ADD KEY idx_support_tickets_priority_status (priority, status, created_at),
  ADD KEY idx_support_tickets_assigned_to (assigned_to),
  ADD CONSTRAINT fk_support_tickets_assigned_to
    FOREIGN KEY (assigned_to) REFERENCES users (id)
    ON DELETE SET NULL;

CREATE TABLE support_ticket_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ticket_id INT NOT NULL,
  sender_role ENUM('user', 'admin') NOT NULL,
  sender_user_id BIGINT UNSIGNED NULL,
  body TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_support_ticket_msgs_ticket_created (ticket_id, created_at),
  KEY idx_support_ticket_msgs_sender (sender_user_id),
  CONSTRAINT fk_support_ticket_msgs_ticket
    FOREIGN KEY (ticket_id) REFERENCES support_tickets (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_support_ticket_msgs_sender
    FOREIGN KEY (sender_user_id) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_oauth_accounts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  provider ENUM('google', 'facebook') NOT NULL,
  provider_user_id VARCHAR(191) NOT NULL,
  email VARCHAR(190) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_oauth_provider_uid (provider, provider_user_id),
  UNIQUE KEY uq_oauth_user_provider (user_id, provider),
  KEY idx_oauth_user (user_id),
  CONSTRAINT fk_oauth_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE contact_verification_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  channel ENUM('email', 'phone') NOT NULL,
  new_value VARCHAR(190) NOT NULL,
  otp_hash VARCHAR(128) NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  consumed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_contact_verify_user_channel (user_id, channel, consumed_at, expires_at),
  CONSTRAINT fk_contact_verify_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
