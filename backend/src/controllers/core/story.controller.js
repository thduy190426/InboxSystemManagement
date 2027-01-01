const crypto = require('crypto');
const { pool } = require('../../config/db');
const {
  uploadBufferToCloudinary,
  cleanupTempUploadFiles,
  deleteStoredMedia,
  validateMediaMagicBytes,
} = require('../../config/upload');
const { emitToUsers, getIO } = require('../../realtime/socket');
const {
  PRIVILEGED_ACCOUNT_ROLES_SQL,
  isPrivilegedAccountRole,
} = require('../../utils/adminAccessPolicy');
const logger = require('../../utils/logger');
const {
  VALID_PRIVACIES,
  STORY_EXPIRATION_HOURS,
  STORY_EXPIRATION_MS,
  computeStoryExpiresAt,
  normalizeStoryMusicTrim,
  sanitizeAndModerateStoryContent,
  extractStoryMentions,
} = require('../../services/story/storyContent.service');
const {
  ensureStorySchema,
  emitToStoryAudience,
} = require('../../services/story/storyAccess.service');

exports.createStory = async (req, res, next) => {
  try {
    await ensureStorySchema();
    const userId = req.user.id;
    const rawPrivacy = typeof req.body?.privacy === 'string' ? req.body.privacy.trim() : 'friends';
    const text_content = typeof req.body?.text_content === 'string' ? req.body.text_content : '';

    if (!VALID_PRIVACIES.has(rawPrivacy)) {
      return res.status(422).json({
        success: false,
        message: 'Quyền riêng tư Story không hợp lệ',
      });
    }
    const privacy = rawPrivacy;

    const file = req.files?.media?.[0] || req.file;
    const musicFile = req.files?.music?.[0] || null;

    if (!file) {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn ảnh hoặc video cho Story' });
    }

    if (!validateMediaMagicBytes(file.buffer, file.mimetype)) {
      return res.status(422).json({
        success: false,
        message: 'Nội dung tệp ảnh/video không hợp lệ hoặc không khớp định dạng',
      });
    }

    if (musicFile && !validateMediaMagicBytes(musicFile.buffer, musicFile.mimetype)) {
      return res.status(422).json({
        success: false,
        message: 'Nội dung tệp âm thanh không hợp lệ hoặc không khớp định dạng',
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

    // Resolve and notify @mentioned users on non-private stories
    if (privacy !== 'only_me') {
      const mentions = extractStoryMentions(moderatedTextContent);
      if (mentions.length > 0) {
        try {
          const publicIds = mentions.map((m) => m.userId).filter(Boolean);
          const handles = mentions.map((m) => m.handle).filter(Boolean);
          const conds = [];
          const params = [];
          if (publicIds.length > 0) {
            conds.push(`u.public_id IN (${publicIds.map(() => '?').join(', ')})`);
            params.push(...publicIds);
          }
          if (handles.length > 0) {
            conds.push(`LOWER(u.handle) IN (${handles.map(() => '?').join(', ')})`);
            params.push(...handles);
          }
          if (conds.length > 0) {
            const [mentionedRows] = await pool.query(
              `SELECT u.id
               FROM users u
               WHERE (${conds.join(' OR ')})
                 AND u.id <> ?
                 AND u.is_active = 1
                 AND u.deleted_at IS NULL
                 AND u.deactivated_at IS NULL
                 AND NOT EXISTS (
                   SELECT 1 FROM contacts blk
                   WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = u.id)
                       OR (blk.owner_user_id = u.id AND blk.contact_user_id = ?))
                     AND blk.status = 'blocked'
                 )
                 ${
                   privacy === 'close_friends'
                     ? 'AND EXISTS (SELECT 1 FROM story_close_friends scf WHERE scf.user_id = ? AND scf.friend_id = u.id)'
                     : ''
                 }
               LIMIT 10`,
              [
                ...params,
                userId,
                userId,
                userId,
                ...(privacy === 'close_friends' ? [userId] : []),
              ],
            );

            const authorLabel = user?.display_name || user?.full_name || 'Ai đó';
            const notifiedIds = [];
            for (const row of mentionedRows || []) {
              const targetId = Number(row.id);
              if (!Number.isSafeInteger(targetId) || targetId <= 0) continue;
              await pool.query(
                `INSERT INTO notifications (user_id, type, title, body)
                 VALUES (?, 'system', ?, ?)`,
                [
                  targetId,
                  'Nhắc tên trong Tin (Story)',
                  `${authorLabel} đã nhắc đến bạn trong một Tin (Story).`,
                ],
              );
              notifiedIds.push(targetId);
            }
            if (notifiedIds.length > 0 && typeof emitToUsers === 'function') {
              emitToUsers(notifiedIds, 'notifications:changed', {
                eventType: 'story_mention',
                storyId,
              });
            }
          }
        } catch (mentionErr) {
          logger.debug('[story.controller] Story mention notification skipped:', mentionErr?.message || mentionErr);
        }
      }
    }

    res.status(201).json({
      success: true,
      story: newStory,
    });
  } catch (error) {
    logger.debug('[story.controller] Error in createStory:', error);
    next(error);
  } finally {
    const tempFiles = [req.files?.media?.[0] || req.file, req.files?.music?.[0]].filter(Boolean);
    await cleanupTempUploadFiles(tempFiles);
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
      return res.status(404).json({ success: false, message: 'Story không tồn tại hoặc đã bị xóa' });
    }

    const story = storyRows[0];
    if (String(story.user_id) !== String(userId)) {
      return res.status(403).json({ success: false, message: 'Bạn không có quyền xóa story này' });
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

const { getHighlightById, getHighlights } = require('./storyHighlight.controller');

exports.getHighlightById = getHighlightById;
exports.getHighlights = getHighlights;
exports.STORY_EXPIRATION_HOURS = STORY_EXPIRATION_HOURS;
exports.STORY_EXPIRATION_MS = STORY_EXPIRATION_MS;
exports.computeStoryExpiresAt = computeStoryExpiresAt;
exports.normalizeStoryMusicTrim = normalizeStoryMusicTrim;
exports.sanitizeAndModerateStoryContent = sanitizeAndModerateStoryContent;
