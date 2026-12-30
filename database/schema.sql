-- Consolidated MySQL 8.0+ schema generated from database/migrations/001..020.
-- For versioned upgrades of existing databases, use `npm --prefix backend run db:migrate`
-- against database/migrations/ (do not edit or delete individual migration files).

CREATE DATABASE IF NOT EXISTS inbox_system_management
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE inbox_system_management;

SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- ============================================================================
-- Migration 001: 001_baseline.sql
-- SHA-256: 9ba06a76b48f6f06e38954599c111360369ee08ae17d1bfcc520aed79806c4d9
-- ============================================================================
-- Immutable schema-local baseline from schema.sql at 59ffa4a. MySQL 8.0+.
CREATE TABLE users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  display_name VARCHAR(80) NULL,
  handle VARCHAR(32) NULL,
  email VARCHAR(190) NOT NULL,
  phone VARCHAR(32) NULL,
  gender ENUM('male', 'female', 'other', 'prefer_not_to_say', 'unknown') NULL,
  address VARCHAR(255) NULL,
  birth_date DATE NULL,
  password_hash VARCHAR(255) NULL,
  avatar_url VARCHAR(500) NULL,
  avatar_public_id VARCHAR(255) NULL,
  cover_url VARCHAR(500) NULL,
  cover_public_id VARCHAR(255) NULL,
  bio VARCHAR(300) NULL,
  status_message VARCHAR(120) NULL,
  status_emoji VARCHAR(16) NULL,
  status_expires_at DATETIME NULL,
  presence ENUM('online', 'away', 'busy', 'offline') NOT NULL DEFAULT 'offline',
  role ENUM('user', 'agent', 'admin', 'owner') NOT NULL DEFAULT 'user',
  is_email_verified TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  two_factor_enabled TINYINT(1) NOT NULL DEFAULT 0,
  two_factor_secret VARCHAR(255) NULL,
  two_factor_backup_codes JSON NULL,
  last_seen_at DATETIME NULL,
  online_since DATETIME NULL,
  show_activity_status TINYINT(1) NOT NULL DEFAULT 1,
  show_phone TINYINT(1) NOT NULL DEFAULT 0,
  show_address TINYINT(1) NOT NULL DEFAULT 0,
  show_gender TINYINT(1) NOT NULL DEFAULT 1,
  show_birth_date TINYINT(1) NOT NULL DEFAULT 0,
  show_bio TINYINT(1) NOT NULL DEFAULT 1,
  show_status_message TINYINT(1) NOT NULL DEFAULT 1,
  show_typing_indicator TINYINT(1) NOT NULL DEFAULT 1,
  show_read_receipts TINYINT(1) NOT NULL DEFAULT 1,
  deactivated_at DATETIME NULL,
  deactivation_reason VARCHAR(255) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_public_id (public_id),
  UNIQUE KEY uq_users_handle (handle),
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_phone (phone),
  KEY idx_users_presence (presence),
  KEY idx_users_role (role),
  KEY idx_users_deleted_at (deleted_at),
  KEY idx_users_status_expires (status_expires_at),
  KEY idx_users_active_lookup (is_active, deleted_at, deactivated_at, created_at),
  FULLTEXT KEY ft_users_search (full_name, display_name, handle)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  refresh_token_hash VARCHAR(255) NOT NULL,
  device_name VARCHAR(120) NULL,
  ip_address VARCHAR(45) NULL,
  user_agent VARCHAR(500) NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_sessions_refresh_token_hash (refresh_token_hash),
  KEY idx_user_sessions_user_id (user_id),
  KEY idx_user_sessions_expires_at (expires_at),
  CONSTRAINT fk_user_sessions_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE password_reset_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash VARCHAR(255) NOT NULL,
  failed_attempts INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_password_reset_tokens_token_hash (token_hash),
  KEY idx_password_reset_tokens_user_id (user_id),
  CONSTRAINT fk_password_reset_tokens_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_verification_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  channel ENUM('email') NOT NULL,
  token_hash VARCHAR(255) NOT NULL,
  failed_attempts INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_verification_tokens_token_hash (token_hash),
  KEY idx_user_verification_tokens_user_channel (user_id, channel),
  KEY idx_user_verification_tokens_expires_at (expires_at),
  CONSTRAINT fk_user_verification_tokens_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE two_factor_challenges (
  challenge_key VARCHAR(128) NOT NULL,
  kind ENUM('login', 'setup') NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  secret VARCHAR(255) NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (challenge_key),
  KEY idx_two_factor_challenges_user_kind (user_id, kind),
  KEY idx_two_factor_challenges_expires_at (expires_at),
  CONSTRAINT fk_two_factor_challenges_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE contacts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  contact_user_id BIGINT UNSIGNED NOT NULL,
  nickname VARCHAR(80) NULL,
  status ENUM('pending', 'accepted', 'blocked') NOT NULL DEFAULT 'pending',
  requested_by BIGINT UNSIGNED NOT NULL,
  accepted_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_contacts_pair (owner_user_id, contact_user_id),
  KEY idx_contacts_contact_user_id (contact_user_id),
  KEY idx_contacts_status (status),
  KEY idx_contacts_owner_status_contact (owner_user_id, status, contact_user_id),
  KEY idx_contacts_contact_status_created (contact_user_id, status, created_at),
  CONSTRAINT fk_contacts_owner
    FOREIGN KEY (owner_user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_contacts_contact
    FOREIGN KEY (contact_user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_contacts_requested_by
    FOREIGN KEY (requested_by) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT chk_contacts_not_self
    CHECK (owner_user_id <> contact_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE conversations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  type ENUM('direct', 'group', 'support', 'secret') NOT NULL DEFAULT 'direct',
  title VARCHAR(150) NULL,
  avatar_url VARCHAR(500) NULL,
  backgroundImage VARCHAR(700) NULL,
  quick_emoji VARCHAR(20) NULL,
  theme_color VARCHAR(32) NULL,
  require_join_approval TINYINT(1) NOT NULL DEFAULT 1,
  only_admins_can_send TINYINT(1) NOT NULL DEFAULT 0,
  description VARCHAR(255) NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  last_message_id BIGINT UNSIGNED NULL,
  last_message_at DATETIME NULL,
  is_archived TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_conversations_public_id (public_id),
  KEY idx_conversations_created_by (created_by),
  KEY idx_conversations_type (type),
  KEY idx_conversations_last_message_at (last_message_at),
  KEY idx_conversations_deleted_at (deleted_at),
  CONSTRAINT fk_conversations_created_by
    FOREIGN KEY (created_by) REFERENCES users (id)
    ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE conversation_participants (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversation_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  role ENUM('member', 'moderator', 'admin', 'owner') NOT NULL DEFAULT 'member',
  custom_title VARCHAR(80) NULL,
  is_muted TINYINT(1) NOT NULL DEFAULT 0,
  muted_until DATETIME NULL,
  is_pinned TINYINT(1) NOT NULL DEFAULT 0,
  is_marked_unread TINYINT(1) NOT NULL DEFAULT 0,
  is_restricted TINYINT(1) NOT NULL DEFAULT 0,
  message_request_status ENUM('none', 'pending') NOT NULL DEFAULT 'none',
  hidden_at DATETIME NULL,
  archived_at DATETIME NULL,
  cleared_at DATETIME NULL,
  joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  left_at DATETIME NULL,
  last_read_message_id BIGINT UNSIGNED NULL,
  last_read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_conversation_participants_member (conversation_id, user_id),
  KEY idx_conversation_participants_user_id (user_id),
  KEY idx_conversation_participants_last_read_message_id (last_read_message_id),
  KEY idx_cp_user_active_conv (user_id, left_at, hidden_at, archived_at, conversation_id),
  KEY idx_cp_conv_left_user (conversation_id, left_at, user_id),
  CONSTRAINT fk_conversation_participants_conversation
    FOREIGN KEY (conversation_id) REFERENCES conversations (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_conversation_participants_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  conversation_id BIGINT UNSIGNED NOT NULL,
  sender_id BIGINT UNSIGNED NOT NULL,
  parent_message_id BIGINT UNSIGNED NULL,
  type ENUM('text', 'image', 'file', 'audio', 'video', 'system', 'poll') NOT NULL DEFAULT 'text',
  body TEXT NULL,
  metadata TEXT NULL,
  status ENUM('sending', 'sent', 'delivered', 'seen', 'failed', 'deleted') NOT NULL DEFAULT 'sent',
  is_e2ee TINYINT(1) NOT NULL DEFAULT 0,
  e2ee_type TINYINT NULL,
  e2ee_sender_device_id INT UNSIGNED NULL,
  client_message_id VARCHAR(80) NULL,
  edited_at DATETIME NULL,
  deleted_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_messages_public_id (public_id),
  UNIQUE KEY uq_messages_conv_sender_client_id (conversation_id, sender_id, client_message_id),
  KEY idx_messages_conversation_created (conversation_id, created_at),
  KEY idx_messages_sender_id (sender_id),
  KEY idx_messages_parent_message_id (parent_message_id),
  KEY idx_messages_status (status),
  FULLTEXT KEY ft_messages_body (body),
  CONSTRAINT fk_messages_conversation
    FOREIGN KEY (conversation_id) REFERENCES conversations (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_messages_sender
    FOREIGN KEY (sender_id) REFERENCES users (id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_messages_parent
    FOREIGN KEY (parent_message_id) REFERENCES messages (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE conversations
  ADD CONSTRAINT fk_conversations_last_message
  FOREIGN KEY (last_message_id) REFERENCES messages (id)
  ON DELETE SET NULL;

ALTER TABLE conversation_participants
  ADD CONSTRAINT fk_conversation_participants_last_read_message
  FOREIGN KEY (last_read_message_id) REFERENCES messages (id)
  ON DELETE SET NULL;

CREATE TABLE message_attachments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  message_id BIGINT UNSIGNED NOT NULL,
  uploader_id BIGINT UNSIGNED NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size_bytes BIGINT UNSIGNED NOT NULL,
  storage_url VARCHAR(700) NOT NULL,
  thumbnail_url VARCHAR(700) NULL,
  width INT UNSIGNED NULL,
  height INT UNSIGNED NULL,
  duration_seconds INT UNSIGNED NULL,
  view_once TINYINT(1) NOT NULL DEFAULT 0,
  viewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_message_attachments_message_id (message_id),
  KEY idx_message_attachments_uploader_id (uploader_id),
  CONSTRAINT fk_message_attachments_message
    FOREIGN KEY (message_id) REFERENCES messages (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_message_attachments_uploader
    FOREIGN KEY (uploader_id) REFERENCES users (id)
    ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE message_receipts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  message_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  delivered_at DATETIME NULL,
  read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_message_receipts_message_user (message_id, user_id),
  KEY idx_message_receipts_user_id (user_id),
  KEY idx_message_receipts_read_at (read_at),
  CONSTRAINT fk_message_receipts_message
    FOREIGN KEY (message_id) REFERENCES messages (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_message_receipts_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE message_reactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  message_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  emoji VARCHAR(32) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_message_reactions_user_emoji (message_id, user_id, emoji),
  KEY idx_message_reactions_user_id (user_id),
  CONSTRAINT fk_message_reactions_message
    FOREIGN KEY (message_id) REFERENCES messages (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_message_reactions_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE conversation_typing_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversation_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_typing_conversation_user (conversation_id, user_id),
  KEY idx_typing_expires_at (expires_at),
  CONSTRAINT fk_typing_conversation
    FOREIGN KEY (conversation_id) REFERENCES conversations (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_typing_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  actor_id BIGINT UNSIGNED NULL,
  conversation_id BIGINT UNSIGNED NULL,
  message_id BIGINT UNSIGNED NULL,
  type ENUM('message', 'mention', 'reaction', 'contact_request', 'contact_accepted', 'story_reply', 'story_reaction', 'call', 'system') NOT NULL,
  title VARCHAR(160) NOT NULL,
  body VARCHAR(500) NULL,
  read_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_notifications_user_read (user_id, read_at, created_at),
  KEY idx_notifications_user_created_id (user_id, created_at DESC, id DESC),
  KEY idx_notifications_actor_id (actor_id),
  KEY idx_notifications_conversation_id (conversation_id),
  KEY idx_notifications_message_id (message_id),
  CONSTRAINT fk_notifications_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_notifications_actor
    FOREIGN KEY (actor_id) REFERENCES users (id)
    ON DELETE SET NULL,
  CONSTRAINT fk_notifications_conversation
    FOREIGN KEY (conversation_id) REFERENCES conversations (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_notifications_message
    FOREIGN KEY (message_id) REFERENCES messages (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE call_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  conversation_id BIGINT UNSIGNED NOT NULL,
  started_by BIGINT UNSIGNED NOT NULL,
  type ENUM('audio', 'video') NOT NULL,
  status ENUM('ringing', 'ongoing', 'missed', 'declined', 'completed', 'cancelled') NOT NULL,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  answered_at DATETIME NULL,
  ended_at DATETIME NULL,
  duration_seconds INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_call_logs_public_id (public_id),
  KEY idx_call_logs_conversation_id (conversation_id),
  KEY idx_call_logs_started_by (started_by),
  KEY idx_call_logs_started_at (started_at),
  CONSTRAINT fk_call_logs_conversation
    FOREIGN KEY (conversation_id) REFERENCES conversations (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_call_logs_started_by
    FOREIGN KEY (started_by) REFERENCES users (id)
    ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE call_participants (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  call_log_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  status ENUM('invited', 'joined', 'missed', 'declined', 'left') NOT NULL DEFAULT 'invited',
  joined_at DATETIME NULL,
  left_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_call_participants_call_user (call_log_id, user_id),
  KEY idx_call_participants_user_id (user_id),
  CONSTRAINT fk_call_participants_call
    FOREIGN KEY (call_log_id) REFERENCES call_logs (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_call_participants_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_id BIGINT UNSIGNED NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id BIGINT UNSIGNED NULL,
  metadata JSON NULL,
  ip_address VARCHAR(45) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_logs_actor_id (actor_id),
  KEY idx_audit_logs_entity (entity_type, entity_id),
  KEY idx_audit_logs_created_at (created_at),
  CONSTRAINT fk_audit_logs_actor
    FOREIGN KEY (actor_id) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


-- Additional platform tables (MySQL 8.0 compatible, idempotent)
CREATE TABLE message_pins (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  message_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  conversation_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY unique_message_pin (message_id, user_id),
  KEY idx_message_pins_user (user_id, created_at),
  KEY idx_message_pins_conversation (conversation_id, created_at),
  CONSTRAINT fk_message_pins_message
    FOREIGN KEY (message_id) REFERENCES messages (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_message_pins_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_message_pins_conversation
    FOREIGN KEY (conversation_id) REFERENCES conversations (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE message_polls (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  message_id BIGINT UNSIGNED NOT NULL,
  question VARCHAR(255) NOT NULL,
  allow_multiple TINYINT(1) NOT NULL DEFAULT 0,
  is_closed TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_message_polls_message (message_id),
  CONSTRAINT fk_message_polls_message
    FOREIGN KEY (message_id) REFERENCES messages (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE message_poll_options (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  poll_id BIGINT UNSIGNED NOT NULL,
  option_text VARCHAR(120) NOT NULL,
  position INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_message_poll_options_poll (poll_id, position),
  CONSTRAINT fk_message_poll_options_poll
    FOREIGN KEY (poll_id) REFERENCES message_polls (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE message_poll_votes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  option_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_message_poll_votes_option_user (option_id, user_id),
  KEY idx_message_poll_votes_user (user_id, created_at),
  CONSTRAINT fk_message_poll_votes_option
    FOREIGN KEY (option_id) REFERENCES message_poll_options (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_message_poll_votes_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE message_reports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) NOT NULL,
  message_id BIGINT UNSIGNED NOT NULL,
  conversation_id BIGINT UNSIGNED NOT NULL,
  reporter_id BIGINT UNSIGNED NOT NULL,
  reported_user_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(255) NULL,
  status ENUM('pending', 'reviewed', 'dismissed') NOT NULL DEFAULT 'pending',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  resolution_note VARCHAR(500) NULL,
  action_taken VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_message_reports_public_id (public_id),
  UNIQUE KEY uq_message_reports_message_reporter (message_id, reporter_id),
  KEY idx_message_reports_status_created (status, created_at),
  KEY idx_message_reports_reporter (reporter_id, created_at),
  KEY idx_message_reports_reported_user (reported_user_id, created_at),
  CONSTRAINT fk_message_reports_message
    FOREIGN KEY (message_id) REFERENCES messages (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_message_reports_conversation
    FOREIGN KEY (conversation_id) REFERENCES conversations (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_message_reports_reporter
    FOREIGN KEY (reporter_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_message_reports_reported_user
    FOREIGN KEY (reported_user_id) REFERENCES users (id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_message_reports_reviewed_by
    FOREIGN KEY (reviewed_by) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE e2ee_devices (
  user_id BIGINT UNSIGNED NOT NULL,
  device_id INT UNSIGNED NOT NULL,
  registration_id INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, device_id),
  CONSTRAINT fk_e2ee_devices_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE e2ee_identity_keys (
  user_id BIGINT UNSIGNED NOT NULL,
  device_id INT UNSIGNED NOT NULL,
  identity_key TEXT NOT NULL,
  PRIMARY KEY (user_id, device_id),
  CONSTRAINT fk_e2ee_identity_keys_device FOREIGN KEY (user_id, device_id) REFERENCES e2ee_devices (user_id, device_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE e2ee_signed_prekeys (
  user_id BIGINT UNSIGNED NOT NULL,
  device_id INT UNSIGNED NOT NULL,
  key_id INT UNSIGNED NOT NULL,
  public_key TEXT NOT NULL,
  signature TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, device_id, key_id),
  CONSTRAINT fk_e2ee_signed_prekeys_device FOREIGN KEY (user_id, device_id) REFERENCES e2ee_devices (user_id, device_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE e2ee_onetime_prekeys (
  user_id BIGINT UNSIGNED NOT NULL,
  device_id INT UNSIGNED NOT NULL,
  key_id INT UNSIGNED NOT NULL,
  public_key TEXT NOT NULL,
  PRIMARY KEY (user_id, device_id, key_id),
  CONSTRAINT fk_e2ee_onetime_prekeys_device FOREIGN KEY (user_id, device_id) REFERENCES e2ee_devices (user_id, device_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE message_hidden_entries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  message_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_message_hidden_user (message_id, user_id),
  CONSTRAINT fk_message_hidden_message FOREIGN KEY (message_id) REFERENCES messages (id) ON DELETE CASCADE,
  CONSTRAINT fk_message_hidden_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE group_invite_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  conversation_id BIGINT UNSIGNED NOT NULL,
  token CHAR(36) NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_group_invite_tokens_token (token),
  INDEX idx_group_invite_tokens_conversation (conversation_id, revoked_at),
  CONSTRAINT fk_group_invite_conversation FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE group_join_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  public_id CHAR(36) NOT NULL,
  conversation_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  invite_token_id BIGINT UNSIGNED NULL,
  status ENUM('pending', 'approved', 'declined') NOT NULL DEFAULT 'pending',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_group_join_requests_public_id (public_id),
  KEY idx_group_join_requests_conversation (conversation_id, status, created_at),
  CONSTRAINT fk_group_join_conv FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
  CONSTRAINT fk_group_join_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE push_subscriptions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  session_id BIGINT UNSIGNED NULL,
  endpoint TEXT NOT NULL,
  endpoint_hash CHAR(64) NOT NULL,
  p256dh_key TEXT NOT NULL,
  auth_key TEXT NOT NULL,
  user_agent VARCHAR(255) NULL,
  last_used_at DATETIME NULL,
  failure_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_push_subscriptions_endpoint (endpoint_hash),
  INDEX idx_push_subscriptions_user (user_id),
  INDEX idx_push_subscriptions_session (session_id),
  CONSTRAINT fk_push_subscriptions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_push_subscriptions_session FOREIGN KEY (session_id) REFERENCES user_sessions (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  admin_id VARCHAR(64) NOT NULL,
  admin_name VARCHAR(255) NOT NULL,
  action VARCHAR(64) NOT NULL,
  target_type VARCHAR(64) NOT NULL,
  target_id VARCHAR(64) NULL,
  details TEXT NULL,
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_admin_created_at (created_at DESC),
  INDEX idx_admin_action (action)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE admin_platform_settings (
  setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
  setting_value JSON NOT NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_reports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  reporter_id BIGINT UNSIGNED NOT NULL,
  reported_user_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(120) NOT NULL,
  notes VARCHAR(500) NULL,
  status ENUM('pending', 'reviewed', 'dismissed') NOT NULL DEFAULT 'pending',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME NULL,
  resolution_note VARCHAR(500) NULL,
  action_taken VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_user_reports_reported (reported_user_id, created_at),
  INDEX idx_user_reports_status (status, created_at),
  INDEX idx_user_reports_reporter_target (reporter_id, reported_user_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Stories & Highlights
CREATE TABLE stories (
  id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  media_url VARCHAR(500) NOT NULL,
  media_public_id VARCHAR(255) NULL,
  media_type ENUM('image', 'video') NOT NULL DEFAULT 'image',
  text_content TEXT NULL,
  privacy ENUM('public', 'friends', 'close_friends', 'only_me') NOT NULL DEFAULT 'friends',
  views_count INT UNSIGNED NOT NULL DEFAULT 0,
  reactions_count INT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_stories_user_id (user_id),
  KEY idx_stories_expires_at (expires_at),
  KEY idx_stories_user_expires (user_id, expires_at),
  KEY idx_stories_user_created (user_id, created_at),
  CONSTRAINT fk_stories_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE story_views (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  story_id CHAR(36) NOT NULL,
  viewer_id BIGINT UNSIGNED NOT NULL,
  viewed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_story_viewer (story_id, viewer_id),
  KEY idx_story_views_story (story_id),
  KEY idx_story_views_viewer (viewer_id),
  CONSTRAINT fk_story_views_story FOREIGN KEY (story_id) REFERENCES stories (id) ON DELETE CASCADE,
  CONSTRAINT fk_story_views_user FOREIGN KEY (viewer_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE story_reactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  story_id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  reaction VARCHAR(16) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_story_user_reaction (story_id, user_id),
  KEY idx_story_reactions_story (story_id),
  KEY idx_story_reactions_user (user_id),
  CONSTRAINT fk_story_reactions_story FOREIGN KEY (story_id) REFERENCES stories (id) ON DELETE CASCADE,
  CONSTRAINT fk_story_reactions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE story_close_friends (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  friend_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_close_friend (user_id, friend_id),
  KEY idx_close_friends_user (user_id),
  KEY idx_close_friends_friend (friend_id),
  CONSTRAINT fk_close_friends_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_close_friends_friend FOREIGN KEY (friend_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE story_poll_votes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  story_id CHAR(36) NOT NULL,
  overlay_id VARCHAR(64) NOT NULL DEFAULT 'default',
  user_id BIGINT UNSIGNED NOT NULL,
  option_idx TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_story_user_poll (story_id, overlay_id, user_id),
  KEY idx_poll_story (story_id),
  KEY idx_poll_user (user_id),
  CONSTRAINT fk_poll_votes_story FOREIGN KEY (story_id) REFERENCES stories (id) ON DELETE CASCADE,
  CONSTRAINT fk_poll_votes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE story_slider_votes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  story_id CHAR(36) NOT NULL,
  overlay_id VARCHAR(64) NOT NULL DEFAULT 'default',
  user_id BIGINT UNSIGNED NOT NULL,
  value FLOAT NOT NULL DEFAULT 50,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_story_user_slider (story_id, overlay_id, user_id),
  KEY idx_slider_story (story_id),
  KEY idx_slider_user (user_id),
  CONSTRAINT fk_slider_votes_story FOREIGN KEY (story_id) REFERENCES stories (id) ON DELETE CASCADE,
  CONSTRAINT fk_slider_votes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE story_highlights (
  id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(100) NOT NULL,
  cover_url VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_highlights_user (user_id),
  CONSTRAINT fk_highlights_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE story_highlight_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  highlight_id CHAR(36) NOT NULL,
  story_id CHAR(36) NOT NULL,
  order_index INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_highlight_story (highlight_id, story_id),
  KEY idx_highlight_items_hl (highlight_id),
  KEY idx_highlight_items_st (story_id),
  CONSTRAINT fk_highlight_items_hl FOREIGN KEY (highlight_id) REFERENCES story_highlights (id) ON DELETE CASCADE,
  CONSTRAINT fk_highlight_items_st FOREIGN KEY (story_id) REFERENCES stories (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Profile Social Timeline & Follows
CREATE TABLE profile_posts (
  id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  content TEXT NULL,
  privacy ENUM('public', 'friends', 'only_me') NOT NULL DEFAULT 'public',
  likes_count INT UNSIGNED NOT NULL DEFAULT 0,
  comments_count INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_profile_posts_user_created (user_id, created_at),
  KEY idx_profile_posts_privacy_created (privacy, created_at),
  CONSTRAINT fk_profile_posts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE profile_post_media (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  post_id CHAR(36) NOT NULL,
  media_url VARCHAR(500) NOT NULL,
  media_public_id VARCHAR(255) NULL,
  media_type ENUM('image', 'video') NOT NULL DEFAULT 'image',
  order_index INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_profile_post_media_post (post_id, order_index),
  CONSTRAINT fk_profile_post_media_post FOREIGN KEY (post_id) REFERENCES profile_posts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE profile_post_likes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  post_id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  reaction VARCHAR(16) NOT NULL DEFAULT 'like',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_profile_post_user_like (post_id, user_id),
  KEY idx_profile_post_likes_post (post_id),
  CONSTRAINT fk_profile_post_likes_post FOREIGN KEY (post_id) REFERENCES profile_posts (id) ON DELETE CASCADE,
  CONSTRAINT fk_profile_post_likes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE profile_post_comments (
  id CHAR(36) NOT NULL,
  post_id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  content TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_profile_post_comments_post (post_id, created_at),
  CONSTRAINT fk_profile_post_comments_post FOREIGN KEY (post_id) REFERENCES profile_posts (id) ON DELETE CASCADE,
  CONSTRAINT fk_profile_post_comments_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE user_follows (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  follower_id BIGINT UNSIGNED NOT NULL,
  following_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_follow (follower_id, following_id),
  KEY idx_user_follows_follower (follower_id),
  KEY idx_user_follows_following (following_id),
  CONSTRAINT fk_user_follows_follower FOREIGN KEY (follower_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_user_follows_following FOREIGN KEY (following_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- Migration 002: 002_runtime_foundations.sql
-- SHA-256: 62a8c5539913cff290ba92c5e27c500a9e969c9a66e58e4977ffc87b4166a41b
-- ============================================================================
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

-- ============================================================================
-- Migration 003: 003_social_milestones.sql
-- SHA-256: 1ba5e0d93e5d2ed7c6f5d84067ce67f000ca339ec2a48d62d9b498277a8c0fb7
-- ============================================================================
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

-- ============================================================================
-- Migration 004: 004_subscriptions.sql
-- SHA-256: f87f527c194277c6ecc1ed556f17f69be175c6668cadfbb5e794e04063e98492
-- ============================================================================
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

-- ============================================================================
-- Migration 005: 005_account_lifecycle.sql
-- SHA-256: 1974e8bbe7c5f0968630e148ce73915648d709140b98f8ad8dae66d99fff5514
-- ============================================================================
-- Account lifecycle: 30-day scheduled deletion grace period and explicit recovery challenges.
ALTER TABLE users ADD COLUMN deletion_scheduled_at DATETIME NULL DEFAULT NULL AFTER deactivated_at;
ALTER TABLE users ADD COLUMN deletion_requested_at DATETIME NULL DEFAULT NULL AFTER deletion_scheduled_at;
ALTER TABLE users ADD COLUMN deletion_reason VARCHAR(255) NULL DEFAULT NULL AFTER deletion_requested_at;
ALTER TABLE users ADD KEY idx_users_deletion_scheduled (deleted_at, deletion_scheduled_at);

CREATE TABLE account_recovery_challenges (
  challenge_key VARCHAR(128) NOT NULL,
  kind ENUM('reactivate', 'cancel_deletion') NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (challenge_key),
  KEY idx_account_recovery_user_kind (user_id, kind),
  KEY idx_account_recovery_expires_at (expires_at),
  CONSTRAINT fk_account_recovery_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- Migration 006: 006_message_comments.sql
-- SHA-256: 9fbe34b1e7ec42bd4b946d6d4033d1d5f17f60a577a45a0a15db9be9e053650d
-- ============================================================================
-- Threaded comments for chat messages (supports arbitrary parent depth, rendered up to 3 visual levels).
CREATE TABLE message_comments (
  id CHAR(36) NOT NULL,
  conversation_id BIGINT UNSIGNED NOT NULL,
  message_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  parent_comment_id CHAR(36) NULL,
  root_comment_id CHAR(36) NULL,
  reply_to_user_id BIGINT UNSIGNED NULL,
  depth INT UNSIGNED NOT NULL DEFAULT 0,
  content TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_msg_comments_root_list (message_id, deleted_at, parent_comment_id, created_at, id),
  KEY idx_msg_comments_parent_list (parent_comment_id, deleted_at, created_at, id),
  KEY idx_msg_comments_root_id (root_comment_id),
  KEY idx_msg_comments_conv_msg (conversation_id, message_id),
  KEY idx_msg_comments_user (user_id),
  KEY idx_msg_comments_reply_to_user (reply_to_user_id),
  CONSTRAINT fk_msg_comments_conversation
    FOREIGN KEY (conversation_id) REFERENCES conversations (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_msg_comments_message
    FOREIGN KEY (message_id) REFERENCES messages (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_msg_comments_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_msg_comments_parent
    FOREIGN KEY (parent_comment_id) REFERENCES message_comments (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_msg_comments_root
    FOREIGN KEY (root_comment_id) REFERENCES message_comments (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_msg_comments_reply_to_user
    FOREIGN KEY (reply_to_user_id) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE message_comment_likes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  comment_id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_msg_comment_like (comment_id, user_id),
  KEY idx_msg_comment_likes_user (user_id),
  CONSTRAINT fk_msg_comment_likes_comment
    FOREIGN KEY (comment_id) REFERENCES message_comments (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_msg_comment_likes_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- Migration 007: 007_post_comment_threads.sql
-- SHA-256: 127efc5c7b8270cd993ad0ae6b926e224c340d5da9f3c058c78191181bce372f
-- ============================================================================
-- Threaded comments for profile posts (supports arbitrary parent depth, rendered up to 3 visual levels).
ALTER TABLE profile_post_comments ADD COLUMN parent_comment_id CHAR(36) NULL DEFAULT NULL AFTER user_id;
ALTER TABLE profile_post_comments ADD COLUMN root_comment_id CHAR(36) NULL DEFAULT NULL AFTER parent_comment_id;
ALTER TABLE profile_post_comments ADD COLUMN reply_to_user_id BIGINT UNSIGNED NULL DEFAULT NULL AFTER root_comment_id;
ALTER TABLE profile_post_comments ADD COLUMN depth INT UNSIGNED NOT NULL DEFAULT 0 AFTER reply_to_user_id;
ALTER TABLE profile_post_comments ADD KEY idx_ppc_root_list (post_id, deleted_at, parent_comment_id, created_at, id);
ALTER TABLE profile_post_comments ADD KEY idx_ppc_parent_list (parent_comment_id, deleted_at, created_at, id);
ALTER TABLE profile_post_comments ADD KEY idx_ppc_root_id (root_comment_id);
ALTER TABLE profile_post_comments ADD KEY idx_ppc_reply_to_user (reply_to_user_id);
ALTER TABLE profile_post_comments ADD CONSTRAINT fk_ppc_parent FOREIGN KEY (parent_comment_id) REFERENCES profile_post_comments (id) ON DELETE CASCADE;
ALTER TABLE profile_post_comments ADD CONSTRAINT fk_ppc_root FOREIGN KEY (root_comment_id) REFERENCES profile_post_comments (id) ON DELETE CASCADE;
ALTER TABLE profile_post_comments ADD CONSTRAINT fk_ppc_reply_to_user FOREIGN KEY (reply_to_user_id) REFERENCES users (id) ON DELETE SET NULL;

CREATE TABLE profile_post_comment_likes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  comment_id CHAR(36) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ppc_like (comment_id, user_id),
  KEY idx_ppc_likes_user (user_id),
  CONSTRAINT fk_ppc_likes_comment
    FOREIGN KEY (comment_id) REFERENCES profile_post_comments (id)
    ON DELETE CASCADE,
  CONSTRAINT fk_ppc_likes_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- Migration 008: 008_user_verified_badge.sql
-- SHA-256: f9c70d961440c351f64f5d38a27df9ebf782c44bd50f75514da18b9fb5d9b027
-- ============================================================================
-- Admin-granted verified blue badge for trusted accounts (admins/owners always verified by default).
ALTER TABLE users ADD COLUMN is_verified_badge TINYINT(1) NOT NULL DEFAULT 0 AFTER role;

-- ============================================================================
-- Migration 009: 009_login_security_alerts.sql
-- SHA-256: c3493e325264330d2514a44ed630de587e5394823088e54878577cdd02533b25
-- ============================================================================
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

-- ============================================================================
-- Migration 010: 010_login_security_hardening.sql
-- SHA-256: 1600b322f8ee472c922ebab871841a7a4a46f7b1552b72954e819f693153176b
-- ============================================================================
-- Login security hardening: atomic outbox claims, dedup uniqueness, and DB-backed step-up OTP challenges.
ALTER TABLE notifications ADD UNIQUE KEY uq_notifications_user_security_event (user_id, security_event_id);

ALTER TABLE login_activity_events ADD UNIQUE KEY uq_login_activity_user_dedup (user_id, dedup_key);

ALTER TABLE security_alert_deliveries ADD COLUMN locked_at DATETIME NULL AFTER next_retry_at;

CREATE TABLE security_reauth_challenges (
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash CHAR(64) NOT NULL,
  attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  KEY idx_security_reauth_expires_at (expires_at),
  CONSTRAINT fk_security_reauth_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- Migration 011: 011_subscription_plan_catalog.sql
-- SHA-256: 3cc265d51cbbbb37faa13f022e1ae9f67ba139452d7c1e0ba12c8b9cb851fee3
-- ============================================================================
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

-- ============================================================================
-- Migration 012: 012_subscription_promotions.sql
-- SHA-256: 5774946e751cd7fefb10f75eb23861f437c3185dfab5ebe1d8530fefebc23362
-- ============================================================================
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

-- ============================================================================
-- Migration 013: 013_multi_device_and_renewal_reminders.sql
-- SHA-256: 37773a456509e51647e3876c93e0367655b52959a8814b1966ba150e7e9a4c5e
-- ============================================================================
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

-- ============================================================================
-- Migration 014: 014_auth_rotation_and_search_indexes.sql
-- SHA-256: 19c60b067d4ad5a49e8d74580e2b7edcdadc664853e4270e0102f958a8bdbc24
-- ============================================================================
-- Refresh token rotation/reuse tracking on user_sessions and stored folded FULLTEXT/URL indexes for search performance.
ALTER TABLE user_sessions
  ADD COLUMN previous_refresh_token_hash CHAR(64) NULL AFTER refresh_token_hash,
  ADD COLUMN rotated_at DATETIME NULL AFTER previous_refresh_token_hash,
  ADD KEY idx_user_sessions_prev_refresh_hash (previous_refresh_token_hash);

ALTER TABLE users
  ADD COLUMN search_folded VARCHAR(255) GENERATED ALWAYS AS (
    LOWER(REPLACE(REPLACE(CONCAT_WS(' ', COALESCE(full_name, ''), COALESCE(display_name, ''), COALESCE(handle, '')), 'đ', 'd'), 'Đ', 'd'))
  ) STORED,
  ADD FULLTEXT KEY ft_users_search_folded (search_folded) WITH PARSER ngram;

ALTER TABLE messages
  ADD COLUMN body_folded TEXT GENERATED ALWAYS AS (
    LOWER(REPLACE(REPLACE(COALESCE(body, ''), 'đ', 'd'), 'Đ', 'd'))
  ) STORED,
  ADD COLUMN has_url TINYINT(1) GENERATED ALWAYS AS (
    CASE
      WHEN LOCATE('https://', COALESCE(body, '')) > 0 OR LOCATE('http://', COALESCE(body, '')) > 0 THEN 1
      ELSE 0
    END
  ) STORED,
  ADD FULLTEXT KEY ft_messages_body_folded (body_folded) WITH PARSER ngram,
  ADD KEY idx_messages_conv_has_url (conversation_id, has_url, deleted_at, created_at);

ALTER TABLE message_attachments
  ADD COLUMN original_name_folded VARCHAR(255) GENERATED ALWAYS AS (
    LOWER(REPLACE(REPLACE(COALESCE(original_name, ''), 'đ', 'd'), 'Đ', 'd'))
  ) STORED,
  ADD FULLTEXT KEY ft_msg_attachments_name_folded (original_name_folded) WITH PARSER ngram;

ALTER TABLE profile_posts
  ADD COLUMN content_folded TEXT GENERATED ALWAYS AS (
    LOWER(REPLACE(REPLACE(COALESCE(content, ''), 'đ', 'd'), 'Đ', 'd'))
  ) STORED,
  ADD FULLTEXT KEY ft_profile_posts_content_folded (content_folded) WITH PARSER ngram;

-- ============================================================================
-- Migration 015: 015_support_ticket_replies.sql
-- SHA-256: d7966f010e3494502ed186c56fffc8c71dce680dfd72348c2482a0593d176476
-- ============================================================================
-- Add optional admin reply and reply metadata columns to support_tickets.
ALTER TABLE support_tickets
  ADD COLUMN admin_reply TEXT NULL AFTER status,
  ADD COLUMN replied_by BIGINT UNSIGNED NULL AFTER admin_reply,
  ADD COLUMN replied_at DATETIME NULL AFTER replied_by,
  ADD KEY idx_support_tickets_replied_by (replied_by),
  ADD CONSTRAINT fk_support_tickets_replied_by
    FOREIGN KEY (replied_by) REFERENCES users (id)
    ON DELETE SET NULL;

-- ============================================================================
-- Migration 016: 016_message_recall_recalled_at.sql
-- SHA-256: faa9ba94acb26d32f5b0045aeceabacb9120d761c8e27017d3931d5fa608f973
-- ============================================================================
-- Add recalled_at column to support Messenger-style message recall placeholders.
ALTER TABLE messages
  ADD COLUMN recalled_at DATETIME NULL DEFAULT NULL AFTER edited_at,
  ADD KEY idx_messages_conv_recalled (conversation_id, recalled_at);

-- ============================================================================
-- Migration 017: 017_phase3_billing_groups_calls_ops.sql
-- SHA-256: 93a73c540a69bf284cd6dae6cb4178fd04055bde9dc732475fafb39793ffed3b
-- ============================================================================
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

-- ============================================================================
-- Migration 018: 018_phase2_high_business_gaps.sql
-- SHA-256: 0f964b0fc635787e8dbdaad3dfb19afc827700e9e14d83ccd93f39746fb8fa3c
-- ============================================================================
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

-- ============================================================================
-- Migration 019: 019_phase1_notifications_social_deeplinks.sql
-- SHA-256: 5177962b85908080eb5d13fd16afd9244ba50abe387d6782866ade2d1547478d
-- ============================================================================
-- Phase 1 (additive expand-only): social deep-link references & action_type on notifications
ALTER TABLE notifications
  ADD COLUMN action_type VARCHAR(40) NULL AFTER event_type,
  ADD COLUMN post_id VARCHAR(36) NULL AFTER message_id,
  ADD COLUMN comment_id VARCHAR(36) NULL AFTER post_id,
  ADD COLUMN story_id VARCHAR(36) NULL AFTER comment_id,
  ADD KEY idx_notifications_post_id (post_id),
  ADD KEY idx_notifications_story_id (story_id);

-- ============================================================================
-- Migration 020: 020_notification_rich_content.sql
-- SHA-256: ed40b7345b1cde65792281a49578a8ea789d35ffb7940450925dc1086b821d6b
-- ============================================================================
-- Rich formatting support for owner system-wide announcements (additive expand-only)
ALTER TABLE notifications
  ADD COLUMN content_format ENUM('plain', 'markdown', 'html') NOT NULL DEFAULT 'plain' AFTER body,
  ADD COLUMN rich_body MEDIUMTEXT NULL AFTER content_format;

-- ============================================================================
-- Migration 021: 021_billing_provider_enums.sql
-- SHA-256: 463c61e832dbc2b2e4e69ceb2109af6b5c7a7ca2839341f85cd0d6d0874927ca
-- ============================================================================
-- Expand user_subscriptions with real payment gateway provider column (additive expand-only)
ALTER TABLE user_subscriptions
  ADD COLUMN source_provider VARCHAR(32) NULL AFTER source;

-- ============================================================================
-- Migration 022: 022_post_tags_and_checkins.sql
-- SHA-256: eb0fa3d42dfe80f26784f392e1fe2552abe15c9549e9c4f35a448b1cd2aed346
-- ============================================================================
-- Additive expand-only migration: post tagging, tag privacy settings, and post check-in location
ALTER TABLE users
  ADD COLUMN allow_post_tagging TINYINT(1) NOT NULL DEFAULT 1 AFTER show_read_receipts,
  ADD COLUMN review_tagged_posts TINYINT(1) NOT NULL DEFAULT 0 AFTER allow_post_tagging;

ALTER TABLE profile_posts
  ADD COLUMN location_name VARCHAR(160) NULL AFTER privacy,
  ADD COLUMN location_address VARCHAR(255) NULL AFTER location_name,
  ADD COLUMN location_lat DECIMAL(9,6) NULL AFTER location_address,
  ADD COLUMN location_lng DECIMAL(9,6) NULL AFTER location_lat,
  ADD COLUMN location_place_id VARCHAR(128) NULL AFTER location_lng;

CREATE TABLE profile_post_tags (
  id CHAR(36) NOT NULL,
  post_id CHAR(36) NOT NULL,
  media_id BIGINT UNSIGNED NULL,
  tagged_user_id BIGINT UNSIGNED NOT NULL,
  tagged_by_user_id BIGINT UNSIGNED NOT NULL,
  pos_x DECIMAL(5,2) NULL,
  pos_y DECIMAL(5,2) NULL,
  status ENUM('approved', 'pending', 'rejected') NOT NULL DEFAULT 'approved',
  is_hidden_from_profile TINYINT(1) NOT NULL DEFAULT 0,
  reviewed_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_profile_post_tags_target (post_id, tagged_user_id),
  KEY idx_profile_post_tags_user_status (tagged_user_id, status, is_hidden_from_profile, created_at),
  KEY idx_profile_post_tags_post (post_id, status),
  KEY idx_profile_post_tags_media (media_id),
  CONSTRAINT fk_profile_post_tags_post FOREIGN KEY (post_id) REFERENCES profile_posts (id) ON DELETE CASCADE,
  CONSTRAINT fk_profile_post_tags_media FOREIGN KEY (media_id) REFERENCES profile_post_media (id) ON DELETE SET NULL,
  CONSTRAINT fk_profile_post_tags_user FOREIGN KEY (tagged_user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_profile_post_tags_by FOREIGN KEY (tagged_by_user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
