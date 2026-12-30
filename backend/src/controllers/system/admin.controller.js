const { pool } = require('../../config/db')
const logger = require('../../utils/logger')
const { emitBroadcast } = require('../../realtime/socket')
const {
  MAX_PAGE_SIZE,
  escapeLike,
  fillDays,
  toPositiveInteger,
} = require('../../services/admin/adminFormatters.service')
const { normalizeSearchQuery } = require('../../utils/searchNormalization')
const {
  ensureAdminAuditLogsTable,
  ensureMessageReportsTable,
  logAdminAction,
} = require('../../services/admin/adminAudit.service')

const ADMIN_STATS_CACHE_TTL_MS = 45_000
const adminStatsCache = new Map()

function invalidateAdminStatsCache() {
  adminStatsCache.clear()
}

async function getAdminStats(request, response, next) {
  try {
    await ensureMessageReportsTable()

    const timeFilter = String(request.query?.timeFilter || '30days').toLowerCase()
    const normalizedFilter = timeFilter === '7days' || timeFilter === 'all' ? timeFilter : '30days'
    const forceRefresh = String(request.query?.refresh || '') === '1'
    const cached = !forceRefresh ? adminStatsCache.get(normalizedFilter) : null
    if (cached && cached.expiresAt > Date.now()) {
      return response.json(cached.payload)
    }

    let numDays = 30
    let intervalDays = 29

    if (normalizedFilter === '7days') {
      numDays = 7
      intervalDays = 6
    } else if (normalizedFilter === 'all') {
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
          (SELECT COUNT(*) FROM user_reports WHERE status = 'pending') AS pending_user_reports,
          (SELECT COUNT(*) FROM support_tickets WHERE status IN ('open', 'in_progress')) AS open_support_tickets`,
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
    const openSupportTickets = Number(alerts.open_support_tickets || 0)

    let pendingContentReports = 0
    try {
      const [contentReportAlertRows] = await pool.execute(
        `SELECT COUNT(*) AS pending_content_reports FROM content_reports WHERE status = 'pending'`,
      )
      pendingContentReports = Number(contentReportAlertRows?.[0]?.pending_content_reports || 0)
    } catch {
      pendingContentReports = 0
    }

    let subscriptionStats = {
      planDistribution: [],
      activePaidSubscriptions: 0,
      activePromotions: 0,
      totalRevenueVnd: 0,
    }
    try {
      const [[planRows], [activeSubRows], [promoRows], [revenueRows]] = await Promise.all([
        pool.execute(
          `SELECT COALESCE(plan_tier, 'free') AS tier, COUNT(*) AS total
           FROM users
           WHERE deleted_at IS NULL
           GROUP BY COALESCE(plan_tier, 'free')`,
        ),
        pool.execute(
          `SELECT COUNT(*) AS total
           FROM user_subscriptions
           WHERE status = 'active' AND plan_tier IN ('plus', 'pro')`,
        ),
        pool.execute(
          `SELECT COUNT(*) AS total
           FROM subscription_promotions
           WHERE is_active = 1
             AND (starts_at IS NULL OR starts_at <= CURRENT_TIMESTAMP)
             AND (ends_at IS NULL OR ends_at >= CURRENT_TIMESTAMP)`,
        ),
        pool.execute(
          `SELECT COALESCE(SUM(amount), 0) AS total_revenue
           FROM subscription_transactions
           WHERE status = 'succeeded'`,
        ),
      ])
      subscriptionStats = {
        planDistribution: ['free', 'plus', 'pro'].map((tier) => {
          const match = (planRows || []).find((row) => String(row.tier).toLowerCase() === tier)
          return { label: tier, value: Number(match?.total || 0) }
        }),
        activePaidSubscriptions: Number(activeSubRows?.[0]?.total || 0),
        activePromotions: Number(promoRows?.[0]?.total || 0),
        totalRevenueVnd: Number(revenueRows?.[0]?.total_revenue || 0),
      }
    } catch (subError) {
      logger.error('[ADMIN_STATS] Không thể tải thống kê gói đăng ký:', subError?.message || subError)
    }

    const responsePayload = {
      stats: {
        totalUsers: Number(stats.total_users || 0),
        activeUsers: Number(stats.active_users || 0),
        suspendedUsers: Number(stats.suspended_users || 0),
        onlineUsers: Number(stats.online_users || 0),
        pendingMessageReports,
        pendingUserReports,
        pendingContentReports,
        openSupportTickets,
        alertCount: pendingMessageReports + pendingUserReports + pendingContentReports,
        subscriptionStats,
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
    }

    adminStatsCache.set(normalizedFilter, {
      expiresAt: Date.now() + ADMIN_STATS_CACHE_TTL_MS,
      payload: responsePayload,
    })

    response.json(responsePayload)
  } catch (error) {
    next(error)
  }
}

async function getAdminAuditLogs(request, response, next) {
  try {
    await ensureAdminAuditLogsTable()

    const page = toPositiveInteger(request.query?.page, 1)
    const limit = Math.min(toPositiveInteger(request.query?.limit, 20), MAX_PAGE_SIZE)
    const offset = (page - 1) * limit
    const action = typeof request.query?.action === 'string' ? request.query.action.trim().slice(0, 64) : ''
    const search = normalizeSearchQuery(request.query?.search, 100)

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

async function sendAdminAnnouncement(request, response, next) {
  try {
    await ensureAdminAuditLogsTable()
    const {
      ALLOWED_CONTENT_FORMATS,
      RICH_CONTENT_LIMITS,
      buildNotificationPlainExcerpt,
      sanitizeRichHtmlContent,
    } = require('../../utils/richNotificationContent')

    const title = String(request.body?.title || '').trim()
    const rawBody = String(request.body?.body || '').trim()
    const format = String(request.body?.format || 'plain').trim().toLowerCase()
    const audience = String(request.body?.audience || 'all').trim().toLowerCase()

    if (title.length < 3 || title.length > 140) {
      return response.status(422).json({
        message: 'Tiêu đề thông báo cần có từ 3 đến 140 ký tự',
      })
    }
    if (!ALLOWED_CONTENT_FORMATS.has(format)) {
      return response.status(422).json({
        message: 'Định dạng thông báo không hợp lệ',
      })
    }
    const maxLength = RICH_CONTENT_LIMITS[format] || RICH_CONTENT_LIMITS.plain
    if (rawBody.length < 10 || rawBody.length > maxLength) {
      return response.status(422).json({
        message: `Nội dung thông báo cần có từ 10 đến ${maxLength} ký tự`,
      })
    }
    if (!['all', 'online'].includes(audience)) {
      return response.status(422).json({
        message: 'Đối tượng nhận thông báo không hợp lệ',
      })
    }

    const storedRichBody =
      format === 'html'
        ? sanitizeRichHtmlContent(rawBody)
        : format === 'markdown'
          ? rawBody
          : null
    const excerptBody = buildNotificationPlainExcerpt(
      format === 'html' ? storedRichBody : rawBody,
      format,
      480,
    )
    if (format === 'html' && (!storedRichBody || excerptBody.length === 0)) {
      return response.status(422).json({
        message: 'Nội dung HTML không hợp lệ hoặc không có nội dung hiển thị sau khi lọc an toàn',
      })
    }

    const whereSql =
      audience === 'online'
        ? "deleted_at IS NULL AND is_active = 1 AND deactivated_at IS NULL AND presence <> 'offline'"
        : 'deleted_at IS NULL AND is_active = 1 AND deactivated_at IS NULL'

    const PAGE_SIZE = 500
    const INSERT_BATCH_SIZE = 200
    let lastUserId = 0
    let recipientCount = 0

    while (true) {
      const [rows] = await pool.execute(
        `SELECT id FROM users WHERE ${whereSql} AND id > ? ORDER BY id ASC LIMIT ${PAGE_SIZE}`,
        [lastUserId],
      )
      const batchIds = (rows || []).map((row) => Number(row.id)).filter(Boolean)
      if (batchIds.length === 0) break

      for (let i = 0; i < batchIds.length; i += INSERT_BATCH_SIZE) {
        const chunk = batchIds.slice(i, i + INSERT_BATCH_SIZE)
        const placeholders = chunk.map(() => "(?, 'system', ?, ?, ?, ?)").join(', ')
        const params = chunk.flatMap((userId) => [userId, title, excerptBody, format, storedRichBody])
        await pool.execute(
          `INSERT INTO notifications (user_id, type, title, body, content_format, rich_body) VALUES ${placeholders}`,
          params,
        )
      }

      recipientCount += batchIds.length
      lastUserId = batchIds[batchIds.length - 1]
      if (batchIds.length < PAGE_SIZE) break
    }

    if (recipientCount > 0 && typeof emitBroadcast === 'function') {
      emitBroadcast('notifications:changed', { eventType: 'system_announcement' })
    }

    await logAdminAction(
      pool,
      request.user,
      'send_announcement',
      'system',
      'broadcast',
      {
        scope: audience,
        format,
        recipientCount,
      },
    ).catch((err) => {
      logger.warn('Không thể ghi audit log send_announcement:', err?.message || err)
    })

    return response.status(201).json({
      message: `Đã gửi thông báo tới ${recipientCount} người dùng`,
      recipientCount,
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  getAdminAuditLogs,
  getAdminStats,
  invalidateAdminStatsCache,
  sendAdminAnnouncement,
}
