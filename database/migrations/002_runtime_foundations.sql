-- Runtime additions missing from the legacy schema.sql. No existing column types are changed.
CREATE TABLE user_notes (
          id VARCHAR(36) PRIMARY KEY,
          user_id BIGINT UNSIGNED NOT NULL,
          content VARCHAR(60) NOT NULL DEFAULT '',
          music_json TEXT NULL,
          emoji VARCHAR(16) NULL,
          privacy ENUM('friends', 'close_friends') NOT NULL DEFAULT 'friends',
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          expires_at DATETIME NOT NULL,
          UNIQUE KEY uniq_user_notes_user (user_id),
          KEY idx_user_notes_expires_at (expires_at),
          CONSTRAINT fk_user_notes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE support_tickets (
          id INT AUTO_INCREMENT PRIMARY KEY,
          ticket_code VARCHAR(24) NOT NULL UNIQUE,
          user_id INT NULL,
          name VARCHAR(120) NOT NULL,
          email VARCHAR(190) NOT NULL,
          category VARCHAR(40) NOT NULL DEFAULT 'other',
          subject VARCHAR(180) NOT NULL,
          message TEXT NOT NULL,
          status ENUM('open', 'in_progress', 'resolved') NOT NULL DEFAULT 'open',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_support_tickets_email (email),
          INDEX idx_support_tickets_user (user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE profile_post_saves (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          post_id CHAR(36) NOT NULL,
          user_id BIGINT UNSIGNED NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id),
          UNIQUE KEY uq_profile_post_user_save (post_id, user_id),
          KEY idx_profile_post_saves_user_created (user_id, created_at),
          CONSTRAINT fk_profile_post_saves_post FOREIGN KEY (post_id) REFERENCES profile_posts (id) ON DELETE CASCADE,
          CONSTRAINT fk_profile_post_saves_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE push_subscriptions ADD COLUMN notification_preferences JSON NULL AFTER user_agent;
ALTER TABLE group_join_requests ADD UNIQUE KEY uq_group_join_requests_pending (conversation_id, user_id, status);
ALTER TABLE message_hidden_entries ADD INDEX idx_message_hidden_entries_user (user_id, created_at);
ALTER TABLE conversation_participants ADD INDEX idx_cp_user_conv_left (user_id, left_at, hidden_at, conversation_id);
ALTER TABLE messages ADD INDEX idx_messages_conv_del_created_id (conversation_id, deleted_at, created_at DESC, id DESC);
ALTER TABLE messages ADD INDEX idx_messages_conv_del_id (conversation_id, deleted_at, id);
ALTER TABLE messages ADD INDEX idx_messages_del_created (deleted_at, created_at);
ALTER TABLE message_attachments ADD INDEX idx_msg_attachments_msg_created (message_id, created_at, id);
ALTER TABLE messages ADD INDEX idx_messages_sender_conv (sender_id, conversation_id, deleted_at);
ALTER TABLE admin_audit_logs ADD INDEX idx_admin_audit_target_created (target_id, created_at DESC, id DESC);
ALTER TABLE user_sessions ADD INDEX idx_user_sessions_active (user_id, revoked_at, expires_at);
