-- Expand user_subscriptions with real payment gateway provider column (additive expand-only)
ALTER TABLE user_subscriptions
  ADD COLUMN source_provider VARCHAR(32) NULL AFTER source;
