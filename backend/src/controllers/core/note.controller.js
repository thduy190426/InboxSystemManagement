const crypto = require('crypto');
const { pool } = require('../../config/db');
const { emitToUsers, getIO } = require('../../realtime/socket');
const { applyTextModeration } = require('../../services/platformSettings.service');
const {
  PRIVILEGED_ACCOUNT_ROLES_SQL,
  isPrivilegedAccountRole,
} = require('../../utils/adminAccessPolicy');
const { sanitizeHttpsMediaUrl } = require('../../services/musicSearch.service');
const { sendWebPushToUsers } = require('../../services/push.service');
const logger = require('../../utils/logger');

const NOTE_EXPIRATION_HOURS = 24;
const NOTE_MAX_LENGTH = 60;
const VALID_NOTE_PRIVACIES = new Set(['friends', 'close_friends']);

// Reads and replies share audience, reciprocal block and author eligibility checks.
const NOTE_VISIBILITY_SQL = `n.expires_at > NOW()
         AND u.is_active = 1
         AND u.deleted_at IS NULL
         AND u.deactivated_at IS NULL
         AND u.deletion_scheduled_at IS NULL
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
           WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = n.user_id)
               OR (blk.owner_user_id = n.user_id AND blk.contact_user_id = ?))
             AND blk.status = 'blocked'
         )
         AND (
           n.user_id = ?
           OR (
             n.privacy = 'close_friends'
             AND EXISTS (
               SELECT 1 FROM story_close_friends scf
               WHERE scf.user_id = n.user_id AND scf.friend_id = ?
             )
           )
           OR (
             n.privacy = 'friends'
             AND EXISTS (
               SELECT 1 FROM contacts c
               WHERE ((c.owner_user_id = ? AND c.contact_user_id = n.user_id)
                   OR (c.owner_user_id = n.user_id AND c.contact_user_id = ?))
                 AND c.status = 'accepted'
             )
           )
         )`;

function getNoteVisibilityParams(viewer) {
  const userId = viewer.id;
  return [isPrivilegedAccountRole(viewer.role) ? 1 : 0, userId, userId, userId, userId, userId, userId, userId, userId];
}

let noteSchemaReadyPromise = null;

async function ensureNoteSchema() {
  if (noteSchemaReadyPromise) return noteSchemaReadyPromise;

  noteSchemaReadyPromise = (async () => {
    try {
      await pool.execute(`
        CREATE TABLE IF NOT EXISTS user_notes (
          id VARCHAR(36) PRIMARY KEY,
          user_id BIGINT UNSIGNED NOT NULL,
          content VARCHAR(60) NOT NULL DEFAULT '',
          music_json TEXT NULL,
          emoji VARCHAR(16) NULL,
          privacy ENUM('friends', 'close_friends') NOT NULL DEFAULT 'friends',
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          expires_at DATETIME NOT NULL,
          UNIQUE KEY uniq_user_notes_user (user_id),
          KEY idx_user_notes_expires_at (expires_at),
          CONSTRAINT fk_user_notes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    } catch (error) {
      noteSchemaReadyPromise = null;
      throw error;
    }
  })();

  return noteSchemaReadyPromise;
}

const VALID_MUSIC_SOURCES = new Set(['itunes', 'deezer', 'custom', 'curated']);

function normalizeMusicDuration(rawValue) {
  const numeric = Number(rawValue);
  if (!Number.isFinite(numeric) || numeric <= 0) return undefined;
  return Math.max(1, Math.min(3600, Math.round(numeric)));
}

function normalizeMusicSource(rawSource) {
  if (typeof rawSource !== 'string') return undefined;
  const trimmed = rawSource.trim().toLowerCase();
  return VALID_MUSIC_SOURCES.has(trimmed) ? trimmed : undefined;
}

function parseMusicJson(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.title) {
      const previewUrl = sanitizeHttpsMediaUrl(parsed.previewUrl) || undefined;
      const artworkUrl = sanitizeHttpsMediaUrl(parsed.artworkUrl) || undefined;
      const durationSeconds = normalizeMusicDuration(parsed.durationSeconds);
      const source = normalizeMusicSource(parsed.source);
      return {
        id: String(parsed.id || ''),
        title: String(parsed.title || '').slice(0, 120),
        artist: String(parsed.artist || '').slice(0, 120),
        ...(parsed.emoji ? { emoji: String(parsed.emoji).slice(0, 8) } : {}),
        ...(previewUrl ? { previewUrl } : {}),
        ...(artworkUrl ? { artworkUrl } : {}),
        ...(durationSeconds !== undefined ? { durationSeconds } : {}),
        ...(source ? { source } : {}),
      };
    }
  } catch {
    return null;
  }
  return null;
}

function sanitizeMusicInput(music) {
  if (!music || typeof music !== 'object') return null;
  const title = typeof music.title === 'string' ? music.title.trim().slice(0, 120) : '';
  if (!title) return null;
  const previewUrl = sanitizeHttpsMediaUrl(music.previewUrl) || undefined;
  const artworkUrl = sanitizeHttpsMediaUrl(music.artworkUrl) || undefined;
  const durationSeconds = normalizeMusicDuration(music.durationSeconds);
  const source = normalizeMusicSource(music.source);
  const emoji = typeof music.emoji === 'string' && music.emoji.trim() ? music.emoji.trim().slice(0, 8) : undefined;
  return {
    id: typeof music.id === 'string' ? music.id.trim().slice(0, 64) : '',
    title,
    artist: typeof music.artist === 'string' ? music.artist.trim().slice(0, 120) : '',
    ...(emoji ? { emoji } : {}),
    ...(previewUrl ? { previewUrl } : {}),
    ...(artworkUrl ? { artworkUrl } : {}),
    ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    ...(source ? { source } : {}),
  };
}

function mapNoteRow(row) {
  return {
    id: row.id,
    user_id: row.user_id,
    public_id: row.public_id || '',
    full_name: row.full_name || '',
    display_name: row.display_name || row.full_name || '',
    avatar_url: row.avatar_url || '',
    content: row.content || '',
    music: parseMusicJson(row.music_json),
    emoji: row.emoji || null,
    privacy: row.privacy || 'friends',
    created_at: row.created_at,
    expires_at: row.expires_at,
  };
}

async function getNoteAudienceIds(userId, privacy) {
  if (privacy === 'close_friends') {
    const [rows] = await pool.query(
      'SELECT friend_id AS uid FROM story_close_friends WHERE user_id = ?',
      [userId],
    );
    return Array.from(new Set([String(userId), ...rows.map((r) => String(r.uid))]));
  }

  const [rows] = await pool.query(
    `SELECT CASE
              WHEN owner_user_id = ? THEN contact_user_id
              ELSE owner_user_id
            END AS uid
     FROM contacts
     WHERE (owner_user_id = ? OR contact_user_id = ?)
       AND status = 'accepted'`,
    [userId, userId, userId],
  );
  return Array.from(new Set([String(userId), ...rows.map((r) => String(r.uid))]));
}

exports.getActiveNotes = async (req, res, next) => {
  try {
    await ensureNoteSchema();
    const userId = req.user.id;

    const [rows] = await pool.query(
      `SELECT n.id, n.user_id, n.content, n.music_json, n.emoji, n.privacy, n.created_at, n.expires_at,
              u.full_name, u.display_name, u.avatar_url, u.public_id
       FROM user_notes n
       JOIN users u ON n.user_id = u.id
       WHERE ${NOTE_VISIBILITY_SQL}
       ORDER BY n.created_at DESC`,
      getNoteVisibilityParams(req.user),
    );

    const mapped = rows.map(mapNoteRow);
    const myNote = mapped.find((item) => String(item.user_id) === String(userId)) || null;
    const friendsNotes = mapped.filter((item) => String(item.user_id) !== String(userId));

    res.json({
      success: true,
      data: {
        myNote,
        friendsNotes,
      },
    });
  } catch (error) {
    logger.debug('[note.controller] Error in getActiveNotes:', error);
    next(error);
  }
};

exports.upsertNote = async (req, res, next) => {
  try {
    await ensureNoteSchema();
    const userId = req.user.id;
    const rawContent = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    const rawEmoji = typeof req.body?.emoji === 'string' ? req.body.emoji.trim().slice(0, 16) : null;
    const cleanMusic = sanitizeMusicInput(req.body?.music);
    const privacy = VALID_NOTE_PRIVACIES.has(req.body?.privacy) ? req.body.privacy : 'friends';

    if (rawContent.length > NOTE_MAX_LENGTH) {
      return res.status(422).json({
        success: false,
        message: `Ghi chú tối đa ${NOTE_MAX_LENGTH} ký tự!`,
      });
    }

    if (!rawContent && !cleanMusic && !rawEmoji) {
      return res.status(422).json({
        success: false,
        message: 'Vui lòng nhập suy nghĩ hoặc chọn nhạc/biểu tượng cảm xúc!',
      });
    }

    let moderatedContent = rawContent;
    if (rawContent) {
      const mod = await applyTextModeration(rawContent);
      if (mod.blocked) {
        return res.status(422).json({
          success: false,
          message: mod.reason || 'Nội dung ghi chú không phù hợp với chính sách cộng đồng!',
        });
      }
      moderatedContent = mod.text;
    }

    const [prevRows] = await pool.query(
      'SELECT privacy FROM user_notes WHERE user_id = ? LIMIT 1',
      [userId],
    );
    const prevPrivacy = prevRows[0]?.privacy || null;

    const noteId = crypto.randomUUID();
    const musicJson = cleanMusic ? JSON.stringify(cleanMusic) : null;

    await pool.query(
      `INSERT INTO user_notes (id, user_id, content, music_json, emoji, privacy, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL ? HOUR))
       ON DUPLICATE KEY UPDATE
         id = VALUES(id),
         content = VALUES(content),
         music_json = VALUES(music_json),
         emoji = VALUES(emoji),
         privacy = VALUES(privacy),
         created_at = NOW(),
         expires_at = DATE_ADD(NOW(), INTERVAL ? HOUR)`,
      [noteId, userId, moderatedContent, musicJson, rawEmoji || null, privacy, NOTE_EXPIRATION_HOURS, NOTE_EXPIRATION_HOURS],
    );

    const [rows] = await pool.query(
      `SELECT n.id, n.user_id, n.content, n.music_json, n.emoji, n.privacy, n.created_at, n.expires_at,
              u.full_name, u.display_name, u.avatar_url, u.public_id
       FROM user_notes n
       JOIN users u ON n.user_id = u.id
       WHERE n.user_id = ?
       LIMIT 1`,
      [userId],
    );

    const note = rows[0] ? mapNoteRow(rows[0]) : null;
    const io = getIO();
    if (io && note) {
      const audienceIds = await getNoteAudienceIds(userId, privacy);
      emitToUsers(audienceIds, 'note:updated', note);
      if (prevPrivacy === 'friends' && privacy === 'close_friends') {
        const oldAudienceIds = await getNoteAudienceIds(userId, 'friends');
        const nextSet = new Set(audienceIds.map(String));
        const removedIds = oldAudienceIds.filter((uid) => !nextSet.has(String(uid)));
        if (removedIds.length > 0) {
          emitToUsers(removedIds, 'note:deleted', { userId });
        }
      }
    }

    res.status(201).json({
      success: true,
      note,
    });
  } catch (error) {
    logger.debug('[note.controller] Error in upsertNote:', error);
    next(error);
  }
};

exports.deleteMyNote = async (req, res, next) => {
  try {
    await ensureNoteSchema();
    const userId = req.user.id;
    const [existing] = await pool.query(
      'SELECT id, privacy FROM user_notes WHERE user_id = ? LIMIT 1',
      [userId],
    );
    if (existing.length === 0) {
      return res.json({ success: true, message: 'No active note to remove' });
    }

    const prevPrivacy = existing[0].privacy || 'friends';
    await pool.query('DELETE FROM user_notes WHERE user_id = ?', [userId]);

    const io = getIO();
    if (io) {
      const audienceIds = await getNoteAudienceIds(userId, prevPrivacy);
      emitToUsers(audienceIds, 'note:deleted', { userId });
    }

    res.json({
      success: true,
      message: 'Đã gỡ ghi chú',
    });
  } catch (error) {
    logger.debug('[note.controller] Error in deleteMyNote:', error);
    next(error);
  }
};

exports.replyToNote = async (req, res, next) => {
  try {
    await ensureNoteSchema();
    const senderId = req.user.id;
    const noteId = req.params.id;
    const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

    if (!rawMessage) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập nội dung phản hồi!' });
    }

    const [rows] = await pool.query(
      `SELECT n.id, n.user_id, n.content, n.expires_at,
              (${NOTE_VISIBILITY_SQL}) AS can_access
       FROM user_notes n
       JOIN users u ON n.user_id = u.id
       WHERE n.id = ? AND n.expires_at > NOW()
       LIMIT 1`,
      [...getNoteVisibilityParams(req.user), noteId],
    );
    const note = rows[0];
    if (!note) {
      return res.status(404).json({ success: false, message: 'Ghi chú không tồn tại hoặc đã hết hạn!' });
    }

    if (String(note.user_id) === String(senderId)) {
      return res.status(400).json({ success: false, message: 'Không thể tự trả lời ghi chú của chính mình!' });
    }

    if (Number(note.can_access) !== 1) {
      return res.status(403).json({ success: false, message: 'Bạn không có quyền phản hồi ghi chú này!' });
    }

    const mod = await applyTextModeration(rawMessage);
    if (mod.blocked) {
      return res.status(422).json({
        success: false,
        message: mod.reason || 'Nội dung phản hồi không phù hợp!',
      });
    }

    // Find or create direct conversation between senderId and note.user_id
    const [existingConv] = await pool.query(
      `SELECT c.id
       FROM conversations c
       JOIN conversation_participants cp1
         ON c.id = cp1.conversation_id AND cp1.user_id = ? AND cp1.left_at IS NULL
       JOIN conversation_participants cp2
         ON c.id = cp2.conversation_id AND cp2.user_id = ? AND cp2.left_at IS NULL
       WHERE c.type = 'direct' AND c.deleted_at IS NULL
       LIMIT 1`,
      [senderId, note.user_id],
    );

    let conversationId = existingConv[0]?.id;
    if (!conversationId) {
      const [convInsert] = await pool.query(
        `INSERT INTO conversations (public_id, type, title, created_by) VALUES (?, 'direct', NULL, ?)`,
        [crypto.randomUUID(), senderId],
      );
      conversationId = convInsert.insertId;
      await pool.query(
        `INSERT INTO conversation_participants (conversation_id, user_id, role)
         VALUES (?, ?, 'member'), (?, ?, 'member')`,
        [conversationId, senderId, conversationId, note.user_id],
      );
    } else {
      await pool.query(
        `UPDATE conversation_participants
         SET hidden_at = NULL, archived_at = NULL
         WHERE conversation_id = ? AND user_id IN (?, ?)`,
        [conversationId, senderId, note.user_id],
      );
    }

    const notePreview = note.content ? `"${note.content}"` : '🎵';
    const messageBody = `[Note Reply ${notePreview}]: ${mod.text}`;

    const [msgInsert] = await pool.query(
      `INSERT INTO messages (public_id, conversation_id, sender_id, type, body, status, created_at)
       VALUES (?, ?, ?, 'text', ?, 'sent', NOW())`,
      [crypto.randomUUID(), conversationId, senderId, messageBody],
    );
    const messageId = msgInsert.insertId;

    await pool.query(
      'UPDATE conversations SET last_message_id = ?, last_message_at = NOW(), updated_at = NOW() WHERE id = ?',
      [messageId, conversationId],
    );

    const senderLabel = req.user.display_name || req.user.full_name || 'Ai đó';
    try {
      await pool.execute(
        `INSERT INTO notifications (user_id, actor_id, conversation_id, message_id, type, title, body)
         VALUES (?, ?, ?, ?, 'message', ?, ?)`,
        [
          note.user_id,
          senderId,
          conversationId,
          messageId,
          `${senderLabel} đã trả lời ghi chú của bạn`,
          mod.text.slice(0, 180),
        ],
      );
    } catch (notifErr) {
      logger.debug('[note.controller] notification insert skipped:', notifErr?.message || notifErr);
    }

    void sendWebPushToUsers([Number(note.user_id)], {
      type: 'message',
      title: `${senderLabel} đã trả lời ghi chú của bạn`,
      body: mod.text.slice(0, 180),
      conversationId: String(conversationId),
      url: `/chat/${conversationId}`,
    }).catch(() => undefined);

    const io = getIO();
    if (io) {
      emitToUsers([senderId, note.user_id], 'conversation:changed', {
        conversationId: String(conversationId),
        actorUserId: String(senderId),
        eventType: 'message:created',
      });
      emitToUsers([Number(note.user_id)], 'notifications:changed', {
        eventType: 'note:reply',
        conversationId: String(conversationId),
      });
      emitToUsers([senderId, note.user_id], 'realtime:refresh-conversations', {
        conversationId: String(conversationId),
      });
    }

    res.json({
      success: true,
      data: {
        conversationId,
        messageId,
      },
    });
  } catch (error) {
    logger.debug('[note.controller] Error in replyToNote:', error);
    next(error);
  }
};

exports.NOTE_EXPIRATION_HOURS = NOTE_EXPIRATION_HOURS;
exports.NOTE_MAX_LENGTH = NOTE_MAX_LENGTH;
exports.sanitizeMusicInput = sanitizeMusicInput;
exports.parseMusicJson = parseMusicJson;
