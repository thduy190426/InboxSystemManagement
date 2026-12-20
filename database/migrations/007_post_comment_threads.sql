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
