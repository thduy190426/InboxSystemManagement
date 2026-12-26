const { pool } = require('../../config/db')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const {
  disconnectUserSockets,
  emitToAdmins,
  emitToConversation,
} = require('../../realtime/socket')
const { invalidateAdminStatsCache } = require('./admin.controller')
const {
  ALLOWED_REPORT_STATUSES,
  MAX_PAGE_SIZE,
  ROLE_RANK,
  escapeLike,
  toMessageReport,
  toPositiveInteger,
  toUserReport,
} = require('../../services/admin/adminFormatters.service')
const { normalizeSearchQuery } = require('../../utils/searchNormalization')
const {
  ensureAdminAuditLogsTable,
  ensureMessageReportsTable,
  logAdminAction,
} = require('../../services/admin/adminAudit.service')

async function getMessageReports(request, response, next) {
  try {
    await ensureMessageReportsTable()

    const page = toPositiveInteger(request.query.page, 1)
    const limit = Math.min(toPositiveInteger(request.query.limit, 20), MAX_PAGE_SIZE)
    const offset = (page - 1) * limit
    const status = typeof request.query.status === 'string' ? request.query.status.trim() : ''
    const search = normalizeSearchQuery(request.query.search, 100)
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
       LIMIT 1
       FOR UPDATE`,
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
        `SELECT id, role FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE`,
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
           action_taken = CASE WHEN ? = 'dismissed' THEN NULL ELSE COALESCE(?, action_taken) END,
           updated_at = CURRENT_TIMESTAMP
       WHERE public_id = ?`,
      [status, request.user.id, resolutionNote, status, actionTaken, reportId],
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

    if (typeof invalidateAdminStatsCache === 'function') {
      invalidateAdminStatsCache()
    }
    if (typeof emitToAdmins === 'function') {
      emitToAdmins('admin:alerts-changed', { source: 'message_report' })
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
        messages.is_e2ee AS message_is_e2ee,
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
    const search = normalizeSearchQuery(request.query.search, 100)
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
      `SELECT id, reported_user_id FROM user_reports WHERE id = ? LIMIT 1 FOR UPDATE`,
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
        `SELECT id, role FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE`,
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
           action_taken = CASE WHEN ? = 'dismissed' THEN NULL ELSE COALESCE(?, action_taken) END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [status, request.user.id, resolutionNote, status, actionTaken, reportId],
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

    if (typeof invalidateAdminStatsCache === 'function') {
      invalidateAdminStatsCache()
    }
    if (typeof emitToAdmins === 'function') {
      emitToAdmins('admin:alerts-changed', { source: 'user_report' })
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

module.exports = {
  getMessageReports,
  getUserReports,
  updateMessageReport,
  updateUserReport,
}
