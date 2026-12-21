const { randomBytes } = require('crypto')
const { pool } = require('../../config/db')
const { deleteStoredMedia } = require('../../config/upload')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const logger = require('../../utils/logger')
const { completeAuthenticatedLogin } = require('../auth/authSession.service')

const ACCOUNT_DELETION_GRACE_DAYS = 30
const ACCOUNT_RECOVERY_TTL_MS = 10 * 60 * 1000
const ACCOUNT_RECOVERY_TTL_SECONDS = Math.floor(ACCOUNT_RECOVERY_TTL_MS / 1000)
const ALLOWED_RECOVERY_KINDS = new Set(['reactivate', 'cancel_deletion'])

function toIsoTimestamp(value) {
  if (!value) return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString()
  }
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

function getAccountLifecycleState(user, nowMs = Date.now()) {
  if (!user || user.deleted_at) {
    return 'deleted'
  }
  if (user.deletion_scheduled_at) {
    if (user.is_deletion_expired !== undefined && user.is_deletion_expired !== null) {
      return Number(user.is_deletion_expired) === 1 ? 'deletion_expired' : 'pending_deletion'
    }
    const scheduledMs = new Date(user.deletion_scheduled_at).getTime()
    if (!Number.isNaN(scheduledMs) && scheduledMs <= nowMs) {
      return 'deletion_expired'
    }
    return 'pending_deletion'
  }
  if (user.deactivated_at) {
    return 'deactivated'
  }
  return 'active'
}

function buildAccountPreview(user) {
  return {
    id: user.public_id || String(user.id),
    fullName: user.full_name || '',
    displayName: user.display_name || user.full_name || '',
    email: user.email || '',
    avatarUrl: user.avatar_url || null,
  }
}

async function issueAccountRecoveryChallenge(user, mode, response, deps = {}) {
  if (!ALLOWED_RECOVERY_KINDS.has(mode)) {
    throw new Error(`Unsupported recovery challenge mode: ${mode}`)
  }
  const dbPool = deps.pool || pool

  await dbPool.execute(
    'DELETE FROM account_recovery_challenges WHERE expires_at <= CURRENT_TIMESTAMP',
  ).catch(() => undefined)

  const recoveryToken = randomBytes(32).toString('hex')
  await dbPool.execute(
    `INSERT INTO account_recovery_challenges (challenge_key, kind, user_id, expires_at)
     VALUES (?, ?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? SECOND))`,
    [recoveryToken, mode, user.id, ACCOUNT_RECOVERY_TTL_SECONDS],
  )

  const isPendingDeletion = mode === 'cancel_deletion'
  const deletionScheduledAt = isPendingDeletion ? toIsoTimestamp(user.deletion_scheduled_at) : null
  const deletionRequestedAt = isPendingDeletion ? toIsoTimestamp(user.deletion_requested_at) : null

  return response.status(403).json({
    code: isPendingDeletion ? 'ACCOUNT_PENDING_DELETION' : 'ACCOUNT_DEACTIVATED',
    message: isPendingDeletion
      ? 'Tài khoản này đang trong thời gian chờ xóa. Bạn có thể hủy yêu cầu xóa và khôi phục trước thời hạn.'
      : 'Tài khoản của bạn đang tạm vô hiệu hóa. Bạn có thể kích hoạt lại hoặc đăng xuất.',
    recoveryMode: mode,
    recoveryToken,
    expiresInSeconds: ACCOUNT_RECOVERY_TTL_SECONDS,
    deletionScheduledAt,
    deletionRequestedAt,
    account: buildAccountPreview(user),
  })
}

async function guardAccountLifecycleOnLogin(user, response, deps = {}) {
  if (!user) {
    return response.status(401).json({ message: 'Không tìm thấy tài khoản!' })
  }

  if (!user.is_active) {
    return response.status(403).json({
      code: 'ACCOUNT_DISABLED',
      message: 'Tài khoản này đã bị quản trị viên khóa hoặc ngừng hoạt động.',
    })
  }

  const state = getAccountLifecycleState(user, deps.nowMs)

  if (state === 'deleted') {
    return response.status(403).json({
      code: 'ACCOUNT_DELETED',
      message: 'Tài khoản này đã bị xóa vĩnh viễn.',
    })
  }

  if (state === 'deletion_expired') {
    return response.status(403).json({
      code: 'ACCOUNT_DELETION_EXPIRED',
      message: 'Đã quá thời hạn 30 ngày khôi phục. Tài khoản không thể khôi phục được nữa.',
      deletionScheduledAt: toIsoTimestamp(user.deletion_scheduled_at),
    })
  }

  if (state === 'pending_deletion') {
    return issueAccountRecoveryChallenge(user, 'cancel_deletion', response, deps)
  }

  if (state === 'deactivated') {
    return issueAccountRecoveryChallenge(user, 'reactivate', response, deps)
  }

  return null
}

async function recoverAccountWithToken(recoveryToken, request, response, deps = {}) {
  const token = typeof recoveryToken === 'string' ? recoveryToken.trim() : ''
  if (!token) {
    return response.status(422).json({
      code: 'INVALID_RECOVERY_TOKEN',
      message: 'Thiếu mã xác nhận khôi phục tài khoản.',
    })
  }

  const dbPool = deps.pool || pool
  const completeLogin = deps.completeAuthenticatedLogin || completeAuthenticatedLogin
  const invalidateCache = deps.invalidateUserSessionCache || invalidateUserSessionCache
  const nowMs = deps.nowMs || Date.now()

  const connection = await dbPool.getConnection()
  let inTransaction = false

  try {
    await connection.beginTransaction()
    inTransaction = true

    const [challengeRows] = await connection.execute(
      `SELECT
        challenge_key,
        kind,
        user_id,
        expires_at,
        (expires_at <= CURRENT_TIMESTAMP) AS is_expired
      FROM account_recovery_challenges
      WHERE challenge_key = ?
        AND kind IN ('reactivate', 'cancel_deletion')
      LIMIT 1
      FOR UPDATE`,
      [token],
    )
    const challenge = challengeRows[0]
    if (!challenge) {
      await connection.rollback()
      inTransaction = false
      return response.status(401).json({
        code: 'ACCOUNT_RECOVERY_EXPIRED',
        message: 'Phiên xác nhận khôi phục đã hết hạn hoặc đã được sử dụng. Vui lòng đăng nhập lại.',
      })
    }

    const challengeExpired =
      Number(challenge.is_expired) === 1 ||
      (challenge.expires_at ? new Date(challenge.expires_at).getTime() <= nowMs : false)

    await connection.execute(
      'DELETE FROM account_recovery_challenges WHERE challenge_key = ?',
      [challenge.challenge_key],
    )

    if (challengeExpired) {
      await connection.commit()
      inTransaction = false
      return response.status(401).json({
        code: 'ACCOUNT_RECOVERY_EXPIRED',
        message: 'Phiên xác nhận khôi phục đã hết hạn. Vui lòng đăng nhập lại.',
      })
    }

    const [userRows] = await connection.execute(
      `SELECT
        id,
        public_id,
        full_name,
        display_name,
        handle,
        email,
        phone,
        gender,
        address,
        birth_date,
        avatar_url,
        cover_url,
        bio,
        status_message,
        status_emoji,
        status_expires_at,
        role,
        plan_tier,
        presence,
        is_email_verified,
        is_active,
        two_factor_enabled,
        two_factor_backup_codes,
        password_hash,
        last_seen_at,
        online_since,
        show_activity_status,
        show_phone,
        show_address,
        show_gender,
        show_birth_date,
        show_bio,
        show_status_message,
        show_typing_indicator,
        show_read_receipts,
        deactivated_at,
        deactivation_reason,
        deletion_scheduled_at,
        deletion_requested_at,
        deletion_reason,
        deleted_at,
        (deletion_scheduled_at IS NOT NULL AND deletion_scheduled_at <= CURRENT_TIMESTAMP) AS is_deletion_expired,
        created_at,
        updated_at
      FROM users
      WHERE id = ?
      LIMIT 1
      FOR UPDATE`,
      [challenge.user_id],
    )
    const user = userRows[0]

    if (!user || user.deleted_at) {
      await connection.commit()
      inTransaction = false
      return response.status(403).json({
        code: 'ACCOUNT_DELETED',
        message: 'Tài khoản này đã bị xóa vĩnh viễn.',
      })
    }

    if (!user.is_active) {
      await connection.commit()
      inTransaction = false
      return response.status(403).json({
        code: 'ACCOUNT_DISABLED',
        message: 'Tài khoản này đã bị quản trị viên khóa hoặc ngừng hoạt động.',
      })
    }

    const state = getAccountLifecycleState(user, nowMs)
    if (state === 'deletion_expired') {
      await connection.commit()
      inTransaction = false
      return response.status(403).json({
        code: 'ACCOUNT_DELETION_EXPIRED',
        message: 'Đã quá thời hạn 30 ngày khôi phục. Tài khoản không thể khôi phục được nữa.',
        deletionScheduledAt: toIsoTimestamp(user.deletion_scheduled_at),
      })
    }

    if (state === 'pending_deletion' && challenge.kind !== 'cancel_deletion') {
      await connection.commit()
      inTransaction = false
      return response.status(409).json({
        code: 'ACCOUNT_RECOVERY_MISMATCH',
        message: 'Tài khoản đã được lên lịch xóa sau khi tạo phiên khôi phục này. Vui lòng đăng nhập lại để xác nhận hủy lịch xóa.',
      })
    }

    const hadPendingDeletion = Boolean(user.deletion_scheduled_at)
    const wasDeactivated = Boolean(user.deactivated_at)

    await connection.execute(
      `UPDATE users
       SET
         deactivated_at = NULL,
         deactivation_reason = NULL,
         deletion_scheduled_at = NULL,
         deletion_requested_at = NULL,
         deletion_reason = NULL,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [user.id],
    )

    // Remove any other stale recovery challenges for the same account
    await connection.execute(
      `DELETE FROM account_recovery_challenges
       WHERE user_id = ? AND kind IN ('reactivate', 'cancel_deletion')`,
      [user.id],
    )

    await connection.commit()
    inTransaction = false

    invalidateCache(user.id)

    const restoredUser = {
      ...user,
      deactivated_at: null,
      deactivation_reason: null,
      deletion_scheduled_at: null,
      deletion_requested_at: null,
      deletion_reason: null,
    }

    const loginMessage = hadPendingDeletion
      ? 'Đã hủy yêu cầu xóa và khôi phục tài khoản thành công!'
      : wasDeactivated
        ? 'Tài khoản của bạn đã được kích hoạt lại thành công!'
        : 'Đăng nhập thành công!'

    return completeLogin(restoredUser, request, response, {
      loginMessage,
      wasReactivated: hadPendingDeletion || wasDeactivated,
      recoveryMode: challenge.kind,
      authMethod: 'recovery',
    })
  } catch (error) {
    if (inTransaction) {
      await connection.rollback()
    }
    throw error
  } finally {
    connection.release()
  }
}

async function cancelAccountRecoveryChallenge(recoveryToken, deps = {}) {
  const token = typeof recoveryToken === 'string' ? recoveryToken.trim() : ''
  if (!token) return false
  const dbPool = deps.pool || pool
  const [result] = await dbPool.execute(
    `DELETE FROM account_recovery_challenges
     WHERE challenge_key = ? AND kind IN ('reactivate', 'cancel_deletion')`,
    [token],
  )
  return Number(result?.affectedRows || 0) > 0
}

async function safeDelete(connection, sql, params) {
  try {
    await connection.execute(sql, params)
  } catch (error) {
    if (error?.code === 'ER_NO_SUCH_TABLE') {
      return
    }
    throw error
  }
}

async function purgeScheduledAccountById(userId, options = {}) {
  const dbPool = options.pool || pool
  const invalidateCache = options.invalidateUserSessionCache || invalidateUserSessionCache
  const removeMedia = options.deleteStoredMedia || deleteStoredMedia
  const nowMs = options.nowMs || Date.now()
  const numericUserId = Number(userId)

  if (!Number.isInteger(numericUserId) || numericUserId <= 0) {
    return { purged: false, reason: 'invalid_user_id' }
  }

  const connection = await dbPool.getConnection()
  let inTransaction = false
  let mediaToDelete = []

  try {
    await connection.beginTransaction()
    inTransaction = true

    const [rows] = await connection.execute(
      `SELECT
        id,
        role,
        avatar_url,
        avatar_public_id,
        cover_url,
        cover_public_id,
        deactivated_at,
        deletion_scheduled_at,
        deleted_at,
        (deletion_scheduled_at IS NOT NULL AND deletion_scheduled_at <= CURRENT_TIMESTAMP) AS is_deletion_expired
      FROM users
      WHERE id = ?
      LIMIT 1
      FOR UPDATE`,
      [numericUserId],
    )
    const user = rows[0]
    if (!user || user.deleted_at) {
      await connection.rollback()
      inTransaction = false
      return { purged: false, reason: 'already_deleted' }
    }
    if (user.role === 'admin' || user.role === 'owner') {
      await connection.rollback()
      inTransaction = false
      return { purged: false, reason: 'protected_role' }
    }

    const state = getAccountLifecycleState(user, nowMs)
    if (state !== 'deletion_expired') {
      await connection.rollback()
      inTransaction = false
      return { purged: false, reason: 'not_due' }
    }

    if (user.avatar_url) {
      mediaToDelete.push({ url: user.avatar_url, publicId: user.avatar_public_id || null, resourceType: 'image' })
    }
    if (user.cover_url) {
      mediaToDelete.push({ url: user.cover_url, publicId: user.cover_public_id || null, resourceType: 'image' })
    }

    try {
      const [storyRows] = await connection.execute(
        'SELECT media_url, media_public_id, media_type FROM stories WHERE user_id = ? AND media_url IS NOT NULL',
        [numericUserId],
      )
      for (const story of storyRows) {
        mediaToDelete.push({
          url: story.media_url,
          publicId: story.media_public_id || null,
          resourceType: story.media_type === 'video' ? 'video' : 'image',
        })
      }
    } catch (error) {
      if (error?.code !== 'ER_NO_SUCH_TABLE' && error?.code !== 'ER_BAD_FIELD_ERROR') throw error
    }

    // Cancel active subscriptions cleanly while preserving immutable transaction ledger
    await safeDelete(
      connection,
      `UPDATE user_subscriptions
       SET status = 'canceled',
           source = 'system',
           cancel_at_period_end = 0,
           canceled_at = COALESCE(canceled_at, CURRENT_TIMESTAMP),
           updated_at = CURRENT_TIMESTAMP
       WHERE user_id = ? AND status = 'active'`,
      [numericUserId],
    )

    // Remove private credentials, tokens, devices, push endpoints, and social graph owned by user
    await safeDelete(connection, 'DELETE FROM user_sessions WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM push_subscriptions WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM user_verification_tokens WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM password_reset_tokens WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM two_factor_challenges WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM account_recovery_challenges WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM e2ee_devices WHERE user_id = ?', [numericUserId])
    await safeDelete(
      connection,
      'DELETE FROM contacts WHERE owner_user_id = ? OR contact_user_id = ?',
      [numericUserId, numericUserId],
    )
    await safeDelete(
      connection,
      'DELETE FROM user_follows WHERE follower_id = ? OR following_id = ?',
      [numericUserId, numericUserId],
    )
    await safeDelete(
      connection,
      'DELETE FROM story_close_friends WHERE user_id = ? OR friend_id = ?',
      [numericUserId, numericUserId],
    )
    await safeDelete(connection, 'DELETE FROM user_notes WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM story_highlights WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM story_poll_votes WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM story_reactions WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM story_slider_votes WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM story_views WHERE viewer_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM stories WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM profile_post_saves WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM profile_post_likes WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM profile_post_comment_likes WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM profile_post_comments WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM profile_posts WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM user_milestone_preferences WHERE user_id = ?', [numericUserId])
    await safeDelete(
      connection,
      'DELETE FROM milestone_notification_deliveries WHERE recipient_user_id = ? OR peer_user_id = ?',
      [numericUserId, numericUserId],
    )
    await safeDelete(connection, 'DELETE FROM notifications WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'UPDATE notifications SET actor_id = NULL WHERE actor_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM group_join_requests WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM conversation_typing_events WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM message_hidden_entries WHERE user_id = ?', [numericUserId])
    await safeDelete(connection, 'DELETE FROM message_comment_likes WHERE user_id = ?', [numericUserId])

    // Mark user as having left group chats while preserving direct conversations so peer history remains readable
    await safeDelete(
      connection,
      `UPDATE conversation_participants cp
       INNER JOIN conversations c ON c.id = cp.conversation_id
       SET cp.left_at = COALESCE(cp.left_at, CURRENT_TIMESTAMP)
       WHERE cp.user_id = ? AND c.type = 'group' AND cp.left_at IS NULL`,
      [numericUserId],
    )

    const deletedMarker = `deleted-${numericUserId}-${Date.now()}`
    await connection.execute(
      `UPDATE users
       SET
         full_name = 'Tài khoản đã xoá',
         display_name = NULL,
         handle = NULL,
         email = ?,
         phone = NULL,
         password_hash = '',
         two_factor_secret = NULL,
         two_factor_enabled = 0,
         two_factor_backup_codes = NULL,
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
         plan_tier = 'free',
         is_active = 0,
         deactivated_at = NULL,
         deactivation_reason = NULL,
         deletion_scheduled_at = NULL,
         deletion_requested_at = NULL,
         deletion_reason = NULL,
         deleted_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [`${deletedMarker}@deleted.local`, numericUserId],
    )

    await connection.commit()
    inTransaction = false
  } catch (error) {
    if (inTransaction) {
      await connection.rollback()
    }
    throw error
  } finally {
    connection.release()
  }

  invalidateCache(numericUserId)

  for (const media of mediaToDelete) {
    Promise.resolve(removeMedia(media.url, media.publicId, media.resourceType)).catch((error) => {
      logger.warn('Không thể dọn media của tài khoản đã xóa:', {
        userId: numericUserId,
        error: error?.message || error,
      })
    })
  }

  return { purged: true, userId: numericUserId }
}

async function purgeOverdueDeletedAccounts(options = {}) {
  const dbPool = options.pool || pool
  const batchSize = Math.max(1, Math.min(200, Math.floor(Number(options.batchSize)) || 50))
  const [candidates] = await dbPool.execute(
    `SELECT id
     FROM users
     WHERE deleted_at IS NULL
       AND deletion_scheduled_at IS NOT NULL
       AND deletion_scheduled_at <= CURRENT_TIMESTAMP
       AND role NOT IN ('admin', 'owner')
     ORDER BY deletion_scheduled_at ASC, id ASC
     LIMIT ${batchSize}`,
  )

  const summary = {
    scanned: candidates.length,
    purged: 0,
    skipped: 0,
    failed: 0,
    purgedUserIds: [],
  }

  for (const row of candidates) {
    try {
      const outcome = await purgeScheduledAccountById(row.id, options)
      if (outcome.purged) {
        summary.purged += 1
        summary.purgedUserIds.push(Number(row.id))
      } else {
        summary.skipped += 1
      }
    } catch (error) {
      summary.failed += 1
      logger.error('Không thể xóa vĩnh viễn tài khoản đến hạn, sẽ thử lại lượt sau:', {
        userId: row.id,
        error: error?.message || error,
      })
    }
  }

  return summary
}

module.exports = {
  ACCOUNT_DELETION_GRACE_DAYS,
  ACCOUNT_RECOVERY_TTL_MS,
  ACCOUNT_RECOVERY_TTL_SECONDS,
  cancelAccountRecoveryChallenge,
  getAccountLifecycleState,
  guardAccountLifecycleOnLogin,
  issueAccountRecoveryChallenge,
  purgeOverdueDeletedAccounts,
  purgeScheduledAccountById,
  recoverAccountWithToken,
  toIsoTimestamp,
}
