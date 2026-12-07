const bcrypt = require('bcryptjs')
const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const { validateRegisterPayload } = require('../../utils/validation')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const logger = require('../../utils/logger')

const ALLOWED_ROLES = new Set(['user', 'agent', 'admin', 'owner'])
const ALLOWED_REPORT_STATUSES = new Set(['pending', 'reviewed', 'dismissed'])
const ALLOWED_USER_STATUSES = new Set(['active', 'inactive', 'suspended'])
const ALLOWED_GENDERS = new Set(['male', 'female', 'other', 'prefer_not_to_say', 'unknown'])
const MAX_PAGE_SIZE = 100
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const messageReportsTableReady = pool
  .execute(
    `CREATE TABLE IF NOT EXISTS message_reports (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      public_id CHAR(36) NOT NULL,
      message_id BIGINT UNSIGNED NOT NULL,
      conversation_id BIGINT UNSIGNED NOT NULL,
      reporter_id BIGINT UNSIGNED NOT NULL,
      reported_user_id BIGINT UNSIGNED NOT NULL,
      reason VARCHAR(255) NULL,
      status ENUM('pending', 'reviewed', 'dismissed') NOT NULL DEFAULT 'pending',
      reviewed_by BIGINT UNSIGNED NULL,
      reviewed_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_message_reports_public_id (public_id),
      UNIQUE KEY uq_message_reports_message_reporter (message_id, reporter_id),
      INDEX idx_message_reports_status_created (status, created_at),
      INDEX idx_message_reports_reporter (reporter_id, created_at),
      INDEX idx_message_reports_reported_user (reported_user_id, created_at)
    )`,
  )
  .catch((error) => {
    logger.error('Không thể đảm bảo bảng message_reports:', error)
    throw error
  })

async function ensureMessageReportsTable() {
  await messageReportsTableReady
}

function toPositiveInteger(value, fallback) {
  const parsed = Number.parseInt(String(value), 10)

  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, '\\$&')
}

function toAdminStatus(row) {
  if (!row.is_active) {
    return 'suspended'
  }

  return row.presence === 'offline' ? 'inactive' : 'active'
}

function toAdminUser(row) {
  return {
    id: row.public_id,
    name: row.display_name || row.full_name,
    fullName: row.full_name,
    displayName: row.display_name,
    email: row.email,
    role: row.role,
    status: toAdminStatus(row),
    presence: row.presence,
    isActive: Boolean(row.is_active),
    avatarUrl: row.avatar_url,
    lastLogin: row.last_seen_at,
    gender: row.gender || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function createDaysMap(numDays = 7) {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' })
  const days = []
  const today = new Date()

  for (let index = numDays - 1; index >= 0; index -= 1) {
    const date = new Date(Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth(),
      today.getUTCDate() - index,
    ))
    const key = formatter.format(date)

    days.push({
      key,
      label: new Intl.DateTimeFormat('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        timeZone: 'UTC',
      }).format(date),
      value: 0,
    })
  }

  return days
}

function normalizeChartDateKey(value) {
  if (value instanceof Date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(value)
  }

  return String(value).slice(0, 10)
}

function fillDays(rows, countKey, numDays = 7) {
  const days = createDaysMap(numDays)
  const rowMap = new Map(rows.map((row) => [normalizeChartDateKey(row.day_key), Number(row[countKey] || 0)]))

  return days.map((day) => ({
    label: day.label,
    value: rowMap.get(day.key) || 0,
  }))
}

function toMessageReport(row) {
  return {
    id: row.public_id,
    status: row.status,
    reason: row.reason,
    messageId: String(row.message_id),
    messageText: row.message_text || '',
    messageType: row.message_type,
    conversationId: String(row.conversation_id),
    conversationName: row.conversation_name || 'Hoi thoai',
    reporter: {
      id: row.reporter_public_id,
      name: row.reporter_name,
      email: row.reporter_email,
    },
    reportedUser: {
      id: row.reported_public_id,
      name: row.reported_name,
      email: row.reported_email,
    },
    reviewedBy: row.reviewer_public_id
      ? {
          id: row.reviewer_public_id,
          name: row.reviewer_name,
        }
      : null,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function getAdminStats(request, response, next) {
  try {
    await ensureMessageReportsTable()

    const timeFilter = String(request.query?.timeFilter || '30days').toLowerCase()
    let numDays = 30
    let intervalDays = 29

    if (timeFilter === '7days') {
      numDays = 7
      intervalDays = 6
    } else if (timeFilter === 'all') {
      numDays = 90
      intervalDays = 89
    }

    const [
      [userStats],
      [alertStats],
      [userGrowthRows],
      [messageVolumeRows],
      [roleRows],
      [reportRows],
      [conversationRows],
    ] = await Promise.all([
      pool.execute(
        `SELECT
          COUNT(*) AS total_users,
          SUM(CASE WHEN is_active = 1 AND deleted_at IS NULL THEN 1 ELSE 0 END) AS active_users,
          SUM(CASE WHEN is_active = 0 AND deleted_at IS NULL THEN 1 ELSE 0 END) AS suspended_users,
          SUM(CASE WHEN presence <> 'offline' AND is_active = 1 AND deleted_at IS NULL THEN 1 ELSE 0 END) AS online_users
        FROM users
        WHERE deleted_at IS NULL
          AND role <> 'admin'`,
      ),
      pool.execute(
        `SELECT
          (
            SELECT COUNT(*)
            FROM notifications
            WHERE type = 'system'
              AND read_at IS NULL
          ) + (
            SELECT COUNT(*)
            FROM message_reports
            WHERE status = 'pending'
          ) AS unread_system_alerts`,
      ),
      pool.execute(
        `SELECT
          DATE(created_at) AS day_key,
          COUNT(*) AS created_users
        FROM users
        WHERE deleted_at IS NULL
          AND role <> 'admin'
          AND created_at >= UTC_DATE() - INTERVAL ${intervalDays} DAY
        GROUP BY DATE(created_at)
        ORDER BY DATE(created_at) ASC`,
      ),
      pool.execute(
        `SELECT
          DATE(created_at) AS day_key,
          COUNT(*) AS sent_messages
        FROM messages
        WHERE deleted_at IS NULL
          AND created_at >= UTC_DATE() - INTERVAL ${intervalDays} DAY
        GROUP BY DATE(created_at)
        ORDER BY DATE(created_at) ASC`,
      ),
      pool.execute(
        `SELECT role, COUNT(*) AS total
        FROM users
        WHERE deleted_at IS NULL
          AND role <> 'admin'
        GROUP BY role
        ORDER BY total DESC`,
      ),
      pool.execute(
        `SELECT status, COUNT(*) AS total
        FROM message_reports
        GROUP BY status`,
      ),
      pool.execute(
        `SELECT type, COUNT(*) AS total
        FROM conversations
        WHERE deleted_at IS NULL
        GROUP BY type
        ORDER BY total DESC`,
      ),
    ])

    const stats = userStats[0] || {}
    const alerts = alertStats[0] || {}

    response.json({
      stats: {
        totalUsers: Number(stats.total_users || 0),
        activeUsers: Number(stats.active_users || 0),
        suspendedUsers: Number(stats.suspended_users || 0),
        onlineUsers: Number(stats.online_users || 0),
        alertCount: Number(alerts.unread_system_alerts || 0),
        userGrowth: fillDays(userGrowthRows, 'created_users', numDays),
        messageVolume: fillDays(messageVolumeRows, 'sent_messages', numDays),
        roleDistribution: roleRows.map((row) => ({
          label: row.role,
          value: Number(row.total || 0),
        })),
        reportStatusDistribution: ['pending', 'reviewed', 'dismissed'].map((status) => {
          const row = reportRows.find((item) => item.status === status)

          return {
            label: status,
            value: Number(row?.total || 0),
          }
        }),
        conversationDistribution: conversationRows.map((row) => ({
          label: row.type,
          value: Number(row.total || 0),
        })),
      },
    })
  } catch (error) {
    next(error)
  }
}

async function getAdminUsers(request, response, next) {
  try {
    const page = toPositiveInteger(request.query.page, 1)
    const limit = Math.min(toPositiveInteger(request.query.limit, 20), MAX_PAGE_SIZE)
    const offset = (page - 1) * limit
    const search = typeof request.query.search === 'string' ? request.query.search.trim() : ''
    const role = typeof request.query.role === 'string' ? request.query.role.trim() : ''
    const status = typeof request.query.status === 'string' ? request.query.status.trim() : ''
    const gender = typeof request.query.gender === 'string' ? request.query.gender.trim() : ''
    const filters = ['deleted_at IS NULL', 'role <> ?']
    const params = ['admin']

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
          gender,
          avatar_url,
          role,
          presence,
          is_active,
          last_seen_at,
          created_at,
          updated_at
        FROM users
        WHERE ${whereClause}
        ORDER BY created_at DESC, id DESC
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
    const validation = validateRegisterPayload({
      fullName: source.fullName,
      email: source.email,
      phone: source.phone || '',
      password: source.password,
      confirmPassword: source.password,
    })
    const errors = { ...validation.errors }

    if (!ALLOWED_ROLES.has(role)) {
      errors.role = 'Vai trò không hợp lệ!'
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

    await pool.execute(
      `INSERT INTO users (
        public_id,
        full_name,
        display_name,
        email,
        phone,
        password_hash,
        presence,
        role,
        is_email_verified,
        is_active
      ) VALUES (?, ?, ?, ?, ?, ?, 'offline', ?, 1, 1)`,
      [publicId, fullName, displayName || fullName, email, phone, passwordHash, role],
    )

    const [rows] = await pool.execute(
      `SELECT
        public_id,
        full_name,
        display_name,
        email,
        gender,
        avatar_url,
        role,
        presence,
        is_active,
        last_seen_at,
        created_at,
        updated_at
      FROM users
      WHERE public_id = ?
        AND role <> 'admin'
      LIMIT 1`,
      [publicId],
    )

    void logAdminAction(
      request.user,
      'create_user',
      'user',
      publicId,
      `Quản trị viên đã tạo tài khoản ${rows[0]?.email || publicId} (vai trò: ${rows[0]?.role || 'user'})`,
      request,
    )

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

async function getMessageReports(request, response, next) {
  try {
    await ensureMessageReportsTable()

    const page = toPositiveInteger(request.query.page, 1)
    const limit = Math.min(toPositiveInteger(request.query.limit, 20), MAX_PAGE_SIZE)
    const offset = (page - 1) * limit
    const status = typeof request.query.status === 'string' ? request.query.status.trim() : ''
    const filters = []
    const params = []

    if (status && ALLOWED_REPORT_STATUSES.has(status)) {
      filters.push('message_reports.status = ?')
      params.push(status)
    }

    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : ''
    const [[countRows], [reportRows]] = await Promise.all([
      pool.execute(
        `SELECT COUNT(*) AS total
        FROM message_reports
        ${whereClause}`,
        params,
      ),
      pool.execute(
        `SELECT
          message_reports.public_id,
          message_reports.message_id,
          message_reports.conversation_id,
          message_reports.reason,
          message_reports.status,
          message_reports.reviewed_at,
          message_reports.created_at,
          message_reports.updated_at,
          messages.body AS message_text,
          messages.type AS message_type,
          COALESCE(conversations.title, CONCAT('Hoi thoai #', conversations.id)) AS conversation_name,
          reporters.public_id AS reporter_public_id,
          reporters.full_name AS reporter_name,
          reporters.email AS reporter_email,
          reported_users.public_id AS reported_public_id,
          reported_users.full_name AS reported_name,
          reported_users.email AS reported_email,
          reviewers.public_id AS reviewer_public_id,
          reviewers.full_name AS reviewer_name
        FROM message_reports
        INNER JOIN messages ON messages.id = message_reports.message_id
        INNER JOIN conversations ON conversations.id = message_reports.conversation_id
        INNER JOIN users AS reporters ON reporters.id = message_reports.reporter_id
        INNER JOIN users AS reported_users ON reported_users.id = message_reports.reported_user_id
        LEFT JOIN users AS reviewers ON reviewers.id = message_reports.reviewed_by
        ${whereClause}
        ORDER BY
          CASE message_reports.status WHEN 'pending' THEN 0 ELSE 1 END,
          message_reports.created_at DESC,
          message_reports.id DESC
        LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
    ])

    const total = Number((countRows[0] && countRows[0].total) || 0)

    response.json({
      reports: reportRows.map(toMessageReport),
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

async function updateMessageReport(request, response, next) {
  try {
    await ensureMessageReportsTable()

    const reportId = String(request.params.id || '').trim()
    const status = String(request.body?.status || '').trim()

    if (!ALLOWED_REPORT_STATUSES.has(status) || status === 'pending') {
      return response.status(422).json({
        message: 'Trạng thái báo cáo không hợp lệ!',
      })
    }

    const [result] = await pool.execute(
      `UPDATE message_reports
      SET status = ?,
        reviewed_by = ?,
        reviewed_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE public_id = ?`,
      [status, request.user.id, reportId],
    )

    if (!result.affectedRows) {
      return response.status(404).json({
        message: 'Không tìm thấy báo cáo!',
      })
    }

    const [rows] = await pool.execute(
      `SELECT
        message_reports.public_id,
        message_reports.message_id,
        message_reports.conversation_id,
        message_reports.reason,
        message_reports.status,
        message_reports.reviewed_at,
        message_reports.created_at,
        message_reports.updated_at,
        messages.body AS message_text,
        messages.type AS message_type,
        COALESCE(conversations.title, CONCAT('Hoi thoai #', conversations.id)) AS conversation_name,
        reporters.public_id AS reporter_public_id,
        reporters.full_name AS reporter_name,
        reporters.email AS reporter_email,
        reported_users.public_id AS reported_public_id,
        reported_users.full_name AS reported_name,
        reported_users.email AS reported_email,
        reviewers.public_id AS reviewer_public_id,
        reviewers.full_name AS reviewer_name
      FROM message_reports
      INNER JOIN messages ON messages.id = message_reports.message_id
      INNER JOIN conversations ON conversations.id = message_reports.conversation_id
      INNER JOIN users AS reporters ON reporters.id = message_reports.reporter_id
      INNER JOIN users AS reported_users ON reported_users.id = message_reports.reported_user_id
      LEFT JOIN users AS reviewers ON reviewers.id = message_reports.reviewed_by
      WHERE message_reports.public_id = ?
      LIMIT 1`,
      [reportId],
    )

    void logAdminAction(
      request.user,
      'resolve_report',
      'report',
      reportId,
      `Quản trị viên cập nhật báo cáo thành: ${status}`,
      request,
    )

    response.json({
      message: 'Đã cập nhật báo cáo!',
      report: toMessageReport(rows[0]),
    })
  } catch (error) {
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

    if (role === undefined && fullName === undefined && displayName === undefined && email === undefined) {
      errors.form = 'Vui lòng chọn thông tin cần cập nhật!'
    }

    if (Object.keys(errors).length > 0) {
      return response.status(422).json({
        message: 'Dữ liệu cập nhật người dùng không hợp lệ!',
        errors,
      })
    }

    const assignments = []
    const params = []

    if (role !== undefined) {
      assignments.push('role = ?')
      params.push(role)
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

    assignments.push('updated_at = CURRENT_TIMESTAMP')

    const [result] = await pool.execute(
      `UPDATE users
      SET ${assignments.join(', ')}
      WHERE public_id = ?
        AND deleted_at IS NULL
        AND role <> 'admin'`,
      [...params, userId],
    )

    if (!result.affectedRows) {
      return response.status(404).json({
        message: 'Không tìm thấy người dùng!',
      })
    }

    const [rows] = await pool.execute(
      `SELECT
        public_id,
        full_name,
        display_name,
        email,
        gender,
        avatar_url,
        role,
        presence,
        is_active,
        last_seen_at,
        created_at,
        updated_at
      FROM users
      WHERE public_id = ?
        AND role <> 'admin'
      LIMIT 1`,
      [userId],
    )

    void logAdminAction(
      request.user,
      'update_user',
      'user',
      userId,
      `Quản trị viên cập nhật thông tin người dùng ${rows[0]?.email || userId}`,
      request,
    )

    response.json({
      message: 'Cập nhật người dùng thành công!',
      user: toAdminUser(rows[0]),
    })
  } catch (error) {
    next(error)
  }
}

async function setAdminUserLockState(request, response, next, shouldLock) {
  const connection = await pool.getConnection()

  try {
    const userId = String(request.params.id || '').trim()
    const [rows] = await connection.execute(
      `SELECT id
      FROM users
      WHERE public_id = ?
        AND deleted_at IS NULL
        AND role <> 'admin'
      LIMIT 1`,
      [userId],
    )
    const user = rows[0]

    if (!user) {
      return response.status(404).json({
        message: 'Không tìm thấy người dùng!',
      })
    }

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

    await connection.commit()

    const [updatedRows] = await pool.execute(
      `SELECT
        public_id,
        full_name,
        display_name,
        email,
        gender,
        avatar_url,
        role,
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
    }

    void logAdminAction(
      request.user,
      shouldLock ? 'lock_user' : 'unlock_user',
      'user',
      userId,
      `Quản trị viên ${shouldLock ? 'khóa' : 'mở khóa'} tài khoản ${updatedRows[0]?.email || userId}`,
      request,
    )

    response.json({
      message: shouldLock ? 'Đã khóa tài khoản thành công!' : 'Đã mở khóa tài khoản thành công!',
      user: toAdminUser(updatedRows[0]),
    })
  } catch (error) {
    await connection.rollback()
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
    const isOwnerActor = request.user?.role === 'owner'
    const roleFilter = isOwnerActor ? "role <> 'owner'" : "role NOT IN ('admin', 'owner')"
    const [rows] = await connection.execute(
      `SELECT id, email, role
      FROM users
      WHERE public_id = ?
        AND deleted_at IS NULL
        AND ${roleFilter}
      LIMIT 1`,
      [userId],
    )
    const user = rows[0]

    if (!user) {
      return response.status(404).json({
        message: 'Không tìm thấy người dùng hoặc bạn không có quyền xóa tài khoản này!',
      })
    }

    const deletedMarker = `admin-deleted-${user.id}-${Date.now()}`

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
    await connection.commit()
    invalidateUserSessionCache(user.id)

    void logAdminAction(
      request.user,
      'delete_user',
      'user',
      userId,
      `Quản trị viên đã xóa tài khoản ${user?.email || userId}`,
      request,
    )

    response.json({
      message: 'Đã xóa người dùng khỏi hệ thống!',
      deletedUserId: userId,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

let auditLogsTableEnsured = false

async function ensureAdminAuditLogsTable() {
  if (auditLogsTableEnsured) return

  try {
    await pool.execute(
      `CREATE TABLE IF NOT EXISTS admin_audit_logs (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        admin_id VARCHAR(64) NOT NULL,
        admin_name VARCHAR(255) NOT NULL,
        action VARCHAR(64) NOT NULL,
        target_type VARCHAR(64) NOT NULL,
        target_id VARCHAR(64) NULL,
        details TEXT NULL,
        ip_address VARCHAR(45) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_admin_created_at (created_at DESC),
        INDEX idx_admin_action (action)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    )
    auditLogsTableEnsured = true
  } catch (err) {
    console.error('ensureAdminAuditLogsTable error:', err)
  }
}

async function logAdminAction(adminUser, action, targetType, targetId, details, req) {
  try {
    await ensureAdminAuditLogsTable()
    const adminId = adminUser?.public_id || String(adminUser?.id || 'admin')
    const adminName = adminUser?.displayName || adminUser?.fullName || adminUser?.full_name || 'Admin'
    const rawIp = req?.ip || req?.headers?.['x-forwarded-for'] || null
    const ipAddress = rawIp ? String(rawIp).split(',')[0].trim().slice(0, 45) : null

    await pool.execute(
      `INSERT INTO admin_audit_logs (admin_id, admin_name, action, target_type, target_id, details, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [adminId, adminName, action, targetType, targetId ? String(targetId) : null, typeof details === 'object' ? JSON.stringify(details) : String(details || ''), ipAddress],
    )
  } catch (err) {
    console.error('Failed to log admin action:', err)
  }
}

async function getAdminAuditLogs(_request, response, next) {
  try {
    await ensureAdminAuditLogsTable()

    const [rows] = await pool.execute(
      `SELECT id, admin_id, admin_name, action, target_type, target_id, details, ip_address, created_at
       FROM admin_audit_logs
       ORDER BY created_at DESC
       LIMIT 100`,
    )

    response.json({
      logs: rows.map((r) => ({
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

async function getAdminUserDetails(request, response, next) {
  try {
    await ensureUserProfileColumns()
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
        avatar_url,
        role,
        is_active,
        presence,
        gender,
        two_factor_enabled,
        created_at,
        updated_at
      FROM users
      WHERE ${isNumericId ? 'id = ?' : 'public_id = ?'}
        AND role <> 'admin'
        AND deleted_at IS NULL
      LIMIT 1`,
      [isNumericId ? Number(userId) : userId],
    )

    const user = userRows[0]
    if (!user) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }

    const internalId = user.id

    const [
      [sessionsRows],
      [conversationStats],
      [messageStats],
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
        WHERE user_id = ?`,
        [internalId],
      ),
      pool.execute(
        `SELECT COUNT(*) AS total
        FROM messages
        WHERE sender_id = ? AND deleted_at IS NULL`,
        [internalId],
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
      twoFactorEnabled: Boolean(user.two_factor_enabled),
      stats: {
        conversationsCount: Number(conversationStats[0]?.total || 0),
        messagesCount: Number(messageStats[0]?.total || 0),
      },
      sessions,
    })
  } catch (error) {
    next(error)
  }
}

let platformSettingsTablePromise = null

async function ensurePlatformSettingsTable() {
  if (!platformSettingsTablePromise) {
    platformSettingsTablePromise = pool
      .execute(
        `CREATE TABLE IF NOT EXISTS admin_platform_settings (
          setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
          setting_value JSON NOT NULL,
          updated_by BIGINT UNSIGNED NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      )
      .catch((error) => {
        platformSettingsTablePromise = null
        throw error
      })
  }
  await platformSettingsTablePromise
}

const DEFAULT_MODERATION_SETTINGS = {
  bannedWords: ['spam', 'scam', 'lừa đảo'],
  maxAttachmentSizeMB: 10,
  blockedExtensions: ['exe', 'bat', 'sh', 'js', 'php', 'msi'],
}

const DEFAULT_SYSTEM_SETTINGS = {
  maintenanceMode: false,
  allowRegistration: true,
  autoModeration: true,
}

async function getModerationSettings(_request, response, next) {
  try {
    await ensurePlatformSettingsTable()
    const [rows] = await pool.execute(
      'SELECT setting_value FROM admin_platform_settings WHERE setting_key = ? LIMIT 1',
      ['moderation'],
    )
    const raw = rows[0]?.setting_value
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    response.json({
      settings: {
        ...DEFAULT_MODERATION_SETTINGS,
        ...(parsed && typeof parsed === 'object' ? parsed : {}),
      },
    })
  } catch (error) {
    next(error)
  }
}

async function updateModerationSettings(request, response, next) {
  try {
    await ensurePlatformSettingsTable()
    const body = request.body || {}
    const bannedWords = Array.isArray(body.bannedWords)
      ? [...new Set(body.bannedWords.map((w) => String(w || '').trim().toLowerCase()).filter(Boolean))].slice(0, 200)
      : DEFAULT_MODERATION_SETTINGS.bannedWords
    const blockedExtensions = Array.isArray(body.blockedExtensions)
      ? [...new Set(body.blockedExtensions.map((e) => String(e || '').trim().toLowerCase().replace(/^\./, '')).filter(Boolean))].slice(0, 100)
      : DEFAULT_MODERATION_SETTINGS.blockedExtensions
    const maxAttachmentSizeMB = Math.min(100, Math.max(1, Number(body.maxAttachmentSizeMB) || 10))
    const nextSettings = { bannedWords, maxAttachmentSizeMB, blockedExtensions }

    await pool.execute(
      `INSERT INTO admin_platform_settings (setting_key, setting_value, updated_by)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      ['moderation', JSON.stringify(nextSettings), request.user.id],
    )
    void logAdminAction(request.user, 'update_moderation', 'system', 'moderation', nextSettings, request)
    response.json({ message: 'Đã lưu cấu hình kiểm duyệt!', settings: nextSettings })
  } catch (error) {
    next(error)
  }
}

async function getAdminSystemSettings(_request, response, next) {
  try {
    await ensurePlatformSettingsTable()
    const [rows] = await pool.execute(
      'SELECT setting_value FROM admin_platform_settings WHERE setting_key = ? LIMIT 1',
      ['system'],
    )
    const raw = rows[0]?.setting_value
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    response.json({
      settings: {
        ...DEFAULT_SYSTEM_SETTINGS,
        ...(parsed && typeof parsed === 'object' ? parsed : {}),
      },
    })
  } catch (error) {
    next(error)
  }
}

async function updateAdminSystemSettings(request, response, next) {
  try {
    await ensurePlatformSettingsTable()
    const body = request.body || {}
    const nextSettings = {
      maintenanceMode: Boolean(body.maintenanceMode),
      allowRegistration: body.allowRegistration === undefined ? true : Boolean(body.allowRegistration),
      autoModeration: body.autoModeration === undefined ? true : Boolean(body.autoModeration),
    }
    await pool.execute(
      `INSERT INTO admin_platform_settings (setting_key, setting_value, updated_by)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      ['system', JSON.stringify(nextSettings), request.user.id],
    )
    void logAdminAction(request.user, 'update_settings', 'system', 'system', nextSettings, request)
    response.json({ message: 'Đã lưu cấu hình hệ thống!', settings: nextSettings })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  createAdminUser,
  deleteAdminUser,
  getAdminStats,
  getAdminUsers,
  getAdminUserDetails,
  getAdminAuditLogs,
  getAdminSystemSettings,
  getMessageReports,
  getModerationSettings,
  lockAdminUser,
  unlockAdminUser,
  updateAdminSystemSettings,
  updateMessageReport,
  updateModerationSettings,
  updateAdminUser,
}
