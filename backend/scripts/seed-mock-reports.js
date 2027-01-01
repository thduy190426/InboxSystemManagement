/* eslint-disable no-console */
const path = require('node:path')

require(path.resolve(__dirname, '../node_modules/dotenv')).config({
  path: path.resolve(__dirname, '../.env'),
})

const { pool } = require('../src/config/db')

const MSG_REPORT_PREFIX = '7265706d-0000-4000-9000-'
const CONTENT_REPORT_PREFIX = '72657063-0000-4000-9000-'

const mrId = (n) => `${MSG_REPORT_PREFIX}${String(n).padStart(12, '0')}`
const crId = (n) => `${CONTENT_REPORT_PREFIX}${String(n).padStart(12, '0')}`

const USER_REPORTS_SEED = [
  {
    reporterId: 3,
    reportedUserId: 5,
    reason: 'Giả mạo danh tính',
    notes: 'Tài khoản thường xuyên gửi tin nhắn mạo danh ban tổ chức để mời tham gia nhóm ngoài.',
    status: 'pending',
    reviewedBy: null,
    resolutionNote: null,
    actionTaken: null,
    minutesAgo: 28,
  },
  {
    reporterId: 1,
    reportedUserId: 4,
    reason: 'Gửi tin nhắn rác / Spam',
    notes: 'Gửi nhiều lời mời kết bạn và đường dẫn quảng cáo liên tục trong thời gian ngắn.',
    status: 'pending',
    reviewedBy: null,
    resolutionNote: null,
    actionTaken: null,
    minutesAgo: 62,
  },
  {
    reporterId: 4,
    reportedUserId: 3,
    reason: 'Quấy rối hoặc xúc phạm',
    notes: 'Dùng ngôn từ công kích trong cuộc hội thoại nhóm cuối tuần.',
    status: 'pending',
    reviewedBy: null,
    resolutionNote: null,
    actionTaken: null,
    minutesAgo: 125,
  },
  {
    reporterId: 5,
    reportedUserId: 4,
    reason: 'Phát tán thông tin sai lệch',
    notes: 'Đăng thông tin khuyến mãi không chính xác gây nhầm lẫn.',
    status: 'reviewed',
    reviewedBy: 202,
    resolutionNote: 'Đã gửi cảnh cáo chính thức và yêu cầu đính chính.',
    actionTaken: 'warn',
    minutesAgo: 310,
  },
  {
    reporterId: 3,
    reportedUserId: 1,
    reason: 'Hành vi bất thường',
    notes: 'Nghi ngờ tài khoản gửi tin nhắn tự động.',
    status: 'dismissed',
    reviewedBy: 2,
    resolutionNote: 'Đã rà soát nhật ký hoạt động, không ghi nhận hành vi bất thường.',
    actionTaken: null,
    minutesAgo: 540,
  },
]

const MESSAGE_REPORTS_SEED = [
  {
    publicId: mrId(1),
    messageId: 141,
    reporterId: 3,
    reason: 'Tin nhắn spam lặp lại nhiều lần trong nhóm',
    status: 'pending',
    reviewedBy: null,
    resolutionNote: null,
    actionTaken: null,
    minutesAgo: 18,
  },
  {
    publicId: mrId(2),
    messageId: 140,
    reporterId: 1,
    reason: 'Quảng cáo dịch vụ không liên quan đến chủ đề nhóm',
    status: 'pending',
    reviewedBy: null,
    resolutionNote: null,
    actionTaken: null,
    minutesAgo: 55,
  },
  {
    publicId: mrId(3),
    messageId: 162,
    reporterId: 1,
    reason: 'Chia sẻ liên kết ngoài chưa xác minh',
    status: 'pending',
    reviewedBy: null,
    resolutionNote: null,
    actionTaken: null,
    minutesAgo: 95,
  },
  {
    publicId: mrId(4),
    messageId: 138,
    reporterId: 5,
    reason: 'Nội dung gây hiểu nhầm cho thành viên mới',
    status: 'reviewed',
    reviewedBy: 202,
    resolutionNote: 'Đã nhắc nhở người gửi kiểm tra lại nội dung trước khi chia sẻ.',
    actionTaken: 'warn',
    minutesAgo: 280,
  },
  {
    publicId: mrId(5),
    messageId: 142,
    reporterId: 1,
    reason: 'Báo cáo nhầm nội dung trò chuyện',
    status: 'dismissed',
    reviewedBy: 2,
    resolutionNote: 'Không phát hiện vi phạm tiêu chuẩn cộng đồng.',
    actionTaken: null,
    minutesAgo: 460,
  },
]

const CONTENT_REPORTS_SEED = [
  {
    publicId: crId(1),
    targetType: 'post',
    targetId: '706f7374-1111-4000-9000-000000000204',
    reporterId: 3,
    reason: 'Ảnh trong album chứa nội dung quảng cáo không được gắn nhãn',
    status: 'pending',
    resolvedBy: null,
    adminNote: null,
    actionTaken: null,
    minutesAgo: 22,
  },
  {
    publicId: crId(2),
    targetType: 'post',
    targetId: '706f7374-1111-4000-9000-000000000205',
    reporterId: 1,
    reason: 'Bài viết chia sẻ đường dẫn tải tệp ngoài hệ thống',
    status: 'pending',
    resolvedBy: null,
    adminNote: null,
    actionTaken: null,
    minutesAgo: 70,
  },
  {
    publicId: crId(3),
    targetType: 'comment',
    targetId: '636d7400-1111-4000-9000-000000000202',
    reporterId: 5,
    reason: 'Bình luận chứa từ ngữ công kích cá nhân',
    status: 'pending',
    resolvedBy: null,
    adminNote: null,
    actionTaken: null,
    minutesAgo: 108,
  },
  {
    publicId: crId(4),
    targetType: 'story',
    targetId: '249e8a54-6a35-4e23-b14d-3e21bc295347',
    reporterId: 4,
    reason: 'Tin (Story) hiển thị hình ảnh có bản quyền chưa xin phép',
    status: 'pending',
    resolvedBy: null,
    adminNote: null,
    actionTaken: null,
    minutesAgo: 145,
  },
  {
    publicId: crId(5),
    targetType: 'comment',
    targetId: '636d7400-1111-4000-9000-000000000206',
    reporterId: 1,
    reason: 'Bình luận lặp lại nội dung spam',
    status: 'resolved',
    resolvedBy: 202,
    adminNote: 'Đã xác minh và gửi cảnh cáo nhắc nhở người dùng.',
    actionTaken: 'warn',
    minutesAgo: 350,
  },
  {
    publicId: crId(6),
    targetType: 'post',
    targetId: '706f7374-1111-4000-9000-000000000206',
    reporterId: 3,
    reason: 'Báo cáo nhầm bài viết chụp ảnh đêm',
    status: 'dismissed',
    resolvedBy: 2,
    adminNote: 'Nội dung tuân thủ tiêu chuẩn cộng đồng, giữ nguyên bài viết.',
    actionTaken: null,
    minutesAgo: 610,
  },
]

function minutesAgoDate(baseMs, minutes) {
  return new Date(baseMs - minutes * 60 * 1000)
}

async function cleanMockReports() {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [mrRes] = await connection.query('DELETE FROM message_reports WHERE public_id LIKE ?', [
      `${MSG_REPORT_PREFIX}%`,
    ])
    const [crRes] = await connection.query('DELETE FROM content_reports WHERE public_id LIKE ?', [
      `${CONTENT_REPORT_PREFIX}%`,
    ])

    let deletedUserReports = 0
    for (const ur of USER_REPORTS_SEED) {
      const [urRes] = await connection.execute(
        'DELETE FROM user_reports WHERE reporter_id = ? AND reported_user_id = ? AND reason = ?',
        [ur.reporterId, ur.reportedUserId, ur.reason],
      )
      deletedUserReports += urRes.affectedRows
    }

    await connection.commit()
    console.log(
      JSON.stringify(
        {
          mode: 'clean',
          deletedMessageReports: mrRes.affectedRows,
          deletedUserReports,
          deletedContentReports: crRes.affectedRows,
        },
        null,
        2,
      ),
    )
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function seedMockReports() {
  const baseMs = Date.now()
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()

    const [users] = await connection.query('SELECT id FROM users WHERE deleted_at IS NULL')
    const userIds = new Set(users.map((u) => Number(u.id)))

    let messageReportsUpserted = 0
    for (const spec of MESSAGE_REPORTS_SEED) {
      const [msgRows] = await connection.execute(
        'SELECT id, conversation_id, sender_id FROM messages WHERE id = ? AND deleted_at IS NULL LIMIT 1',
        [spec.messageId],
      )
      const msg = msgRows[0]
      if (!msg || !msg.sender_id || !userIds.has(spec.reporterId)) continue
      const reportedUserId = Number(msg.sender_id)
      if (reportedUserId === spec.reporterId) continue

      const createdAt = minutesAgoDate(baseMs, spec.minutesAgo)
      const reviewedAt = spec.status !== 'pending' ? minutesAgoDate(baseMs, Math.max(1, spec.minutesAgo - 20)) : null
      const reviewedBy = spec.reviewedBy && userIds.has(spec.reviewedBy) ? spec.reviewedBy : null

      await connection.execute(
        `INSERT INTO message_reports (
           public_id, message_id, conversation_id, reporter_id, reported_user_id,
           reason, status, reviewed_by, reviewed_at, resolution_note, action_taken, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           reason = VALUES(reason),
           status = VALUES(status),
           reviewed_by = VALUES(reviewed_by),
           reviewed_at = VALUES(reviewed_at),
           resolution_note = VALUES(resolution_note),
           action_taken = VALUES(action_taken),
           created_at = VALUES(created_at),
           updated_at = VALUES(updated_at)`,
        [
          spec.publicId,
          msg.id,
          msg.conversation_id,
          spec.reporterId,
          reportedUserId,
          spec.reason,
          spec.status,
          reviewedBy,
          reviewedAt,
          spec.resolutionNote,
          spec.actionTaken,
          createdAt,
          reviewedAt || createdAt,
        ],
      )
      messageReportsUpserted += 1
    }

    let userReportsUpserted = 0
    for (const spec of USER_REPORTS_SEED) {
      if (!userIds.has(spec.reporterId) || !userIds.has(spec.reportedUserId)) continue
      const createdAt = minutesAgoDate(baseMs, spec.minutesAgo)
      const reviewedAt = spec.status !== 'pending' ? minutesAgoDate(baseMs, Math.max(1, spec.minutesAgo - 25)) : null
      const reviewedBy = spec.reviewedBy && userIds.has(spec.reviewedBy) ? spec.reviewedBy : null

      const [existing] = await connection.execute(
        'SELECT id FROM user_reports WHERE reporter_id = ? AND reported_user_id = ? AND reason = ? LIMIT 1',
        [spec.reporterId, spec.reportedUserId, spec.reason],
      )
      if (existing[0]) {
        await connection.execute(
          `UPDATE user_reports
           SET notes = ?, status = ?, reviewed_by = ?, reviewed_at = ?, resolution_note = ?,
               action_taken = ?, created_at = ?, updated_at = ?
           WHERE id = ?`,
          [
            spec.notes,
            spec.status,
            reviewedBy,
            reviewedAt,
            spec.resolutionNote,
            spec.actionTaken,
            createdAt,
            reviewedAt || createdAt,
            existing[0].id,
          ],
        )
      } else {
        await connection.execute(
          `INSERT INTO user_reports (
             reporter_id, reported_user_id, reason, notes, status,
             reviewed_by, reviewed_at, resolution_note, action_taken, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            spec.reporterId,
            spec.reportedUserId,
            spec.reason,
            spec.notes,
            spec.status,
            reviewedBy,
            reviewedAt,
            spec.resolutionNote,
            spec.actionTaken,
            createdAt,
            reviewedAt || createdAt,
          ],
        )
      }
      userReportsUpserted += 1
    }

    let contentReportsUpserted = 0
    for (const spec of CONTENT_REPORTS_SEED) {
      if (!userIds.has(spec.reporterId)) continue
      let targetUserId = null
      if (spec.targetType === 'post') {
        const [rows] = await connection.execute('SELECT user_id FROM profile_posts WHERE id = ? LIMIT 1', [spec.targetId])
        if (rows[0]) targetUserId = Number(rows[0].user_id)
      } else if (spec.targetType === 'comment') {
        const [rows] = await connection.execute('SELECT user_id FROM profile_post_comments WHERE id = ? LIMIT 1', [spec.targetId])
        if (rows[0]) targetUserId = Number(rows[0].user_id)
      } else if (spec.targetType === 'story') {
        const [rows] = await connection.execute('SELECT user_id FROM stories WHERE id = ? LIMIT 1', [spec.targetId])
        if (rows[0]) targetUserId = Number(rows[0].user_id)
      }
      if (!targetUserId || targetUserId === spec.reporterId) continue

      const createdAt = minutesAgoDate(baseMs, spec.minutesAgo)
      const resolvedAt = spec.status !== 'pending' ? minutesAgoDate(baseMs, Math.max(1, spec.minutesAgo - 30)) : null
      const resolvedBy = spec.resolvedBy && userIds.has(spec.resolvedBy) ? spec.resolvedBy : null

      await connection.execute(
        `INSERT INTO content_reports (
           public_id, target_type, target_id, reporter_id, reported_user_id,
           reason, status, action_taken, admin_note, resolved_by, resolved_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           reason = VALUES(reason),
           status = VALUES(status),
           action_taken = VALUES(action_taken),
           admin_note = VALUES(admin_note),
           resolved_by = VALUES(resolved_by),
           resolved_at = VALUES(resolved_at),
           created_at = VALUES(created_at),
           updated_at = VALUES(updated_at)`,
        [
          spec.publicId,
          spec.targetType,
          spec.targetId,
          spec.reporterId,
          targetUserId,
          spec.reason,
          spec.status,
          spec.actionTaken,
          spec.adminNote,
          resolvedBy,
          resolvedAt,
          createdAt,
          resolvedAt || createdAt,
        ],
      )
      contentReportsUpserted += 1
    }

    await connection.commit()
    console.log(
      JSON.stringify(
        {
          mode: 'seed',
          messageReportsUpserted,
          userReportsUpserted,
          contentReportsUpserted,
        },
        null,
        2,
      ),
    )
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function main() {
  const args = new Set(process.argv.slice(2))
  if (process.env.NODE_ENV === 'production' && !args.has('--allow-production')) {
    throw new Error('Refusing to seed mock reports when NODE_ENV=production')
  }
  if (args.has('--clean')) {
    await cleanMockReports()
  } else {
    await seedMockReports()
  }
}

main()
  .catch((error) => {
    console.error('[seed-mock-reports] Failed:', error.message)
    process.exitCode = 1
  })
  .finally(async () => {
    await pool.end().catch(() => {})
  })
