const bcrypt = require('bcryptjs')
const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const { validateRegisterPayload } = require('../../utils/validation')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const {
  disconnectUserSessions,
  disconnectUserSockets,
  emitToUsers,
  syncAdminRoomMembership,
} = require('../../realtime/socket')
const {
  ALLOWED_GENDERS,
  ALLOWED_ROLES,
  ALLOWED_USER_STATUSES,
  EMAIL_PATTERN,
  MAX_PAGE_SIZE,
  ROLE_RANK,
  escapeLike,
  toAdminUser,
  toPositiveInteger,
} = require('../../services/admin/adminFormatters.service')
const { normalizeSearchQuery } = require('../../utils/searchNormalization')
const {
  ensureAdminAuditLogsTable,
  ensureMessageReportsTable,
  logAdminAction,
  runAdminTransaction,
} = require('../../services/admin/adminAudit.service')

async function getAdminUsers(request, response, next) {
  try {
    const page = toPositiveInteger(request.query.page, 1)
    const limit = Math.min(toPositiveInteger(request.query.limit, 20), MAX_PAGE_SIZE)
    const offset = (page - 1) * limit
    const search = normalizeSearchQuery(request.query.search, 100)
    const role = typeof request.query.role === 'string' ? request.query.role.trim() : ''
    const status = typeof request.query.status === 'string' ? request.query.status.trim() : ''
    const gender = typeof request.query.gender === 'string' ? request.query.gender.trim() : ''
    const sortByMap = {
      createdAt: 'created_at',
      lastLogin: 'last_seen_at',
      name: 'full_name',
      role: 'role',
    }
    const sortColumn = sortByMap[String(request.query.sortBy || '')] || 'created_at'
    const sortDirection = String(request.query.sortDir || '').toLowerCase() === 'asc' ? 'ASC' : 'DESC'
    const filters = ['deleted_at IS NULL']
    const params = []

    if (role && ALLOWED_ROLES.has(role)) {
      filters.push('role = ?')
      params.push(role)
    }

    if (status && ALLOWED_USER_STATUSES.has(status)) {
      if (status === 'suspended') {
        filters.push('is_active = 0')
      } else if (status === 'inactive') {
        filters.push('is_active = 1 AND presence = ?')
        params.push('offline')
      } else {
        filters.push('is_active = 1')
      }
    }

    if (gender && ALLOWED_GENDERS.has(gender)) {
      if (gender === 'unknown') {
        filters.push('(gender IS NULL OR gender = \'\')')
      } else {
        filters.push('gender = ?')
        params.push(gender)
      }
    }

    if (search) {
      const term = `%${escapeLike(search)}%`
      filters.push('(full_name LIKE ? ESCAPE \'\\\\\' OR display_name LIKE ? ESCAPE \'\\\\\' OR email LIKE ? ESCAPE \'\\\\\')')
      params.push(term, term, term)
    }

    const whereClause = filters.join(' AND ')
    const [[countRows], [userRows]] = await Promise.all([
      pool.execute(
        `SELECT COUNT(*) AS total
        FROM users
        WHERE ${whereClause}`,
        params,
      ),
      pool.execute(
        `SELECT
          public_id,
          full_name,
          display_name,
          email,
          phone,
          gender,
          avatar_url,
          role,
          is_verified_badge,
          plan_tier,
          presence,
          is_active,
          last_seen_at,
          created_at,
          updated_at
        FROM users
        WHERE ${whereClause}
        ORDER BY ${sortColumn} ${sortDirection}, id DESC
        LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
    ])

    const total = Number((countRows[0] && countRows[0].total) || 0)

    response.json({
      users: userRows.map(toAdminUser),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    })
  } catch (error) {
    next(error)
  }
}

async function createAdminUser(request, response, next) {
  try {
    const source = request.body && typeof request.body === 'object' ? request.body : {}
    const role = typeof source.role === 'string' ? source.role.trim() : 'user'
    const displayName = typeof source.displayName === 'string' ? source.displayName.trim() : ''
    const rawGender = typeof source.gender === 'string' ? source.gender.trim() : ''
    const gender = rawGender && rawGender !== 'unknown' && ALLOWED_GENDERS.has(rawGender) ? rawGender : null
    const validation = validateRegisterPayload({
      fullName: source.fullName,
      email: source.email,
      phone: source.phone || '',
      password: source.password,
      confirmPassword: source.password,
    })
    const errors = { ...validation.errors }

    if (rawGender && rawGender !== 'unknown' && !ALLOWED_GENDERS.has(rawGender)) {
      errors.gender = 'Giới tính không hợp lệ!'
    }

    if (!ALLOWED_ROLES.has(role)) {
      errors.role = 'Vai trò không hợp lệ!'
    } else if (ROLE_RANK[role] >= (ROLE_RANK[request.user?.role] || 0)) {
      return response.status(403).json({
        message: 'Bạn không có quyền tạo tài khoản với vai trò ngang hàng hoặc cao hơn mình!',
      })
    }

    if (displayName.length > 80) {
      errors.displayName = 'Tên hiển thị không được vượt quá 80 ký tự!'
    }

    if (Object.keys(errors).length > 0) {
      return response.status(422).json({
        message: 'Dữ liệu tạo người dùng không hợp lệ!',
        errors,
      })
    }

    const { fullName, email, phone, password } = validation.data
    const [existingRows] = await pool.execute(
      `SELECT email, phone
      FROM users
      WHERE deleted_at IS NULL
        AND (email = ?${phone ? ' OR phone = ?' : ''})
      LIMIT 1`,
      phone ? [email, phone] : [email],
    )
    const existingUser = existingRows[0]

    if (existingUser) {
      return response.status(409).json({
        message: 'Tài khoản đã tồn tại!',
        errors: {
          ...(existingUser.email === email ? { email: 'Email này đã được sử dụng!' } : {}),
          ...(phone && existingUser.phone === phone ? { phone: 'Số điện thoại này đã được sử dụng!' } : {}),
        },
      })
    }

    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS || 10)
    const passwordHash = await bcrypt.hash(password, saltRounds)
    const publicId = randomUUID()

    const rows = await runAdminTransaction(async (connection) => {
      await connection.execute(
        `INSERT INTO users (
          public_id,
          full_name,
          display_name,
          email,
          phone,
          gender,
          password_hash,
          presence,
          role,
          is_email_verified,
          is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'offline', ?, 1, 1)`,
        [publicId, fullName, displayName || fullName, email, phone, gender, passwordHash, role],
      )

      const [createdRows] = await connection.execute(
        `SELECT
          public_id,
          full_name,
          display_name,
          email,
          phone,
          gender,
          avatar_url,
          role,
          is_verified_badge,
          plan_tier,
          presence,
          is_active,
          last_seen_at,
          created_at,
          updated_at
        FROM users
        WHERE public_id = ?
        LIMIT 1`,
        [publicId],
      )
      await logAdminAction(connection, request.user, 'create_user', 'user', publicId, { role })
      return createdRows
    })

    response.status(201).json({
      message: 'Tạo người dùng thành công!',
      user: toAdminUser(rows[0]),
    })
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      error.statusCode = 409
      error.message = 'Email hoặc số điện thoại này đã được sử dụng!'
    }

    next(error)
  }
}

async function updateAdminUser(request, response, next) {
  try {
    const userId = String(request.params.id || '').trim()
    const payload = request.body && typeof request.body === 'object' ? request.body : {}
    const role = typeof payload.role === 'string' ? payload.role.trim() : undefined
    const fullName = typeof payload.fullName === 'string' ? payload.fullName.trim() : undefined
    const displayName = typeof payload.displayName === 'string' ? payload.displayName.trim() : undefined
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : undefined
    const phone =
      payload.phone === undefined
        ? undefined
        : payload.phone === null || String(payload.phone).trim() === ''
          ? null
          : String(payload.phone).trim().replace(/[()\s.-]/g, '')
    const gender =
      payload.gender === undefined
        ? undefined
        : payload.gender === null || String(payload.gender).trim() === '' || payload.gender === 'unknown'
          ? null
          : String(payload.gender).trim()
    const isVerifiedBadge =
      typeof payload.isVerifiedBadge === 'boolean' ? payload.isVerifiedBadge : undefined
    const errors = {}

    if (role !== undefined && !ALLOWED_ROLES.has(role)) {
      errors.role = 'Vai trò không hợp lệ!'
    }

    if (fullName !== undefined && fullName.length < 2) {
      errors.fullName = 'Họ tên phải có ít nhất 2 ký tự!'
    }

    if (displayName !== undefined && displayName.length > 80) {
      errors.displayName = 'Tên hiển thị không được vượt quá 80 ký tự!'
    }

    if (email !== undefined && !EMAIL_PATTERN.test(email)) {
      errors.email = 'Email không hợp lệ!'
    }

    if (phone !== undefined && phone !== null && !/^\+?[0-9]{9,15}$/.test(phone)) {
      errors.phone = 'Số điện thoại không hợp lệ!'
    }

    if (gender !== undefined && gender !== null && !ALLOWED_GENDERS.has(gender)) {
      errors.gender = 'Giới tính không hợp lệ!'
    }

    if (role === undefined && fullName === undefined && displayName === undefined && email === undefined && phone === undefined && gender === undefined && isVerifiedBadge === undefined) {
      errors.form = 'Vui lòng chọn thông tin cần cập nhật!'
    }

    if (Object.keys(errors).length > 0) {
      return response.status(422).json({
        message: 'Dữ liệu cập nhật người dùng không hợp lệ!',
        errors,
      })
    }

    const [targetRows] = await pool.execute(
      `SELECT id, public_id, role
      FROM users
      WHERE public_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [userId],
    )
    const targetUser = targetRows[0]
    if (!targetUser) {
      return response.status(404).json({
        message: 'Không tìm thấy người dùng!',
      })
    }

    const actorRank = ROLE_RANK[request.user?.role] || 0
    const targetRank = ROLE_RANK[targetUser.role] || 0
    const isSelfTarget = Number(targetUser.id) === Number(request.user?.id)

    if (isSelfTarget && role !== undefined && role !== targetUser.role) {
      return response.status(403).json({
        message: 'Không thể tự thay đổi vai trò của chính mình!',
      })
    }

    if (!isSelfTarget && targetRank >= actorRank) {
      return response.status(403).json({
        message: 'Bạn không có quyền chỉnh sửa tài khoản có vai trò ngang hàng hoặc cao hơn!',
      })
    }

    if (role !== undefined && role !== targetUser.role && (ROLE_RANK[role] || 0) >= actorRank) {
      return response.status(403).json({
        message: 'Bạn không có quyền gán vai trò ngang hàng hoặc cao hơn mình!',
      })
    }

    const assignments = []
    const params = []

    if (role !== undefined) {
      assignments.push('role = ?')
      params.push(role)
      if (isVerifiedBadge === undefined && (role === 'admin' || role === 'owner')) {
        assignments.push('is_verified_badge = 1')
      }
    }

    if (isVerifiedBadge !== undefined) {
      const nextRole = role ?? targetUser.role
      const coercedBadge = nextRole === 'admin' || nextRole === 'owner' ? 1 : isVerifiedBadge ? 1 : 0
      assignments.push('is_verified_badge = ?')
      params.push(coercedBadge)
    }

    if (fullName !== undefined) {
      assignments.push('full_name = ?')
      params.push(fullName)
    }

    if (displayName !== undefined) {
      assignments.push('display_name = ?')
      params.push(displayName || null)
    }

    if (email !== undefined) {
      const [emailRows] = await pool.execute(
        `SELECT public_id
        FROM users
        WHERE email = ?
          AND public_id <> ?
          AND deleted_at IS NULL
        LIMIT 1`,
        [email, userId],
      )

      if (emailRows[0]) {
        return response.status(422).json({
          message: 'Dữ liệu cập nhật người dùng không hợp lệ!',
          errors: {
            email: 'Email này đã được sử dụng!',
          },
        })
      }

      assignments.push('email = ?')
      params.push(email)
    }

    if (phone !== undefined) {
      if (phone) {
        const [phoneRows] = await pool.execute(
          `SELECT public_id FROM users WHERE phone = ? AND public_id <> ? AND deleted_at IS NULL LIMIT 1`,
          [phone, userId],
        )
        if (phoneRows[0]) {
          return response.status(422).json({
            message: 'Dữ liệu cập nhật người dùng không hợp lệ!',
            errors: {
              phone: 'Số điện thoại này đã được sử dụng!',
            },
          })
        }
      }
      assignments.push('phone = ?')
      params.push(phone)
    }

    if (gender !== undefined) {
      assignments.push('gender = ?')
      params.push(gender)
    }

    assignments.push('updated_at = CURRENT_TIMESTAMP')

    const rows = await runAdminTransaction(async (connection) => {
      const [result] = await connection.execute(
        `UPDATE users
        SET ${assignments.join(', ')}
        WHERE id = ?
          AND deleted_at IS NULL`,
        [...params, targetUser.id],
      )
      if (!result.affectedRows) return null

      const [updatedRows] = await connection.execute(
        `SELECT
          public_id,
          full_name,
          display_name,
          email,
          phone,
          gender,
          avatar_url,
          role,
          is_verified_badge,
          plan_tier,
          presence,
          is_active,
          last_seen_at,
          created_at,
          updated_at
        FROM users
        WHERE id = ?
        LIMIT 1`,
        [targetUser.id],
      )
      const changedFields = ['role', 'fullName', 'displayName', 'email', 'phone', 'gender', 'isVerifiedBadge']
        .filter((field) => payload[field] !== undefined)
      await logAdminAction(connection, request.user, 'update_user', 'user', userId, { changedFields })
      return updatedRows
    })
    if (!rows) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }

    invalidateUserSessionCache(targetUser.id)
    if (role !== undefined && role !== targetUser.role) {
      if (typeof syncAdminRoomMembership === 'function') {
        syncAdminRoomMembership(targetUser.id, role)
      }
      emitToUsers([targetUser.id], 'auth:role-updated', { role })
    }

    response.json({
      message: 'Cập nhật người dùng thành công!',
      user: toAdminUser(rows[0]),
    })
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') {
      const errorMsg = String(error.message || '').toLowerCase()
      const field = errorMsg.includes('phone') ? 'phone' : 'email'
      const duplicateLabel = field === 'phone' ? 'Số điện thoại này đã được sử dụng!' : 'Email này đã được sử dụng!'
      return response.status(409).json({
        message: 'Dữ liệu cập nhật người dùng bị trùng lặp!',
        errors: { [field]: duplicateLabel },
      })
    }
    next(error)
  }
}

async function setAdminUserLockState(request, response, next, shouldLock) {
  const connection = await pool.getConnection()

  try {
    const userId = String(request.params.id || '').trim()
    const [rows] = await connection.execute(
      `SELECT id, public_id, role
      FROM users
      WHERE public_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [userId],
    )
    const user = rows[0]

    if (!user) {
      return response.status(404).json({
        message: 'Không tìm thấy người dùng!',
      })
    }

    if (Number(user.id) === Number(request.user?.id)) {
      return response.status(403).json({
        message: 'Không thể tự khóa hoặc mở khóa tài khoản của chính mình!',
      })
    }

    if ((ROLE_RANK[user.role] || 0) >= (ROLE_RANK[request.user?.role] || 0)) {
      return response.status(403).json({
        message: 'Bạn không có quyền khóa/mở khóa tài khoản có vai trò ngang hàng hoặc cao hơn!',
      })
    }

    await ensureAdminAuditLogsTable()
    await connection.beginTransaction()
    await connection.execute(
      `UPDATE users
      SET is_active = ?,
        presence = 'offline',
        online_since = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [shouldLock ? 0 : 1, user.id],
    )

    if (shouldLock) {
      await connection.execute(
        `UPDATE user_sessions
        SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
          AND revoked_at IS NULL`,
        [user.id],
      )
    }

    await logAdminAction(
      connection, request.user, shouldLock ? 'lock_user' : 'unlock_user', 'user', userId,
    )
    await connection.commit()

    const [updatedRows] = await pool.execute(
      `SELECT
        public_id,
        full_name,
        display_name,
        email,
        phone,
        gender,
        avatar_url,
        role,
        is_verified_badge,
        plan_tier,
        presence,
        is_active,
        last_seen_at,
        created_at,
        updated_at
      FROM users
      WHERE id = ?
      LIMIT 1`,
      [user.id],
    )

    if (shouldLock && user?.id) {
      invalidateUserSessionCache(user.id)
      void disconnectUserSockets([user.id], {
        reason: 'account_locked',
        message: 'Tài khoản của bạn đã bị khóa bởi Quản trị viên.',
      })
    }

    response.json({
      message: shouldLock ? 'Đã khóa tài khoản thành công!' : 'Đã mở khóa tài khoản thành công!',
      user: toAdminUser(updatedRows[0]),
    })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    next(error)
  } finally {
    connection.release()
  }
}

function lockAdminUser(request, response, next) {
  return setAdminUserLockState(request, response, next, true)
}

function unlockAdminUser(request, response, next) {
  return setAdminUserLockState(request, response, next, false)
}

async function deleteAdminUser(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const userId = String(request.params.id || '').trim()
    const [rows] = await connection.execute(
      `SELECT id, email, role
      FROM users
      WHERE public_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [userId],
    )
    const user = rows[0]

    if (!user) {
      return response.status(404).json({
        message: 'Không tìm thấy người dùng!',
      })
    }

    if (Number(user.id) === Number(request.user?.id)) {
      return response.status(403).json({
        message: 'Không thể tự xóa tài khoản của chính mình!',
      })
    }

    if ((ROLE_RANK[user.role] || 0) >= (ROLE_RANK[request.user?.role] || 0)) {
      return response.status(403).json({
        message: 'Bạn không có quyền xóa tài khoản có vai trò ngang hàng hoặc cao hơn!',
      })
    }

    const deletedMarker = `admin-deleted-${user.id}-${Date.now()}`

    await ensureAdminAuditLogsTable()
    await connection.beginTransaction()
    await connection.execute(
      `UPDATE users
      SET
        full_name = 'Tài khoản đã xoá',
        display_name = NULL,
        handle = NULL,
        email = ?,
        phone = NULL,
        avatar_url = NULL,
        bio = NULL,
        status_message = NULL,
        presence = 'offline',
        online_since = NULL,
        is_active = 0,
        is_email_verified = 0,
        two_factor_enabled = 0,
        two_factor_secret = NULL,
        two_factor_backup_codes = NULL,
        deleted_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [`${deletedMarker}@deleted.local`, user.id],
    )
    await connection.execute(
      `UPDATE user_sessions
      SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ? AND revoked_at IS NULL`,
      [user.id],
    )
    await logAdminAction(connection, request.user, 'delete_user', 'user', userId)
    await connection.commit()
    invalidateUserSessionCache(user.id)
    void disconnectUserSockets([user.id], {
      reason: 'account_deleted',
      message: 'Tài khoản của bạn đã bị xóa bởi Quản trị viên.',
    })

    response.json({
      message: 'Đã xóa người dùng khỏi hệ thống!',
      deletedUserId: userId,
    })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    next(error)
  } finally {
    connection.release()
  }
}

async function getAdminUserDetails(request, response, next) {
  try {
    await ensureUserProfileColumns()
    await ensureMessageReportsTable()
    await ensureAdminAuditLogsTable()
    const userId = String(request.params.id || '').trim()
    if (!userId) {
      return response.status(400).json({ message: 'Mã người dùng không hợp lệ!' })
    }
    const isNumericId = /^\d+$/.test(userId)

    const [userRows] = await pool.execute(
      `SELECT
        id,
        public_id,
        email,
        phone,
        full_name,
        display_name,
        bio,
        avatar_url,
        role,
        is_verified_badge,
        plan_tier,
        is_email_verified,
        is_active,
        presence,
        gender,
        two_factor_enabled,
        last_seen_at,
        created_at,
        updated_at
      FROM users
      WHERE ${isNumericId ? 'id = ?' : 'public_id = ?'}
        AND deleted_at IS NULL
      LIMIT 1`,
      [isNumericId ? Number(userId) : userId],
    )

    const user = userRows[0]
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }

    const isSelf = Number(user.id) === Number(request.user?.id)
    if (!isSelf && (ROLE_RANK[user.role] || 0) >= (ROLE_RANK[request.user?.role] || 0)) {
      return response.status(403).json({
        message: 'Bạn không có quyền xem chi tiết phiên đăng nhập hoặc nhật ký của tài khoản cùng cấp hoặc cao hơn!',
      })
    }

    const internalId = user.id

    const [
      [sessionsRows],
      [conversationStats],
      [messageStats],
      [reportStats],
      [recentAuditRows],
    ] = await Promise.all([
      pool.execute(
        `SELECT
          id,
          device_name,
          ip_address,
          user_agent,
          expires_at,
          revoked_at,
          created_at,
          updated_at
        FROM user_sessions
        WHERE user_id = ?
        ORDER BY revoked_at IS NULL DESC, updated_at DESC, created_at DESC
        LIMIT 20`,
        [internalId],
      ),
      pool.execute(
        `SELECT COUNT(*) AS total
        FROM conversation_participants
        WHERE user_id = ? AND left_at IS NULL`,
        [internalId],
      ),
      pool.execute(
        `SELECT COUNT(*) AS total
        FROM messages
        WHERE sender_id = ? AND deleted_at IS NULL`,
        [internalId],
      ),
      pool.execute(
        `SELECT
          (SELECT COUNT(*) FROM message_reports WHERE reported_user_id = ?) +
          (SELECT COUNT(*) FROM user_reports WHERE reported_user_id = ?) AS against_count,
          (SELECT COUNT(*) FROM message_reports WHERE reporter_id = ?) +
          (SELECT COUNT(*) FROM user_reports WHERE reporter_id = ?) AS submitted_count`,
        [internalId, internalId, internalId, internalId],
      ),
      pool.execute(
        `SELECT id, admin_id, admin_name, action, target_type, target_id, details, ip_address, created_at
         FROM admin_audit_logs
         WHERE target_id IN (?, ?)
         ORDER BY created_at DESC, id DESC
         LIMIT 10`,
        [user.public_id, String(internalId)],
      ),
    ])

    const now = new Date()
    const sessions = (sessionsRows || []).map((s) => ({
      id: s.id,
      deviceName: s.device_name || 'Trình duyệt web',
      ipAddress: s.ip_address || '—',
      userAgent: s.user_agent || '',
      createdAt: s.created_at,
      updatedAt: s.updated_at,
      expiresAt: s.expires_at,
      revokedAt: s.revoked_at,
      isActive: !s.revoked_at && new Date(s.expires_at) > now,
    }))

    response.json({
      user: toAdminUser(user),
      phone: user.phone || null,
      bio: user.bio || null,
      isEmailVerified: Boolean(user.is_email_verified),
      twoFactorEnabled: Boolean(user.two_factor_enabled),
      stats: {
        conversationsCount: Number(conversationStats[0]?.total || 0),
        messagesCount: Number(messageStats[0]?.total || 0),
        reportsAgainstCount: Number(reportStats[0]?.against_count || 0),
        reportsSubmittedCount: Number(reportStats[0]?.submitted_count || 0),
      },
      sessions,
      recentAuditLogs: (recentAuditRows || []).map((r) => ({
        id: r.id,
        adminId: r.admin_id,
        adminName: r.admin_name,
        action: r.action,
        targetType: r.target_type,
        targetId: r.target_id,
        details: r.details,
        ipAddress: r.ip_address,
        createdAt: r.created_at,
      })),
    })
  } catch (error) {
    next(error)
  }
}

async function revokeAdminUserSession(request, response, next) {
  try {
    const userId = String(request.params.id || '').trim()
    const sessionId = toPositiveInteger(request.params.sessionId, 0)
    if (!userId || !sessionId) {
      return response.status(400).json({ message: 'Thông tin phiên đăng nhập không hợp lệ!' })
    }

    const [userRows] = await pool.execute(
      `SELECT id, public_id, email, role FROM users WHERE public_id = ? AND deleted_at IS NULL LIMIT 1`,
      [userId],
    )
    const user = userRows[0]
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }

    const isSelf = Number(user.id) === Number(request.user.id)
    if (!isSelf && (ROLE_RANK[user.role] || 0) >= (ROLE_RANK[request.user.role] || 0)) {
      return response.status(403).json({
        message: 'Bạn không có quyền thu hồi phiên của tài khoản có vai trò ngang hàng hoặc cao hơn!',
      })
    }

    const result = await runAdminTransaction(async (connection) => {
      const [updated] = await connection.execute(
        `UPDATE user_sessions
         SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
        [sessionId, user.id],
      )
      if (updated.affectedRows) {
        await logAdminAction(connection, request.user, 'revoke_sessions', 'user', user.public_id, { sessionId })
      }
      return updated
    })
    if (!result.affectedRows) {
      return response.status(404).json({ message: 'Phiên đăng nhập không tồn tại hoặc đã bị thu hồi!' })
    }

    invalidateUserSessionCache(user.id)
    if (typeof disconnectUserSessions === 'function') {
      void disconnectUserSessions(user.id, {
        targetSessionIds: [sessionId],
        reason: 'session_revoked',
        message: 'Phiên đăng nhập này đã bị Quản trị viên thu hồi.',
      })
    }
    response.json({ message: 'Đã thu hồi phiên đăng nhập!' })
  } catch (error) {
    next(error)
  }
}

async function revokeAllAdminUserSessions(request, response, next) {
  try {
    const userId = String(request.params.id || '').trim()
    if (!userId) {
      return response.status(400).json({ message: 'Mã người dùng không hợp lệ!' })
    }

    const [userRows] = await pool.execute(
      `SELECT id, public_id, email, role FROM users WHERE public_id = ? AND deleted_at IS NULL LIMIT 1`,
      [userId],
    )
    const user = userRows[0]
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }

    const isSelf = Number(user.id) === Number(request.user.id)
    if (isSelf) {
      return response.status(403).json({
        message: 'Không thể thu hồi toàn bộ phiên của chính mình từ trang Quản trị!',
      })
    }

    if ((ROLE_RANK[user.role] || 0) >= (ROLE_RANK[request.user.role] || 0)) {
      return response.status(403).json({
        message: 'Bạn không có quyền đăng xuất tài khoản có vai trò ngang hàng hoặc cao hơn!',
      })
    }

    const result = await runAdminTransaction(async (connection) => {
      const [updated] = await connection.execute(
        `UPDATE user_sessions
         SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ? AND revoked_at IS NULL`,
        [user.id],
      )
      await connection.execute(
        `UPDATE users SET presence = 'offline', online_since = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [user.id],
      )
      await logAdminAction(connection, request.user, 'revoke_sessions', 'user', user.public_id, {
        scope: 'all', revokedCount: Number(updated.affectedRows || 0),
      })
      return updated
    })

    invalidateUserSessionCache(user.id)
    void disconnectUserSockets([user.id], {
      reason: 'session_revoked',
      message: 'Tất cả phiên đăng nhập của bạn đã bị Quản trị viên thu hồi.',
    })
    response.json({
      message: 'Đã đăng xuất toàn bộ phiên đăng nhập của người dùng!',
      revokedCount: Number(result.affectedRows || 0),
    })
  } catch (error) {
    next(error)
  }
}

async function verifyAdminUserEmail(request, response, next) {
  try {
    const userId = String(request.params.id || '').trim()
    if (!userId) {
      return response.status(400).json({ message: 'Mã người dùng không hợp lệ!' })
    }

    const [userRows] = await pool.execute(
      `SELECT id, public_id, role, is_email_verified FROM users WHERE public_id = ? AND deleted_at IS NULL LIMIT 1`,
      [userId],
    )
    const user = userRows[0]
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }

    const isSelf = Number(user.id) === Number(request.user?.id)
    if (!isSelf && (ROLE_RANK[user.role] || 0) >= (ROLE_RANK[request.user?.role] || 0)) {
      return response.status(403).json({
        message: 'Bạn không có quyền xác minh email cho tài khoản có vai trò ngang hàng hoặc cao hơn!',
      })
    }

    if (user.is_email_verified) {
      return response.json({
        message: 'Email tài khoản này đã được xác minh trước đó!',
        alreadyVerified: true,
        isEmailVerified: true,
      })
    }

    await runAdminTransaction(async (connection) => {
      await connection.execute(
        `UPDATE users
         SET is_email_verified = 1, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND deleted_at IS NULL`,
        [user.id],
      )
      await logAdminAction(connection, request.user, 'verify_user_email', 'user', user.public_id, {
        emailVerified: true,
      })
    })

    invalidateUserSessionCache(user.id)
    response.json({
      message: 'Đã xác minh email cho tài khoản thành công!',
      isEmailVerified: true,
    })
  } catch (error) {
    next(error)
  }
}

async function resetAdminUserTwoFactor(request, response, next) {
  try {
    const userId = String(request.params.id || '').trim()
    if (!userId) {
      return response.status(400).json({ message: 'Mã người dùng không hợp lệ!' })
    }

    const [userRows] = await pool.execute(
      `SELECT id, public_id, role, two_factor_enabled FROM users WHERE public_id = ? AND deleted_at IS NULL LIMIT 1`,
      [userId],
    )
    const user = userRows[0]
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }

    if (Number(user.id) === Number(request.user?.id)) {
      return response.status(403).json({
        message: 'Không thể tự gỡ 2FA của chính mình từ trang Quản trị! Vui lòng thao tác trong Cài đặt bảo mật.',
      })
    }

    if ((ROLE_RANK[user.role] || 0) >= (ROLE_RANK[request.user?.role] || 0)) {
      return response.status(403).json({
        message: 'Bạn không có quyền gỡ 2FA của tài khoản có vai trò ngang hàng hoặc cao hơn!',
      })
    }

    if (!user.two_factor_enabled) {
      return response.json({
        message: 'Tài khoản này chưa bật xác thực 2 bước (2FA)!',
        alreadyDisabled: true,
        twoFactorEnabled: false,
      })
    }

    await runAdminTransaction(async (connection) => {
      await connection.execute(
        `UPDATE users
         SET two_factor_enabled = 0,
             two_factor_secret = NULL,
             two_factor_backup_codes = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND deleted_at IS NULL`,
        [user.id],
      )
      await connection.execute(
        `UPDATE user_sessions
         SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ? AND revoked_at IS NULL`,
        [user.id],
      )
      await logAdminAction(connection, request.user, 'reset_2fa', 'user', user.public_id, {
        twoFactorReset: true,
      })
    })

    invalidateUserSessionCache(user.id)
    void disconnectUserSockets([user.id], {
      reason: 'two_factor_reset',
      message: 'Xác thực 2 bước (2FA) của bạn đã được Quản trị viên đặt lại. Vui lòng đăng nhập lại.',
    })
    response.json({
      message: 'Đã gỡ xác thực 2 bước (2FA) và thu hồi các phiên hiện có!',
      twoFactorEnabled: false,
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  createAdminUser,
  deleteAdminUser,
  getAdminUserDetails,
  getAdminUsers,
  lockAdminUser,
  resetAdminUserTwoFactor,
  revokeAdminUserSession,
  revokeAllAdminUserSessions,
  unlockAdminUser,
  updateAdminUser,
  verifyAdminUserEmail,
}
