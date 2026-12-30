const bcrypt = require('bcryptjs')
const { pool } = require('../../config/db')
const { deleteStoredMedia } = require('../../config/upload')
const {
  disconnectUserSessions,
  emitToUsers,
} = require('../../realtime/socket')
const { validateChangePasswordPayload } = require('../../utils/validation')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { sendSecurityAlertEmail } = require('../../services/mail.service')
const { deleteInactivePushSubscriptionsByUser } = require('../../services/push.service')
const { applyTextModeration } = require('../../services/platformSettings.service')
const { attachMutualFriendsSummary } = require('../../services/mutualFriends.service')
const { isPrivilegedAccountRole } = require('../../utils/adminAccessPolicy')
const {
  formatDateOnly,
  resolveVerifiedBadge,
  toPublicUser,
} = require('../../utils/userDto')
const { normalizePlanTier, resolveEffectiveTier } = require('../../services/subscriptions/subscriptionPlans')
const { listPresencePeerUserIds } = require('../../services/presence.service')
const {
  validatePrivacyPayload,
  validateProfilePayload,
} = require('../../utils/userProfileValidation')
const { getUserPasswordRecord } = require('../../services/user/userAccount.service')
const { getTokenFromRequest, hashToken } = require('../../services/auth/authSession.service')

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
      is_verified_badge,
      plan_tier,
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
      allow_post_tagging,
      review_tagged_posts,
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
      return response.status(404).json({ message: 'Không tìm thấy tài khoản' })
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
      return response.status(400).json({ message: 'Thiếu mã người dùng' })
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
        status_expires_at, role, is_verified_badge, plan_tier, presence, last_seen_at, online_since,
        show_activity_status, show_phone, show_address, show_gender,
        show_birth_date, show_bio, show_status_message, created_at, updated_at
       FROM users
       WHERE ${whereClause}
         AND is_active = 1
         AND deleted_at IS NULL
         AND deactivated_at IS NULL
         AND deletion_scheduled_at IS NULL
       LIMIT 1`,
      queryParams,
    )
    const target = rows[0]
    if (!target) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng' })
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
        return response.status(403).json({ message: 'Bạn không thể xem trang cá nhân này' })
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
        message: 'Bạn không có quyền truy cập vào tài khoản quản trị viên này',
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
         WHERE c.owner_user_id = ? AND c.status = 'accepted' AND u.is_active = 1 AND u.deleted_at IS NULL AND u.deactivated_at IS NULL AND u.deletion_scheduled_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM contacts blk
             WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = u.id)
                 OR (blk.owner_user_id = u.id AND blk.contact_user_id = ?))
               AND blk.status = 'blocked'
           )`,
        [targetId, viewerId, viewerId],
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
        isVerifiedBadge: resolveVerifiedBadge(target.is_verified_badge, target.role),
        planTier: normalizePlanTier(target.plan_tier),
        effectivePlanTier: resolveEffectiveTier(target.plan_tier, target.role),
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
        message: 'Dữ liệu hồ sơ không hợp lệ',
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

    const existingPhone = String(request.user?.phone || '').replace(/\s+/g, '')
    const nextPhone = String(phone || '').replace(/\s+/g, '')
    const smsEnabled = String(process.env.SMS_PROVIDER_ENABLED || '').trim().toLowerCase() === 'true'
    if ((process.env.NODE_ENV === 'production' || smsEnabled) && nextPhone !== existingPhone) {
      return response.status(403).json({
        code: 'PHONE_CHANGE_REQUIRES_OTP',
        message: 'Không thể đổi số điện thoại trực tiếp mà không qua xác minh OTP',
      })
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
            message: 'Tên định danh đã được sử dụng',
            errors: {
              handle: 'Tên định danh đã được sử dụng',
            },
          })
        }
        return response.status(409).json({
          message: 'Số điện thoại đã được sử dụng',
          errors: {
            phone: 'Số điện thoại đã được sử dụng',
          },
        })
      }

      throw error
    }

    const user = await getCurrentUser(request.user.id)
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy tài khoản' })
    }
    const publicUser = toPublicUser(user)
    void notifyFriendsProfileUpdated(request.user.id, publicUser)

    response.json({
      message: 'Cập nhật hồ sơ thành công',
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
        message: 'Vui lòng chọn ảnh đại diện',
      })
    }

    const avatarUrl = request.file.cloudinary?.secureUrl || request.file.cloudinary?.url
    const avatarPublicId = request.file.cloudinary?.publicId || null
    if (!avatarUrl) {
      return response.status(500).json({ message: 'Không thể lưu ảnh đại diện' })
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
      return response.status(404).json({ message: 'Không tìm thấy tài khoản' })
    }
    const publicUser = toPublicUser(user)
    void notifyFriendsProfileUpdated(request.user.id, publicUser)

    response.json({
      message: 'Cập nhật ảnh đại diện thành công',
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
        message: 'Vui lòng chọn ảnh bìa',
      })
    }

    const coverUrl = request.file.cloudinary?.secureUrl || request.file.cloudinary?.url
    const coverPublicId = request.file.cloudinary?.publicId || null
    if (!coverUrl) {
      return response.status(500).json({ message: 'Không thể lưu ảnh bìa' })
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
      return response.status(404).json({ message: 'Không tìm thấy tài khoản' })
    }
    const publicUser = toPublicUser(user)
    void notifyFriendsProfileUpdated(request.user.id, publicUser)

    response.json({
      message: 'Cập nhật ảnh bìa thành công',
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
        message: 'Thiết lập quyền riêng tư không hợp lệ',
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
      allowPostTagging: 'allow_post_tagging',
      reviewTaggedPosts: 'review_tagged_posts',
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
      return response.status(404).json({ message: 'Không tìm thấy tài khoản' })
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
      message: 'Đã cập nhật thiết lập quyền riêng tư',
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
        message: 'Không tìm thấy tài khoản',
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
        message: 'Dữ liệu đổi mật khẩu không hợp lệ',
        errors: validation.errors,
      })
    }

    const { currentPassword, newPassword } = validation.data
    if (hasExistingPassword) {
      const isCurrentPasswordValid = await bcrypt.compare(currentPassword, user.password_hash)

      if (!isCurrentPasswordValid) {
        return response.status(422).json({
          code: 'INVALID_CURRENT_PASSWORD',
          message: 'Mật khẩu hiện tại không đúng',
          errors: {
            currentPassword: 'Mật khẩu hiện tại không đúng',
          },
        })
      }
    }

    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS || 10)
    const passwordHash = await bcrypt.hash(newPassword, saltRounds)
    const currentSessionId = Number(request.user?.session_id)
    const hasCurrentSessionId = Number.isSafeInteger(currentSessionId) && currentSessionId > 0

    await pool.execute(
      `UPDATE users
      SET password_hash = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [passwordHash, request.user.id],
    )

    if (hasCurrentSessionId) {
      await pool.execute(
        `UPDATE user_sessions
        SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
          AND id <> ?
          AND revoked_at IS NULL`,
        [request.user.id, currentSessionId],
      )
      invalidateUserSessionCache(request.user.id)
      await deleteInactivePushSubscriptionsByUser(request.user.id)
      await disconnectUserSessions(request.user.id, {
        excludeSessionId: currentSessionId,
        reason: 'password_changed',
        message: 'Mật khẩu đã thay đổi trên thiết bị khác.',
      })
    } else {
      await pool.execute(
        `UPDATE user_sessions
        SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
          AND revoked_at IS NULL`,
        [request.user.id],
      )
      await deleteInactivePushSubscriptionsByUser(request.user.id)
      await disconnectUserSessions(request.user.id, {
        reason: 'password_changed',
        message: 'Mật khẩu đã thay đổi trên thiết bị khác.',
      })
    }
    await Promise.allSettled([
      pool.execute('DELETE FROM two_factor_challenges WHERE user_id = ?', [request.user.id]),
      pool.execute('DELETE FROM account_recovery_challenges WHERE user_id = ?', [request.user.id]),
    ])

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
      message: hasExistingPassword ? 'Đổi mật khẩu thành công' : 'Đã thiết lập mật khẩu đăng nhập thành công',
      user: updatedUser ? toPublicUser(updatedUser) : undefined,
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  changePassword,
  getProfile,
  getPublicProfile,
  toPublicUser,
  updateAvatar,
  updateCover,
  updatePrivacy,
  updateProfile,
}
