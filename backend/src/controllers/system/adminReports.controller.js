const { pool } = require('../../config/db')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const {
  disconnectUserSockets,
  emitToAdmins,
  emitToConversation,
} = require('../../realtime/socket')
const { sendCsvResponse } = require('../../utils/csvExport')
const { invalidateAdminStatsCache } = require('./admin.controller')
const {
  formatReporterResolutionSuffix,
  insertModerationAction,
  notifyUserSafe,
} = require('./contentReports.controller')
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

const MAX_EXPORT_ROWS = 10000
const ALLOWED_MESSAGE_REPORT_ACTIONS = new Set(['none', 'warn', 'mute', 'temp_ban', 'delete_message', 'lock_user'])
const ALLOWED_USER_REPORT_ACTIONS = new Set(['none', 'warn', 'mute', 'temp_ban', 'lock_user'])

async function loadMessageReportExtras(reportRows) {
  const attachmentsByMsg = new Map()
  const contextByMsg = new Map()
  if (!reportRows || reportRows.length === 0) {
    return { attachmentsByMsg, contextByMsg }
  }

  const messageIds = Array.from(new Set(reportRows.map((r) => Number(r.message_id)).filter((id) => Number.isSafeInteger(id) && id > 0)))
  if (messageIds.length > 0) {
    const placeholders = messageIds.map(() => '?').join(', ')
    const [attRows] = await pool.execute(
      `SELECT message_id, file_name, original_name, mime_type, storage_url, view_once
       FROM message_attachments
       WHERE message_id IN (${placeholders})
       ORDER BY id ASC`,
      messageIds,
    )
    for (const att of attRows || []) {
      const key = String(att.message_id)
      const list = attachmentsByMsg.get(key) || []
      list.push({
        fileName: att.original_name || att.file_name || 'attachment',
        mimeType: att.mime_type || '',
        url: att.view_once ? null : att.storage_url,
        viewOnce: Boolean(att.view_once),
      })
      attachmentsByMsg.set(key, list)
    }
  }

  const uniqueTargets = []
  const seenTargetKeys = new Set()
  for (const row of reportRows) {
    const convId = Number(row.conversation_id)
    const msgId = Number(row.message_id)
    if (!Number.isSafeInteger(convId) || !Number.isSafeInteger(msgId)) continue
    const key = `${convId}:${msgId}`
    if (seenTargetKeys.has(key)) continue
    seenTargetKeys.add(key)
    uniqueTargets.push({ conversationId: convId, messageId: msgId })
  }

  for (const row of reportRows) {
    contextByMsg.set(String(row.message_id), [])
  }

  if (uniqueTargets.length > 0) {
    try {
      const targetUnionSql = uniqueTargets
        .map((_, idx) =>
          idx === 0
            ? 'SELECT ? AS conversation_id, ? AS target_message_id'
            : 'UNION ALL SELECT ?, ?',
        )
        .join(' ')
      const targetParams = uniqueTargets.flatMap((t) => [t.conversationId, t.messageId])
      const [ctxRows] = await pool.execute(
        `WITH target_reports (conversation_id, target_message_id) AS (
           ${targetUnionSql}
         )
         SELECT t.target_message_id, ctx.id, ctx.sender_id, ctx.body, ctx.type, ctx.is_e2ee, ctx.deleted_at, ctx.recalled_at, ctx.created_at, ctx.sender_name
         FROM target_reports t
         INNER JOIN LATERAL (
           SELECT m.id, m.sender_id, m.body, m.type, m.is_e2ee, m.deleted_at, m.recalled_at, m.created_at, u.full_name AS sender_name
           FROM messages m
           LEFT JOIN users u ON u.id = m.sender_id
           WHERE m.conversation_id = t.conversation_id AND m.id < t.target_message_id
           ORDER BY m.id DESC
           LIMIT 2
         ) ctx ON TRUE
         UNION ALL
         SELECT t.target_message_id, ctx.id, ctx.sender_id, ctx.body, ctx.type, ctx.is_e2ee, ctx.deleted_at, ctx.recalled_at, ctx.created_at, ctx.sender_name
         FROM target_reports t
         INNER JOIN LATERAL (
           SELECT m.id, m.sender_id, m.body, m.type, m.is_e2ee, m.deleted_at, m.recalled_at, m.created_at, u.full_name AS sender_name
           FROM messages m
           LEFT JOIN users u ON u.id = m.sender_id
           WHERE m.conversation_id = t.conversation_id AND m.id > t.target_message_id
           ORDER BY m.id ASC
           LIMIT 2
         ) ctx ON TRUE`,
        targetParams,
      )
      const grouped = new Map()
      for (const m of ctxRows || []) {
        const targetKey = String(m.target_message_id)
        const list = grouped.get(targetKey) || []
        list.push(m)
        grouped.set(targetKey, list)
      }
      for (const [targetKey, rowsForTarget] of grouped.entries()) {
        const sorted = rowsForTarget
          .sort((a, b) => Number(a.id) - Number(b.id))
          .map((m) => ({
            id: String(m.id),
            senderName: m.sender_name || 'Người dùng',
            text: m.recalled_at
              ? '[Tin nhắn đã thu hồi]'
              : m.deleted_at
                ? '[Tin nhắn đã xóa]'
                : m.is_e2ee
                  ? '[Tin nhắn mã hóa đầu cuối]'
                  : String(m.body || '').slice(0, 220),
            type: m.type,
            createdAt: m.created_at,
          }))
        contextByMsg.set(targetKey, sorted)
      }
    } catch {
      // Keep empty context fallback already initialized above.
    }
  }

  return { attachmentsByMsg, contextByMsg }
}

function buildMessageReportFilters(query) {
  const status = typeof query.status === 'string' ? query.status.trim() : ''
  const search = normalizeSearchQuery(query.search, 100)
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

  return {
    whereClause: filters.length ? `WHERE ${filters.join(' AND ')}` : '',
    params,
  }
}

function buildUserReportFilters(query) {
  const status = typeof query.status === 'string' ? query.status.trim() : ''
  const search = normalizeSearchQuery(query.search, 100)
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

  return {
    whereClause: filters.length ? `WHERE ${filters.join(' AND ')}` : '',
    params,
  }
}

async function getMessageReports(request, response, next) {
  try {
    await ensureMessageReportsTable()

    const page = toPositiveInteger(request.query.page, 1)
    const limit = Math.min(toPositiveInteger(request.query.limit, 20), MAX_PAGE_SIZE)
    const offset = (page - 1) * limit
    const { whereClause, params } = buildMessageReportFilters(request.query)
    const fromClause = `FROM message_reports
      INNER JOIN messages ON messages.id = message_reports.message_id
      INNER JOIN conversations ON conversations.id = message_reports.conversation_id
      INNER JOIN users AS reporters ON reporters.id = message_reports.reporter_id
      INNER JOIN users AS reported_users ON reported_users.id = message_reports.reported_user_id`

    const [[countRows], [reportRows]] = await Promise.all([
      pool.execute(`SELECT COUNT(*) AS total ${fromClause} ${whereClause}`, params),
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
          COALESCE(conversations.title, CONCAT('Hội thoại #', conversations.id)) AS conversation_name,
          reporters.public_id AS reporter_public_id,
          reporters.full_name AS reporter_name,
          reporters.email AS reporter_email,
          reported_users.public_id AS reported_public_id,
          reported_users.full_name AS reported_name,
          reported_users.email AS reported_email,
          reported_users.avatar_url AS reported_avatar_url,
          reported_users.is_active AS reported_is_active,
          reviewers.public_id AS reviewer_public_id,
          reviewers.full_name AS reviewer_name
        ${fromClause}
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

    const { attachmentsByMsg, contextByMsg } = await loadMessageReportExtras(reportRows)
    const total = Number((countRows[0] && countRows[0].total) || 0)

    response.json({
      reports: (reportRows || []).map((row) =>
        toMessageReport(row, {
          attachments: attachmentsByMsg.get(String(row.message_id)) || [],
          contextMessages: contextByMsg.get(String(row.message_id)) || [],
        }),
      ),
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

async function applyUserModerationAction(connection, {
  adminUser,
  reportedUserId,
  actionTaken,
  reason,
  durationHours,
  sourceReportType,
  sourceReportId,
}) {
  const [targetUserRows] = await connection.execute(
    `SELECT id, role FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE`,
    [reportedUserId],
  )
  const targetUser = targetUserRows[0]
  if (!targetUser) {
    return { errorStatus: 404, errorMessage: 'Không tìm thấy tài khoản vi phạm' }
  }
  if (
    Number(targetUser.id) === Number(adminUser.id) ||
    (ROLE_RANK[targetUser.role] || 0) >= (ROLE_RANK[adminUser.role] || 0)
  ) {
    return {
      errorStatus: 403,
      errorMessage: 'Bạn không có quyền áp dụng chế tài với tài khoản có vai trò ngang hàng hoặc cao hơn',
    }
  }

  let lockedInternalUserId = null
  let expiresAt = null

  if (actionTaken === 'lock_user') {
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
  } else if (actionTaken === 'temp_ban') {
    expiresAt = await insertModerationAction(connection, {
      userId: targetUser.id,
      actionType: 'temp_ban',
      reason,
      durationHours,
      sourceReportType,
      sourceReportId,
      issuedBy: adminUser.id,
    })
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
  } else if (actionTaken === 'warn' || actionTaken === 'mute') {
    expiresAt = await insertModerationAction(connection, {
      userId: targetUser.id,
      actionType: actionTaken,
      reason,
      durationHours,
      sourceReportType,
      sourceReportId,
      issuedBy: adminUser.id,
    })
  }

  return { lockedInternalUserId, expiresAt }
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
    const durationHours = request.body?.durationHours

    if (!ALLOWED_REPORT_STATUSES.has(status) || status === 'pending') {
      return response.status(422).json({ message: 'Trạng thái báo cáo không hợp lệ' })
    }

    if (!ALLOWED_MESSAGE_REPORT_ACTIONS.has(requestedAction)) {
      return response.status(422).json({ message: 'Hành động xử lý không hợp lệ' })
    }

    const actionTaken = status === 'reviewed' && requestedAction !== 'none' ? requestedAction : null

    await ensureAdminAuditLogsTable()
    await connection.beginTransaction()
    const [existingRows] = await connection.execute(
      `SELECT id, public_id, message_id, conversation_id, reporter_id, reported_user_id, reason
       FROM message_reports
       WHERE public_id = ?
       LIMIT 1
       FOR UPDATE`,
      [reportId],
    )
    const reportRow = existingRows[0]
    if (!reportRow) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy báo cáo' })
    }

    let lockedInternalUserId = null
    let expiresAt = null
    let deletedMessageConversationId = null

    if (actionTaken === 'delete_message') {
      const [targetRows] = await connection.execute(
        `SELECT id, role FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE`,
        [reportRow.reported_user_id],
      )
      const targetUser = targetRows[0]
      if (
        targetUser &&
        Number(targetUser.id) !== Number(request.user.id) &&
        (ROLE_RANK[targetUser.role] || 0) >= (ROLE_RANK[request.user.role] || 0)
      ) {
        await connection.rollback()
        return response.status(403).json({
          message: 'Bạn không có quyền xóa tin nhắn của tài khoản ngang hàng hoặc cao hơn',
        })
      }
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
    } else if (actionTaken && ['lock_user', 'temp_ban', 'warn', 'mute'].includes(actionTaken)) {
      const modRes = await applyUserModerationAction(connection, {
        adminUser: request.user,
        reportedUserId: reportRow.reported_user_id,
        actionTaken,
        reason: resolutionNote || reportRow.reason,
        durationHours,
        sourceReportType: 'message',
        sourceReportId: reportRow.public_id,
      })
      if (modRes.errorStatus) {
        await connection.rollback()
        return response.status(modRes.errorStatus).json({ message: modRes.errorMessage })
      }
      lockedInternalUserId = modRes.lockedInternalUserId
      expiresAt = modRes.expiresAt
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
        reason: actionTaken === 'temp_ban' ? 'account_temp_banned' : 'account_locked',
        message:
          actionTaken === 'temp_ban'
            ? `Tài khoản của bạn tạm bị khóa đến ${expiresAt ? expiresAt.toLocaleString('vi-VN') : 'khi được mở lại'}.`
            : 'Tài khoản của bạn đã bị khóa sau khi Quản trị viên xử lý báo cáo vi phạm.',
      })
    }

    if (deletedMessageConversationId) {
      emitToConversation(deletedMessageConversationId, 'conversation:changed', {
        conversationId: String(deletedMessageConversationId),
        eventType: 'message:deleted',
      })
    }

    const msgActionSuffix = formatReporterResolutionSuffix(status, actionTaken, expiresAt)
    void notifyUserSafe(
      reportRow.reporter_id,
      'Cập nhật báo cáo tin nhắn',
      `Báo cáo tin nhắn của bạn ${status === 'dismissed' ? 'đã được xem xét và bác bỏ' : 'đã được quản trị viên xử lý'}.${msgActionSuffix}${resolutionNote ? ` Ghi chú: ${resolutionNote}` : ''}`,
      'message_report_resolved',
      { reportId, actionTaken },
    )

    if (actionTaken === 'warn' || actionTaken === 'mute' || actionTaken === 'delete_message') {
      const actionMsg =
        actionTaken === 'warn'
          ? 'Bạn nhận được một cảnh báo vi phạm tiêu chuẩn cộng đồng.'
          : actionTaken === 'mute'
            ? `Tài khoản của bạn tạm bị hạn chế tương tác${expiresAt ? ` đến ${expiresAt.toLocaleString('vi-VN')}` : ''}.`
            : 'Một tin nhắn của bạn đã bị xóa do vi phạm tiêu chuẩn cộng đồng.'
      void notifyUserSafe(
        reportRow.reported_user_id,
        'Thông báo kiểm duyệt',
        `${actionMsg}${resolutionNote ? ` Ghi chú: ${resolutionNote}` : ''}`,
        'moderation_action',
        { actionTaken },
      )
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
        COALESCE(conversations.title, CONCAT('Hội thoại #', conversations.id)) AS conversation_name,
        reporters.public_id AS reporter_public_id,
        reporters.full_name AS reporter_name,
        reporters.email AS reporter_email,
        reported_users.public_id AS reported_public_id,
        reported_users.full_name AS reported_name,
        reported_users.email AS reported_email,
        reported_users.avatar_url AS reported_avatar_url,
        reported_users.is_active AS reported_is_active,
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

    const { attachmentsByMsg, contextByMsg } = await loadMessageReportExtras(rows || [])
    response.json({
      message: 'Đã cập nhật báo cáo',
      report: toMessageReport(rows[0], {
        attachments: attachmentsByMsg.get(String(rows[0].message_id)) || [],
        contextMessages: contextByMsg.get(String(rows[0].message_id)) || [],
      }),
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
    const { whereClause, params } = buildUserReportFilters(request.query)
    const fromClause = `FROM user_reports
      INNER JOIN users AS reporters ON reporters.id = user_reports.reporter_id
      INNER JOIN users AS reported_users ON reported_users.id = user_reports.reported_user_id`

    const [[countRows], [reportRows]] = await Promise.all([
      pool.execute(`SELECT COUNT(*) AS total ${fromClause} ${whereClause}`, params),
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
          reported_users.avatar_url AS reported_avatar_url,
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
    const durationHours = request.body?.durationHours

    if (!reportId) {
      return response.status(400).json({ message: 'Mã báo cáo không hợp lệ' })
    }

    if (!ALLOWED_REPORT_STATUSES.has(status) || status === 'pending') {
      return response.status(422).json({ message: 'Trạng thái báo cáo không hợp lệ' })
    }

    if (!ALLOWED_USER_REPORT_ACTIONS.has(requestedAction)) {
      return response.status(422).json({ message: 'Hành động xử lý không hợp lệ' })
    }

    const actionTaken = status === 'reviewed' && requestedAction !== 'none' ? requestedAction : null

    await ensureAdminAuditLogsTable()
    await connection.beginTransaction()
    const [existingRows] = await connection.execute(
      `SELECT id, reporter_id, reported_user_id, reason FROM user_reports WHERE id = ? LIMIT 1 FOR UPDATE`,
      [reportId],
    )
    const reportRow = existingRows[0]
    if (!reportRow) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy báo cáo người dùng' })
    }

    let lockedInternalUserId = null
    let expiresAt = null
    if (actionTaken && ['lock_user', 'temp_ban', 'warn', 'mute'].includes(actionTaken)) {
      const modRes = await applyUserModerationAction(connection, {
        adminUser: request.user,
        reportedUserId: reportRow.reported_user_id,
        actionTaken,
        reason: resolutionNote || reportRow.reason,
        durationHours,
        sourceReportType: 'user',
        sourceReportId: String(reportRow.id),
      })
      if (modRes.errorStatus) {
        await connection.rollback()
        return response.status(modRes.errorStatus).json({ message: modRes.errorMessage })
      }
      lockedInternalUserId = modRes.lockedInternalUserId
      expiresAt = modRes.expiresAt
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
        reason: actionTaken === 'temp_ban' ? 'account_temp_banned' : 'account_locked',
        message:
          actionTaken === 'temp_ban'
            ? `Tài khoản của bạn tạm bị khóa đến ${expiresAt ? expiresAt.toLocaleString('vi-VN') : 'khi được mở lại'}.`
            : 'Tài khoản của bạn đã bị khóa sau khi Quản trị viên xử lý báo cáo vi phạm.',
      })
    }

    const userActionSuffix = formatReporterResolutionSuffix(status, actionTaken, expiresAt)
    void notifyUserSafe(
      reportRow.reporter_id,
      'Cập nhật báo cáo người dùng',
      `Báo cáo người dùng của bạn ${status === 'dismissed' ? 'đã được xem xét và bác bỏ' : 'đã được quản trị viên xử lý'}.${userActionSuffix}${resolutionNote ? ` Ghi chú: ${resolutionNote}` : ''}`,
      'user_report_resolved',
      { reportId: String(reportId), actionTaken },
    )

    if (actionTaken === 'warn' || actionTaken === 'mute') {
      void notifyUserSafe(
        reportRow.reported_user_id,
        'Thông báo kiểm duyệt',
        actionTaken === 'warn'
          ? `Bạn nhận được một cảnh báo vi phạm tiêu chuẩn cộng đồng.${resolutionNote ? ` Ghi chú: ${resolutionNote}` : ''}`
          : `Tài khoản của bạn tạm bị hạn chế tương tác${expiresAt ? ` đến ${expiresAt.toLocaleString('vi-VN')}` : ''}.${resolutionNote ? ` Ghi chú: ${resolutionNote}` : ''}`,
        'moderation_action',
        { actionTaken },
      )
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
        reported_users.avatar_url AS reported_avatar_url,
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
      message: 'Đã cập nhật báo cáo người dùng',
      report: toUserReport(rows[0]),
    })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    next(error)
  } finally {
    connection.release()
  }
}

async function exportMessageReportsCsv(request, response, next) {
  try {
    await ensureMessageReportsTable()
    const { whereClause, params } = buildMessageReportFilters(request.query)
    const [rows] = await pool.execute(
      `SELECT
        message_reports.public_id,
        message_reports.status,
        message_reports.reason,
        message_reports.action_taken,
        message_reports.resolution_note,
        message_reports.created_at,
        message_reports.reviewed_at,
        CASE WHEN COALESCE(messages.is_e2ee, 0) = 1 THEN '[E2EE]' ELSE messages.body END AS message_text,
        reporters.full_name AS reporter_name,
        reporters.email AS reporter_email,
        reported_users.full_name AS reported_name,
        reported_users.email AS reported_email
      FROM message_reports
      INNER JOIN messages ON messages.id = message_reports.message_id
      INNER JOIN conversations ON conversations.id = message_reports.conversation_id
      INNER JOIN users AS reporters ON reporters.id = message_reports.reporter_id
      INNER JOIN users AS reported_users ON reported_users.id = message_reports.reported_user_id
      ${whereClause}
      ORDER BY message_reports.created_at DESC, message_reports.id DESC
      LIMIT ${MAX_EXPORT_ROWS}`,
      params,
    )
    const headers = [
      'ID', 'ReportedUser', 'ReportedEmail', 'Reporter', 'ReporterEmail',
      'MessagePreview', 'Reason', 'Status', 'ActionTaken', 'ResolutionNote', 'CreatedAt', 'ReviewedAt',
    ]
    const data = (rows || []).map((r) => [
      r.public_id, r.reported_name, r.reported_email, r.reporter_name, r.reporter_email,
      String(r.message_text || '').slice(0, 200), r.reason || '', r.status,
      r.action_taken || '', r.resolution_note || '', r.created_at, r.reviewed_at || '',
    ])
    return sendCsvResponse(response, 'message_reports_export.csv', headers, data)
  } catch (error) {
    next(error)
  }
}

async function exportUserReportsCsv(request, response, next) {
  try {
    await ensureMessageReportsTable()
    const { whereClause, params } = buildUserReportFilters(request.query)
    const [rows] = await pool.execute(
      `SELECT
        user_reports.id,
        user_reports.status,
        user_reports.reason,
        user_reports.notes,
        user_reports.action_taken,
        user_reports.resolution_note,
        user_reports.created_at,
        user_reports.reviewed_at,
        reporters.full_name AS reporter_name,
        reporters.email AS reporter_email,
        reported_users.full_name AS reported_name,
        reported_users.email AS reported_email
      FROM user_reports
      INNER JOIN users AS reporters ON reporters.id = user_reports.reporter_id
      INNER JOIN users AS reported_users ON reported_users.id = user_reports.reported_user_id
      ${whereClause}
      ORDER BY user_reports.created_at DESC, user_reports.id DESC
      LIMIT ${MAX_EXPORT_ROWS}`,
      params,
    )
    const headers = [
      'ID', 'ReportedUser', 'ReportedEmail', 'Reporter', 'ReporterEmail',
      'Reason', 'Notes', 'Status', 'ActionTaken', 'ResolutionNote', 'CreatedAt', 'ReviewedAt',
    ]
    const data = (rows || []).map((r) => [
      r.id, r.reported_name, r.reported_email, r.reporter_name, r.reporter_email,
      r.reason || '', r.notes || '', r.status,
      r.action_taken || '', r.resolution_note || '', r.created_at, r.reviewed_at || '',
    ])
    return sendCsvResponse(response, 'user_reports_export.csv', headers, data)
  } catch (error) {
    next(error)
  }
}

module.exports = {
  exportMessageReportsCsv,
  exportUserReportsCsv,
  getMessageReports,
  getUserReports,
  loadMessageReportExtras,
  updateMessageReport,
  updateUserReport,
}
