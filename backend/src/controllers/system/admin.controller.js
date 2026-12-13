const bcrypt = require('bcryptjs')
const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const { validateRegisterPayload } = require('../../utils/validation')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { disconnectUserSockets, emitBroadcast, emitToConversation, emitToUsers } = require('../../realtime/socket')
const {
  getModerationSettings: loadModerationSettings,
  getSystemSettings: loadSystemSettings,
  DEFAULT_MODERATION_SETTINGS,
  DEFAULT_SYSTEM_SETTINGS,
  ensurePlatformSettingsTable,
} = require('../../services/platformSettings.service')
const logger = require('../../utils/logger')

const ALLOWED_ROLES = new Set(['user', 'agent', 'admin', 'owner'])
const ROLE_RANK = { user: 1, agent: 2, admin: 3, owner: 4 }
const ALLOWED_REPORT_STATUSES = new Set(['pending', 'reviewed', 'dismissed'])
const ALLOWED_USER_STATUSES = new Set(['active', 'inactive', 'suspended'])
const ALLOWED_GENDERS = new Set(['male', 'female', 'other', 'prefer_not_to_say', 'unknown'])
const MAX_PAGE_SIZE = 100
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const messageReportsTableReady = (async () => {
  await pool.execute(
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
      resolution_note VARCHAR(500) NULL,
      action_taken VARCHAR(64) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_message_reports_public_id (public_id),
      UNIQUE KEY uq_message_reports_message_reporter (message_id, reporter_id),
      INDEX idx_message_reports_status_created (status, created_at),
      INDEX idx_message_reports_reporter (reporter_id, created_at),
      INDEX idx_message_reports_reported_user (reported_user_id, created_at)
    )`,
  )

  await pool.execute(
    `CREATE TABLE IF NOT EXISTS user_reports (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      reporter_id BIGINT UNSIGNED NOT NULL,
      reported_user_id BIGINT UNSIGNED NOT NULL,
      reason VARCHAR(120) NOT NULL,
      notes VARCHAR(500) NULL,
      status ENUM('pending', 'reviewed', 'dismissed') NOT NULL DEFAULT 'pending',
      reviewed_by BIGINT UNSIGNED NULL,
      reviewed_at DATETIME NULL,
      resolution_note VARCHAR(500) NULL,
      action_taken VARCHAR(64) NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_user_reports_reported (reported_user_id, created_at),
      INDEX idx_user_reports_status (status, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  )

  const columnAdds = [
    ['message_reports', 'resolution_note', 'ADD COLUMN resolution_note VARCHAR(500) NULL AFTER reviewed_at'],
    ['message_reports', 'action_taken', 'ADD COLUMN action_taken VARCHAR(64) NULL AFTER resolution_note'],
    ['user_reports', 'reviewed_by', 'ADD COLUMN reviewed_by BIGINT UNSIGNED NULL AFTER status'],
    ['user_reports', 'reviewed_at', 'ADD COLUMN reviewed_at DATETIME NULL AFTER reviewed_by'],
    ['user_reports', 'resolution_note', 'ADD COLUMN resolution_note VARCHAR(500) NULL AFTER reviewed_at'],
    ['user_reports', 'action_taken', 'ADD COLUMN action_taken VARCHAR(64) NULL AFTER resolution_note'],
    ['user_reports', 'updated_at', 'ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at'],
  ]

  for (const [tableName, columnName, alterClause] of columnAdds) {
    const [existing] = await pool.execute(
      `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
      [tableName, columnName],
    )
    if (!existing[0]) {
      await pool.execute(`ALTER TABLE ${tableName} ${alterClause}`)
    }
  }
})().catch((error) => {
  logger.error('Không thể đảm bảo bảng báo cáo quản trị:', error)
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
    phone: row.phone || null,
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
  const formatter = new Intl.DateTimeFormat('en-CA')
  const days = []
  const today = new Date()

  for (let index = numDays - 1; index >= 0; index -= 1) {
    const date = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - index,
    )
    const key = formatter.format(date)

    days.push({
      key,
      label: new Intl.DateTimeFormat('vi-VN', {
        day: '2-digit',
        month: '2-digit',
      }).format(date),
      value: 0,
    })
  }

  return days
}

function normalizeChartDateKey(value) {
  if (value instanceof Date) {
    return new Intl.DateTimeFormat('en-CA').format(value)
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
    resolutionNote: row.resolution_note || null,
    actionTaken: row.action_taken || null,
    messageId: String(row.message_id),
    messageText: row.message_is_e2ee ? '[Tin nhắn mã hóa đầu cuối]' : row.message_text || '',
    messageType: row.message_type,
    messageDeleted: Boolean(row.message_deleted_at),
    attachment: row.attachment_url
      ? {
          fileName: row.attachment_original_name || row.attachment_file_name || 'attachment',
          mimeType: row.attachment_mime_type || '',
          url: row.attachment_view_once ? null : row.attachment_url,
          viewOnce: Boolean(row.attachment_view_once),
        }
      : null,
    conversationId: String(row.conversation_id),
    conversationName: row.conversation_name || 'Hội thoại',
    reporter: {
      id: row.reporter_public_id,
      name: row.reporter_name,
      email: row.reporter_email,
    },
    reportedUser: {
      id: row.reported_public_id,
      name: row.reported_name,
      email: row.reported_email,
      isActive: row.reported_is_active === undefined ? true : Boolean(row.reported_is_active),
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

function toUserReport(row) {
  return {
    id: String(row.id),
    status: row.status,
    reason: row.reason,
    notes: row.notes || null,
    resolutionNote: row.resolution_note || null,
    actionTaken: row.action_taken || null,
    reporter: {
      id: row.reporter_public_id,
      name: row.reporter_name,
      email: row.reporter_email,
    },
    reportedUser: {
      id: row.reported_public_id,
      name: row.reported_name,
      email: row.reported_email,
      isActive: row.reported_is_active === undefined ? true : Boolean(row.reported_is_active),
    },
    reviewedBy: row.reviewer_public_id
      ? {
          id: row.reviewer_public_id,
          name: row.reviewer_name,
        }
      : null,
    reviewedAt: row.reviewed_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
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
      [messageReportRows],
      [userReportRows],
      [conversationRows],
    ] = await Promise.all([
      pool.execute(
        `SELECT
          COUNT(*) AS total_users,
          SUM(CASE WHEN is_active = 1 AND deleted_at IS NULL THEN 1 ELSE 0 END) AS active_users,
          SUM(CASE WHEN is_active = 0 AND deleted_at IS NULL THEN 1 ELSE 0 END) AS suspended_users,
          SUM(CASE WHEN presence <> 'offline' AND is_active = 1 AND deleted_at IS NULL THEN 1 ELSE 0 END) AS online_users
        FROM users
        WHERE deleted_at IS NULL`,
      ),
      pool.execute(
        `SELECT
          (SELECT COUNT(*) FROM message_reports WHERE status = 'pending') AS pending_message_reports,
          (SELECT COUNT(*) FROM user_reports WHERE status = 'pending') AS pending_user_reports`,
      ),
      pool.execute(
        `SELECT
          DATE(created_at) AS day_key,
          COUNT(*) AS created_users
        FROM users
        WHERE deleted_at IS NULL
          AND created_at >= CURDATE() - INTERVAL ${intervalDays} DAY
        GROUP BY DATE(created_at)
        ORDER BY DATE(created_at) ASC`,
      ),
      pool.execute(
        `SELECT
          DATE(created_at) AS day_key,
          COUNT(*) AS sent_messages
        FROM messages
        WHERE deleted_at IS NULL
          AND created_at >= CURDATE() - INTERVAL ${intervalDays} DAY
        GROUP BY DATE(created_at)
        ORDER BY DATE(created_at) ASC`,
      ),
      pool.execute(
        `SELECT role, COUNT(*) AS total
        FROM users
        WHERE deleted_at IS NULL
        GROUP BY role
        ORDER BY total DESC`,
      ),
      pool.execute(
        `SELECT status, COUNT(*) AS total
        FROM message_reports
        GROUP BY status`,
      ),
      pool.execute(
        `SELECT status, COUNT(*) AS total
        FROM user_reports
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
    const pendingMessageReports = Number(alerts.pending_message_reports || 0)
    const pendingUserReports = Number(alerts.pending_user_reports || 0)

    response.json({
      stats: {
        totalUsers: Number(stats.total_users || 0),
        activeUsers: Number(stats.active_users || 0),
        suspendedUsers: Number(stats.suspended_users || 0),
        onlineUsers: Number(stats.online_users || 0),
        pendingMessageReports,
        pendingUserReports,
        alertCount: pendingMessageReports + pendingUserReports,
        userGrowth: fillDays(userGrowthRows, 'created_users', numDays),
        messageVolume: fillDays(messageVolumeRows, 'sent_messages', numDays),
        roleDistribution: roleRows.map((row) => ({
          label: row.role,
          value: Number(row.total || 0),
        })),
        reportStatusDistribution: ['pending', 'reviewed', 'dismissed'].map((status) => {
          const msgRow = messageReportRows.find((item) => item.status === status)
          const usrRow = userReportRows.find((item) => item.status === status)

          return {
            label: status,
            value: Number(msgRow?.total || 0) + Number(usrRow?.total || 0),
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

async function getMessageReports(request, response, next) {
  try {
    await ensureMessageReportsTable()

    const page = toPositiveInteger(request.query.page, 1)
    const limit = Math.min(toPositiveInteger(request.query.limit, 20), MAX_PAGE_SIZE)
    const offset = (page - 1) * limit
    const status = typeof request.query.status === 'string' ? request.query.status.trim() : ''
    const search = typeof request.query.search === 'string' ? request.query.search.trim() : ''
    const filters = []
    const params = []

    if (status && ALLOWED_REPORT_STATUSES.has(status)) {
      filters.push('message_reports.status = ?')
      params.push(status)
    }

    if (search) {
      const term = `%${escapeLike(search)}%`
      filters.push(
        `(
          reporters.full_name LIKE ? ESCAPE '\\\\'
          OR reporters.email LIKE ? ESCAPE '\\\\'
          OR reported_users.full_name LIKE ? ESCAPE '\\\\'
          OR reported_users.email LIKE ? ESCAPE '\\\\'
          OR (COALESCE(messages.is_e2ee, 0) = 0 AND messages.body LIKE ? ESCAPE '\\\\')
          OR message_reports.reason LIKE ? ESCAPE '\\\\'
          OR conversations.title LIKE ? ESCAPE '\\\\'
        )`,
      )
      params.push(term, term, term, term, term, term, term)
    }

    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : ''
    const fromClause = `FROM message_reports
      INNER JOIN messages ON messages.id = message_reports.message_id
      INNER JOIN conversations ON conversations.id = message_reports.conversation_id
      INNER JOIN users AS reporters ON reporters.id = message_reports.reporter_id
      INNER JOIN users AS reported_users ON reported_users.id = message_reports.reported_user_id`

    const [[countRows], [reportRows]] = await Promise.all([
      pool.execute(
        `SELECT COUNT(*) AS total
        ${fromClause}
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
          message_reports.resolution_note,
          message_reports.action_taken,
          message_reports.reviewed_at,
          message_reports.created_at,
          message_reports.updated_at,
          messages.body AS message_text,
          messages.is_e2ee AS message_is_e2ee,
          messages.type AS message_type,
          messages.deleted_at AS message_deleted_at,
          ma.file_name AS attachment_file_name,
          ma.original_name AS attachment_original_name,
          ma.mime_type AS attachment_mime_type,
          ma.storage_url AS attachment_url,
          ma.view_once AS attachment_view_once,
          COALESCE(conversations.title, CONCAT('Hội thoại #', conversations.id)) AS conversation_name,
          reporters.public_id AS reporter_public_id,
          reporters.full_name AS reporter_name,
          reporters.email AS reporter_email,
          reported_users.public_id AS reported_public_id,
          reported_users.full_name AS reported_name,
          reported_users.email AS reported_email,
          reported_users.is_active AS reported_is_active,
          reviewers.public_id AS reviewer_public_id,
          reviewers.full_name AS reviewer_name
        ${fromClause}
        LEFT JOIN message_attachments AS ma ON ma.id = (
          SELECT MIN(ma2.id) FROM message_attachments AS ma2 WHERE ma2.message_id = messages.id
        )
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
  const connection = await pool.getConnection()
  try {
    await ensureMessageReportsTable()

    const reportId = String(request.params.id || '').trim()
    const status = String(request.body?.status || '').trim()
    const resolutionNote =
      typeof request.body?.resolutionNote === 'string'
        ? request.body.resolutionNote.trim().slice(0, 500) || null
        : null
    const requestedAction = String(request.body?.action || 'none').trim()
    const allowedActions = new Set(['none', 'delete_message', 'lock_user'])

    if (!ALLOWED_REPORT_STATUSES.has(status) || status === 'pending') {
      return response.status(422).json({
        message: 'Trạng thái báo cáo không hợp lệ!',
      })
    }

    if (!allowedActions.has(requestedAction)) {
      return response.status(422).json({
        message: 'Hành động xử lý không hợp lệ!',
      })
    }

    const actionTaken = status === 'reviewed' && requestedAction !== 'none' ? requestedAction : null

    await ensureAdminAuditLogsTable()
    await connection.beginTransaction()
    const [existingRows] = await connection.execute(
      `SELECT id, message_id, conversation_id, reported_user_id
       FROM message_reports
       WHERE public_id = ?
       LIMIT 1`,
      [reportId],
    )
    const reportRow = existingRows[0]
    if (!reportRow) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy báo cáo!',
      })
    }

    let lockedInternalUserId = null
    let deletedMessageConversationId = null

    if (actionTaken === 'delete_message') {
      const [msgDeleteRes] = await connection.execute(
        `UPDATE messages
         SET deleted_at = COALESCE(deleted_at, CURRENT_TIMESTAMP),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [reportRow.message_id],
      )
      if (msgDeleteRes.affectedRows) {
        deletedMessageConversationId = reportRow.conversation_id
      }
    } else if (actionTaken === 'lock_user') {
      const [targetUserRows] = await connection.execute(
        `SELECT id, role FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
        [reportRow.reported_user_id],
      )
      const targetUser = targetUserRows[0]
      if (!targetUser) {
        await connection.rollback()
        return response.status(404).json({ message: 'Không tìm thấy tài khoản vi phạm!' })
      }
      if (Number(targetUser.id) === Number(request.user.id) || (ROLE_RANK[targetUser.role] || 0) >= (ROLE_RANK[request.user.role] || 0)) {
        await connection.rollback()
        return response.status(403).json({
          message: 'Bạn không có quyền khóa tài khoản có vai trò ngang hàng hoặc cao hơn!',
        })
      }
      await connection.execute(
        `UPDATE users
         SET is_active = 0,
             presence = 'offline',
             online_since = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [targetUser.id],
      )
      await connection.execute(
        `UPDATE user_sessions
         SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ? AND revoked_at IS NULL`,
        [targetUser.id],
      )
      lockedInternalUserId = targetUser.id
    }

    await connection.execute(
      `UPDATE message_reports
       SET status = ?,
           reviewed_by = ?,
           reviewed_at = CURRENT_TIMESTAMP,
           resolution_note = COALESCE(?, resolution_note),
           action_taken = COALESCE(?, action_taken),
           updated_at = CURRENT_TIMESTAMP
       WHERE public_id = ?`,
      [status, request.user.id, resolutionNote, actionTaken, reportId],
    )

    await logAdminAction(
      connection, request.user, 'resolve_report', 'report', reportId, { status, actionTaken },
    )
    await connection.commit()

    if (lockedInternalUserId) {
      invalidateUserSessionCache(lockedInternalUserId)
      void disconnectUserSockets([lockedInternalUserId], {
        reason: 'account_locked',
        message: 'Tài khoản của bạn đã bị khóa sau khi Quản trị viên xử lý báo cáo vi phạm.',
      })
    }

    if (deletedMessageConversationId) {
      emitToConversation(deletedMessageConversationId, 'conversation:changed', {
        conversationId: String(deletedMessageConversationId),
        eventType: 'message:deleted',
      })
    }

    const [rows] = await pool.execute(
      `SELECT
        message_reports.public_id,
        message_reports.message_id,
        message_reports.conversation_id,
        message_reports.reason,
        message_reports.status,
        message_reports.resolution_note,
        message_reports.action_taken,
        message_reports.reviewed_at,
        message_reports.created_at,
        message_reports.updated_at,
        messages.body AS message_text,
        messages.type AS message_type,
        messages.deleted_at AS message_deleted_at,
        ma.file_name AS attachment_file_name,
        ma.original_name AS attachment_original_name,
        ma.mime_type AS attachment_mime_type,
        ma.storage_url AS attachment_url,
        ma.view_once AS attachment_view_once,
        COALESCE(conversations.title, CONCAT('Hội thoại #', conversations.id)) AS conversation_name,
        reporters.public_id AS reporter_public_id,
        reporters.full_name AS reporter_name,
        reporters.email AS reporter_email,
        reported_users.public_id AS reported_public_id,
        reported_users.full_name AS reported_name,
        reported_users.email AS reported_email,
        reported_users.is_active AS reported_is_active,
        reviewers.public_id AS reviewer_public_id,
        reviewers.full_name AS reviewer_name
      FROM message_reports
      INNER JOIN messages ON messages.id = message_reports.message_id
      INNER JOIN conversations ON conversations.id = message_reports.conversation_id
      INNER JOIN users AS reporters ON reporters.id = message_reports.reporter_id
      INNER JOIN users AS reported_users ON reported_users.id = message_reports.reported_user_id
      LEFT JOIN message_attachments AS ma ON ma.id = (
        SELECT MIN(ma2.id) FROM message_attachments AS ma2 WHERE ma2.message_id = messages.id
      )
      LEFT JOIN users AS reviewers ON reviewers.id = message_reports.reviewed_by
      WHERE message_reports.public_id = ?
      LIMIT 1`,
      [reportId],
    )

    response.json({
      message: 'Đã cập nhật báo cáo!',
      report: toMessageReport(rows[0]),
    })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    next(error)
  } finally {
    connection.release()
  }
}

async function getUserReports(request, response, next) {
  try {
    await ensureMessageReportsTable()

    const page = toPositiveInteger(request.query.page, 1)
    const limit = Math.min(toPositiveInteger(request.query.limit, 20), MAX_PAGE_SIZE)
    const offset = (page - 1) * limit
    const status = typeof request.query.status === 'string' ? request.query.status.trim() : ''
    const search = typeof request.query.search === 'string' ? request.query.search.trim() : ''
    const filters = []
    const params = []

    if (status && ALLOWED_REPORT_STATUSES.has(status)) {
      filters.push('user_reports.status = ?')
      params.push(status)
    }

    if (search) {
      const term = `%${escapeLike(search)}%`
      filters.push(
        `(
          reporters.full_name LIKE ? ESCAPE '\\\\'
          OR reporters.email LIKE ? ESCAPE '\\\\'
          OR reported_users.full_name LIKE ? ESCAPE '\\\\'
          OR reported_users.email LIKE ? ESCAPE '\\\\'
          OR user_reports.reason LIKE ? ESCAPE '\\\\'
          OR user_reports.notes LIKE ? ESCAPE '\\\\'
        )`,
      )
      params.push(term, term, term, term, term, term)
    }

    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : ''
    const fromClause = `FROM user_reports
      INNER JOIN users AS reporters ON reporters.id = user_reports.reporter_id
      INNER JOIN users AS reported_users ON reported_users.id = user_reports.reported_user_id`

    const [[countRows], [reportRows]] = await Promise.all([
      pool.execute(
        `SELECT COUNT(*) AS total
         ${fromClause}
         ${whereClause}`,
        params,
      ),
      pool.execute(
        `SELECT
          user_reports.id,
          user_reports.reason,
          user_reports.notes,
          user_reports.status,
          user_reports.resolution_note,
          user_reports.action_taken,
          user_reports.reviewed_at,
          user_reports.created_at,
          user_reports.updated_at,
          reporters.public_id AS reporter_public_id,
          reporters.full_name AS reporter_name,
          reporters.email AS reporter_email,
          reported_users.public_id AS reported_public_id,
          reported_users.full_name AS reported_name,
          reported_users.email AS reported_email,
          reported_users.is_active AS reported_is_active,
          reviewers.public_id AS reviewer_public_id,
          reviewers.full_name AS reviewer_name
        ${fromClause}
        LEFT JOIN users AS reviewers ON reviewers.id = user_reports.reviewed_by
        ${whereClause}
        ORDER BY
          CASE user_reports.status WHEN 'pending' THEN 0 ELSE 1 END,
          user_reports.created_at DESC,
          user_reports.id DESC
        LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
    ])

    const total = Number(countRows[0]?.total || 0)

    response.json({
      reports: reportRows.map(toUserReport),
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

async function updateUserReport(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await ensureMessageReportsTable()

    const reportId = toPositiveInteger(request.params.id, 0)
    const status = String(request.body?.status || '').trim()
    const resolutionNote =
      typeof request.body?.resolutionNote === 'string'
        ? request.body.resolutionNote.trim().slice(0, 500) || null
        : null
    const requestedAction = String(request.body?.action || 'none').trim()

    if (!reportId) {
      return response.status(400).json({ message: 'Mã báo cáo không hợp lệ!' })
    }

    if (!ALLOWED_REPORT_STATUSES.has(status) || status === 'pending') {
      return response.status(422).json({ message: 'Trạng thái báo cáo không hợp lệ!' })
    }

    if (requestedAction !== 'none' && requestedAction !== 'lock_user') {
      return response.status(422).json({ message: 'Hành động xử lý không hợp lệ!' })
    }

    const actionTaken = status === 'reviewed' && requestedAction === 'lock_user' ? 'lock_user' : null

    await ensureAdminAuditLogsTable()
    await connection.beginTransaction()
    const [existingRows] = await connection.execute(
      `SELECT id, reported_user_id FROM user_reports WHERE id = ? LIMIT 1`,
      [reportId],
    )
    const reportRow = existingRows[0]
    if (!reportRow) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy báo cáo người dùng!' })
    }

    let lockedInternalUserId = null
    if (actionTaken === 'lock_user') {
      const [targetRows] = await connection.execute(
        `SELECT id, role FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
        [reportRow.reported_user_id],
      )
      const targetUser = targetRows[0]
      if (!targetUser) {
        await connection.rollback()
        return response.status(404).json({ message: 'Không tìm thấy tài khoản vi phạm!' })
      }
      if (Number(targetUser.id) === Number(request.user.id) || (ROLE_RANK[targetUser.role] || 0) >= (ROLE_RANK[request.user.role] || 0)) {
        await connection.rollback()
        return response.status(403).json({
          message: 'Bạn không có quyền khóa tài khoản có vai trò ngang hàng hoặc cao hơn!',
        })
      }
      await connection.execute(
        `UPDATE users
         SET is_active = 0, presence = 'offline', online_since = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [targetUser.id],
      )
      await connection.execute(
        `UPDATE user_sessions
         SET revoked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ? AND revoked_at IS NULL`,
        [targetUser.id],
      )
      lockedInternalUserId = targetUser.id
    }

    await connection.execute(
      `UPDATE user_reports
       SET status = ?,
           reviewed_by = ?,
           reviewed_at = CURRENT_TIMESTAMP,
           resolution_note = COALESCE(?, resolution_note),
           action_taken = COALESCE(?, action_taken),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [status, request.user.id, resolutionNote, actionTaken, reportId],
    )

    await logAdminAction(
      connection, request.user, 'resolve_user_report', 'user_report', String(reportId), { status, actionTaken },
    )
    await connection.commit()

    if (lockedInternalUserId) {
      invalidateUserSessionCache(lockedInternalUserId)
      void disconnectUserSockets([lockedInternalUserId], {
        reason: 'account_locked',
        message: 'Tài khoản của bạn đã bị khóa sau khi Quản trị viên xử lý báo cáo vi phạm.',
      })
    }

    const [rows] = await pool.execute(
      `SELECT
        user_reports.id,
        user_reports.reason,
        user_reports.notes,
        user_reports.status,
        user_reports.resolution_note,
        user_reports.action_taken,
        user_reports.reviewed_at,
        user_reports.created_at,
        user_reports.updated_at,
        reporters.public_id AS reporter_public_id,
        reporters.full_name AS reporter_name,
        reporters.email AS reporter_email,
        reported_users.public_id AS reported_public_id,
        reported_users.full_name AS reported_name,
        reported_users.email AS reported_email,
        reported_users.is_active AS reported_is_active,
        reviewers.public_id AS reviewer_public_id,
        reviewers.full_name AS reviewer_name
      FROM user_reports
      INNER JOIN users AS reporters ON reporters.id = user_reports.reporter_id
      INNER JOIN users AS reported_users ON reported_users.id = user_reports.reported_user_id
      LEFT JOIN users AS reviewers ON reviewers.id = user_reports.reviewed_by
      WHERE user_reports.id = ?
      LIMIT 1`,
      [reportId],
    )

    response.json({
      message: 'Đã cập nhật báo cáo người dùng!',
      report: toUserReport(rows[0]),
    })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    next(error)
  } finally {
    connection.release()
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

    if (role === undefined && fullName === undefined && displayName === undefined && email === undefined && phone === undefined && gender === undefined) {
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
      const changedFields = ['role', 'fullName', 'displayName', 'email', 'phone', 'gender']
        .filter((field) => payload[field] !== undefined)
      await logAdminAction(connection, request.user, 'update_user', 'user', userId, { changedFields })
      return updatedRows
    })
    if (!rows) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }

    invalidateUserSessionCache(targetUser.id)
    if (role !== undefined && role !== targetUser.role) {
      const wasAdminLike = targetUser.role === 'admin' || targetUser.role === 'owner'
      const isNowAdminLike = role === 'admin' || role === 'owner'
      if (wasAdminLike && !isNowAdminLike) {
        emitToUsers([targetUser.id], 'auth:role-updated', { role })
      }
    }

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

async function runAdminTransaction(mutate) {
  // Keep initializer DDL outside the transaction: MySQL DDL can implicitly commit.
  await ensureAdminAuditLogsTable()
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const result = await mutate(connection)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    throw error
  } finally {
    connection.release()
  }
}

async function logAdminAction(connection, adminUser, action, targetType, targetId, details = {}) {
  const adminId = adminUser?.public_id || String(adminUser?.id || 'admin')
  // Actor/target IDs provide attribution without copying names, email, notes or IPs.
  const metadata = {}
  for (const key of ['role', 'status', 'actionTaken', 'sessionId', 'revokedCount', 'scope', 'changedFields']) {
    if (details[key] !== undefined) metadata[key] = details[key]
  }
  await connection.execute(
    `INSERT INTO admin_audit_logs (admin_id, admin_name, action, target_type, target_id, details, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [adminId, 'Admin', action, targetType, targetId ? String(targetId) : null, JSON.stringify(metadata), null],
  )
}

async function getAdminAuditLogs(request, response, next) {
  try {
    await ensureAdminAuditLogsTable()

    const page = toPositiveInteger(request.query?.page, 1)
    const limit = Math.min(toPositiveInteger(request.query?.limit, 25), MAX_PAGE_SIZE)
    const offset = (page - 1) * limit
    const action = typeof request.query?.action === 'string' ? request.query.action.trim() : ''
    const search = typeof request.query?.search === 'string' ? request.query.search.trim() : ''

    const filters = []
    const params = []

    if (action && action !== 'all') {
      filters.push('action = ?')
      params.push(action)
    }

    if (search) {
      const term = `%${escapeLike(search)}%`
      filters.push(
        `(
          admin_name LIKE ? ESCAPE '\\\\'
          OR admin_id LIKE ? ESCAPE '\\\\'
          OR action LIKE ? ESCAPE '\\\\'
          OR target_type LIKE ? ESCAPE '\\\\'
          OR target_id LIKE ? ESCAPE '\\\\'
          OR details LIKE ? ESCAPE '\\\\'
          OR ip_address LIKE ? ESCAPE '\\\\'
        )`,
      )
      params.push(term, term, term, term, term, term, term)
    }

    const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : ''

    const [[countRows], [rows]] = await Promise.all([
      pool.execute(
        `SELECT COUNT(*) AS total FROM admin_audit_logs ${whereClause}`,
        params,
      ),
      pool.execute(
        `SELECT id, admin_id, admin_name, action, target_type, target_id, details, ip_address, created_at
         FROM admin_audit_logs
         ${whereClause}
         ORDER BY created_at DESC, id DESC
         LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
    ])

    const total = Number(countRows[0]?.total || 0)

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

async function getModerationSettings(_request, response, next) {
  try {
    const [settings, systemSettings] = await Promise.all([
      loadModerationSettings(),
      loadSystemSettings(),
    ])
    response.json({
      settings: {
        ...settings,
        autoModeration: systemSettings.autoModeration,
      },
    })
  } catch (error) {
    next(error)
  }
}

// The shared save helpers publish their cache before returning. Keep these
// writes transaction-local, and refresh that cache only after the audit commits.
// Normalization must stay compatible with platformSettings.service.
function normalizeAdminSettings(settingKey, raw, fallback) {
  const source = raw && typeof raw === 'object' ? raw : {}
  if (settingKey === 'system') {
    return {
      maintenanceMode: source.maintenanceMode === undefined ? fallback.maintenanceMode : Boolean(source.maintenanceMode),
      allowRegistration: source.allowRegistration === undefined ? fallback.allowRegistration : Boolean(source.allowRegistration),
      autoModeration: source.autoModeration === undefined ? fallback.autoModeration : Boolean(source.autoModeration),
    }
  }
  const parsedSize = Number(source.maxAttachmentSizeMB)
  return {
    bannedWords: Array.isArray(source.bannedWords)
      ? [...new Set(source.bannedWords.map((word) => String(word || '').trim().toLowerCase()).filter(Boolean))].slice(0, 200)
      : [...fallback.bannedWords],
    bannedWordAction: source.bannedWordAction === 'block' || source.bannedWordAction === 'mask'
      ? source.bannedWordAction : fallback.bannedWordAction,
    maxAttachmentSizeMB: Number.isFinite(parsedSize) && parsedSize > 0
      ? Math.min(100, Math.max(1, Math.round(parsedSize))) : fallback.maxAttachmentSizeMB,
    blockedExtensions: Array.isArray(source.blockedExtensions)
      ? [...new Set(source.blockedExtensions.map((extension) => String(extension || '').trim().toLowerCase().replace(/^\./, '')).filter(Boolean))].slice(0, 100)
      : [...fallback.blockedExtensions],
  }
}

async function saveAuditedAdminSettings(request, settingKey) {
  await ensurePlatformSettingsTable()
  return runAdminTransaction(async (connection) => {
    const [rows] = await connection.execute(
      'SELECT setting_value FROM admin_platform_settings WHERE setting_key = ? LIMIT 1 FOR UPDATE',
      [settingKey],
    )
    const raw = rows[0]?.setting_value
    const parsed = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : null
    const defaults = settingKey === 'system' ? DEFAULT_SYSTEM_SETTINGS : DEFAULT_MODERATION_SETTINGS
    const current = normalizeAdminSettings(settingKey, parsed, defaults)
    const settings = normalizeAdminSettings(settingKey, request.body, current)
    await connection.execute(
      `INSERT INTO admin_platform_settings (setting_key, setting_value, updated_by)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [settingKey, JSON.stringify(settings), request.user.id],
    )
    await logAdminAction(
      connection, request.user, settingKey === 'system' ? 'update_settings' : 'update_moderation',
      'system', settingKey, { changedFields: Object.keys(settings) },
    )
    return settings
  })
}

async function updateModerationSettings(request, response, next) {
  try {
    await saveAuditedAdminSettings(request, 'moderation')
    const nextSettings = await loadModerationSettings({ bypassCache: true })
    const systemSettings = await loadSystemSettings()
    const payloadSettings = {
      ...nextSettings,
      autoModeration: systemSettings.autoModeration,
    }
    emitBroadcast('moderation:settings-updated', { settings: payloadSettings })
    response.json({ message: 'Đã lưu cấu hình kiểm duyệt!', settings: payloadSettings })
  } catch (error) {
    next(error)
  }
}

async function getAdminSystemSettings(_request, response, next) {
  try {
    const settings = await loadSystemSettings()
    response.json({ settings })
  } catch (error) {
    next(error)
  }
}

async function updateAdminSystemSettings(request, response, next) {
  try {
    await saveAuditedAdminSettings(request, 'system')
    const nextSettings = await loadSystemSettings({ bypassCache: true })
    const moderationSettings = await loadModerationSettings()
    emitBroadcast('system:settings-updated', { settings: nextSettings })
    emitBroadcast('moderation:settings-updated', {
      settings: {
        ...moderationSettings,
        autoModeration: nextSettings.autoModeration,
      },
    })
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
  getUserReports,
  lockAdminUser,
  revokeAdminUserSession,
  revokeAllAdminUserSessions,
  unlockAdminUser,
  updateAdminSystemSettings,
  updateMessageReport,
  updateModerationSettings,
  updateUserReport,
  updateAdminUser,
}
