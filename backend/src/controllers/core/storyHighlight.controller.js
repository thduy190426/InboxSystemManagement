const crypto = require('crypto');
const { pool } = require('../../config/db');
const { assertTargetUserAccess } = require('../../utils/adminAccessPolicy');
const { emitToUsers } = require('../../realtime/socket');
const logger = require('../../utils/logger');
const { VALID_PRIVACIES } = require('../../services/story/storyContent.service');
const {
  ensureStorySchema,
  isBlockedBetween,
} = require('../../services/story/storyAccess.service');
const {
  buildUpgradeRequiredPayload,
  getEntitlements,
  resolveEffectiveTier,
} = require('../../services/subscriptions/subscriptionPlans');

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
      const [targetRows] = await pool.execute('SELECT id, role FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL AND deactivated_at IS NULL AND deletion_scheduled_at IS NULL LIMIT 1', [targetUserId]);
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
    const currentTier = resolveEffectiveTier(req.user.plan_tier, req.user.role);
    const maxHighlights = getEntitlements(req.user.plan_tier, req.user.role).maxStoryHighlights;
    if (maxHighlights !== null && maxHighlights <= 0) {
      return res.status(403).json(
        buildUpgradeRequiredPayload({
          feature: 'story_highlights',
          requiredTier: 'plus',
          currentTier,
          limit: 0,
          message: 'Tính năng Tin nổi bật (Highlights) yêu cầu nâng cấp lên gói Plus hoặc Pro!',
        }),
      );
    }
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

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      // Serialize concurrent highlight creations for the same user to enforce tier quota
      await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [userId]);

      if (maxHighlights !== null) {
        const [[hlCountRow]] = await connection.query(
          'SELECT COUNT(*) AS cnt FROM story_highlights WHERE user_id = ?',
          [userId],
        );
        if (Number(hlCountRow?.cnt || 0) >= maxHighlights) {
          await connection.rollback();
          const requiredTier = currentTier === 'free' ? 'plus' : 'pro';
          return res.status(403).json(
            buildUpgradeRequiredPayload({
              feature: 'story_highlights',
              requiredTier,
              currentTier,
              limit: maxHighlights,
              message: `Gói hiện tại cho phép tối đa ${maxHighlights} bộ Tin nổi bật. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để tạo thêm!`,
            }),
          );
        }
      }

      await connection.query(
        'INSERT INTO story_highlights (id, user_id, title, cover_url) VALUES (?, ?, ?, ?)',
        [highlightId, userId, cleanTitle, finalCover],
      );

      const placeholders = uniqueStoryIds.map(() => '(?, ?, ?)').join(', ');
      const values = uniqueStoryIds.flatMap((storyId, i) => [highlightId, storyId, i]);
      await connection.query(
        `INSERT INTO story_highlight_items (highlight_id, story_id, order_index) VALUES ${placeholders}`,
        values,
      );

      await connection.commit();
    } catch (txError) {
      await connection.rollback();
      throw txError;
    } finally {
      connection.release();
    }

    emitToUsers([userId], 'user:subscription_updated', {
      reason: 'highlights_usage_changed',
    });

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
         AND u.deleted_at IS NULL
         AND u.deactivated_at IS NULL
         AND u.deletion_scheduled_at IS NULL`,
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

    emitToUsers([userId], 'user:subscription_updated', {
      reason: 'highlights_usage_changed',
    });

    res.json({
      success: true,
      message: 'Đã xóa tin nổi bật thành công',
    });
  } catch (error) {
    logger.debug('[story.controller] Error in deleteHighlight:', error);
    next(error);
  }
};
