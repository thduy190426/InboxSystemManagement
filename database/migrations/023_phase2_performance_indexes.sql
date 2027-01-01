-- Additive Phase 2 composite and covering indexes for feed, social, chat media, support, billing, and admin queries.
ALTER TABLE profile_posts
  ADD KEY idx_profile_posts_deleted_created (deleted_at, created_at),
  ADD KEY idx_profile_posts_user_deleted_created (user_id, deleted_at, created_at),
  ADD KEY idx_profile_posts_privacy_deleted_created (privacy, deleted_at, created_at);

ALTER TABLE profile_post_likes
  ADD KEY idx_profile_post_likes_post_created (post_id, created_at),
  ADD KEY idx_profile_post_likes_post_reaction (post_id, reaction);

ALTER TABLE profile_post_comments
  ADD KEY idx_ppc_post_deleted_created_id (post_id, deleted_at, created_at, id);

ALTER TABLE contacts
  ADD KEY idx_contacts_owner_status_updated (owner_user_id, status, updated_at);

ALTER TABLE stories
  ADD KEY idx_stories_expires_created (expires_at, created_at);

ALTER TABLE message_attachments
  ADD KEY idx_msg_attachments_created_id (created_at, id);

ALTER TABLE support_tickets
  ADD KEY idx_support_tickets_status_priority_created (status, priority, created_at);

ALTER TABLE subscription_transactions
  ADD KEY idx_subscription_tx_status_created_amount (status, created_at, amount);

ALTER TABLE users
  ADD KEY idx_users_deleted_created (deleted_at, created_at),
  ADD KEY idx_users_deleted_last_seen (deleted_at, last_seen_at),
  ADD KEY idx_users_deleted_full_name (deleted_at, full_name);
