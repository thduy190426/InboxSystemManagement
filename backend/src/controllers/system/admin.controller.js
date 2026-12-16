const { pool } = require('../../config/db')
const {
  MAX_PAGE_SIZE,
  escapeLike,
  fillDays,
  toPositiveInteger,
} = require('../../services/admin/adminFormatters.service')
const {
  ensureAdminAuditLogsTable,
  ensureMessageReportsTable,
} = require('../../services/admin/adminAudit.service')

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

    response.json({
      stats: {
        totalUsers: Number(stats.total_users || 0),
        activeUsers: Number(stats.active_users || 0),
        suspendedUsers: Number(stats.suspended_users || 0),
        onlineUsers: Number(stats.online_users || 0),
        pendingMessageReports,
        pendingUserReports,
        openSupportTickets,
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

module.exports = {
  getAdminAuditLogs,
  getAdminStats,
}
