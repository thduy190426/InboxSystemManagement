-- Add recalled_at column to support Messenger-style message recall placeholders.
ALTER TABLE messages
  ADD COLUMN recalled_at DATETIME NULL DEFAULT NULL AFTER edited_at,
  ADD KEY idx_messages_conv_recalled (conversation_id, recalled_at);
