const { pool } = require('../../config/db');
const logger = require('../../utils/logger');

let storySchemaReadyPromise = null;

async function ensureStorySchema() {
  if (storySchemaReadyPromise) return storySchemaReadyPromise;

  storySchemaReadyPromise = (async () => {
    try {
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS stories (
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
      `);

      await pool.execute(`
        CREATE TABLE IF NOT EXISTS story_views (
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
      `);

      await pool.execute(`
        CREATE TABLE IF NOT EXISTS story_reactions (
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
      `);

      await pool.execute(`
        CREATE TABLE IF NOT EXISTS story_close_friends (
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
      `);

      await pool.execute(`
        CREATE TABLE IF NOT EXISTS story_poll_votes (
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
      `);

      await pool.execute(`
        CREATE TABLE IF NOT EXISTS story_slider_votes (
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
      `);

      await pool.execute(`
        CREATE TABLE IF NOT EXISTS story_highlights (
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
      `);

      await pool.execute(`
        CREATE TABLE IF NOT EXISTS story_highlight_items (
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
      `);

      const safeAlters = [
        'ALTER TABLE stories ADD COLUMN views_count INT UNSIGNED NOT NULL DEFAULT 0',
        'ALTER TABLE stories ADD COLUMN reactions_count INT UNSIGNED NOT NULL DEFAULT 0',
        'ALTER TABLE stories ADD COLUMN media_public_id VARCHAR(255) NULL AFTER media_url',
        "ALTER TABLE stories MODIFY COLUMN privacy ENUM('public', 'friends', 'close_friends', 'only_me') NOT NULL DEFAULT 'friends'",
        'ALTER TABLE stories ADD KEY idx_stories_user_expires (user_id, expires_at)',
        'ALTER TABLE stories ADD KEY idx_stories_user_created (user_id, created_at)',
        'ALTER TABLE story_highlights MODIFY COLUMN cover_url VARCHAR(500) NULL',
        'ALTER TABLE messages ADD COLUMN metadata TEXT NULL AFTER body',
        "ALTER TABLE story_poll_votes ADD COLUMN overlay_id VARCHAR(64) NOT NULL DEFAULT 'default' AFTER story_id",
        "ALTER TABLE story_slider_votes ADD COLUMN overlay_id VARCHAR(64) NOT NULL DEFAULT 'default' AFTER story_id",
      ];

      for (const sql of safeAlters) {
        try {
          await pool.execute(sql);
        } catch (e) {
          if (e?.code !== 'ER_DUP_FIELDNAME' && e?.code !== 'ER_DUP_KEYNAME') {
            logger.debug('[story.controller] alter check:', e?.message || e);
          }
        }
      }

      // Upgrade poll/slider unique keys to include overlay_id if still 2-column
      for (const [tableName, keyName] of [
        ['story_poll_votes', 'uq_story_user_poll'],
        ['story_slider_votes', 'uq_story_user_slider'],
      ]) {
        try {
          const [idxCols] = await pool.query(
            `SHOW INDEX FROM \`${tableName}\` WHERE Key_name = ?`,
            [keyName],
          );
          const colNames = idxCols.map((c) => c.Column_name);
          if (colNames.length > 0 && !colNames.includes('overlay_id')) {
            await pool.execute(
              `ALTER TABLE \`${tableName}\` DROP INDEX \`${keyName}\`, ADD UNIQUE KEY \`${keyName}\` (story_id, overlay_id, user_id)`,
            );
          }
        } catch (e) {
          logger.debug(`[story.controller] ${tableName} index check:`, e?.message || e);
        }
      }

      logger.debug('[story.controller] Story schema initialization verified.');
    } catch (err) {
      storySchemaReadyPromise = null;
      logger.warn('[story.controller] Schema initialization check:', err?.message || err);
    }
  })();

  return storySchemaReadyPromise;
}

ensureStorySchema().catch(() => {});

async function isBlockedBetween(userA, userB) {
  if (Number(userA) === Number(userB)) return false;
  const [rows] = await pool.query(
    `SELECT 1 FROM contacts
     WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
       AND status = 'blocked'
     LIMIT 1`,
    [userA, userB, userB, userA],
  );
  return rows.length > 0;
}

async function areAcceptedFriends(userA, userB) {
  if (Number(userA) === Number(userB)) return true;
  const [rows] = await pool.query(
    `SELECT 1 FROM contacts
     WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
       AND status = 'accepted'
     LIMIT 1`,
    [userA, userB, userB, userA],
  );
  return rows.length > 0;
}

async function isInCloseFriends(authorId, viewerId) {
  if (Number(authorId) === Number(viewerId)) return true;
  const [rows] = await pool.query(
    'SELECT 1 FROM story_close_friends WHERE user_id = ? AND friend_id = ? LIMIT 1',
    [authorId, viewerId],
  );
  return rows.length > 0;
}

async function canUserAccessStory(viewerId, story, options = {}) {
  const { allowExpired = false } = options;
  if (!story) {
    return { allowed: false, status: 404, message: 'Story không tồn tại hoặc đã bị xóa!' };
  }

  const isExpired = story.expires_at ? new Date(story.expires_at).getTime() <= Date.now() : false;
  if (!allowExpired && isExpired) {
    return { allowed: false, status: 404, message: 'Story không tồn tại hoặc đã hết hạn!' };
  }

  if (String(story.user_id) === String(viewerId)) {
    return { allowed: true };
  }

  if (story.author_is_active === 0 || story.author_deleted_at) {
    return { allowed: false, status: 404, message: 'Story không khả dụng!' };
  }

  if (await isBlockedBetween(viewerId, story.user_id)) {
    return { allowed: false, status: 403, message: 'Bạn không có quyền truy cập story này!' };
  }

  if (story.privacy === 'only_me') {
    return { allowed: false, status: 403, message: 'Bạn không có quyền xem story này!' };
  }

  if (story.privacy === 'close_friends') {
    const allowedCf = await isInCloseFriends(story.user_id, viewerId);
    if (!allowedCf) {
      return { allowed: false, status: 403, message: 'Story này chỉ dành cho Bạn thân!' };
    }
    return { allowed: true };
  }

  if (story.privacy === 'friends') {
    const isFriend = await areAcceptedFriends(viewerId, story.user_id);
    if (!isFriend) {
      return { allowed: false, status: 403, message: 'Story này chỉ dành cho bạn bè!' };
    }
    return { allowed: true };
  }

  return { allowed: true };
}

async function emitToStoryAudience(io, authorId, privacy, eventName, payload) {
  if (!io) return;

  if (privacy === 'only_me') {
    io.to(`user:${authorId}`).emit(eventName, payload);
    return;
  }

  const [blockedRows] = await pool.query(
    `SELECT CASE WHEN owner_user_id = ? THEN contact_user_id ELSE owner_user_id END AS blocked_uid
     FROM contacts
     WHERE (owner_user_id = ? OR contact_user_id = ?) AND status = 'blocked'`,
    [authorId, authorId, authorId],
  );
  const blockedSet = new Set(blockedRows.map((r) => String(r.blocked_uid)));

  if (privacy === 'close_friends') {
    const [cfRows] = await pool.query(
      'SELECT friend_id FROM story_close_friends WHERE user_id = ?',
      [authorId],
    );
    const recipients = new Set([String(authorId)]);
    for (const r of cfRows) {
      const uid = String(r.friend_id);
      if (!blockedSet.has(uid)) recipients.add(uid);
    }
    recipients.forEach((uid) => io.to(`user:${uid}`).emit(eventName, payload));
    return;
  }

  if (privacy === 'friends') {
    const [friendRows] = await pool.query(
      `SELECT CASE WHEN owner_user_id = ? THEN contact_user_id ELSE owner_user_id END AS friend_uid
       FROM contacts
       WHERE (owner_user_id = ? OR contact_user_id = ?) AND status = 'accepted'`,
      [authorId, authorId, authorId],
    );
    const recipients = new Set([String(authorId)]);
    for (const r of friendRows) {
      const uid = String(r.friend_uid);
      if (!blockedSet.has(uid)) recipients.add(uid);
    }
    recipients.forEach((uid) => io.to(`user:${uid}`).emit(eventName, payload));
    return;
  }

  // public: emit to all connected sockets except blocked users
  for (const [, socket] of io.sockets.sockets) {
    const socketUserId = socket.user?.id ? String(socket.user.id) : null;
    if (socketUserId && blockedSet.has(socketUserId)) {
      continue;
    }
    socket.emit(eventName, payload);
  }
}

module.exports = {
  ensureStorySchema,
  isBlockedBetween,
  areAcceptedFriends,
  isInCloseFriends,
  canUserAccessStory,
  emitToStoryAudience,
};
