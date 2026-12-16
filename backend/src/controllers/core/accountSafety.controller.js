const bcrypt = require('bcryptjs')
const { pool } = require('../../config/db')
const { deleteStoredMedia } = require('../../config/upload')
const {
  disconnectUserSockets,
  emitToAdmins,
  emitToUsers,
  evictUsersFromConversation,
  joinUsersToConversation,
} = require('../../realtime/socket')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { deletePushSubscriptionsByUser } = require('../../services/push.service')
const { assertTargetUserAccess } = require('../../utils/adminAccessPolicy')
const { listPresencePeerUserIds } = require('../../services/presence.service')
const {
  validateDeleteAccountPayload,
  validateDeactivateAccountPayload,
} = require('../../utils/userProfileValidation')
const {
  ensureUserReportsTable,
  getUserMediaRecord,
  getUserPasswordRecord,
} = require('../../services/user/userAccount.service')

async function deleteAccount(request, response, next) {
  const connection = await pool.getConnection()

  try {
    if (request.user?.role === 'admin' || request.user?.role === 'owner') {
      return response.status(403).json({
        message: 'Tài khoản Quản trị viên không thể tự xóa!',
      })
    }

    const user = await getUserPasswordRecord(request.user.id)

    if (!user) {
      return response.status(404).json({
        message: 'Không tìm thấy tài khoản!',
      })
    }

    const hasExistingPassword = Boolean(user.password_hash)
    const validation = validateDeleteAccountPayload(request.body, {
      requirePassword: hasExistingPassword,
    })

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu xác nhận xoá tài khoản không hợp lệ!',
        errors: validation.errors,
      })
    }

    if (hasExistingPassword) {
      const isPasswordValid = await bcrypt.compare(validation.data.password, user.password_hash)

      if (!isPasswordValid) {
        return response.status(422).json({
          code: 'INVALID_CURRENT_PASSWORD',
          message: 'Mật khẩu hiện tại không đúng!',
          errors: {
            password: 'Mật khẩu hiện tại không đúng!',
          },
        })
      }
    }

    const deletedMarker = `deleted-${user.id}-${Date.now()}`

    const existingMedia = await getUserMediaRecord(request.user.id)
    await connection.beginTransaction()
    await connection.execute(
      `UPDATE users
      SET
        full_name = 'Tài khoản đã xoá',
        display_name = NULL,
        handle = NULL,
        email = ?,
        phone = NULL,
        gender = NULL,
        address = NULL,
        birth_date = NULL,
        avatar_url = NULL,
        avatar_public_id = NULL,
        cover_url = NULL,
        cover_public_id = NULL,
        bio = NULL,
        status_message = NULL,
        status_emoji = NULL,
        status_expires_at = NULL,
        presence = 'offline',
        online_since = NULL,
        show_activity_status = 0,
        is_active = 0,
        deleted_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [`${deletedMarker}@deleted.local`, request.user.id],
    )
    await connection.execute(
      `UPDATE user_sessions
      SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ? AND revoked_at IS NULL`,
      [request.user.id],
    )
    try {
      await connection.execute(`DELETE FROM push_subscriptions WHERE user_id = ?`, [request.user.id])
    } catch {
      // push_subscriptions may not exist yet on fresh DB
    }
    try {
      await connection.execute(`DELETE FROM e2ee_devices WHERE user_id = ?`, [request.user.id])
    } catch {
      // ignore if E2EE table absent
    }
    await connection.commit()
    invalidateUserSessionCache(request.user.id)
    await disconnectUserSockets([request.user.id], {
      reason: 'account_deleted',
      message: 'Tài khoản đã bị xóa.',
    })
    try {
      const peerIds = await listPresencePeerUserIds(request.user.id)
      emitToUsers(peerIds, 'presence:changed', {
        userId: String(request.user.id),
        presence: 'offline',
      })
    } catch {
      // ignore presence errors after commit
    }

    if (existingMedia?.avatar_url) {
      void deleteStoredMedia(existingMedia.avatar_url, existingMedia.avatar_public_id || null, 'image')
    }
    if (existingMedia?.cover_url) {
      void deleteStoredMedia(existingMedia.cover_url, existingMedia.cover_public_id || null, 'image')
    }

    response.json({
      message: 'Tài khoản đã được xoá!',
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function deactivateAccount(request, response, next) {
  const connection = await pool.getConnection()
  let committed = false
  let inTransaction = false

  try {
    if (request.user?.role === 'admin' || request.user?.role === 'owner') {
      return response.status(403).json({
        message: 'Tài khoản Quản trị viên không thể tự vô hiệu hóa!',
      })
    }

    await ensureUserProfileColumns()
    const user = await getUserPasswordRecord(request.user.id)

    if (!user) {
      return response.status(404).json({
        message: 'Không tìm thấy tài khoản!',
      })
    }

    const hasPassword = Boolean(user.password_hash)
    const validation = validateDeactivateAccountPayload(request.body, {
      requirePassword: hasPassword,
    })

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu xác nhận vô hiệu hoá tài khoản không hợp lệ!',
        errors: validation.errors,
      })
    }

    if (hasPassword) {
      const isPasswordValid = await bcrypt.compare(validation.data.password, user.password_hash)

      if (!isPasswordValid) {
        return response.status(422).json({
          code: 'INVALID_CURRENT_PASSWORD',
          message: 'Mật khẩu hiện tại không đúng!',
          errors: {
            password: 'Mật khẩu hiện tại không đúng!',
          },
        })
      }
    }

    await connection.beginTransaction()
    inTransaction = true
    await connection.execute(
      `UPDATE users
      SET
        deactivated_at = CURRENT_TIMESTAMP,
        deactivation_reason = ?,
        presence = 'offline',
        online_since = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [validation.data.reason || null, request.user.id],
    )
    await connection.execute(
      `UPDATE user_sessions
      SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ? AND revoked_at IS NULL`,
      [request.user.id],
    )
    await connection.commit()
    committed = true
    inTransaction = false
    invalidateUserSessionCache(request.user.id)
    await deletePushSubscriptionsByUser(request.user.id).catch(() => undefined)
    await disconnectUserSockets([request.user.id], {
      reason: 'account_deactivated',
      message: 'Tài khoản của bạn đã tạm vô hiệu hóa.',
    })

    try {
      const peerIds = await listPresencePeerUserIds(request.user.id)
      emitToUsers(peerIds, 'presence:changed', {
        userId: String(request.user.id),
        presence: 'offline',
      })
    } catch {
      // Presence broadcast failure must not fail an already-committed deactivation
    }

    response.json({
      message: 'Tài khoản của bạn đã được vô hiệu hoá tạm thời!',
    })
  } catch (error) {
    if (inTransaction && !committed) {
      await connection.rollback()
    }
    next(error)
  } finally {
    connection.release()
  }
}

async function blockUser(request, response, next) {
  try {
    const currentUserId = Number(request.user.id)
    const rawTarget = String(request.params.userId || '').trim()
    const isNumeric = /^\d+$/.test(rawTarget)
    const [targetRows] = await pool.execute(
      `SELECT id, role FROM users WHERE ${isNumeric ? 'id = ?' : 'public_id = ?'} AND is_active = 1 AND deleted_at IS NULL LIMIT 1`,
      [isNumeric ? Number(rawTarget) : rawTarget],
    )
    const target = targetRows[0]
    if (!target || Number(target.id) === currentUserId) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng hợp lệ để chặn!' })
    }
    const access = await assertTargetUserAccess(pool, request.user, target)
    if (!access.allowed) {
      return response.status(access.statusCode).json({ message: access.message })
    }
    const targetId = Number(target.id)

    await pool.execute(
      `INSERT INTO contacts (owner_user_id, contact_user_id, status, requested_by)
       VALUES (?, ?, 'blocked', ?)
       ON DUPLICATE KEY UPDATE status = 'blocked', updated_at = CURRENT_TIMESTAMP`,
      [currentUserId, targetId, currentUserId],
    )
    // Remove follow and close-friend relationships in both directions
    try {
      await pool.execute(
        'DELETE FROM user_follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)',
        [currentUserId, targetId, targetId, currentUserId],
      )
    } catch {
      // user_follows may not exist yet
    }
    try {
      await pool.execute(
        'DELETE FROM story_close_friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)',
        [currentUserId, targetId, targetId, currentUserId],
      )
    } catch {
      // story_close_friends may not exist yet
    }
    await pool.execute(
      `DELETE FROM notifications
       WHERE (user_id = ? AND actor_id = ?)
          OR (user_id = ? AND actor_id = ?)`,
      [currentUserId, targetId, targetId, currentUserId],
    )
    emitToUsers([currentUserId, targetId], 'notifications:changed', {
      eventType: 'contact:blocked',
      actorUserId: String(currentUserId),
    })

    const [directRows] = await pool.execute(
      `SELECT c.id
       FROM conversations c
       INNER JOIN conversation_participants p1 ON p1.conversation_id = c.id AND p1.user_id = ? AND p1.left_at IS NULL
       INNER JOIN conversation_participants p2 ON p2.conversation_id = c.id AND p2.user_id = ? AND p2.left_at IS NULL
       WHERE c.type IN ('direct', 'secret') AND c.deleted_at IS NULL`,
      [currentUserId, targetId],
    )
    for (const row of directRows) {
      evictUsersFromConversation(row.id, [targetId])
      emitToUsers([currentUserId, targetId], 'conversation:changed', {
        conversationId: String(row.id),
        actorUserId: String(currentUserId),
        eventType: 'contact:blocked',
      })
    }

    emitToUsers([currentUserId, targetId], 'contacts:changed', {
      eventType: 'contact:blocked',
      actorUserId: String(currentUserId),
    })

    response.json({ message: 'Đã chặn người dùng!', friendshipStatus: 'blocked' })
  } catch (error) {
    next(error)
  }
}

async function unblockUser(request, response, next) {
  try {
    const currentUserId = Number(request.user.id)
    const rawTarget = String(request.params.userId || '').trim()
    const isNumeric = /^\d+$/.test(rawTarget)
    const [targetRows] = await pool.execute(
      `SELECT id FROM users WHERE ${isNumeric ? 'id = ?' : 'public_id = ?'} AND deleted_at IS NULL LIMIT 1`,
      [isNumeric ? Number(rawTarget) : rawTarget],
    )
    const target = targetRows[0]
    if (!target) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }
    const targetId = Number(target.id)
    const connection = await pool.getConnection()
    let reciprocalStatus = null
    let nextStatus = 'none'

    try {
      await connection.beginTransaction()

      await connection.execute(
        `SELECT id FROM contacts
         WHERE (owner_user_id = ? AND contact_user_id = ?)
            OR (owner_user_id = ? AND contact_user_id = ?)
         FOR UPDATE`,
        [currentUserId, targetId, targetId, currentUserId],
      )

      const [reciprocalRows] = await connection.execute(
        `SELECT status FROM contacts WHERE owner_user_id = ? AND contact_user_id = ? LIMIT 1 FOR UPDATE`,
        [targetId, currentUserId],
      )
      reciprocalStatus = reciprocalRows[0]?.status || null
      if (reciprocalStatus === 'accepted') {
        await connection.execute(
          `UPDATE contacts SET status = 'accepted', updated_at = CURRENT_TIMESTAMP
           WHERE owner_user_id = ? AND contact_user_id = ? AND status = 'blocked'`,
          [currentUserId, targetId],
        )
        nextStatus = 'accepted'
      } else {
        await connection.execute(
          `DELETE FROM contacts WHERE owner_user_id = ? AND contact_user_id = ? AND status = 'blocked'`,
          [currentUserId, targetId],
        )
      }

      await connection.commit()
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }

    if (reciprocalStatus !== 'blocked') {
      const [directRows] = await pool.execute(
        `SELECT c.id
         FROM conversations c
         INNER JOIN conversation_participants p1 ON p1.conversation_id = c.id AND p1.user_id = ? AND p1.left_at IS NULL
         INNER JOIN conversation_participants p2 ON p2.conversation_id = c.id AND p2.user_id = ? AND p2.left_at IS NULL
         WHERE c.type IN ('direct', 'secret') AND c.deleted_at IS NULL`,
        [currentUserId, targetId],
      )
      for (const row of directRows) {
        joinUsersToConversation(row.id, [currentUserId, targetId])
        emitToUsers([currentUserId, targetId], 'conversation:changed', {
          conversationId: String(row.id),
          actorUserId: String(currentUserId),
          eventType: 'contact:unblocked',
        })
      }
    }

    emitToUsers([currentUserId, targetId], 'contacts:changed', {
      eventType: 'contact:unblocked',
      actorUserId: String(currentUserId),
    })

    response.json({ message: 'Đã bỏ chặn người dùng!', friendshipStatus: nextStatus })
  } catch (error) {
    next(error)
  }
}

async function reportUser(request, response, next) {
  try {
    await ensureUserReportsTable()
    const rawTarget = String(request.params.userId || '').trim()
    const rawReason = typeof request.body?.reason === 'string' ? request.body.reason.trim() : ''
    const rawNotes = typeof request.body?.notes === 'string' ? request.body.notes.trim() : ''

    if (!rawTarget || rawReason.length < 2) {
      return response.status(422).json({
        message: 'Vui lòng cung cấp lý do báo cáo người dùng!',
      })
    }
    if (rawReason.length > 120) {
      return response.status(422).json({
        message: 'Lý do báo cáo không được vượt quá 120 ký tự!',
      })
    }
    if (rawNotes.length > 500) {
      return response.status(422).json({
        message: 'Ghi chú báo cáo không được vượt quá 500 ký tự!',
      })
    }

    const isNumeric = /^\d+$/.test(rawTarget)
    const [targetRows] = await pool.execute(
      `SELECT id, full_name, role FROM users
       WHERE ${isNumeric ? 'id = ?' : 'public_id = ?'}
         AND is_active = 1
         AND deleted_at IS NULL
         AND deactivated_at IS NULL
       LIMIT 1`,
      [isNumeric ? Number(rawTarget) : rawTarget],
    )
    const target = targetRows[0]
    if (!target || Number(target.id) === Number(request.user.id)) {
      return response.status(404).json({
        message: 'Không tìm thấy người dùng hợp lệ để báo cáo!',
      })
    }
    const access = await assertTargetUserAccess(pool, request.user, target)
    if (!access.allowed) {
      return response.status(access.statusCode).json({ message: access.message })
    }

    const [existingPending] = await pool.execute(
      `SELECT id FROM user_reports
       WHERE reporter_id = ? AND reported_user_id = ? AND status = 'pending'
       LIMIT 1`,
      [request.user.id, target.id],
    )
    if (existingPending.length > 0) {
      return response.status(409).json({
        message: 'Bạn đã gửi báo cáo cho người dùng này và đang chờ quản trị viên xử lý!',
      })
    }

    await pool.execute(
      `INSERT INTO user_reports (reporter_id, reported_user_id, reason, notes)
       VALUES (?, ?, ?, ?)`,
      [request.user.id, target.id, rawReason, rawNotes || null],
    )

    try {
      const [admins] = await pool.execute(
        `SELECT id FROM users WHERE role IN ('admin', 'owner') AND is_active = 1 AND deleted_at IS NULL`,
      )
      emitToUsers(
        admins.map((a) => Number(a.id)),
        'admin:user_reported',
        {
          reportedUserId: String(target.id),
          reporterId: String(request.user.id),
          reason: rawReason,
        },
      )
      if (typeof emitToAdmins === 'function') {
        emitToAdmins('admin:alerts-changed', { source: 'user_report' })
      }
    } catch {
      // Non-blocking admin alert
    }

    response.status(201).json({
      message: 'Cảm ơn bạn, báo cáo đã được gửi tới đội ngũ quản trị viên.',
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  blockUser,
  deactivateAccount,
  deleteAccount,
  reportUser,
  unblockUser,
}
