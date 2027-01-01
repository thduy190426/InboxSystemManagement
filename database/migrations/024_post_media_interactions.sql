-- Migration 024: Per-photo interactions (reactions & comments) for multi-image posts

CREATE TABLE profile_post_media_likes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  post_id CHAR(36) NOT NULL,
  media_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  reaction ENUM('like', 'love', 'haha', 'wow', 'sad', 'angry') NOT NULL DEFAULT 'like',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ppm_like_media_user (media_id, user_id),
  KEY idx_ppm_likes_post_media (post_id, media_id),
  KEY idx_ppm_likes_user (user_id),
  CONSTRAINT fk_ppm_likes_post FOREIGN KEY (post_id) REFERENCES profile_posts (id) ON DELETE CASCADE,
  CONSTRAINT fk_ppm_likes_media FOREIGN KEY (media_id) REFERENCES profile_post_media (id) ON DELETE CASCADE,
  CONSTRAINT fk_ppm_likes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE profile_post_media_comments (
  id CHAR(36) NOT NULL,
  post_id CHAR(36) NOT NULL,
  media_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  content TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_ppm_comments_media_deleted_created (media_id, deleted_at, created_at, id),
  KEY idx_ppm_comments_post_media (post_id, media_id, deleted_at),
  KEY idx_ppm_comments_user (user_id),
  CONSTRAINT fk_ppm_comments_post FOREIGN KEY (post_id) REFERENCES profile_posts (id) ON DELETE CASCADE,
  CONSTRAINT fk_ppm_comments_media FOREIGN KEY (media_id) REFERENCES profile_post_media (id) ON DELETE CASCADE,
  CONSTRAINT fk_ppm_comments_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
