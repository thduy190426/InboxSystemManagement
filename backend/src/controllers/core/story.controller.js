const crypto = require('crypto');
const { pool } = require('../../config/db');
const {
  uploadBufferToCloudinary,
  deleteStoredMedia,
  validateMediaMagicBytes,
} = require('../../config/upload');
const { emitToUsers, getIO } = require('../../realtime/socket');
const { sendWebPushToUsers } = require('../../services/push.service');
const { attachMutualFriendsSummary } = require('../../utils/mutualFriends.util');
const { applyTextModeration } = require('../../services/platformSettings.service');
const { sanitizeHttpsMediaUrl } = require('../../services/musicSearch.service');
const {
  PRIVILEGED_ACCOUNT_ROLES_SQL,
  assertTargetUserAccess,
  isPrivilegedAccountRole,
} = require('../../utils/adminAccessPolicy');
const logger = require('../../utils/logger');

const VALID_PRIVACIES = new Set(['public', 'friends', 'close_friends', 'only_me']);
const MAX_TEXT_CONTENT_BYTES = 60 * 1024;
const ALLOWED_REACTION_MAX_LEN = 16;
const STORY_EXPIRATION_HOURS = 24;
const STORY_EXPIRATION_MS = STORY_EXPIRATION_HOURS * 60 * 60 * 1000;

function computeStoryExpiresAt(baseDate = new Date()) {
  const baseMs = baseDate instanceof Date ? baseDate.getTime() : new Date(baseDate).getTime();
  const safeBaseMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(safeBaseMs + STORY_EXPIRATION_MS);
}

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

function normalizeStoryMusicTrim(music) {
  const rawStart = Number(music?.startTime);
  const rawClipDur = Number(music?.duration);
  const startTime =
    music?.startTime !== undefined && Number.isFinite(rawStart) && rawStart >= 0
      ? Math.round(Math.min(3600, rawStart) * 100) / 100
      : undefined;
  const duration =
    music?.duration !== undefined && Number.isFinite(rawClipDur) && rawClipDur > 0
      ? Math.round(Math.max(1, Math.min(300, rawClipDur)) * 100) / 100
      : undefined;
  return { startTime, duration };
}

function isSafeAudioUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) {
    return false;
  }
  if (trimmed.startsWith('/uploads/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || (process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:');
  } catch {
    return false;
  }
}

async function moderateField(value, moderateTextFn = applyTextModeration) {
  if (typeof value !== 'string' || !value.trim()) {
    return { text: typeof value === 'string' ? value : '', blocked: false };
  }
  return moderateTextFn(value);
}

async function sanitizeAndModerateStoryContent(
  rawTextContent,
  uploadedMusicUrl = null,
  uploadedMusicPublicId = null,
  options = {},
) {
  const moderateTextFn = typeof options?.moderateTextFn === 'function' ? options.moderateTextFn : applyTextModeration;
  if (!rawTextContent || typeof rawTextContent !== 'string') {
    return { blocked: false, textContent: '' };
  }

  if (Buffer.byteLength(rawTextContent, 'utf8') > MAX_TEXT_CONTENT_BYTES) {
    return {
      blocked: true,
      statusCode: 422,
      errorMessage: 'Dữ liệu chỉnh sửa Story vượt quá kích thước cho phép!',
    };
  }

  let parsed = null;
  if (rawTextContent.trim().startsWith('{')) {
    try {
      const candidate = JSON.parse(rawTextContent);
      if (candidate && typeof candidate === 'object' && candidate.version === 2) {
        parsed = candidate;
      }
    } catch {
      parsed = null;
    }
  }

  if (!parsed) {
    const mod = await moderateTextFn(rawTextContent);
    if (mod.blocked) {
      return { blocked: true, statusCode: 422, errorMessage: mod.errorMessage };
    }
    return { blocked: false, textContent: mod.text };
  }

  // Moderate caption
  if (typeof parsed.caption === 'string') {
    const capMod = await moderateField(parsed.caption, moderateTextFn);
    if (capMod.blocked) {
      return { blocked: true, statusCode: 422, errorMessage: capMod.errorMessage };
    }
    parsed.caption = capMod.text;
  } else {
    parsed.caption = '';
  }

  // Sanitize & moderate music
  if (parsed.music && typeof parsed.music === 'object') {
    const titleMod = await moderateField(String(parsed.music.title || '').slice(0, 120), moderateTextFn);
    if (titleMod.blocked) {
      return { blocked: true, statusCode: 422, errorMessage: titleMod.errorMessage };
    }
    const artistMod = await moderateField(String(parsed.music.artist || '').slice(0, 120), moderateTextFn);
    if (artistMod.blocked) {
      return { blocked: true, statusCode: 422, errorMessage: artistMod.errorMessage };
    }
    const resolvedUrl = uploadedMusicUrl || (isSafeAudioUrl(parsed.music.url) ? parsed.music.url : null);
    if (resolvedUrl) {
      const safeArtworkUrl = sanitizeHttpsMediaUrl(parsed.music.artworkUrl);
      const rawDurationSec = Number(parsed.music.durationSeconds);
      const safeDurationSec =
        Number.isFinite(rawDurationSec) && rawDurationSec > 0
          ? Math.max(1, Math.min(3600, Math.round(rawDurationSec)))
          : undefined;
      const rawSource = typeof parsed.music.source === 'string' ? parsed.music.source.trim().toLowerCase() : '';
      const safeSource = ['itunes', 'deezer', 'custom', 'curated'].includes(rawSource) ? rawSource : undefined;
      const { startTime: safeStartTime, duration: safeClipDuration } = normalizeStoryMusicTrim(parsed.music);
      parsed.music = {
        id: String(parsed.music.id || 'custom').slice(0, 64),
        title: titleMod.text,
        artist: artistMod.text,
        url: resolvedUrl,
        ...(safeArtworkUrl ? { artworkUrl: safeArtworkUrl } : {}),
        ...(safeDurationSec !== undefined ? { durationSeconds: safeDurationSec } : {}),
        ...(safeSource ? { source: safeSource } : {}),
        ...(uploadedMusicPublicId ? { publicId: uploadedMusicPublicId } : {}),
        ...(safeStartTime !== undefined ? { startTime: safeStartTime } : {}),
        ...(safeClipDuration !== undefined ? { duration: safeClipDuration } : {}),
      };
    } else {
      parsed.music = null;
    }
  } else {
    parsed.music = null;
  }

  // Sanitize & moderate overlays
  if (Array.isArray(parsed.overlays)) {
    const safeOverlays = [];
    for (const rawItem of parsed.overlays.slice(0, 30)) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = { ...rawItem };
      if (typeof item.text === 'string') {
        const mod = await moderateField(item.text.slice(0, 500), moderateTextFn);
        if (mod.blocked) {
          return { blocked: true, statusCode: 422, errorMessage: mod.errorMessage };
        }
        item.text = mod.text;
      }
      if (item.pollData && typeof item.pollData === 'object') {
        const qMod = await moderateField(String(item.pollData.question || '').slice(0, 140), moderateTextFn);
        const rawOpts = Array.isArray(item.pollData.options) ? item.pollData.options : ['Có', 'Không'];
        const aMod = await moderateField(String(rawOpts[0] || '').slice(0, 60), moderateTextFn);
        const bMod = await moderateField(String(rawOpts[1] || '').slice(0, 60), moderateTextFn);
        if (qMod.blocked || aMod.blocked || bMod.blocked) {
          return {
            blocked: true,
            statusCode: 422,
            errorMessage: qMod.errorMessage || aMod.errorMessage || bMod.errorMessage,
          };
        }
        item.pollData = { question: qMod.text, options: [aMod.text, bMod.text] };
      }
      if (item.sliderData && typeof item.sliderData === 'object') {
        const qMod = await moderateField(String(item.sliderData.question || '').slice(0, 140));
        if (qMod.blocked) {
          return { blocked: true, statusCode: 422, errorMessage: qMod.errorMessage };
        }
        item.sliderData = {
          question: qMod.text,
          emoji: String(item.sliderData.emoji || '😍').slice(0, 12),
        };
      }
      if (item.countdownData && typeof item.countdownData === 'object') {
        const tMod = await moderateField(String(item.countdownData.title || '').slice(0, 120));
        if (tMod.blocked) {
          return { blocked: true, statusCode: 422, errorMessage: tMod.errorMessage };
        }
        item.countdownData = {
          title: tMod.text,
          targetDate: String(item.countdownData.targetDate || ''),
        };
      }
      safeOverlays.push(item);
    }
    parsed.overlays = safeOverlays;
  } else {
    parsed.overlays = [];
  }

  return { blocked: false, textContent: JSON.stringify(parsed) };
}

function extractPlainSnippetFromStoryText(rawTextContent) {
  if (!rawTextContent || typeof rawTextContent !== 'string') return '';
  const trimmed = rawTextContent.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && parsed.version === 2) {
        if (parsed.caption && String(parsed.caption).trim()) {
          return String(parsed.caption).trim().slice(0, 140);
        }
        if (Array.isArray(parsed.overlays)) {
          const textOverlay = parsed.overlays.find((o) => o?.type === 'text' && o?.text);
          if (textOverlay) return String(textOverlay.text).trim().slice(0, 140);
          const pollOverlay = parsed.overlays.find((o) => o?.type === 'poll' && o?.pollData?.question);
          if (pollOverlay) return String(pollOverlay.pollData.question).trim().slice(0, 140);
        }
        return '';
      }
    } catch {
      return '';
    }
  }
  return trimmed.slice(0, 140);
}

function normalizeOverlayId(rawOverlayId) {
  const cleaned = String(rawOverlayId || 'default').trim().slice(0, 64);
  return cleaned || 'default';
}

exports.createStory = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const rawPrivacy = typeof req.body?.privacy === 'string' ? req.body.privacy.trim() : 'friends';
    const text_content = typeof req.body?.text_content === 'string' ? req.body.text_content : '';

    if (!VALID_PRIVACIES.has(rawPrivacy)) {
      return res.status(422).json({
        success: false,
        message: 'Quyền riêng tư Story không hợp lệ!',
      });
    }
    const privacy = rawPrivacy;

    const file = req.files?.media?.[0] || req.file;
    const musicFile = req.files?.music?.[0] || null;

    if (!file) {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn ảnh hoặc video cho Story!' });
    }

    if (!validateMediaMagicBytes(file.buffer, file.mimetype)) {
      return res.status(422).json({
        success: false,
        message: 'Nội dung tệp ảnh/video không hợp lệ hoặc không khớp định dạng!',
      });
    }

    if (musicFile && !validateMediaMagicBytes(musicFile.buffer, musicFile.mimetype)) {
      return res.status(422).json({
        success: false,
        message: 'Nội dung tệp âm thanh không hợp lệ hoặc không khớp định dạng!',
      });
    }

    let uploadedMusicUrl = null;
    let uploadedMusicPublicId = null;
    if (musicFile) {
      const musicUploadResult = await uploadBufferToCloudinary(musicFile, {
        folder: 'story-music',
        resourceType: 'video',
        request: req,
      });
      uploadedMusicUrl = musicUploadResult.secure_url;
      uploadedMusicPublicId = musicUploadResult.public_id || null;
    }

    const sanitized = await sanitizeAndModerateStoryContent(text_content, uploadedMusicUrl, uploadedMusicPublicId);
    if (sanitized.blocked) {
      if (uploadedMusicUrl) {
        await deleteStoredMedia(uploadedMusicUrl, uploadedMusicPublicId, 'video');
      }
      return res.status(sanitized.statusCode || 422).json({
        success: false,
        code: 'MODERATION_BLOCKED',
        message: sanitized.errorMessage,
      });
    }
    const moderatedTextContent = sanitized.textContent;

    const isVideo = String(file.mimetype || '').startsWith('video/');
    const media_type = isVideo ? 'video' : 'image';
    const resourceType = isVideo ? 'video' : 'image';

    const uploadResult = await uploadBufferToCloudinary(file, {
      folder: 'stories',
      resourceType,
      request: req,
    });

    const storyId = crypto.randomUUID();

    await pool.query(
      `INSERT INTO stories (id, user_id, media_url, media_public_id, media_type, text_content, privacy, views_count, reactions_count, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, NOW(), DATE_ADD(NOW(), INTERVAL ? HOUR))`,
      [
        storyId,
        userId,
        uploadResult.secure_url,
        uploadResult.public_id || null,
        media_type,
        moderatedTextContent,
        privacy,
        STORY_EXPIRATION_HOURS,
      ],
    );

    const [insertedTimeRows] = await pool.query(
      'SELECT created_at, expires_at FROM stories WHERE id = ? LIMIT 1',
      [storyId],
    );
    const createdAt = insertedTimeRows[0]?.created_at || new Date();
    const expiresAt = insertedTimeRows[0]?.expires_at || computeStoryExpiresAt(createdAt);

    const [userRows] = await pool.query(
      'SELECT id, public_id, full_name, display_name, avatar_url FROM users WHERE id = ?',
      [userId],
    );
    const user = userRows[0];

    const newStory = {
      id: storyId,
      user_id: userId,
      user: {
        id: user.id,
        public_id: user.public_id,
        full_name: user.full_name,
        display_name: user.display_name,
        avatar_url: user.avatar_url,
      },
      media_url: uploadResult.secure_url,
      media_type,
      text_content: moderatedTextContent,
      privacy,
      views_count: 0,
      reactions_count: 0,
      expires_at: expiresAt,
      created_at: createdAt,
    };

    const io = getIO();
    await emitToStoryAudience(io, userId, privacy, 'story:created', newStory);

    res.status(201).json({
      success: true,
      story: newStory,
    });
  } catch (error) {
    logger.debug('[story.controller] Error in createStory:', error);
    next(error);
  }
};

exports.getActiveStories = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const viewerIsPrivileged = isPrivilegedAccountRole(req.user.role);

    const [stories] = await pool.query(
      `SELECT s.id, s.user_id, s.media_url, s.media_type, s.text_content, s.privacy,
              s.views_count, s.reactions_count, s.expires_at, s.created_at,
              u.full_name, u.display_name, u.avatar_url, u.public_id,
              EXISTS (
                SELECT 1 FROM story_views sv
                WHERE sv.story_id = s.id AND sv.viewer_id = ?
              ) AS has_viewed,
              (
                SELECT sr.reaction FROM story_reactions sr
                WHERE sr.story_id = s.id AND sr.user_id = ?
                LIMIT 1
              ) AS my_reaction
       FROM stories s
       JOIN users u ON s.user_id = u.id
       WHERE s.expires_at > NOW()
         AND u.is_active = 1
         AND u.deleted_at IS NULL
         AND (
           ? = 1
           OR u.id = ?
           OR u.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL})
           OR EXISTS (
             SELECT 1 FROM contacts ac
             WHERE ac.owner_user_id = ? AND ac.contact_user_id = u.id AND ac.status = 'accepted'
           )
         )
         AND NOT EXISTS (
           SELECT 1 FROM contacts blk
           WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = s.user_id)
               OR (blk.owner_user_id = s.user_id AND blk.contact_user_id = ?))
             AND blk.status = 'blocked'
         )
         AND (
           s.user_id = ?
           OR s.privacy = 'public'
           OR (
             s.privacy = 'close_friends'
             AND EXISTS (
               SELECT 1 FROM story_close_friends scf
               WHERE scf.user_id = s.user_id AND scf.friend_id = ?
             )
           )
           OR (
             s.privacy = 'friends'
             AND EXISTS (
               SELECT 1 FROM contacts c
               WHERE ((c.owner_user_id = ? AND c.contact_user_id = s.user_id)
                   OR (c.owner_user_id = s.user_id AND c.contact_user_id = ?))
                 AND c.status = 'accepted'
             )
           )
         )
       ORDER BY s.created_at DESC
       LIMIT 250`,
      [userId, userId, viewerIsPrivileged ? 1 : 0, userId, userId, userId, userId, userId, userId, userId, userId],
    );

    stories.reverse();
    const groupedMap = new Map();
    for (const story of stories) {
      if (!groupedMap.has(story.user_id)) {
        groupedMap.set(story.user_id, {
          user_id: story.user_id,
          public_id: story.public_id,
          full_name: story.full_name,
          display_name: story.display_name,
          avatar_url: story.avatar_url,
          is_close_friend: Boolean(story.privacy === 'close_friends'),
          items: [],
          _latestAt: 0,
        });
      }

      const group = groupedMap.get(story.user_id);
      if (story.privacy === 'close_friends') {
        group.is_close_friend = true;
      }
      const createdMs = new Date(story.created_at).getTime();
      if (createdMs > group._latestAt) group._latestAt = createdMs;

      group.items.push({
        id: story.id,
        media_url: story.media_url,
        media_type: story.media_type,
        text_content: story.text_content,
        privacy: story.privacy,
        views_count: Number(story.views_count || 0),
        reactions_count: Number(story.reactions_count || 0),
        has_viewed: Boolean(story.has_viewed),
        my_reaction: story.my_reaction || null,
        is_close_friend: Boolean(story.privacy === 'close_friends'),
        expires_at: story.expires_at,
        created_at: story.created_at,
      });
    }

    const sortedGroups = Array.from(groupedMap.values())
      .sort((a, b) => {
        const aIsMe = String(a.user_id) === String(userId) ? 0 : 1;
        const bIsMe = String(b.user_id) === String(userId) ? 0 : 1;
        if (aIsMe !== bIsMe) return aIsMe - bIsMe;

        const aHasUnread = a.items.some((i) => !i.has_viewed) ? 0 : 1;
        const bHasUnread = b.items.some((i) => !i.has_viewed) ? 0 : 1;
        if (aHasUnread !== bHasUnread) return aHasUnread - bHasUnread;

        return b._latestAt - a._latestAt;
      })
      .map(({ _latestAt, ...group }) => group);

    res.json({
      success: true,
      data: sortedGroups,
    });
  } catch (error) {
    logger.debug('[story.controller] Error in getActiveStories:', error);
    next(error);
  }
};

exports.recordView = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const viewerId = req.user.id;
    const storyId = req.params.id;

    const [storyRows] = await pool.query(
      `SELECT s.id, s.user_id, s.privacy, s.expires_at,
              u.is_active AS author_is_active, u.deleted_at AS author_deleted_at
       FROM stories s
       JOIN users u ON s.user_id = u.id
       WHERE s.id = ? LIMIT 1`,
      [storyId],
    );
    const story = storyRows[0];
    const access = await canUserAccessStory(viewerId, story, { allowExpired: false });
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    if (String(story.user_id) === String(viewerId)) {
      const [countRows] = await pool.query('SELECT views_count FROM stories WHERE id = ?', [storyId]);
      return res.json({
        success: true,
        storyId,
        views_count: Number(countRows[0]?.views_count || 0),
        isNewView: false,
      });
    }

    const [insertResult] = await pool.query(
      'INSERT IGNORE INTO story_views (story_id, viewer_id) VALUES (?, ?)',
      [storyId, viewerId],
    );

    if (insertResult.affectedRows > 0) {
      await pool.query(
        'UPDATE stories SET views_count = views_count + 1 WHERE id = ?',
        [storyId],
      );

      const [countRowsAfter] = await pool.query(
        'SELECT views_count FROM stories WHERE id = ?',
        [storyId],
      );
      const updatedViewsCount = Number(countRowsAfter[0]?.views_count || 0);

      const io = getIO();
      if (io) {
        io.to(`user:${story.user_id}`).emit('story:viewed', {
          storyId,
          viewerId,
          views_count: updatedViewsCount,
          viewer: {
            id: req.user.id,
            full_name: req.user.full_name,
            display_name: req.user.display_name,
            avatar_url: req.user.avatar_url,
          },
          viewedAt: new Date(),
        });
      }

      return res.json({
        success: true,
        storyId,
        views_count: updatedViewsCount,
        isNewView: true,
      });
    }

    const [countRows] = await pool.query('SELECT views_count FROM stories WHERE id = ?', [storyId]);
    res.json({
      success: true,
      storyId,
      views_count: Number(countRows[0]?.views_count || 0),
      isNewView: false,
    });
  } catch (error) {
    logger.debug('[story.controller] Error in recordView:', error);
    next(error);
  }
};

exports.reactToStory = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const storyId = req.params.id;
    const rawReaction = typeof req.body?.reaction === 'string' ? req.body.reaction.trim() : '';

    if (!rawReaction || rawReaction.length > ALLOWED_REACTION_MAX_LEN) {
      return res.status(400).json({ success: false, message: 'Biểu tượng cảm xúc không hợp lệ!' });
    }
    const reaction = rawReaction;

    const [storyRows] = await pool.query(
      `SELECT s.id, s.user_id, s.privacy, s.expires_at,
              u.is_active AS author_is_active, u.deleted_at AS author_deleted_at
       FROM stories s
       JOIN users u ON s.user_id = u.id
       WHERE s.id = ? LIMIT 1`,
      [storyId],
    );
    const story = storyRows[0];
    const access = await canUserAccessStory(userId, story, { allowExpired: false });
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const [existing] = await pool.query(
      'SELECT reaction FROM story_reactions WHERE story_id = ? AND user_id = ?',
      [storyId, userId],
    );

    let action = 'added';
    let currentReaction = reaction;

    if (existing.length > 0 && existing[0].reaction === reaction) {
      await pool.query(
        'DELETE FROM story_reactions WHERE story_id = ? AND user_id = ?',
        [storyId, userId],
      );
      await pool.query(
        'UPDATE stories SET reactions_count = GREATEST(0, CAST(reactions_count AS SIGNED) - 1) WHERE id = ?',
        [storyId],
      );
      action = 'removed';
      currentReaction = null;
    } else {
      const isNew = existing.length === 0;
      await pool.query(
        `INSERT INTO story_reactions (story_id, user_id, reaction)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE reaction = VALUES(reaction)`,
        [storyId, userId, reaction],
      );

      if (isNew) {
        await pool.query(
          'UPDATE stories SET reactions_count = reactions_count + 1 WHERE id = ?',
          [storyId],
        );
        action = 'added';
      } else {
        action = 'updated';
      }
    }

    const [countRows] = await pool.query(
      'SELECT reactions_count FROM stories WHERE id = ?',
      [storyId],
    );
    const reactionsCount = Number(countRows[0]?.reactions_count || 0);

    const io = getIO();
    if (io) {
      const payload = {
        storyId,
        userId,
        user: {
          id: req.user.id,
          full_name: req.user.full_name,
          display_name: req.user.display_name,
          avatar_url: req.user.avatar_url,
        },
        reaction: currentReaction,
        action,
        reactions_count: reactionsCount,
      };

      io.to(`user:${story.user_id}`).emit('story:reacted', payload);
      await emitToStoryAudience(io, story.user_id, story.privacy, 'story:reaction_updated', {
        storyId,
        reactions_count: reactionsCount,
      });
    }

    if ((action === 'added' || action === 'updated') && String(userId) !== String(story.user_id)) {
      try {
        const actorName = req.user.display_name || req.user.full_name;
        const notifTitle = `${actorName} đã thả cảm xúc vào tin của bạn!`.slice(0, 160);
        await pool.execute(
          `INSERT INTO notifications (user_id, actor_id, type, title, body)
           VALUES (?, ?, 'story_reaction', ?, ?)`,
          [story.user_id, userId, notifTitle, String(currentReaction || '').slice(0, 32)],
        );
        emitToUsers([story.user_id], 'notifications:changed', {
          eventType: 'story_reaction',
          actorUserId: String(userId),
        });
        sendWebPushToUsers([story.user_id], {
          type: 'story_reaction',
          title: notifTitle,
          body: currentReaction || '❤️',
          tag: `story-reaction:${storyId}:${userId}`,
          url: '/',
        }).catch(() => undefined);
      } catch {
        // Non-fatal
      }
    }

    res.json({
      success: true,
      storyId,
      action,
      reaction: currentReaction,
      reactions_count: reactionsCount,
    });
  } catch (error) {
    logger.debug('[story.controller] Error in reactToStory:', error);
    next(error);
  }
};

exports.replyToStory = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const viewerId = req.user.id;
    const storyId = req.params.id;
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const reaction = typeof req.body?.reaction === 'string' ? req.body.reaction.trim().slice(0, ALLOWED_REACTION_MAX_LEN) : null;

    if (!message && !reaction) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập nội dung trả lời hoặc cảm xúc!' });
    }

    const [storyRows] = await pool.query(
      `SELECT s.id, s.user_id, s.media_url, s.media_type, s.text_content, s.privacy, s.expires_at,
              u.is_active AS author_is_active, u.deleted_at AS author_deleted_at
       FROM stories s
       JOIN users u ON s.user_id = u.id
       WHERE s.id = ? LIMIT 1`,
      [storyId],
    );
    const story = storyRows[0];
    // Allow replying to expired stories (e.g. inside Highlights) as long as privacy & block checks pass
    const access = await canUserAccessStory(viewerId, story, { allowExpired: true });
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const authorId = story.user_id;
    if (String(viewerId) === String(authorId)) {
      return res.status(400).json({ success: false, message: 'Không thể tự trả lời story của chính mình!' });
    }

    const replyMod = message ? await applyTextModeration(message) : { text: '', blocked: false };
    if (replyMod.blocked) {
      return res.status(422).json({ success: false, code: 'MODERATION_BLOCKED', message: replyMod.errorMessage });
    }

    let conversationId = null;
    const [existingConv] = await pool.query(
      `SELECT c.id FROM conversations c
       JOIN conversation_participants cp1 ON c.id = cp1.conversation_id AND cp1.user_id = ?
       JOIN conversation_participants cp2 ON c.id = cp2.conversation_id AND cp2.user_id = ?
       WHERE c.type = 'direct' AND c.deleted_at IS NULL LIMIT 1`,
      [viewerId, authorId],
    );

    if (existingConv.length > 0) {
      conversationId = existingConv[0].id;
    } else {
      const convPublicId = crypto.randomUUID();
      const [newConvResult] = await pool.query(
        "INSERT INTO conversations (public_id, type, title, created_by) VALUES (?, 'direct', NULL, ?)",
        [convPublicId, viewerId],
      );
      conversationId = newConvResult.insertId;
      await pool.query(
        `INSERT INTO conversation_participants (conversation_id, user_id, role)
         VALUES (?, ?, 'member'), (?, ?, 'member')`,
        [conversationId, viewerId, conversationId, authorId],
      );
    }

    const content = replyMod.text || (reaction ? `${reaction}` : '');
    const storyMetadataObj = {
      type: 'story_reply',
      storyId: story.id,
      authorId: story.user_id,
      storyMediaUrl: story.media_url,
      storyMediaType: story.media_type,
      storyTextContent: extractPlainSnippetFromStoryText(story.text_content),
      storyExpiresAt: story.expires_at,
      ...(reaction ? { reaction } : {}),
    };
    const msgPublicId = crypto.randomUUID();

    const [msgResult] = await pool.query(
      `INSERT INTO messages (public_id, conversation_id, sender_id, type, body, metadata, status, created_at)
       VALUES (?, ?, ?, 'text', ?, ?, 'sent', NOW())`,
      [msgPublicId, conversationId, viewerId, content, JSON.stringify(storyMetadataObj)],
    );

    const messageId = msgResult.insertId;

    await pool.query(
      'UPDATE conversations SET last_message_id = ?, last_message_at = NOW(), updated_at = NOW() WHERE id = ?',
      [messageId, conversationId],
    );

    await pool.query(
      'UPDATE conversation_participants SET hidden_at = NULL WHERE conversation_id = ? AND left_at IS NULL AND hidden_at IS NOT NULL',
      [conversationId],
    );

    const [msgRows] = await pool.query(
      `SELECT m.*, u.full_name, u.display_name, u.avatar_url
       FROM messages m
       JOIN users u ON m.sender_id = u.id
       WHERE m.id = ?`,
      [messageId],
    );
    const createdMessage = {
      ...msgRows[0],
      metadata: storyMetadataObj,
    };

    const io = getIO();
    if (io) {
      const changePayload = {
        conversationId: String(conversationId),
        actorUserId: String(viewerId),
        eventType: 'message:created',
      };
      io.to(`user:${authorId}`).to(`user:${viewerId}`).emit('conversation:changed', changePayload);
      io.to(`conversation:${conversationId}`).emit('message:new', createdMessage);
      io.to(`user:${authorId}`).emit('conversation:message', {
        conversationId,
        message: createdMessage,
      });
    }

    try {
      const [prefRows] = await pool.query(
        `SELECT is_muted, muted_until, is_restricted, message_request_status
         FROM conversation_participants
         WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL
         LIMIT 1`,
        [conversationId, authorId],
      );
      const pref = prefRows[0];
      const muteActive =
        pref &&
        Boolean(pref.is_muted) &&
        (!pref.muted_until || new Date(pref.muted_until).getTime() > Date.now());
      const canNotify =
        !muteActive &&
        !pref?.is_restricted &&
        pref?.message_request_status !== 'pending';
      if (canNotify) {
        const actorName = req.user.display_name || req.user.full_name;
        const notifTitle = `${actorName} đã trả lời tin của bạn!`.slice(0, 160);
        const notifBody = (content || 'Đã phản hồi tin của bạn').slice(0, 200);
        await pool.execute(
          `INSERT INTO notifications (user_id, actor_id, conversation_id, message_id, type, title, body)
           VALUES (?, ?, ?, ?, 'story_reply', ?, ?)`,
          [authorId, viewerId, conversationId, messageId, notifTitle, notifBody],
        );
        emitToUsers([authorId], 'notifications:changed', {
          eventType: 'story_reply',
          conversationId: String(conversationId),
          messageId: String(messageId),
          actorUserId: String(viewerId),
        });
        sendWebPushToUsers([authorId], {
          type: 'story_reply',
          title: notifTitle,
          body: notifBody,
          tag: `story-reply:${conversationId}`,
          renotify: true,
          conversationId: String(conversationId),
          messageId: String(messageId),
          url: `/chat/${conversationId}`,
        }).catch(() => undefined);
      }
    } catch {
      // Non-fatal
    }

    res.status(201).json({
      success: true,
      message: 'Story reply sent successfully',
      data: {
        conversationId,
        message: createdMessage,
      },
    });
  } catch (error) {
    logger.debug('[story.controller] Error in replyToStory:', error);
    next(error);
  }
};

exports.getStoryViewers = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const storyId = req.params.id;

    const [storyRows] = await pool.query(
      'SELECT id, user_id FROM stories WHERE id = ?',
      [storyId],
    );
    if (storyRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Story không tồn tại hoặc đã bị xóa!' });
    }

    if (String(storyRows[0].user_id) !== String(userId)) {
      return res.status(403).json({ success: false, message: 'Chỉ chủ sở hữu mới có thể xem danh sách người xem!' });
    }

    const [viewers] = await pool.query(
      `SELECT sv.viewer_id AS id, sv.viewed_at,
              u.full_name, u.display_name, u.avatar_url,
              sr.reaction
       FROM story_views sv
       JOIN users u ON sv.viewer_id = u.id
       LEFT JOIN story_reactions sr ON sr.story_id = sv.story_id AND sr.user_id = sv.viewer_id
       WHERE sv.story_id = ?
         AND u.is_active = 1
         AND u.deleted_at IS NULL
       ORDER BY sv.viewed_at DESC`,
      [storyId],
    );

    const enrichedViewers = await attachMutualFriendsSummary(userId, viewers);

    res.json({
      success: true,
      data: enrichedViewers,
    });
  } catch (error) {
    logger.debug('[story.controller] Error in getStoryViewers:', error);
    next(error);
  }
};

exports.deleteStory = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const storyId = req.params.id;

    const [storyRows] = await pool.query(
      'SELECT id, user_id, media_url, media_public_id, media_type, text_content, privacy FROM stories WHERE id = ?',
      [storyId],
    );
    if (storyRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Story không tồn tại hoặc đã bị xóa!' });
    }

    const story = storyRows[0];
    if (String(story.user_id) !== String(userId)) {
      return res.status(403).json({ success: false, message: 'Bạn không có quyền xóa story này!' });
    }

    await pool.query('DELETE FROM stories WHERE id = ?', [storyId]);

    // Clean up stored media asynchronously (non-blocking)
    void deleteStoredMedia(
      story.media_url,
      story.media_public_id,
      story.media_type === 'video' ? 'video' : 'image',
    );

    // Also clean up custom uploaded story-music (Cloudinary or local disk)
    if (story.text_content && String(story.text_content).startsWith('{')) {
      try {
        const meta = JSON.parse(story.text_content);
        if (meta?.music?.publicId || (meta?.music?.url && String(meta.music.url).includes('/uploads/story-music/'))) {
          void deleteStoredMedia(meta.music.url, meta.music.publicId || null, 'video');
        }
      } catch {
        // ignore parse errors
      }
    }

    const io = getIO();
    await emitToStoryAudience(io, userId, story.privacy, 'story:deleted', { storyId, userId });

    res.json({
      success: true,
      message: 'Story deleted successfully',
    });
  } catch (error) {
    logger.debug('[story.controller] Error in deleteStory:', error);
    next(error);
  }
};

exports.getCloseFriends = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;

    const [friends] = await pool.query(
      `SELECT scf.friend_id AS id, scf.created_at,
              u.full_name, u.display_name, u.avatar_url, u.email
       FROM story_close_friends scf
       JOIN users u ON scf.friend_id = u.id
       WHERE scf.user_id = ?
         AND u.is_active = 1
         AND u.deleted_at IS NULL
       ORDER BY scf.created_at DESC`,
      [userId],
    );

    res.json({
      success: true,
      data: friends,
    });
  } catch (error) {
    logger.debug('[story.controller] Error in getCloseFriends:', error);
    next(error);
  }
};

exports.toggleCloseFriend = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const friendId = Number(req.body?.friend_id);

    if (!Number.isInteger(friendId) || friendId <= 0 || friendId === Number(userId)) {
      return res.status(400).json({ success: false, message: 'friend_id không hợp lệ!' });
    }

    const [targetUsers] = await pool.query(
      'SELECT id FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1',
      [friendId],
    );
    if (targetUsers.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng!' });
    }

    if (await isBlockedBetween(userId, friendId)) {
      return res.status(403).json({ success: false, message: 'Không thể thêm người dùng đã bị chặn vào Bạn thân!' });
    }

    const [existing] = await pool.query(
      'SELECT id FROM story_close_friends WHERE user_id = ? AND friend_id = ?',
      [userId, friendId],
    );

    let isCloseFriend = false;
    if (existing.length > 0) {
      await pool.query(
        'DELETE FROM story_close_friends WHERE user_id = ? AND friend_id = ?',
        [userId, friendId],
      );
      isCloseFriend = false;
    } else {
      await pool.query(
        'INSERT INTO story_close_friends (user_id, friend_id) VALUES (?, ?)',
        [userId, friendId],
      );
      isCloseFriend = true;
    }

    res.json({
      success: true,
      friend_id: friendId,
      isCloseFriend,
    });
  } catch (error) {
    logger.debug('[story.controller] Error in toggleCloseFriend:', error);
    next(error);
  }
};

exports.votePoll = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const storyId = req.params.id;
    const overlayId = normalizeOverlayId(req.body?.overlayId);
    const chosenOption = Number(req.body?.optionIdx) === 1 ? 1 : 0;

    const [storyRows] = await pool.query(
      `SELECT s.id, s.user_id, s.privacy, s.expires_at,
              u.is_active AS author_is_active, u.deleted_at AS author_deleted_at
       FROM stories s
       JOIN users u ON s.user_id = u.id
       WHERE s.id = ? LIMIT 1`,
      [storyId],
    );
    const access = await canUserAccessStory(userId, storyRows[0], { allowExpired: false });
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    await pool.query(
      `INSERT INTO story_poll_votes (story_id, overlay_id, user_id, option_idx)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE option_idx = VALUES(option_idx)`,
      [storyId, overlayId, userId, chosenOption],
    );

    const [statsRows] = await pool.query(
      `SELECT option_idx, COUNT(*) as count
       FROM story_poll_votes
       WHERE story_id = ? AND overlay_id = ?
       GROUP BY option_idx`,
      [storyId, overlayId],
    );
    let countA = 0;
    let countB = 0;
    statsRows.forEach((r) => {
      if (Number(r.option_idx) === 0) countA = Number(r.count);
      else if (Number(r.option_idx) === 1) countB = Number(r.count);
    });
    const total = countA + countB;
    const percentA = total > 0 ? Math.round((countA / total) * 100) : 0;
    const percentB = total > 0 ? 100 - percentA : 0;

    res.json({
      success: true,
      pollStats: { countA, countB, percentA, percentB, total, myVote: chosenOption },
    });
  } catch (error) {
    logger.debug('[story.controller] Error in votePoll:', error);
    next(error);
  }
};

exports.getPollStats = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const storyId = req.params.id;
    const overlayId = normalizeOverlayId(req.query?.overlayId);

    const [storyRows] = await pool.query(
      `SELECT s.id, s.user_id, s.privacy, s.expires_at,
              u.is_active AS author_is_active, u.deleted_at AS author_deleted_at
       FROM stories s
       JOIN users u ON s.user_id = u.id
       WHERE s.id = ? LIMIT 1`,
      [storyId],
    );
    const access = await canUserAccessStory(userId, storyRows[0], { allowExpired: true });
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const [statsRows] = await pool.query(
      `SELECT option_idx, COUNT(*) as count
       FROM story_poll_votes
       WHERE story_id = ? AND overlay_id = ?
       GROUP BY option_idx`,
      [storyId, overlayId],
    );
    let countA = 0;
    let countB = 0;
    statsRows.forEach((r) => {
      if (Number(r.option_idx) === 0) countA = Number(r.count);
      else if (Number(r.option_idx) === 1) countB = Number(r.count);
    });
    const total = countA + countB;
    const percentA = total > 0 ? Math.round((countA / total) * 100) : 0;
    const percentB = total > 0 ? 100 - percentA : 0;

    const [myVoteRows] = await pool.query(
      `SELECT option_idx FROM story_poll_votes WHERE story_id = ? AND overlay_id = ? AND user_id = ?`,
      [storyId, overlayId, userId],
    );
    const myVote = myVoteRows.length > 0 ? Number(myVoteRows[0].option_idx) : null;

    res.json({
      success: true,
      pollStats: { countA, countB, percentA, percentB, total, myVote },
    });
  } catch (error) {
    logger.debug('[story.controller] Error in getPollStats:', error);
    next(error);
  }
};

exports.voteSlider = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const storyId = req.params.id;
    const overlayId = normalizeOverlayId(req.body?.overlayId);

    const [storyRows] = await pool.query(
      `SELECT s.id, s.user_id, s.privacy, s.expires_at,
              u.is_active AS author_is_active, u.deleted_at AS author_deleted_at
       FROM stories s
       JOIN users u ON s.user_id = u.id
       WHERE s.id = ? LIMIT 1`,
      [storyId],
    );
    const access = await canUserAccessStory(userId, storyRows[0], { allowExpired: false });
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const parsedValue = Number(req.body?.value);
    const value = Number.isFinite(parsedValue) ? Math.max(0, Math.min(100, parsedValue)) : 50;

    await pool.query(
      `INSERT INTO story_slider_votes (story_id, overlay_id, user_id, value)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE value = VALUES(value)`,
      [storyId, overlayId, userId, value],
    );

    const [rows] = await pool.query(
      `SELECT AVG(value) as avg_val, COUNT(*) as count
       FROM story_slider_votes
       WHERE story_id = ? AND overlay_id = ?`,
      [storyId, overlayId],
    );
    const total = Number(rows[0]?.count || 0);
    const average = total > 0 ? Math.round(Number(rows[0].avg_val)) : Math.round(value);

    res.json({
      success: true,
      sliderStats: { average, myValue: Math.round(value), total },
    });
  } catch (error) {
    logger.debug('[story.controller] Error in voteSlider:', error);
    next(error);
  }
};

exports.getSliderStats = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const storyId = req.params.id;
    const overlayId = normalizeOverlayId(req.query?.overlayId);

    const [storyRows] = await pool.query(
      `SELECT s.id, s.user_id, s.privacy, s.expires_at,
              u.is_active AS author_is_active, u.deleted_at AS author_deleted_at
       FROM stories s
       JOIN users u ON s.user_id = u.id
       WHERE s.id = ? LIMIT 1`,
      [storyId],
    );
    const access = await canUserAccessStory(userId, storyRows[0], { allowExpired: true });
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, message: access.message });
    }

    const [rows] = await pool.query(
      `SELECT AVG(value) as avg_val, COUNT(*) as count
       FROM story_slider_votes
       WHERE story_id = ? AND overlay_id = ?`,
      [storyId, overlayId],
    );
    const total = Number(rows[0]?.count || 0);
    const average = total > 0 ? Math.round(Number(rows[0].avg_val)) : null;

    const [myRows] = await pool.query(
      `SELECT value FROM story_slider_votes WHERE story_id = ? AND overlay_id = ? AND user_id = ?`,
      [storyId, overlayId, userId],
    );
    const myValue = myRows.length > 0 ? Math.round(Number(myRows[0].value)) : null;

    res.json({
      success: true,
      sliderStats: { average, myValue, total },
    });
  } catch (error) {
    logger.debug('[story.controller] Error in getSliderStats:', error);
    next(error);
  }
};

/* ==========================================================================
   STORY ARCHIVE & HIGHLIGHTS
   ========================================================================== */

exports.getStoryArchive = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const rawLimit = Number(req.query?.limit);
    const rawOffset = Number(req.query?.offset);
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 100;
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
    const privacyFilter =
      typeof req.query?.privacy === 'string' && VALID_PRIVACIES.has(req.query.privacy)
        ? req.query.privacy
        : null;

    const whereClause = privacyFilter ? 'WHERE user_id = ? AND privacy = ?' : 'WHERE user_id = ?';
    const baseParams = privacyFilter ? [userId, privacyFilter] : [userId];

    const [[countRow]] = await pool.query(
      `SELECT COUNT(*) AS total FROM stories ${whereClause}`,
      baseParams,
    );
    const [stories] = await pool.query(
      `SELECT id, user_id, media_url, media_type, text_content, privacy, views_count, reactions_count, expires_at, created_at
       FROM stories
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [...baseParams, limit, offset],
    );

    res.json({
      success: true,
      data: stories,
      total: Number(countRow?.total || 0),
    });
  } catch (error) {
    logger.debug('[story.controller] Error in getStoryArchive:', error);
    next(error);
  }
};

exports.getHighlights = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const currentUserId = req.user.id;
    const rawTargetUserId = req.query.userId;
    const targetUserId = rawTargetUserId !== undefined ? String(rawTargetUserId).trim() : String(currentUserId);

    if (!targetUserId) {
      return res.status(400).json({ success: false, message: 'userId không hợp lệ!' });
    }

    const isOwner = String(targetUserId) === String(currentUserId);
    if (!isOwner) {
      const [targetRows] = await pool.execute('SELECT id, role FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1', [targetUserId]);
      if (!targetRows[0]) {
        return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng!' });
      }
      const access = await assertTargetUserAccess(pool, req.user, targetRows[0]);
      if (!access.allowed) {
        return res.status(access.statusCode).json({ success: false, message: access.message });
      }
      if (await isBlockedBetween(currentUserId, targetUserId)) {
        return res.json({ success: true, data: [] });
      }
    }

    if (isOwner) {
      const [highlights] = await pool.query(
        `SELECT sh.id, sh.user_id, sh.title,
                COALESCE(MAX(CASE WHEN s.media_url = sh.cover_url THEN s.media_url END),
                         MIN(NULLIF(s.media_url, ''))) AS cover_url,
                sh.created_at, sh.updated_at,
                COUNT(s.id) AS story_count
         FROM story_highlights sh
         LEFT JOIN story_highlight_items shi ON sh.id = shi.highlight_id
         LEFT JOIN stories s ON shi.story_id = s.id AND s.user_id = sh.user_id
         WHERE sh.user_id = ?
         GROUP BY sh.id
         ORDER BY sh.updated_at DESC`,
        [targetUserId],
      );
      return res.json({ success: true, data: highlights });
    }

    // Non-owner: only count items visible to requester and hide highlights with 0 visible stories
    const [highlights] = await pool.query(
      `SELECT sh.id, sh.user_id, sh.title,
                COALESCE(MAX(CASE WHEN s.media_url = sh.cover_url THEN s.media_url END),
                         MIN(NULLIF(s.media_url, ''))) AS cover_url,
                sh.created_at, sh.updated_at,
              COUNT(s.id) AS story_count
       FROM story_highlights sh
       JOIN story_highlight_items shi ON sh.id = shi.highlight_id
       JOIN stories s ON shi.story_id = s.id AND s.user_id = sh.user_id
       WHERE sh.user_id = ?
         AND (
           s.privacy = 'public'
           OR (s.privacy = 'close_friends' AND EXISTS (
             SELECT 1 FROM story_close_friends scf WHERE scf.user_id = s.user_id AND scf.friend_id = ?
           ))
           OR (s.privacy = 'friends' AND EXISTS (
             SELECT 1 FROM contacts c
             WHERE ((c.owner_user_id = ? AND c.contact_user_id = s.user_id)
                 OR (c.owner_user_id = s.user_id AND c.contact_user_id = ?))
               AND c.status = 'accepted'
           ))
         )
       GROUP BY sh.id
       HAVING COUNT(s.id) > 0
       ORDER BY sh.updated_at DESC`,
      [targetUserId, currentUserId, currentUserId, currentUserId],
    );

    const sanitizedHighlights = highlights.map((hl) => ({
      id: hl.id,
      user_id: hl.user_id,
      title: hl.title,
      cover_url: hl.cover_url || null,
      story_count: Number(hl.story_count || 0),
      created_at: hl.created_at,
      updated_at: hl.updated_at,
    }));

    res.json({
      success: true,
      data: sanitizedHighlights,
    });
  } catch (error) {
    logger.debug('[story.controller] Error in getHighlights:', error);
    next(error);
  }
};

exports.createHighlight = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const { title, coverUrl, storyIds = [] } = req.body || {};

    const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 100) : '';
    if (!cleanTitle) {
      return res.status(400).json({ success: false, message: 'Tiêu đề không được để trống!' });
    }
    if (!Array.isArray(storyIds) || storyIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn ít nhất 1 story!' });
    }

    const uniqueStoryIds = [...new Set(storyIds.map(String))];
    const storyPlaceholders = uniqueStoryIds.map(() => '?').join(', ');
    const [ownedStories] = await pool.query(
      `SELECT id, media_url, media_type FROM stories WHERE user_id = ? AND id IN (${storyPlaceholders})`,
      [userId, ...uniqueStoryIds],
    );
    if (ownedStories.length !== uniqueStoryIds.length) {
      return res.status(403).json({
        success: false,
        message: 'Bạn chỉ có thể thêm các story thuộc sở hữu của mình vào tin nổi bật!',
      });
    }

    const highlightId = crypto.randomUUID();
    const preferredImageStory = ownedStories.find((s) => s.media_type === 'image') || ownedStories[0];
    let finalCover = typeof coverUrl === 'string' && coverUrl.trim() ? coverUrl.trim().slice(0, 500) : null;
    if (!finalCover) {
      finalCover = preferredImageStory?.media_url || null;
    }

    await pool.query(
      'INSERT INTO story_highlights (id, user_id, title, cover_url) VALUES (?, ?, ?, ?)',
      [highlightId, userId, cleanTitle, finalCover],
    );

    const placeholders = uniqueStoryIds.map(() => '(?, ?, ?)').join(', ');
    const values = uniqueStoryIds.flatMap((storyId, i) => [highlightId, storyId, i]);
    await pool.query(
      `INSERT INTO story_highlight_items (highlight_id, story_id, order_index) VALUES ${placeholders}`,
      values,
    );

    res.status(201).json({
      success: true,
      data: {
        id: highlightId,
        user_id: userId,
        title: cleanTitle,
        cover_url: finalCover,
        story_count: uniqueStoryIds.length,
      },
    });
  } catch (error) {
    logger.debug('[story.controller] Error in createHighlight:', error);
    next(error);
  }
};

exports.updateHighlight = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const highlightId = req.params.id;
    const userId = req.user.id;
    const { title, coverUrl, storyIds } = req.body || {};

    const [existingRows] = await pool.query(
      'SELECT * FROM story_highlights WHERE id = ? AND user_id = ? LIMIT 1',
      [highlightId, userId],
    );
    if (existingRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Tin nổi bật không tồn tại hoặc không có quyền chỉnh sửa!' });
    }

    const current = existingRows[0];
    const nextTitle =
      typeof title === 'string' && title.trim() ? title.trim().slice(0, 100) : current.title;
    let nextCover =
      coverUrl !== undefined
        ? typeof coverUrl === 'string' && coverUrl.trim()
          ? coverUrl.trim().slice(0, 500)
          : null
        : current.cover_url;

    let updatedCount = null;
    if (Array.isArray(storyIds)) {
      if (storyIds.length === 0) {
        return res.status(400).json({ success: false, message: 'Tin nổi bật cần có ít nhất 1 story!' });
      }
      const uniqueStoryIds = [...new Set(storyIds.map(String))];
      const storyPlaceholders = uniqueStoryIds.map(() => '?').join(', ');
      const [ownedStories] = await pool.query(
        `SELECT id, media_url, media_type FROM stories WHERE user_id = ? AND id IN (${storyPlaceholders})`,
        [userId, ...uniqueStoryIds],
      );
      if (ownedStories.length !== uniqueStoryIds.length) {
        return res.status(403).json({
          success: false,
          message: 'Bạn chỉ có thể thêm các story thuộc sở hữu của mình!',
        });
      }

      await pool.query('DELETE FROM story_highlight_items WHERE highlight_id = ?', [highlightId]);
      const placeholders = uniqueStoryIds.map(() => '(?, ?, ?)').join(', ');
      const values = uniqueStoryIds.flatMap((storyId, i) => [highlightId, storyId, i]);
      await pool.query(
        `INSERT INTO story_highlight_items (highlight_id, story_id, order_index) VALUES ${placeholders}`,
        values,
      );
      updatedCount = uniqueStoryIds.length;

      if (!nextCover) {
        const preferred = ownedStories.find((s) => s.media_type === 'image') || ownedStories[0];
        nextCover = preferred?.media_url || null;
      }
    }

    await pool.query(
      'UPDATE story_highlights SET title = ?, cover_url = ?, updated_at = NOW() WHERE id = ?',
      [nextTitle, nextCover, highlightId],
    );

    if (updatedCount === null) {
      const [[countRow]] = await pool.query(
        'SELECT COUNT(*) AS cnt FROM story_highlight_items WHERE highlight_id = ?',
        [highlightId],
      );
      updatedCount = Number(countRow?.cnt || 0);
    }

    res.json({
      success: true,
      data: {
        id: highlightId,
        user_id: userId,
        title: nextTitle,
        cover_url: nextCover,
        story_count: updatedCount,
      },
    });
  } catch (error) {
    logger.debug('[story.controller] Error in updateHighlight:', error);
    next(error);
  }
};

exports.addStoryToHighlight = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const highlightId = req.params.id;
    const userId = req.user.id;
    const storyId = typeof req.body?.storyId === 'string' ? req.body.storyId.trim() : '';

    if (!storyId) {
      return res.status(400).json({ success: false, message: 'Thiếu storyId!' });
    }

    const [hlRows] = await pool.query(
      'SELECT id, cover_url FROM story_highlights WHERE id = ? AND user_id = ? LIMIT 1',
      [highlightId, userId],
    );
    if (hlRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tin nổi bật!' });
    }

    const [storyRows] = await pool.query(
      'SELECT id, media_url FROM stories WHERE id = ? AND user_id = ? LIMIT 1',
      [storyId, userId],
    );
    if (storyRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy story thuộc sở hữu của bạn!' });
    }

    const [[maxRow]] = await pool.query(
      'SELECT COALESCE(MAX(order_index), -1) AS max_idx FROM story_highlight_items WHERE highlight_id = ?',
      [highlightId],
    );
    const nextOrder = Number(maxRow?.max_idx ?? -1) + 1;

    const [insertRes] = await pool.query(
      'INSERT IGNORE INTO story_highlight_items (highlight_id, story_id, order_index) VALUES (?, ?, ?)',
      [highlightId, storyId, nextOrder],
    );

    if (!hlRows[0].cover_url && storyRows[0].media_url) {
      await pool.query(
        'UPDATE story_highlights SET cover_url = ?, updated_at = NOW() WHERE id = ?',
        [storyRows[0].media_url, highlightId],
      );
    } else {
      await pool.query('UPDATE story_highlights SET updated_at = NOW() WHERE id = ?', [highlightId]);
    }

    res.json({
      success: true,
      added: insertRes.affectedRows > 0,
    });
  } catch (error) {
    logger.debug('[story.controller] Error in addStoryToHighlight:', error);
    next(error);
  }
};

exports.getHighlightById = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const highlightId = req.params.id;
    const currentUserId = req.user.id;

    const [hlRows] = await pool.query(
      `SELECT sh.*, u.full_name, u.display_name, u.avatar_url, u.public_id, u.role AS owner_role
       FROM story_highlights sh
       JOIN users u ON sh.user_id = u.id
       WHERE sh.id = ?
         AND u.is_active = 1
         AND u.deleted_at IS NULL`,
      [highlightId],
    );

    if (hlRows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tin nổi bật!' });
    }
    const hl = hlRows[0];

    if (String(hl.user_id) !== String(currentUserId)) {
      const access = await assertTargetUserAccess(pool, req.user, { id: hl.user_id, role: hl.owner_role });
      if (!access.allowed) {
        return res.status(access.statusCode).json({ success: false, message: access.message });
      }
      if (await isBlockedBetween(currentUserId, hl.user_id)) {
        return res.status(403).json({ success: false, message: 'Không có quyền xem tin nổi bật này!' });
      }
    }

    const [items] = await pool.query(
      `SELECT s.*,
              sr.reaction as my_reaction
       FROM story_highlight_items shi
       JOIN stories s ON shi.story_id = s.id
       LEFT JOIN story_reactions sr ON s.id = sr.story_id AND sr.user_id = ?
       WHERE shi.highlight_id = ? AND s.user_id = ?
         AND (
           s.user_id = ?
           OR s.privacy = 'public'
           OR (s.privacy = 'close_friends' AND EXISTS (
             SELECT 1 FROM story_close_friends scf WHERE scf.user_id = s.user_id AND scf.friend_id = ?
           ))
           OR (s.privacy = 'friends' AND EXISTS (
             SELECT 1 FROM contacts c
             WHERE ((c.owner_user_id = ? AND c.contact_user_id = s.user_id)
                 OR (c.owner_user_id = s.user_id AND c.contact_user_id = ?))
               AND c.status = 'accepted'
           ))
         )
       ORDER BY shi.order_index ASC`,
      [currentUserId, highlightId, hl.user_id, currentUserId, currentUserId, currentUserId, currentUserId],
    );

    if (String(hl.user_id) !== String(currentUserId) && items.length === 0) {
      return res.status(403).json({ success: false, message: 'Tin nổi bật này không có nội dung khả dụng!' });
    }

    // A saved cover URL is not proof that its source is still visible or in this highlight.
    const visibleCover = items.find((s) => s.media_url && s.media_url === hl.cover_url)?.media_url
      || items.find((s) => s.media_url)?.media_url
      || null;
    const visibleHighlight = { ...hl, cover_url: visibleCover };
    const userStoryGroup = {
      user_id: hl.user_id,
      public_id: hl.public_id || '',
      full_name: hl.full_name,
      display_name: hl.title,
      avatar_url: visibleCover || hl.avatar_url,
      is_close_friend: false,
      items: items.map((s) => ({
        ...s,
        views_count: Number(s.views_count || 0),
        reactions_count: Number(s.reactions_count || 0),
        is_close_friend: s.privacy === 'close_friends',
      })),
    };

    res.json({
      success: true,
      data: {
        highlight: visibleHighlight,
        storyGroup: userStoryGroup,
      },
    });
  } catch (error) {
    logger.debug('[story.controller] Error in getHighlightById:', error);
    next(error);
  }
};

exports.deleteHighlight = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const highlightId = req.params.id;
    const userId = req.user.id;

    const [existing] = await pool.query(
      'SELECT id FROM story_highlights WHERE id = ? AND user_id = ?',
      [highlightId, userId],
    );
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Tin nổi bật không tồn tại hoặc không có quyền xóa!' });
    }

    await pool.query('DELETE FROM story_highlights WHERE id = ?', [highlightId]);

    res.json({
      success: true,
      message: 'Đã xóa tin nổi bật thành công',
    });
  } catch (error) {
    logger.debug('[story.controller] Error in deleteHighlight:', error);
    next(error);
  }
};

exports.STORY_EXPIRATION_HOURS = STORY_EXPIRATION_HOURS;
exports.STORY_EXPIRATION_MS = STORY_EXPIRATION_MS;
exports.computeStoryExpiresAt = computeStoryExpiresAt;
exports.normalizeStoryMusicTrim = normalizeStoryMusicTrim;
exports.sanitizeAndModerateStoryContent = sanitizeAndModerateStoryContent;
