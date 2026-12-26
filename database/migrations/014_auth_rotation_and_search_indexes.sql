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
