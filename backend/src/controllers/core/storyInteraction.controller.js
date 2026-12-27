const crypto = require('crypto');
const { pool } = require('../../config/db');
const {
  emitToUsers,
  getIO,
} = require('../../realtime/socket');
const { sendWebPushToUsers } = require('../../services/push.service');
const { attachMutualFriendsSummary } = require('../../services/mutualFriends.service');
const { applyTextModeration } = require('../../services/platformSettings.service');
const logger = require('../../utils/logger');
const {
  ALLOWED_REACTION_MAX_LEN,
  extractPlainSnippetFromStoryText,
  normalizeOverlayId,
} = require('../../services/story/storyContent.service');
const {
  ensureStorySchema,
  isBlockedBetween,
  canUserAccessStory,
  emitToStoryAudience,
} = require('../../services/story/storyAccess.service');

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
          `INSERT INTO notifications (user_id, actor_id, type, action_type, story_id, title, body)
           VALUES (?, ?, 'story_reaction', 'story_reaction', ?, ?, ?)`,
          [story.user_id, userId, String(storyId), notifTitle, String(currentReaction || '').slice(0, 32)],
        );
        emitToUsers([story.user_id], 'notifications:changed', {
          eventType: 'story_reaction',
          storyId: String(storyId),
          actorUserId: String(userId),
        });
        sendWebPushToUsers([story.user_id], {
          type: 'story_reaction',
          title: notifTitle,
          body: currentReaction || '❤️',
          tag: `story-reaction:${storyId}:${userId}`,
          url: `/?story=${encodeURIComponent(String(storyId))}`,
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
