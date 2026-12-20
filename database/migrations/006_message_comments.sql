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
