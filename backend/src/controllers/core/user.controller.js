const bcrypt = require('bcryptjs')
const { createHash } = require('crypto')
const { pool } = require('../../config/db')
const { deleteStoredMedia } = require('../../config/upload')
const {
  disconnectUserSessions,
  disconnectUserSockets,
  emitToUsers,
  evictUsersFromConversation,
  joinUsersToConversation,
} = require('../../realtime/socket')
const { validateChangePasswordPayload } = require('../../utils/validation')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { sendSecurityAlertEmail } = require('../../services/mail.service')
const { deletePushSubscriptionsByUser, deleteInactivePushSubscriptionsByUser } = require('../../services/push.service')
const { applyTextModeration } = require('../../services/platformSettings.service')
const { attachMutualFriendsSummary } = require('../../utils/mutualFriends.util')
const { assertTargetUserAccess, isPrivilegedAccountRole } = require('../../utils/adminAccessPolicy')

const RESERVED_HANDLES = new Set([
  'admin',
  'administrator',
  'root',
  'system',
  'support',
  'me',
  'api',
  'auth',
  'login',
  'register',
  'settings',
  'profile',
  'stories',
  'chat',
  'help',
  'official',
  'moderator',
  'owner',
])

let userReportsTablePromise = null

async function ensureUserReportsTable() {
  if (!userReportsTablePromise) {
    userReportsTablePromise = pool
      .execute(
        `CREATE TABLE IF NOT EXISTS user_reports (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          reporter_id BIGINT UNSIGNED NOT NULL,
          reported_user_id BIGINT UNSIGNED NOT NULL,
          reason VARCHAR(120) NOT NULL,
          notes VARCHAR(500) NULL,
          status ENUM('pending', 'reviewed', 'dismissed') NOT NULL DEFAULT 'pending',
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_user_reports_reported (reported_user_id, created_at),
          INDEX idx_user_reports_status (status, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      )
      .catch((error) => {
        userReportsTablePromise = null
        throw error
      })
  }
  await userReportsTablePromise
}

async function listPresencePeerUserIds(userId) {
  const [rows] = await pool.execute(
    `SELECT DISTINCT peer.user_id
    FROM (
      SELECT contact_user_id AS user_id
      FROM contacts
      WHERE owner_user_id = ? AND status = 'accepted'
      UNION
      SELECT cp2.user_id
      FROM conversation_participants AS cp1
      INNER JOIN conversation_participants AS cp2
        ON cp2.conversation_id = cp1.conversation_id
        AND cp2.user_id <> ?
        AND cp2.left_at IS NULL
      WHERE cp1.user_id = ? AND cp1.left_at IS NULL
    ) AS peer`,
    [userId, userId, userId],
  )
  return rows.map((row) => Number(row.user_id))
}

async function updateUserPresenceFromSessions(userId) {
  const [rows] = await pool.execute(
    `SELECT COUNT(*) AS active_count
     FROM user_sessions
     WHERE user_id = ?
       AND revoked_at IS NULL
       AND expires_at > CURRENT_TIMESTAMP`,
    [userId],
  )
  const hasActive = Number(rows[0]?.active_count || 0) > 0
  if (!hasActive) {
    await pool.execute(
      `UPDATE users
       SET presence = 'offline',
         last_seen_at = CURRENT_TIMESTAMP,
         online_since = NULL,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [userId],
    )
    const peerIds = await listPresencePeerUserIds(userId)
    emitToUsers(
      peerIds,
      'presence:changed',
      { userId: String(userId), presence: 'offline' },
    )
  }
}

function countRemainingBackupCodes(rawValue) {
  if (!rawValue) return 0
  try {
    const parsed = typeof rawValue === 'string' ? JSON.parse(rawValue) : rawValue
    return Array.isArray(parsed) ? parsed.length : 0
  } catch {
    return 0
  }
}

function toPublicUser(row) {
  const twoFactorEnabled = Boolean(row.two_factor_enabled)
  const statusExpired =
    row.status_expires_at && new Date(row.status_expires_at).getTime() <= Date.now()
  return {
    id: row.public_id,
    userId: row.id ? Number(row.id) : undefined,
    fullName: row.full_name,
    displayName: row.display_name,
    handle: row.handle,
    email: row.email,
    phone: row.phone,
    gender: row.gender,
    address: row.address,
    birthDate: formatDateOnly(row.birth_date),
    avatarUrl: row.avatar_url,
    coverUrl: row.cover_url || null,
    bio: row.bio,
    statusMessage: statusExpired ? null : row.status_message,
    statusEmoji: statusExpired ? null : row.status_emoji || null,
    statusExpiresAt: statusExpired ? null : row.status_expires_at || null,
    role: row.role,
    presence: row.presence,
    isEmailVerified: Boolean(row.is_email_verified),
    twoFactorEnabled,
    hasPassword: row.password_hash === undefined ? true : Boolean(row.password_hash),
    backupCodesRemaining: twoFactorEnabled ? countRemainingBackupCodes(row.two_factor_backup_codes) : 0,
    lastSeenAt: row.last_seen_at,
    onlineSince: row.online_since,
    showActivityStatus: row.show_activity_status === undefined ? true : Boolean(row.show_activity_status),
    showPhone: row.show_phone === undefined ? false : Boolean(row.show_phone),
    showAddress: row.show_address === undefined ? false : Boolean(row.show_address),
    showGender: row.show_gender === undefined ? true : Boolean(row.show_gender),
    showBirthDate: row.show_birth_date === undefined ? false : Boolean(row.show_birth_date),
    showBio: row.show_bio === undefined ? true : Boolean(row.show_bio),
    showStatusMessage: row.show_status_message === undefined ? true : Boolean(row.show_status_message),
    showTypingIndicator: row.show_typing_indicator === undefined ? true : Boolean(row.show_typing_indicator),
    showReadReceipts: row.show_read_receipts === undefined ? true : Boolean(row.show_read_receipts),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function formatDateOnly(value) {
  if (!value) {
    return null
  }

  if (typeof value === 'string') {
    return value.slice(0, 10)
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getFullYear()
    const month = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')

    return `${year}-${month}-${day}`
  }

  return null
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function getTokenFromRequest(request) {
  const authorization = request.get('authorization') || ''
  const [scheme, token] = authorization.split(' ')

  return scheme === 'Bearer' ? token : null
}

async function getCurrentUser(userId) {
  await ensureUserProfileColumns()

  const [rows] = await pool.execute(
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
      avatar_public_id,
      cover_url,
      cover_public_id,
      bio,
      status_message,
      status_emoji,
      status_expires_at,
      role,
      presence,
      is_email_verified,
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
      created_at,
      updated_at
    FROM users
    WHERE id = ?
      AND deleted_at IS NULL
    LIMIT 1`,
    [userId],
  )

  return rows[0] || null
}

function validatePrivacyPayload(payload) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const errors = {}
  const data = {}
  const booleanFields = [
    'showActivityStatus',
    'showPhone',
    'showAddress',
    'showGender',
    'showBirthDate',
    'showBio',
    'showStatusMessage',
    'showTypingIndicator',
    'showReadReceipts',
  ]

  let hasAny = false
  for (const field of booleanFields) {
    if (source[field] !== undefined) {
      if (typeof source[field] !== 'boolean') {
        errors[field] = 'Thiết lập quyền riêng tư không hợp lệ!'
      } else {
        data[field] = source[field]
        hasAny = true
      }
    }
  }

  if (!hasAny && Object.keys(errors).length === 0) {
    errors.showActivityStatus = 'Thiết lập trạng thái hoạt động không hợp lệ!'
  }

  return {
    data,
    errors,
    isValid: Object.keys(errors).length === 0,
  }
}

async function getUserPasswordRecord(userId) {
  const [rows] = await pool.execute(
    `SELECT
      id,
      full_name,
      email,
      password_hash
    FROM users
    WHERE id = ?
      AND is_active = 1
      AND deleted_at IS NULL
    LIMIT 1`,
    [userId],
  )

  return rows[0] || null
}

function normalizeRequiredString(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
}

function normalizeBirthDate(value) {
  const normalized = typeof value === 'string' ? value.trim() : ''

  if (!normalized) {
    return { value: null }
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return { error: 'Ngày sinh không hợp lệ!' }
  }

  const date = new Date(`${normalized}T00:00:00.000Z`)

  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== normalized) {
    return { error: 'Ngày sinh không hợp lệ!' }
  }

  const today = new Date()
  if (normalized > today.toISOString().slice(0, 10)) {
    return { error: 'Ngày sinh không được lớn hơn ngày hiện tại!' }
  }

  const year = date.getUTCFullYear()
  const currentYear = today.getUTCFullYear()
  if (currentYear - year > 120) {
    return { error: 'Năm sinh không hợp lệ!' }
  }
  if (currentYear - year < 13) {
    return { error: 'Người dùng phải từ 13 tuổi trở lên!' }
  }

  return { value: normalized }
}

function resolveStatusExpiresAt(duration) {
  if (!duration || duration === 'none' || duration === 'forever') return null
  const now = Date.now()
  if (duration === '1h') return new Date(now + 60 * 60 * 1000)
  if (duration === '4h') return new Date(now + 4 * 60 * 60 * 1000)
  if (duration === 'today' || duration === '24h') return new Date(now + 24 * 60 * 60 * 1000)
  if (duration === '1w' || duration === '7d') return new Date(now + 7 * 24 * 60 * 60 * 1000)
  return null
}

function validateProfilePayload(payload) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const displayName = normalizeRequiredString(source.displayName)
  const handle = normalizeRequiredString(source.handle).toLocaleLowerCase('en-US')
  const phone = normalizeRequiredString(source.phone)
  const gender = normalizeRequiredString(source.gender)
  const address = normalizeRequiredString(source.address)
  const birthDate = normalizeBirthDate(source.birthDate)
  const bio = typeof source.bio === 'string' ? source.bio.trim() : ''
  const statusMessage = normalizeRequiredString(source.statusMessage)
  const statusEmoji = typeof source.statusEmoji === 'string' ? source.statusEmoji.trim().slice(0, 16) : ''
  const statusDuration = typeof source.statusDuration === 'string' ? source.statusDuration.trim() : 'none'
  const errors = {}
  const allowedGenders = new Set(['male', 'female', 'other', 'prefer_not_to_say'])

  if (!displayName) {
    errors.displayName = 'Tên hiển thị là bắt buộc!'
  } else if (displayName.length < 2) {
    errors.displayName = 'Tên hiển thị phải có ít nhất 2 ký tự!'
  } else if (displayName.length > 50) {
    errors.displayName = 'Tên hiển thị không được vượt quá 50 ký tự!'
  }

  if (phone && !/^\+?[0-9\s.-]{8,20}$/.test(phone)) {
    errors.phone = 'Số điện thoại không hợp lệ!'
  }

  if (handle) {
    if (
      !/^[a-z0-9][a-z0-9._]{1,30}[a-z0-9]$/.test(handle) ||
      handle.includes('..') ||
      RESERVED_HANDLES.has(handle)
    ) {
      errors.handle = 'Tên định danh phải có 3-32 ký tự (chữ thường, số, ., _), không chứa ".." và không trùng từ khóa hệ thống!'
    }
  }

  if (gender && !allowedGenders.has(gender)) {
    errors.gender = 'Giới tính không hợp lệ!'
  }

  if (address && address.length > 200) {
    errors.address = 'Địa chỉ không được vượt quá 200 ký tự!'
  }

  if (birthDate.error) {
    errors.birthDate = birthDate.error
  }

  if (bio && bio.length > 300) {
    errors.bio = 'Giới thiệu không được vượt quá 300 ký tự!'
  }

  if (statusMessage && statusMessage.length > 100) {
    errors.statusMessage = 'Trạng thái không được vượt quá 100 ký tự!'
  }

  return {
    data: {
      displayName,
      handle: handle || null,
      phone: phone || null,
      gender: gender || null,
      address: address || null,
      birthDate: birthDate.value || null,
      bio: bio || null,
      statusMessage: statusMessage || null,
      statusEmoji: statusEmoji || null,
      statusExpiresAt: statusMessage || statusEmoji ? resolveStatusExpiresAt(statusDuration) : null,
    },
    errors,
    isValid: Object.keys(errors).length === 0,
  }
}

function validateDeleteAccountPayload(payload, options = {}) {
  const requirePassword = options.requirePassword !== false
  const source = payload && typeof payload === 'object' ? payload : {}
  const password = typeof source.password === 'string' ? source.password : ''
  const confirmationText =
    typeof source.confirmationText === 'string' ? source.confirmationText.trim() : ''
  const errors = {}

  if (requirePassword && !password) {
    errors.password = 'Mật khẩu hiện tại là bắt buộc!'
  }

  const normalizedConfirmation = confirmationText.toUpperCase()
  if (normalizedConfirmation !== 'XOA TAI KHOAN' && normalizedConfirmation !== 'DELETE ACCOUNT') {
    errors.confirmationText = 'Vui lòng nhập chính xác "XOA TAI KHOAN" hoặc "DELETE ACCOUNT" để xác nhận!'
  }

  return {
    data: {
      password,
      confirmationText,
    },
    errors,
    isValid: Object.keys(errors).length === 0,
  }
}

function validateDeactivateAccountPayload(payload, { requirePassword = true } = {}) {
  const source = payload && typeof payload === 'object' ? payload : {}
  const password = typeof source.password === 'string' ? source.password : ''
  const reason = typeof source.reason === 'string' ? source.reason.trim().slice(0, 255) : ''
  const errors = {}

  if (requirePassword && !password) {
    errors.password = 'Mật khẩu hiện tại là bắt buộc!'
  }

  return {
    data: {
      password,
      reason,
    },
    errors,
    isValid: Object.keys(errors).length === 0,
  }
}

async function notifyFriendsProfileUpdated(userId, publicUser) {
  try {
    const [contactRows] = await pool.execute(
      `SELECT CASE WHEN owner_user_id = ? THEN contact_user_id ELSE owner_user_id END AS uid
       FROM contacts
       WHERE (owner_user_id = ? OR contact_user_id = ?) AND status = 'accepted'`,
      [userId, userId, userId],
    )
    const recipientIds = [...new Set(contactRows.map((r) => Number(r.uid)))]
    if (recipientIds.length > 0) {
      emitToUsers(recipientIds, 'user:profile_updated', {
        userId: String(userId),
        publicId: publicUser.id,
        displayName: publicUser.displayName,
        avatarUrl: publicUser.avatarUrl,
        coverUrl: publicUser.coverUrl,
        statusMessage: publicUser.statusMessage,
        statusEmoji: publicUser.statusEmoji,
      })
    }
  } catch {
    // Non-blocking realtime sync
  }
}

async function getProfile(request, response, next) {
  try {
    const user = await getCurrentUser(request.user.id)
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy tài khoản!' })
    }

    response.json({
      user: toPublicUser(user),
    })
  } catch (error) {
    next(error)
  }
}

async function getPublicProfile(request, response, next) {
  try {
    await ensureUserProfileColumns()
    const viewerId = Number(request.user.id)
    const rawTarget = String(request.params.userId || '').trim()
    if (!rawTarget) {
      return response.status(400).json({ message: 'Thiếu mã người dùng!' })
    }

    const isNumeric = /^\d+$/.test(rawTarget)
    const cleanHandle = rawTarget.replace(/^@/, '').toLowerCase()
    const shortUuidMatch = !isNumeric ? rawTarget.match(/(?:^|-)([0-9a-f]{8})$/i) : null
    const shortUuidPrefix = shortUuidMatch ? `${shortUuidMatch[1].toLowerCase()}-%` : null

    const whereClause = isNumeric
      ? 'id = ?'
      : shortUuidPrefix
        ? '(public_id = ? OR handle = ? OR public_id LIKE ?)'
        : '(public_id = ? OR handle = ?)'
    const queryParams = isNumeric
      ? [Number(rawTarget)]
      : shortUuidPrefix
        ? [rawTarget, cleanHandle, shortUuidPrefix]
        : [rawTarget, cleanHandle]

    const [rows] = await pool.execute(
      `SELECT
        id, public_id, full_name, display_name, handle, email, phone, gender,
        address, birth_date, avatar_url, cover_url, bio, status_message, status_emoji,
        status_expires_at, role, presence, last_seen_at, online_since,
        show_activity_status, show_phone, show_address, show_gender,
        show_birth_date, show_bio, show_status_message, created_at, updated_at
       FROM users
       WHERE ${whereClause}
         AND is_active = 1
         AND deleted_at IS NULL
         AND deactivated_at IS NULL
       LIMIT 1`,
      queryParams,
    )
    const target = rows[0]
    if (!target) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }

    const targetId = Number(target.id)
    const isOwnProfile = targetId === viewerId

    // Check bidirectional blocks
    let friendshipStatus = 'none'
    let requestDirection = null
    let contactId = null
    if (!isOwnProfile) {
      const [relRows] = await pool.execute(
        `SELECT id, owner_user_id, contact_user_id, status, requested_by
         FROM contacts
         WHERE (owner_user_id = ? AND contact_user_id = ?)
            OR (owner_user_id = ? AND contact_user_id = ?)`,
        [viewerId, targetId, targetId, viewerId],
      )
      const outgoing = relRows.find((r) => Number(r.owner_user_id) === viewerId)
      const incoming = relRows.find((r) => Number(r.owner_user_id) === targetId)

      if (incoming?.status === 'blocked') {
        return response.status(403).json({ message: 'Bạn không thể xem trang cá nhân này!' })
      }
      if (outgoing?.status === 'blocked') {
        friendshipStatus = 'blocked'
        contactId = String(outgoing.id)
      } else if (outgoing) {
        friendshipStatus = outgoing.status
        contactId = String(outgoing.id)
        if (outgoing.status === 'pending') {
          requestDirection = Number(outgoing.requested_by) === viewerId ? 'outgoing' : 'incoming'
        }
      } else if (incoming && incoming.status === 'pending') {
        friendshipStatus = 'pending'
        contactId = String(incoming.id)
        requestDirection = 'incoming'
      }
    }

    const isFriend = friendshipStatus === 'accepted'
    if (
      !isOwnProfile &&
      isPrivilegedAccountRole(target.role) &&
      !isPrivilegedAccountRole(request.user.role) &&
      !isFriend
    ) {
      return response.status(403).json({
        message: 'Bạn không có quyền truy cập vào tài khoản quản trị viên này!',
      })
    }

    const canShowActivity = isOwnProfile || Boolean(target.show_activity_status)
    const showPhone = isOwnProfile || (isFriend && Boolean(target.show_phone))
    const showAddress = isOwnProfile || (isFriend && Boolean(target.show_address))
    const showGender = isOwnProfile || Boolean(target.show_gender)
    const showBirthDate = isOwnProfile || Boolean(target.show_birth_date)
    const showBio = isOwnProfile || Boolean(target.show_bio)
    const statusExpired =
      target.status_expires_at && new Date(target.status_expires_at).getTime() <= Date.now()
    const showStatus = !statusExpired && (isOwnProfile || Boolean(target.show_status_message))

    let followersCount = 0
    let followingCount = 0
    let isFollowing = false
    let friendsCount = 0
    let postsCount = 0

    try {
      const [[fCountRow]] = await pool.execute(
        `SELECT COUNT(*) AS cnt FROM contacts c
         JOIN users u ON u.id = c.contact_user_id
         WHERE c.owner_user_id = ? AND c.status = 'accepted' AND u.is_active = 1 AND u.deleted_at IS NULL`,
        [targetId],
      )
      friendsCount = Number(fCountRow?.cnt || 0)
    } catch {
      friendsCount = 0
    }

    try {
      const [[flrRow]] = await pool.execute('SELECT COUNT(*) AS cnt FROM user_follows WHERE following_id = ?', [targetId])
      const [[flgRow]] = await pool.execute('SELECT COUNT(*) AS cnt FROM user_follows WHERE follower_id = ?', [targetId])
      followersCount = Number(flrRow?.cnt || 0)
      followingCount = Number(flgRow?.cnt || 0)
      if (!isOwnProfile) {
        const [myFollowRows] = await pool.execute(
          'SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ? LIMIT 1',
          [viewerId, targetId],
        )
        isFollowing = myFollowRows.length > 0
      }
    } catch {
      // user_follows table may not exist yet
    }

    try {
      const [[pRow]] = await pool.execute(
        `SELECT COUNT(*) AS cnt FROM profile_posts
         WHERE user_id = ? AND deleted_at IS NULL
           AND (? = 1 OR privacy = 'public' OR (? = 1 AND privacy = 'friends'))`,
        [targetId, isOwnProfile ? 1 : 0, isFriend ? 1 : 0],
      )
      postsCount = Number(pRow?.cnt || 0)
    } catch {
      // profile_posts table may not exist yet
    }

    const [enriched] = await attachMutualFriendsSummary(viewerId, [{ id: targetId }])

    response.json({
      user: {
        id: target.public_id,
        userId: targetId,
        fullName: target.full_name,
        displayName: target.display_name || target.full_name,
        handle: target.handle,
        email: isOwnProfile || isFriend ? target.email : null,
        phone: showPhone ? target.phone : null,
        gender: showGender ? target.gender : null,
        address: showAddress ? target.address : null,
        birthDate: showBirthDate ? formatDateOnly(target.birth_date) : null,
        avatarUrl: target.avatar_url,
        coverUrl: target.cover_url || null,
        bio: showBio ? target.bio : null,
        statusMessage: showStatus ? target.status_message : null,
        statusEmoji: showStatus ? target.status_emoji || null : null,
        statusExpiresAt: showStatus ? target.status_expires_at || null : null,
        role: target.role,
        presence: canShowActivity ? target.presence : 'offline',
        lastSeenAt: canShowActivity ? target.last_seen_at : null,
        onlineSince: canShowActivity ? target.online_since : null,
        friendshipStatus,
        requestDirection,
        contactId,
        isFollowing,
        followersCount,
        followingCount,
        friendsCount,
        postsCount,
        mutualCount: enriched?.mutualCount || 0,
        mutualPreviews: enriched?.mutualPreviews || [],
        createdAt: target.created_at,
      },
    })
  } catch (error) {
    next(error)
  }
}

async function updateProfile(request, response, next) {
  try {
    const validation = validateProfilePayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu hồ sơ không hợp lệ!',
        errors: validation.errors,
      })
    }

    await ensureUserProfileColumns()

    const {
      displayName,
      handle,
      phone,
      gender,
      address,
      birthDate,
      bio,
      statusMessage,
      statusEmoji,
      statusExpiresAt,
    } = validation.data

    // Apply content moderation to free-text profile fields
    const fieldsToModerate = [
      ['displayName', displayName],
      ['bio', bio],
      ['statusMessage', statusMessage],
      ['address', address],
    ]
    const moderated = { displayName, bio, statusMessage, address }
    for (const [key, val] of fieldsToModerate) {
      if (val) {
        const mod = await applyTextModeration(val)
        if (mod.blocked) {
          return response.status(422).json({
            code: 'MODERATION_BLOCKED',
            message: mod.errorMessage,
            errors: { [key]: mod.errorMessage },
          })
        }
        moderated[key] = mod.text
      }
    }

    try {
      await pool.execute(
        `UPDATE users
        SET
          display_name = ?,
          handle = ?,
          phone = ?,
          gender = ?,
          address = ?,
          birth_date = ?,
          bio = ?,
          status_message = ?,
          status_emoji = ?,
          status_expires_at = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
        [
          moderated.displayName,
          handle,
          phone,
          gender,
          moderated.address,
          birthDate,
          moderated.bio,
          moderated.statusMessage,
          statusEmoji,
          statusExpiresAt,
          request.user.id,
        ],
      )
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        const isHandleDuplicate = String(error.message || '').includes('uq_users_handle')
        if (isHandleDuplicate) {
          return response.status(409).json({
            message: 'Tên định danh đã được sử dụng!',
            errors: {
              handle: 'Tên định danh đã được sử dụng!',
            },
          })
        }
        return response.status(409).json({
          message: 'Số điện thoại đã được sử dụng!',
          errors: {
            phone: 'Số điện thoại đã được sử dụng!',
          },
        })
      }

      throw error
    }

    const user = await getCurrentUser(request.user.id)
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy tài khoản!' })
    }
    const publicUser = toPublicUser(user)
    void notifyFriendsProfileUpdated(request.user.id, publicUser)

    response.json({
      message: 'Cập nhật hồ sơ thành công!',
      user: publicUser,
    })
  } catch (error) {
    next(error)
  }
}

async function updateAvatar(request, response, next) {
  try {
    if (!request.file) {
      return response.status(422).json({
        message: 'Vui lòng chọn ảnh đại diện!',
      })
    }

    const avatarUrl = request.file.cloudinary?.secureUrl || request.file.cloudinary?.url
    const avatarPublicId = request.file.cloudinary?.publicId || null
    if (!avatarUrl) {
      return response.status(500).json({ message: 'Không thể lưu ảnh đại diện!' })
    }

    await ensureUserProfileColumns()
    const previousUser = await getCurrentUser(request.user.id)

    await pool.execute(
      `UPDATE users
      SET avatar_url = ?, avatar_public_id = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [avatarUrl, avatarPublicId, request.user.id],
    )

    if (previousUser?.avatar_url && previousUser.avatar_url !== avatarUrl) {
      void deleteStoredMedia(previousUser.avatar_url, previousUser.avatar_public_id || null, 'image')
    }

    const user = await getCurrentUser(request.user.id)
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy tài khoản!' })
    }
    const publicUser = toPublicUser(user)
    void notifyFriendsProfileUpdated(request.user.id, publicUser)

    response.json({
      message: 'Cập nhật ảnh đại diện thành công!',
      user: publicUser,
    })
  } catch (error) {
    next(error)
  }
}

async function updateCover(request, response, next) {
  try {
    if (!request.file) {
      return response.status(422).json({
        message: 'Vui lòng chọn ảnh bìa!',
      })
    }

    const coverUrl = request.file.cloudinary?.secureUrl || request.file.cloudinary?.url
    const coverPublicId = request.file.cloudinary?.publicId || null
    if (!coverUrl) {
      return response.status(500).json({ message: 'Không thể lưu ảnh bìa!' })
    }

    await ensureUserProfileColumns()
    const previousUser = await getCurrentUser(request.user.id)

    await pool.execute(
      `UPDATE users
      SET cover_url = ?, cover_public_id = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [coverUrl, coverPublicId, request.user.id],
    )

    if (previousUser?.cover_url && previousUser.cover_url !== coverUrl) {
      void deleteStoredMedia(previousUser.cover_url, previousUser.cover_public_id || null, 'image')
    }

    const user = await getCurrentUser(request.user.id)
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy tài khoản!' })
    }
    const publicUser = toPublicUser(user)
    void notifyFriendsProfileUpdated(request.user.id, publicUser)

    response.json({
      message: 'Cập nhật ảnh bìa thành công!',
      coverUrl,
      user: publicUser,
    })
  } catch (error) {
    next(error)
  }
}

async function updatePrivacy(request, response, next) {
  try {
    const validation = validatePrivacyPayload(request.body)

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Thiết lập quyền riêng tư không hợp lệ!',
        errors: validation.errors,
      })
    }

    await ensureUserProfileColumns()

    const columnMap = {
      showActivityStatus: 'show_activity_status',
      showPhone: 'show_phone',
      showAddress: 'show_address',
      showGender: 'show_gender',
      showBirthDate: 'show_birth_date',
      showBio: 'show_bio',
      showStatusMessage: 'show_status_message',
      showTypingIndicator: 'show_typing_indicator',
      showReadReceipts: 'show_read_receipts',
    }
    const setClauses = []
    const params = []
    for (const [key, col] of Object.entries(columnMap)) {
      if (validation.data[key] !== undefined) {
        setClauses.push(`${col} = ?`)
        params.push(validation.data[key] ? 1 : 0)
      }
    }
    params.push(request.user.id)

    await pool.execute(
      `UPDATE users
      SET ${setClauses.join(', ')},
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      params,
    )

    invalidateUserSessionCache(request.user.id)
    const user = await getCurrentUser(request.user.id)
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy tài khoản!' })
    }

    if (validation.data.showActivityStatus !== undefined) {
      const peerIds = await listPresencePeerUserIds(request.user.id)
      const isFreshOnline =
        user.presence === 'online' &&
        user.last_seen_at &&
        Date.now() - new Date(user.last_seen_at).getTime() <= 120_000
      const resolvedPresence = !validation.data.showActivityStatus
        ? 'offline'
        : user.presence === 'online'
          ? isFreshOnline
            ? 'online'
            : 'offline'
          : user.presence || 'offline'

      emitToUsers(peerIds, 'presence:changed', {
        userId: String(request.user.id),
        presence: resolvedPresence,
      })
    }

    response.json({
      message: 'Đã cập nhật thiết lập quyền riêng tư!',
      user: toPublicUser(user),
    })
  } catch (error) {
    next(error)
  }
}

async function changePassword(request, response, next) {
  try {
    const user = await getUserPasswordRecord(request.user.id)

    if (!user) {
      return response.status(404).json({
        message: 'Không tìm thấy tài khoản!',
      })
    }

    const hasExistingPassword = Boolean(user.password_hash)
    const validation = validateChangePasswordPayload(
      request.body,
      {
        fullName: user.full_name,
        email: user.email,
      },
      { requireCurrentPassword: hasExistingPassword },
    )

    if (!validation.isValid) {
      return response.status(422).json({
        message: 'Dữ liệu đổi mật khẩu không hợp lệ!',
        errors: validation.errors,
      })
    }

    const { currentPassword, newPassword } = validation.data
    if (hasExistingPassword) {
      const isCurrentPasswordValid = await bcrypt.compare(currentPassword, user.password_hash)

      if (!isCurrentPasswordValid) {
        return response.status(422).json({
          code: 'INVALID_CURRENT_PASSWORD',
          message: 'Mật khẩu hiện tại không đúng!',
          errors: {
            currentPassword: 'Mật khẩu hiện tại không đúng!',
          },
        })
      }
    }

    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS || 10)
    const passwordHash = await bcrypt.hash(newPassword, saltRounds)
    const refreshToken = getTokenFromRequest(request)
    const refreshTokenHash = refreshToken ? hashToken(refreshToken) : null

    await pool.execute(
      `UPDATE users
      SET password_hash = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [passwordHash, request.user.id],
    )

    if (refreshTokenHash) {
      await pool.execute(
        `UPDATE user_sessions
        SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
          AND refresh_token_hash <> ?
          AND revoked_at IS NULL`,
        [request.user.id, refreshTokenHash],
      )
      invalidateUserSessionCache(request.user.id)
      await deleteInactivePushSubscriptionsByUser(request.user.id)
      await disconnectUserSessions(request.user.id, {
        excludeSessionId: request.user.session_id,
        reason: 'password_changed',
        message: 'Mật khẩu đã thay đổi trên thiết bị khác.',
      })
    }

    invalidateUserSessionCache(request.user.id)
    const updatedUser = await getCurrentUser(request.user.id)

    sendSecurityAlertEmail({
      email: user.email,
      fullName: user.full_name,
      subject: hasExistingPassword ? 'Cảnh báo bảo mật: Mật khẩu đã được thay đổi' : 'Đã thiết lập mật khẩu đăng nhập',
      title: hasExistingPassword ? 'Mật khẩu tài khoản đã thay đổi' : 'Đã thiết lập mật khẩu đăng nhập',
      description: hasExistingPassword
        ? 'Mật khẩu tài khoản Inbox System của bạn vừa được thay đổi thành công.'
        : 'Bạn vừa thiết lập mật khẩu đăng nhập cho tài khoản liên kết OAuth.',
    }).catch(() => undefined)

    response.json({
      message: hasExistingPassword ? 'Đổi mật khẩu thành công!' : 'Đã thiết lập mật khẩu đăng nhập thành công!',
      user: updatedUser ? toPublicUser(updatedUser) : undefined,
    })
  } catch (error) {
    next(error)
  }
}

function toPublicSession(row, currentRefreshTokenHash) {
  return {
    id: String(row.id),
    deviceName: row.device_name,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    isCurrent: currentRefreshTokenHash ? row.refresh_token_hash === currentRefreshTokenHash : false,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function listSessions(request, response, next) {
  try {
    const refreshToken = getTokenFromRequest(request)
    const refreshTokenHash = refreshToken ? hashToken(refreshToken) : null
    const [rows] = await pool.execute(
      `SELECT
        id,
        refresh_token_hash,
        device_name,
        ip_address,
        user_agent,
        expires_at,
        revoked_at,
        created_at,
        updated_at
      FROM user_sessions
      WHERE user_id = ?
      ORDER BY revoked_at IS NULL DESC, updated_at DESC, created_at DESC`,
      [request.user.id],
    )

    response.json({
      sessions: rows.map((row) => toPublicSession(row, refreshTokenHash)),
    })
  } catch (error) {
    next(error)
  }
}

async function revokeSession(request, response, next) {
  try {
    const sessionId = Number(request.params.sessionId)

    if (!Number.isSafeInteger(sessionId) || sessionId <= 0) {
      return response.status(400).json({
        message: 'Phiên đăng nhập không hợp lệ!',
      })
    }

    const refreshToken = getTokenFromRequest(request)
    const refreshTokenHash = refreshToken ? hashToken(refreshToken) : null
    const [rows] = await pool.execute(
      `SELECT id, refresh_token_hash, revoked_at
      FROM user_sessions
      WHERE id = ? AND user_id = ?
      LIMIT 1`,
      [sessionId, request.user.id],
    )
    const session = rows[0] || null

    if (!session) {
      return response.status(404).json({
        message: 'Không tìm thấy phiên đăng nhập!',
      })
    }

    if (!session.revoked_at) {
      await pool.execute(
        `UPDATE user_sessions
        SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND user_id = ?`,
        [sessionId, request.user.id],
      )
      invalidateUserSessionCache(request.user.id)
    }
    await deletePushSubscriptionsByUser(request.user.id, sessionId)
    if (!session.revoked_at) {
      await disconnectUserSessions(request.user.id, {
        targetSessionIds: [Number(session.id)],
        reason: 'session_revoked',
        message: 'Phiên đăng nhập này đã bị thu hồi.',
      })
      await updateUserPresenceFromSessions(request.user.id)
    }

    response.json({
      message: 'Đã thu hồi phiên đăng nhập!',
      revokedSessionId: String(session.id),
      revokedCurrentSession: refreshTokenHash
        ? session.refresh_token_hash === refreshTokenHash
        : false,
    })
  } catch (error) {
    next(error)
  }
}

async function revokeOtherSessions(request, response, next) {
  try {
    const refreshToken = getTokenFromRequest(request)
    const refreshTokenHash = refreshToken ? hashToken(refreshToken) : null

    if (!refreshTokenHash) {
      return response.status(401).json({
        message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn!',
      })
    }

    const [result] = await pool.execute(
      `UPDATE user_sessions
      SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ?
        AND refresh_token_hash <> ?
        AND revoked_at IS NULL`,
      [request.user.id, refreshTokenHash],
    )

    invalidateUserSessionCache(request.user.id)
    await deleteInactivePushSubscriptionsByUser(request.user.id)
    await disconnectUserSessions(request.user.id, {
      excludeSessionId: request.user.session_id,
      reason: 'session_revoked',
      message: 'Phiên đăng nhập đã bị đăng xuất từ xa.',
    })
    await updateUserPresenceFromSessions(request.user.id)

    response.json({
      message: 'Đã đăng xuất khỏi các thiết bị khác!',
      revokedCount: result.affectedRows || 0,
    })
  } catch (error) {
    next(error)
  }
}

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

    const existingMedia = await getCurrentUser(request.user.id)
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
  changePassword,
  deactivateAccount,
  deleteAccount,
  getProfile,
  getPublicProfile,
  listSessions,
  reportUser,
  revokeOtherSessions,
  revokeSession,
  toPublicUser,
  unblockUser,
  updateAvatar,
  updateCover,
  updatePrivacy,
  updateProfile,
}
