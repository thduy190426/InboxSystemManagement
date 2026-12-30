const { pool } = require('../../config/db')
const { emitToUsers } = require('../../realtime/socket')

function formatRelativeTime(value) {
  if (!value) {
    return ''
  }

  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function mapNotification(row) {
  return {
    id: String(row.id),
    type: row.security_event_id ? 'login_alert' : (row.action_type || row.event_type || row.type),
    securityEventId: row.security_event_id || null,
    postId: row.post_id ? String(row.post_id) : null,
    commentId: row.comment_id ? String(row.comment_id) : null,
    storyId: row.story_id ? String(row.story_id) : null,
    milestoneYear: row.milestone_year ? Number(row.milestone_year) : null,
    leadDays:
      row.milestone_lead_days !== undefined && row.milestone_lead_days !== null
        ? Number(row.milestone_lead_days)
        : null,
    eventDate: row.milestone_event_date || null,
    title: row.title,
    body: row.body || '',
    contentFormat: row.content_format || 'plain',
    richBody: row.rich_body || null,
    readAt: row.read_at || null,
    createdAt: row.created_at,
    time: formatRelativeTime(row.created_at),
    actor: row.actor_public_id
      ? {
          id: row.actor_public_id,
          fullName: row.actor_display_name || row.actor_full_name,
          avatarUrl: row.actor_avatar_url,
        }
      : null,
    conversationId: row.conversation_id ? String(row.conversation_id) : null,
    messageId: row.message_id ? String(row.message_id) : null,
    conversationName:
      row.conversation_title ||
      row.direct_display_name ||
      row.direct_name ||
      (row.conversation_id ? 'Hội thoại' : null),
    conversationAvatar: row.conversation_avatar_url || row.direct_avatar_url || null,
  }
}

async function listNotifications(request, response, next) {
  try {
    const userId = request.user.id
    const rawLimit = Number(request.query.limit)
    const rawOffset = Number(request.query.offset)
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 50
    const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0

    const [rows] = await pool.execute(
      `SELECT
        notifications.id,
        notifications.type,
        notifications.event_type,
        notifications.action_type,
        notifications.security_event_id,
        notifications.post_id,
        notifications.comment_id,
        notifications.story_id,
        notifications.milestone_year,
        notifications.milestone_lead_days,
        DATE_FORMAT(notifications.milestone_event_date, '%Y-%m-%d') AS milestone_event_date,
        notifications.title,
        notifications.body,
        notifications.content_format,
        notifications.rich_body,
        notifications.read_at,
        notifications.created_at,
        notifications.conversation_id,
        notifications.message_id,
        actors.public_id AS actor_public_id,
        actors.full_name AS actor_full_name,
        actors.display_name AS actor_display_name,
        actors.avatar_url AS actor_avatar_url,
        conversations.title AS conversation_title,
        conversations.avatar_url AS conversation_avatar_url,
        direct_users.full_name AS direct_name,
        direct_users.display_name AS direct_display_name,
        direct_users.avatar_url AS direct_avatar_url
      FROM notifications
      LEFT JOIN users AS actors ON actors.id = notifications.actor_id
      LEFT JOIN messages AS notif_msg ON notif_msg.id = notifications.message_id
      LEFT JOIN conversations ON conversations.id = notifications.conversation_id
      LEFT JOIN (
        SELECT dp.conversation_id, MIN(dp.user_id) AS peer_user_id
        FROM conversation_participants AS dp
        INNER JOIN conversation_participants AS dp_me
          ON dp_me.conversation_id = dp.conversation_id
          AND dp_me.user_id = ?
          AND dp_me.left_at IS NULL
        WHERE dp.user_id <> ?
          AND dp.left_at IS NULL
        GROUP BY dp.conversation_id
      ) AS direct_peers
        ON direct_peers.conversation_id = conversations.id
        AND conversations.type IN ('direct', 'secret')
      LEFT JOIN users AS direct_users ON direct_users.id = direct_peers.peer_user_id
      WHERE notifications.user_id = ?
        AND (notifications.message_id IS NULL OR (notif_msg.deleted_at IS NULL AND notif_msg.recalled_at IS NULL))
        AND (actors.id IS NULL OR (actors.deleted_at IS NULL AND actors.deactivated_at IS NULL AND actors.is_active = 1))
        AND (
          notifications.actor_id IS NULL
          OR NOT EXISTS (
            SELECT 1 FROM contacts AS blk
            WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = notifications.actor_id)
                OR (blk.owner_user_id = notifications.actor_id AND blk.contact_user_id = ?))
              AND blk.status = 'blocked'
          )
        )
      ORDER BY notifications.created_at DESC, notifications.id DESC
      LIMIT ${limit + 1} OFFSET ${offset}`,
      [userId, userId, userId, userId, userId],
    )

    const hasMore = rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows

    const [[countRow]] = await pool.execute(
      `SELECT COUNT(*) AS unread_count
       FROM notifications
       LEFT JOIN users AS actors ON actors.id = notifications.actor_id
       LEFT JOIN messages AS notif_msg ON notif_msg.id = notifications.message_id
       WHERE notifications.user_id = ?
         AND notifications.read_at IS NULL
         AND (notifications.message_id IS NULL OR (notif_msg.deleted_at IS NULL AND notif_msg.recalled_at IS NULL))
         AND (actors.id IS NULL OR (actors.deleted_at IS NULL AND actors.deactivated_at IS NULL AND actors.is_active = 1))
         AND (
           notifications.actor_id IS NULL
           OR NOT EXISTS (
             SELECT 1 FROM contacts AS blk
             WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = notifications.actor_id)
                 OR (blk.owner_user_id = notifications.actor_id AND blk.contact_user_id = ?))
               AND blk.status = 'blocked'
           )
         )`,
      [userId, userId, userId],
    )

    response.json({
      notifications: pageRows.map(mapNotification),
      hasMore,
      unreadCount: Number(countRow?.unread_count || 0),
    })
  } catch (error) {
    next(error)
  }
}

async function markNotificationRead(request, response, next) {
  try {
    const notificationId = Number(request.params.notificationId)

    if (!Number.isSafeInteger(notificationId) || notificationId <= 0) {
      return response.status(400).json({
        message: 'Thông báo không hợp lệ',
      })
    }

    const [result] = await pool.execute(
      `UPDATE notifications
      SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
      WHERE id = ? AND user_id = ?`,
      [notificationId, request.user.id],
    )

    if (result.affectedRows > 0) {
      emitToUsers([request.user.id], 'notifications:changed', {
        eventType: 'notification:read',
        notificationId: String(notificationId),
      })
    }

    response.status(204).send()
  } catch (error) {
    next(error)
  }
}

async function markConversationNotificationsRead(request, response, next) {
  try {
    const conversationId = Number(request.params.conversationId)

    if (!Number.isSafeInteger(conversationId) || conversationId <= 0) {
      return response.status(400).json({
        message: 'Hội thoại không hợp lệ',
      })
    }

    const [result] = await pool.execute(
      `UPDATE notifications
      SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
      WHERE user_id = ?
        AND conversation_id = ?
        AND read_at IS NULL`,
      [request.user.id, conversationId],
    )

    if (result.affectedRows > 0) {
      emitToUsers([request.user.id], 'notifications:changed', {
        eventType: 'notification:conversation_read',
        conversationId: String(conversationId),
      })
    }

    response.status(204).send()
  } catch (error) {
    next(error)
  }
}

async function markAllNotificationsRead(request, response, next) {
  try {
    const [result] = await pool.execute(
      `UPDATE notifications
      SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
      WHERE user_id = ? AND read_at IS NULL`,
      [request.user.id],
    )

    if (result.affectedRows > 0) {
      emitToUsers([request.user.id], 'notifications:changed', {
        eventType: 'notification:read_all',
      })
    }

    response.status(204).send()
  } catch (error) {
    next(error)
  }
}

async function deleteNotification(request, response, next) {
  try {
    const notificationId = Number(request.params.notificationId)

    if (!Number.isSafeInteger(notificationId) || notificationId <= 0) {
      return response.status(400).json({
        message: 'Thông báo không hợp lệ',
      })
    }

    const [result] = await pool.execute(
      `DELETE FROM notifications WHERE id = ? AND user_id = ?`,
      [notificationId, request.user.id],
    )

    if (result.affectedRows > 0) {
      emitToUsers([request.user.id], 'notifications:changed', {
        eventType: 'notification:deleted',
        notificationId: String(notificationId),
      })
    }

    response.status(204).send()
  } catch (error) {
    next(error)
  }
}

async function clearNotifications(request, response, next) {
  try {
    const [result] = await pool.execute(
      `DELETE FROM notifications WHERE user_id = ?`,
      [request.user.id],
    )

    if (result.affectedRows > 0) {
      emitToUsers([request.user.id], 'notifications:changed', {
        eventType: 'notification:cleared',
      })
    }

    response.status(204).send()
  } catch (error) {
    next(error)
  }
}

module.exports = {
  listNotifications,
  markAllNotificationsRead,
  markConversationNotificationsRead,
  markNotificationRead,
  deleteNotification,
  clearNotifications,
}
