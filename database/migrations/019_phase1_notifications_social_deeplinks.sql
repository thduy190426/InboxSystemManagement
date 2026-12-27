-- Phase 1 (additive expand-only): social deep-link references & action_type on notifications
ALTER TABLE notifications
  ADD COLUMN action_type VARCHAR(40) NULL AFTER event_type,
  ADD COLUMN post_id VARCHAR(36) NULL AFTER message_id,
  ADD COLUMN comment_id VARCHAR(36) NULL AFTER post_id,
  ADD COLUMN story_id VARCHAR(36) NULL AFTER comment_id,
  ADD KEY idx_notifications_post_id (post_id),
  ADD KEY idx_notifications_story_id (story_id);
