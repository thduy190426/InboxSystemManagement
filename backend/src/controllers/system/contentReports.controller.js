const crypto = require('node:crypto')
const { pool } = require('../../config/db')
const logger = require('../../utils/logger')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { disconnectUserSockets, emitToAdmins, emitToUsers } = require('../../realtime/socket')
const { sendCsvResponse } = require('../../utils/csvExport')
const { normalizeSearchQuery } = require('../../utils/searchNormalization')
const {
  MAX_PAGE_SIZE,
  ROLE_RANK,
  escapeLike,
  toPositiveInteger,
} = require('../../services/admin/adminFormatters.service')
const {
  ensureAdminAuditLogsTable,
  logAdminAction,
} = require('../../services/admin/adminAudit.service')
const { invalidateAdminStatsCache } = require('./admin.controller')

const ALLOWED_TARGET_TYPES = new Set(['post', 'comment', 'story'])
const ALLOWED_CONTENT_STATUSES = new Set(['pending', 'reviewed', 'resolved', 'dismissed'])
const ALLOWED_CONTENT_ACTIONS = new Set([
  'none',
  'warn',
  'mute',
  'temp_ban',
  'delete_content',
  'lock_user',
])
const MAX_REPORT_REASON_LEN = 500
const MAX_EXPORT_ROWS = 10000

function normalizeReason(body) {
  const raw =
    typeof body?.reason === 'string'
      ? body.reason
      : typeof body?.customReason === 'string'
        ? body.customReason
        : ''
  return raw.trim().slice(0, MAX_REPORT_REASON_LEN)
}

function normalizeDurationHours(raw, fallback) {
  const parsed = Number.parseInt(String(raw ?? ''), 10)
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback
  return Math.min(parsed, 24 * 90)
}

function formatReporterResolutionSuffix(status, actionTaken, expiresAt) {
  if (status === 'dismissed') return ''
  const until = expiresAt ? ` đến ${expiresAt.toLocaleString('vi-VN')}` : ''
  switch (actionTaken) {
    case 'warn':
      return ' Hình thức xử lý: Đã cảnh báo người vi phạm.'
    case 'mute':
      return ` Hình thức xử lý: Đã hạn chế tương tác${until}.`
    case 'temp_ban':
      return ` Hình thức xử lý: Đã tạm khóa tài khoản${until}.`
    case 'delete_message':
      return ' Hình thức xử lý: Đã xóa tin nhắn vi phạm.'
    case 'delete_content':
      return ' Hình thức xử lý: Đã gỡ bỏ nội dung vi phạm.'
    case 'lock_user':
      return ' Hình thức xử lý: Đã khóa tài khoản người vi phạm.'
    default:
      return ' Hình thức xử lý: Đã ghi nhận và xử lý nội bộ.'
  }
}

async function notifyUserSafe(userId, title, body, eventType = 'report_update', extra = {}) {
  const numericId = Number(userId)
  if (!Number.isSafeInteger(numericId) || numericId <= 0) return
  try {
    const [res] = await pool.execute(
      `INSERT INTO notifications (user_id, type, title, body)
       VALUES (?, 'system', ?, ?)`,
      [numericId, String(title).slice(0, 180), String(body).slice(0, 1000)],
    )
    if (typeof emitToUsers === 'function') {
      emitToUsers([numericId], 'notifications:changed', {
        eventType,
        notificationId: res?.insertId ? String(res.insertId) : undefined,
        ...extra,
      })
    }
  } catch (err) {
    logger.warn('[CONTENT_REPORT] Failed to notify user:', err?.message || err)
  }
}

async function insertModerationAction(connection, {
  userId,
  actionType,
  reason,
  durationHours,
  sourceReportType,
  sourceReportId,
  issuedBy,
}) {
  const expiresAt =
    actionType === 'warn'
      ? null
      : new Date(Date.now() + normalizeDurationHours(durationHours, actionType === 'mute' ? 24 : 72) * 3600_000)

  await connection.execute(
    `INSERT INTO user_moderation_actions
      (user_id, action_type, reason, expires_at, source_report_type, source_report_id, issued_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      actionType,
      String(reason || 'Vi phạm tiêu chuẩn cộng đồng').slice(0, 500),
      expiresAt,
      sourceReportType || null,
      sourceReportId ? String(sourceReportId).slice(0, 64) : null,
      issuedBy || null,
    ],
  )
  return expiresAt
}

async function submitContentReport({
  targetType,
  targetId,
  reporterId,
  reportedUserId,
  reason,
  response,
}) {
  if (!reason || reason.length < 2) {
    return response.status(422).json({ message: 'Vui lòng nhập lý do báo cáo' })
  }
  if (Number(reportedUserId) === Number(reporterId)) {
    return response.status(400).json({ message: 'Bạn không thể tự báo cáo nội dung của chính mình' })
  }

  const publicId = crypto.randomUUID()
  try {
    await pool.execute(
      `INSERT INTO content_reports (public_id, target_type, target_id, reporter_id, reported_user_id, reason, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
      [publicId, targetType, String(targetId), reporterId, reportedUserId, reason],
    )
  } catch (err) {
    if (err && err.code === 'ER_DUP_ENTRY') {
      return response.status(409).json({ message: 'Bạn đã báo cáo nội dung này trước đó' })
    }
    throw err
  }

  invalidateAdminStatsCache?.()
  emitToAdmins?.('admin:alerts-changed', { source: 'content_report', targetType })

  return response.status(201).json({
    message: 'Đã gửi báo cáo thành công',
    reportId: publicId,
    targetType,
    targetId: String(targetId),
  })
}

async function reportPost(request, response, next) {
  try {
    const postId = String(request.params.postId || '').trim()
    const reason = normalizeReason(request.body)
    if (!postId) {
      return response.status(400).json({ message: 'Mã bài viết không hợp lệ' })
    }

    const [rows] = await pool.execute(
      `SELECT id, user_id FROM profile_posts WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
      [postId],
    )
    const post = rows[0]
    if (!post) {
      return response.status(404).json({ message: 'Không tìm thấy bài viết' })
    }

    return await submitContentReport({
      targetType: 'post',
      targetId: post.id,
      reporterId: request.user.id,
      reportedUserId: post.user_id,
      reason,
      response,
    })
  } catch (error) {
    next(error)
  }
}

async function reportPostMedia(request, response, next) {
  try {
    const { resolveAccessiblePostMedia } = require('../core/postMediaInteraction.controller')
    const postId = String(request.params.postId || '').trim()
    const rawMediaId = request.params.mediaId
    const baseReason = normalizeReason(request.body)
    if (!postId || !rawMediaId) {
      return response.status(400).json({ message: 'Mã bài viết hoặc hình ảnh không hợp lệ' })
    }

    const check = await resolveAccessiblePostMedia(request.user, postId, rawMediaId)
    if (!check.ok) {
      return response.status(check.statusCode).json({
        code: check.code,
        message: check.message,
      })
    }

    const mediaNumber = Number(check.media.order_index || 0) + 1
    const prefix = `[Media #${mediaNumber} · ID ${check.media.id}] `
    const scopedReason = `${prefix}${baseReason}`.slice(0, MAX_REPORT_REASON_LEN)

    return await submitContentReport({
      targetType: 'post',
      targetId: check.post.id,
      reporterId: request.user.id,
      reportedUserId: check.post.user_id,
      reason: scopedReason,
      response,
    })
  } catch (error) {
    next(error)
  }
}

async function reportPostComment(request, response, next) {
  try {
    const postId = String(request.params.postId || '').trim()
    const commentId = String(request.params.commentId || '').trim()
    const reason = normalizeReason(request.body)
    if (!postId || !commentId) {
      return response.status(400).json({ message: 'Mã bình luận không hợp lệ' })
    }

    const [rows] = await pool.execute(
      `SELECT id, user_id FROM profile_post_comments
       WHERE id = ? AND post_id = ? AND deleted_at IS NULL
       LIMIT 1`,
      [commentId, postId],
    )
    const comment = rows[0]
    if (!comment) {
      return response.status(404).json({ message: 'Không tìm thấy bình luận' })
    }

    return await submitContentReport({
      targetType: 'comment',
      targetId: comment.id,
      reporterId: request.user.id,
      reportedUserId: comment.user_id,
      reason,
      response,
    })
  } catch (error) {
    next(error)
  }
}

async function reportStory(request, response, next) {
  try {
    const storyId = String(request.params.id || '').trim()
    const reason = normalizeReason(request.body)
    if (!storyId) {
      return response.status(400).json({ message: 'Mã tin không hợp lệ' })
    }

    const [rows] = await pool.execute(
      `SELECT id, user_id FROM stories WHERE id = ? LIMIT 1`,
      [storyId],
    )
    const story = rows[0]
    if (!story) {
      return response.status(404).json({ message: 'Không tìm thấy tin' })
    }

    return await submitContentReport({
      targetType: 'story',
      targetId: story.id,
      reporterId: request.user.id,
      reportedUserId: story.user_id,
      reason,
      response,
    })
  } catch (error) {
    next(error)
  }
}

async function loadTargetPreviews(rows) {
  const postIds = []
  const commentIds = []
  const storyIds = []

  for (const row of rows) {
    if (row.target_type === 'post') postIds.push(row.target_id)
    else if (row.target_type === 'comment') commentIds.push(row.target_id)
    else if (row.target_type === 'story') storyIds.push(row.target_id)
  }

  const previews = new Map()
  const tasks = []

  if (postIds.length) {
    const ph = postIds.map(() => '?').join(', ')
    tasks.push(
      pool
        .execute(`SELECT id, content, deleted_at FROM profile_posts WHERE id IN (${ph})`, postIds)
        .then(([items]) => {
          for (const item of items || []) {
            previews.set(`post:${item.id}`, {
              text: String(item.content || '').slice(0, 280),
              deleted: Boolean(item.deleted_at),
            })
          }
        }),
    )
  }

  if (commentIds.length) {
    const ph = commentIds.map(() => '?').join(', ')
    tasks.push(
      pool
        .execute(
          `SELECT id, post_id, content, deleted_at FROM profile_post_comments WHERE id IN (${ph})`,
          commentIds,
        )
        .then(([items]) => {
          for (const item of items || []) {
            previews.set(`comment:${item.id}`, {
              text: String(item.content || '').slice(0, 280),
              postId: String(item.post_id),
              deleted: Boolean(item.deleted_at),
            })
          }
        }),
    )
  }

function formatStoryPreviewText(rawTextContent) {
  const raw = typeof rawTextContent === 'string' ? rawTextContent.trim() : ''
  if (!raw) return ''
  if (!raw.startsWith('{')) {
    return raw.slice(0, 280)
  }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 2) {
      return raw.slice(0, 280)
    }
    const parts = []
    if (typeof parsed.caption === 'string' && parsed.caption.trim()) {
      parts.push(parsed.caption.trim())
    }
    if (Array.isArray(parsed.overlays)) {
      const overlayTexts = parsed.overlays
        .map((item) => (typeof item?.text === 'string' ? item.text.trim() : ''))
        .filter(Boolean)
      if (overlayTexts.length) {
        parts.push(overlayTexts.join(' · '))
      }
    }
    const musicTitle = typeof parsed.music?.title === 'string' ? parsed.music.title.trim() : ''
    const musicArtist = typeof parsed.music?.artist === 'string' ? parsed.music.artist.trim() : ''
    if (musicTitle || musicArtist) {
      const musicLabel = [musicTitle, musicArtist].filter(Boolean).join(' — ')
      parts.push(`♪ ${musicLabel}`)
    }
    return parts.join('\n').slice(0, 280)
  } catch {
    return raw.slice(0, 280)
  }
}

  if (storyIds.length) {
    const ph = storyIds.map(() => '?').join(', ')
    tasks.push(
      pool
        .execute(`SELECT id, text_content, media_url, media_type FROM stories WHERE id IN (${ph})`, storyIds)
        .then(([items]) => {
          for (const item of items || []) {
            previews.set(`story:${item.id}`, {
              text: formatStoryPreviewText(item.text_content),
              mediaUrl: item.media_url || null,
              mediaType: item.media_type || null,
              deleted: false,
            })
          }
        }),
    )
  }

  await Promise.all(tasks)
  return previews
}

function toContentReportDto(row, previews) {
  const preview = previews?.get(`${row.target_type}:${row.target_id}`) || {
    text: '',
    deleted: true,
  }
  return {
    id: row.public_id,
    targetType: row.target_type,
    targetId: String(row.target_id),
    targetPreview: preview.text || '',
    targetMediaUrl: preview.mediaUrl || null,
    targetMediaType: preview.mediaType || null,
    targetPostId: preview.postId || null,
    targetDeleted: Boolean(preview.deleted),
    reason: row.reason,
    status: row.status,
    actionTaken: row.action_taken || null,
    resolutionNote: row.admin_note || null,
    reporter: {
      id: row.reporter_public_id,
      name: row.reporter_name,
      email: row.reporter_email,
    },
    reportedUser: {
      id: row.reported_public_id,
      name: row.reported_name,
      email: row.reported_email,
      avatarUrl: row.reported_avatar_url || null,
      isActive: row.reported_is_active === undefined ? true : Boolean(row.reported_is_active),
    },
    reviewedBy: row.reviewer_public_id
      ? {
          id: row.reviewer_public_id,
          name: row.reviewer_name,
        }
      : null,
    reviewedAt: row.resolved_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function buildContentReportFilter(query) {
  const status = typeof query.status === 'string' ? query.status.trim() : ''
  const targetType = typeof query.targetType === 'string' ? query.targetType.trim() : ''
  const search = normalizeSearchQuery(query.search, 100)
  const filters = []
  const params = []

  if (status && ALLOWED_CONTENT_STATUSES.has(status)) {
    if (status === 'reviewed') {
      filters.push("cr.status IN ('reviewed', 'resolved')")
    } else {
      filters.push('cr.status = ?')
      params.push(status)
    }
  }
  if (targetType && ALLOWED_TARGET_TYPES.has(targetType)) {
    filters.push('cr.target_type = ?')
    params.push(targetType)
  }
  if (search) {
    const term = `%${escapeLike(search)}%`
    filters.push(
      `(
        reporters.full_name LIKE ? ESCAPE '\\\\'
        OR reporters.email LIKE ? ESCAPE '\\\\'
        OR reported_users.full_name LIKE ? ESCAPE '\\\\'
        OR reported_users.email LIKE ? ESCAPE '\\\\'
        OR cr.reason LIKE ? ESCAPE '\\\\'
      )`,
    )
    params.push(term, term, term, term, term)
  }

  return {
    whereClause: filters.length ? `WHERE ${filters.join(' AND ')}` : '',
    params,
  }
}

async function getContentReports(request, response, next) {
  try {
    const page = toPositiveInteger(request.query.page, 1)
    const limit = Math.min(toPositiveInteger(request.query.limit, 20), MAX_PAGE_SIZE)
    const offset = (page - 1) * limit
    const { whereClause, params } = buildContentReportFilter(request.query)

    const fromClause = `FROM content_reports AS cr
      INNER JOIN users AS reporters ON reporters.id = cr.reporter_id
      INNER JOIN users AS reported_users ON reported_users.id = cr.reported_user_id`

    const [[countRows], [rows]] = await Promise.all([
      pool.execute(`SELECT COUNT(*) AS total ${fromClause} ${whereClause}`, params),
      pool.execute(
        `SELECT
          cr.public_id,
          cr.target_type,
          cr.target_id,
          cr.reason,
          cr.status,
          cr.action_taken,
          cr.admin_note,
          cr.resolved_at,
          cr.created_at,
          cr.updated_at,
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
        LEFT JOIN users AS reviewers ON reviewers.id = cr.resolved_by
        ${whereClause}
        ORDER BY
          CASE cr.status WHEN 'pending' THEN 0 ELSE 1 END,
          cr.created_at DESC,
          cr.id DESC
        LIMIT ${limit} OFFSET ${offset}`,
        params,
      ),
    ])

    const previews = await loadTargetPreviews(rows || [])
    const total = Number(countRows[0]?.total || 0)

    response.json({
      reports: (rows || []).map((row) => toContentReportDto(row, previews)),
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

async function updateContentReport(request, response, next) {
  const connection = await pool.getConnection()
  try {
    const reportId = String(request.params.id || '').trim()
    const status = String(request.body?.status || '').trim()
    const resolutionNote =
      typeof request.body?.resolutionNote === 'string'
        ? request.body.resolutionNote.trim().slice(0, 500) || null
        : typeof request.body?.adminNote === 'string'
          ? request.body.adminNote.trim().slice(0, 500) || null
          : null
    const requestedAction = String(request.body?.action || 'none').trim()
    const durationHours = request.body?.durationHours

    if (!ALLOWED_CONTENT_STATUSES.has(status) || status === 'pending') {
      return response.status(422).json({ message: 'Trạng thái báo cáo không hợp lệ' })
    }
    if (!ALLOWED_CONTENT_ACTIONS.has(requestedAction)) {
      return response.status(422).json({ message: 'Hành động xử lý không hợp lệ' })
    }

    const actionTaken = status === 'dismissed' || requestedAction === 'none' ? null : requestedAction

    await ensureAdminAuditLogsTable()
    await connection.beginTransaction()

    const [existingRows] = await connection.execute(
      `SELECT id, public_id, target_type, target_id, reporter_id, reported_user_id, reason
       FROM content_reports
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

    let disconnectUserId = null
    let expiresAt = null
    const requiresRankCheck =
      actionTaken === 'lock_user' ||
      actionTaken === 'temp_ban' ||
      actionTaken === 'mute' ||
      actionTaken === 'warn' ||
      actionTaken === 'delete_content'

    if (requiresRankCheck) {
      const [targetRows] = await connection.execute(
        `SELECT id, role FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE`,
        [reportRow.reported_user_id],
      )
      const targetUser = targetRows[0]
      if (!targetUser) {
        await connection.rollback()
        return response.status(404).json({ message: 'Không tìm thấy tài khoản vi phạm' })
      }
      if (
        Number(targetUser.id) === Number(request.user.id) ||
        (ROLE_RANK[targetUser.role] || 0) >= (ROLE_RANK[request.user.role] || 0)
      ) {
        await connection.rollback()
        return response.status(403).json({
          message: 'Bạn không có quyền áp dụng chế tài với tài khoản ngang hàng hoặc cao hơn',
        })
      }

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
        disconnectUserId = targetUser.id
      } else if (actionTaken === 'temp_ban') {
        expiresAt = await insertModerationAction(connection, {
          userId: targetUser.id,
          actionType: 'temp_ban',
          reason: resolutionNote || reportRow.reason,
          durationHours,
          sourceReportType: reportRow.target_type,
          sourceReportId: reportRow.public_id,
          issuedBy: request.user.id,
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
        disconnectUserId = targetUser.id
      } else if (actionTaken === 'warn' || actionTaken === 'mute') {
        expiresAt = await insertModerationAction(connection, {
          userId: targetUser.id,
          actionType: actionTaken,
          reason: resolutionNote || reportRow.reason,
          durationHours,
          sourceReportType: reportRow.target_type,
          sourceReportId: reportRow.public_id,
          issuedBy: request.user.id,
        })
      }
    } else if (actionTaken === 'delete_content') {
      if (reportRow.target_type === 'post') {
        await connection.execute(
          `UPDATE profile_posts SET deleted_at = COALESCE(deleted_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [reportRow.target_id],
        )
      } else if (reportRow.target_type === 'comment') {
        const [commentRows] = await connection.execute(
          `SELECT post_id FROM profile_post_comments WHERE id = ? LIMIT 1`,
          [reportRow.target_id],
        )
        await connection.execute(
          `UPDATE profile_post_comments SET deleted_at = COALESCE(deleted_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [reportRow.target_id],
        )
        if (commentRows[0]?.post_id) {
          await connection.execute(
            `UPDATE profile_posts SET comments_count = (SELECT COUNT(*) FROM profile_post_comments WHERE post_id = ? AND deleted_at IS NULL) WHERE id = ?`,
            [commentRows[0].post_id, commentRows[0].post_id],
          )
        }
      } else if (reportRow.target_type === 'story') {
        await connection.execute(`DELETE FROM stories WHERE id = ?`, [reportRow.target_id])
      }
    }

    await connection.execute(
      `UPDATE content_reports
       SET status = ?,
           resolved_by = ?,
           resolved_at = CURRENT_TIMESTAMP,
           admin_note = COALESCE(?, admin_note),
           action_taken = CASE WHEN ? = 'dismissed' THEN NULL ELSE COALESCE(?, action_taken) END,
           updated_at = CURRENT_TIMESTAMP
       WHERE public_id = ?`,
      [status, request.user.id, resolutionNote, status, actionTaken, reportId],
    )

    await logAdminAction(connection, request.user, 'resolve_content_report', 'content_report', reportId, {
      status,
      actionTaken,
    })
    await connection.commit()

    if (disconnectUserId) {
      invalidateUserSessionCache(disconnectUserId)
      void disconnectUserSockets([disconnectUserId], {
        reason: actionTaken === 'temp_ban' ? 'account_temp_banned' : 'account_locked',
        message:
          actionTaken === 'temp_ban'
            ? `Tài khoản của bạn tạm bị khóa đến ${expiresAt ? expiresAt.toLocaleString('vi-VN') : 'khi được mở lại'}.`
            : 'Tài khoản của bạn đã bị khóa sau khi Quản trị viên xử lý báo cáo vi phạm.',
      })
    }

    const reporterLabel =
      status === 'dismissed' ? 'đã được xem xét và bác bỏ' : 'đã được quản trị viên xử lý'
    const actionSuffix = formatReporterResolutionSuffix(status, actionTaken, expiresAt)
    void notifyUserSafe(
      reportRow.reporter_id,
      'Cập nhật báo cáo nội dung',
      `Báo cáo của bạn về một ${reportRow.target_type} ${reporterLabel}.${actionSuffix}${resolutionNote ? ` Ghi chú: ${resolutionNote}` : ''}`,
      'content_report_resolved',
      { reportId, actionTaken },
    )

    if (actionTaken === 'warn' || actionTaken === 'mute' || actionTaken === 'delete_content') {
      const targetMsgMap = {
        warn: 'Cảnh báo vi phạm tiêu chuẩn cộng đồng',
        mute: `Tài khoản tạm bị hạn chế tương tác${expiresAt ? ` đến ${expiresAt.toLocaleString('vi-VN')}` : ''}`,
        delete_content: `Một ${reportRow.target_type} của bạn đã bị gỡ bỏ do vi phạm tiêu chuẩn cộng đồng`,
      }
      void notifyUserSafe(
        reportRow.reported_user_id,
        'Thông báo kiểm duyệt',
        `${targetMsgMap[actionTaken]}.${resolutionNote ? ` Lý do: ${resolutionNote}` : ''}`,
        'moderation_action',
        { actionTaken },
      )
    }

    invalidateAdminStatsCache?.()
    emitToAdmins?.('admin:alerts-changed', { source: 'content_report' })

    const [updatedRows] = await pool.execute(
      `SELECT
        cr.public_id, cr.target_type, cr.target_id, cr.reason, cr.status,
        cr.action_taken, cr.admin_note, cr.resolved_at, cr.created_at, cr.updated_at,
        reporters.public_id AS reporter_public_id, reporters.full_name AS reporter_name, reporters.email AS reporter_email,
        reported_users.public_id AS reported_public_id, reported_users.full_name AS reported_name, reported_users.email AS reported_email, reported_users.avatar_url AS reported_avatar_url, reported_users.is_active AS reported_is_active,
        reviewers.public_id AS reviewer_public_id, reviewers.full_name AS reviewer_name
      FROM content_reports AS cr
      INNER JOIN users AS reporters ON reporters.id = cr.reporter_id
      INNER JOIN users AS reported_users ON reported_users.id = cr.reported_user_id
      LEFT JOIN users AS reviewers ON reviewers.id = cr.resolved_by
      WHERE cr.public_id = ?
      LIMIT 1`,
      [reportId],
    )
    const previews = await loadTargetPreviews(updatedRows || [])
    response.json({
      message: 'Đã cập nhật báo cáo nội dung',
      report: toContentReportDto(updatedRows[0], previews),
    })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    next(error)
  } finally {
    connection.release()
  }
}

async function exportContentReportsCsv(request, response, next) {
  try {
    const { whereClause, params } = buildContentReportFilter(request.query)
    const [rows] = await pool.execute(
      `SELECT
        cr.public_id, cr.target_type, cr.target_id, cr.reason, cr.status, cr.action_taken, cr.admin_note,
        cr.created_at, cr.resolved_at,
        reporters.full_name AS reporter_name, reporters.email AS reporter_email,
        reported_users.full_name AS reported_name, reported_users.email AS reported_email
      FROM content_reports AS cr
      INNER JOIN users AS reporters ON reporters.id = cr.reporter_id
      INNER JOIN users AS reported_users ON reported_users.id = cr.reported_user_id
      ${whereClause}
      ORDER BY cr.created_at DESC, cr.id DESC
      LIMIT ${MAX_EXPORT_ROWS}`,
      params,
    )

    const headers = [
      'ID',
      'TargetType',
      'TargetID',
      'ReportedUser',
      'ReportedEmail',
      'Reporter',
      'ReporterEmail',
      'Reason',
      'Status',
      'ActionTaken',
      'AdminNote',
      'CreatedAt',
      'ResolvedAt',
    ]
    const data = (rows || []).map((r) => [
      r.public_id,
      r.target_type,
      r.target_id,
      r.reported_name,
      r.reported_email,
      r.reporter_name,
      r.reporter_email,
      r.reason,
      r.status,
      r.action_taken || '',
      r.admin_note || '',
      r.created_at,
      r.resolved_at || '',
    ])
    return sendCsvResponse(response, 'content_reports_export.csv', headers, data)
  } catch (error) {
    next(error)
  }
}

module.exports = {
  exportContentReportsCsv,
  formatReporterResolutionSuffix,
  getContentReports,
  insertModerationAction,
  notifyUserSafe,
  reportPost,
  reportPostComment,
  reportPostMedia,
  reportStory,
  updateContentReport,
}
