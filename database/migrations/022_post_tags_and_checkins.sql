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
