/* eslint-disable no-console */
const path = require('node:path')

require(path.resolve(__dirname, '../node_modules/dotenv')).config({
  path: path.resolve(__dirname, '../.env'),
})

const { pool } = require('../src/config/db')

const MOCK_TICKET_PREFIX = 'SUP-MOCK'

const MOCK_TICKETS = [
  {
    ticketCode: 'SUP-MOCK01',
    preferredUserId: 1,
    category: 'billing',
    priority: 'high',
    status: 'in_progress',
    minutesAgo: 25,
    subject: 'Hóa đơn PDF chưa hiển thị mã số thuế vừa cập nhật',
    message:
      'Mình vừa lưu thông tin VAT cho công ty trong trang Lịch sử thanh toán nhưng khi tải lại biên lai tháng trước thì chưa thấy mã số thuế hiển thị.',
    assignedTo: 2,
    repliedBy: 2,
    adminReply:
      'Đội ngũ đã kiểm tra giao dịch của bạn. Hóa đơn phát sinh trước thời điểm cập nhật VAT giữ bản chụp cũ; mình đang hỗ trợ xuất lại bản PDF mới có MST.',
    messages: [
      {
        senderRole: 'user',
        minutesAgo: 25,
        body: 'Mình vừa lưu thông tin VAT cho công ty trong trang Lịch sử thanh toán nhưng khi tải lại biên lai tháng trước thì chưa thấy mã số thuế hiển thị.',
      },
      {
        senderRole: 'admin',
        senderPreferredId: 2,
        minutesAgo: 18,
        body: 'Chào bạn, mình đã kiểm tra hồ sơ hóa đơn. Các biên lai cũ lưu thông tin tại thời điểm thanh toán. Bạn gửi giúp mình mã giao dịch cụ thể để mình đối chiếu nhé.',
      },
      {
        senderRole: 'user',
        minutesAgo: 12,
        body: 'Mã giao dịch là TXN-SANDBOX-01, nhờ admin kiểm tra và hỗ trợ cập nhật giúp mình.',
      },
      {
        senderRole: 'admin',
        senderPreferredId: 2,
        minutesAgo: 6,
        body: 'Đội ngũ đã kiểm tra giao dịch của bạn. Hóa đơn phát sinh trước thời điểm cập nhật VAT giữ bản chụp cũ; mình đang hỗ trợ xuất lại bản PDF mới có MST.',
      },
    ],
  },
  {
    ticketCode: 'SUP-MOCK02',
    preferredUserId: 3,
    category: '2fa_recovery',
    priority: 'high',
    status: 'open',
    minutesAgo: 40,
    subject: 'Không còn truy cập ứng dụng Authenticator sau khi đổi điện thoại',
    message:
      'Mình vừa đổi sang thiết bị mới và quên sao lưu khóa TOTP. Mã khôi phục cũng đã dùng hết, nhờ quản trị viên hướng dẫn xác minh danh tính để đặt lại 2FA.',
    assignedTo: null,
    repliedBy: null,
    adminReply: null,
    messages: [
      {
        senderRole: 'user',
        minutesAgo: 40,
        body: 'Mình vừa đổi sang thiết bị mới và quên sao lưu khóa TOTP. Mã khôi phục cũng đã dùng hết, nhờ quản trị viên hướng dẫn xác minh danh tính để đặt lại 2FA.',
      },
    ],
  },
  {
    ticketCode: 'SUP-MOCK03',
    preferredUserId: 4,
    category: 'e2ee_verify',
    priority: 'normal',
    status: 'open',
    minutesAgo: 75,
    subject: 'Cần hướng dẫn xác minh mã bảo mật E2EE với thiết bị laptop',
    message:
      'Khi đăng nhập trên trình duyệt laptop, tin nhắn cũ báo đang chờ xác minh khóa đầu cuối. Mình muốn hỏi cách đồng bộ khóa an toàn giữa điện thoại và web.',
    assignedTo: null,
    repliedBy: null,
    adminReply: null,
    messages: [
      {
        senderRole: 'user',
        minutesAgo: 75,
        body: 'Khi đăng nhập trên trình duyệt laptop, tin nhắn cũ báo đang chờ xác minh khóa đầu cuối. Mình muốn hỏi cách đồng bộ khóa an toàn giữa điện thoại và web.',
      },
    ],
  },
  {
    ticketCode: 'SUP-MOCK04',
    preferredUserId: 5,
    category: 'account_appeal',
    priority: 'high',
    status: 'open',
    minutesAgo: 110,
    subject: 'Kháng nghị cảnh báo đăng nhập bất thường và hạn chế bình luận',
    message:
      'Tối qua mình có dùng VPN công ty khi truy cập hệ thống nên bị tạm hạn chế bình luận. Mình cam kết tuân thủ quy tắc cộng đồng, nhờ team xem xét gỡ hạn chế.',
    assignedTo: 202,
    repliedBy: null,
    adminReply: null,
    messages: [
      {
        senderRole: 'user',
        minutesAgo: 110,
        body: 'Tối qua mình có dùng VPN công ty khi truy cập hệ thống nên bị tạm hạn chế bình luận. Mình cam kết tuân thủ quy tắc cộng đồng, nhờ team xem xét gỡ hạn chế.',
      },
    ],
  },
  {
    ticketCode: 'SUP-MOCK05',
    preferredUserId: 4,
    category: 'bug_report',
    priority: 'high',
    status: 'in_progress',
    minutesAgo: 190,
    subject: 'Trình xem album nhiều ảnh tải chậm trên mạng 3G mô phỏng',
    message:
      'Khi mở bài viết có hơn 12 ảnh ở chế độ mạng chậm, ảnh thứ 10 hiển thị nút Thử tải lại nhưng bấm lần đầu chưa load ngay mà phải bấm thêm lần nữa.',
    assignedTo: 2,
    repliedBy: 2,
    adminReply:
      'Cảm ơn bạn đã báo lỗi chi tiết. Bộ phận kỹ thuật đã tái hiện được trên DevTools và đang bổ sung cơ chế retry kèm reset trạng thái lỗi ảnh.',
    messages: [
      {
        senderRole: 'user',
        minutesAgo: 190,
        body: 'Khi mở bài viết có hơn 12 ảnh ở chế độ mạng chậm, ảnh thứ 10 hiển thị nút Thử tải lại nhưng bấm lần đầu chưa load ngay mà phải bấm thêm lần nữa.',
      },
      {
        senderRole: 'admin',
        senderPreferredId: 2,
        minutesAgo: 150,
        body: 'Cảm ơn bạn đã báo lỗi chi tiết. Bộ phận kỹ thuật đã tái hiện được trên DevTools và đang bổ sung cơ chế retry kèm reset trạng thái lỗi ảnh.',
      },
    ],
  },
  {
    ticketCode: 'SUP-MOCK06',
    preferredUserId: 1,
    category: 'bug_report',
    priority: 'normal',
    status: 'resolved',
    minutesAgo: 420,
    subject: 'Thanh tìm kiếm trên NavRail đôi khi mất khung CSS khi chuyển trang',
    message:
      'Khi vào thẳng trang cài đặt rồi mở lại thanh điều hướng, ô tìm kiếm đôi lúc hiển thị viền mặc định của trình duyệt thay vì style của hệ thống.',
    assignedTo: 2,
    repliedBy: 2,
    adminReply:
      'Lỗi do stylesheet search-redesign.css trước đây chỉ được nạp theo route Feed/Search. Hệ thống đã import trực tiếp vào GlobalSearchBar và đã khắc phục hoàn toàn.',
    messages: [
      {
        senderRole: 'user',
        minutesAgo: 420,
        body: 'Khi vào thẳng trang cài đặt rồi mở lại thanh điều hướng, ô tìm kiếm đôi lúc hiển thị viền mặc định của trình duyệt thay vì style của hệ thống.',
      },
      {
        senderRole: 'admin',
        senderPreferredId: 2,
        minutesAgo: 360,
        body: 'Lỗi do stylesheet search-redesign.css trước đây chỉ được nạp theo route Feed/Search. Hệ thống đã import trực tiếp vào GlobalSearchBar và đã khắc phục hoàn toàn.',
      },
      {
        senderRole: 'user',
        minutesAgo: 320,
        body: 'Mình kiểm tra lại trên cả trang Cài đặt và Cuộc gọi rồi, thanh tìm kiếm đã hiển thị đúng chuẩn. Cảm ơn team!',
      },
    ],
  },
  {
    ticketCode: 'SUP-MOCK07',
    preferredUserId: 3,
    category: 'other',
    priority: 'normal',
    status: 'resolved',
    minutesAgo: 980,
    subject: 'Đề xuất thêm tùy chọn xuất dữ liệu tin nhắn theo khoảng thời gian',
    message:
      'Hiện tại mục tải dữ liệu cá nhân xuất toàn bộ JSON. Nhóm mình mong muốn sau này có thêm bộ lọc chọn từ ngày đến ngày để dễ lưu trữ định kỳ.',
    assignedTo: 202,
    repliedBy: 202,
    adminReply:
      'Cảm ơn góp ý rất hữu ích của bạn. Team sản phẩm đã ghi nhận yêu cầu này vào backlog cho đợt nâng cấp xuất dữ liệu sắp tới.',
    messages: [
      {
        senderRole: 'user',
        minutesAgo: 980,
        body: 'Hiện tại mục tải dữ liệu cá nhân xuất toàn bộ JSON. Nhóm mình mong muốn sau này có thêm bộ lọc chọn từ ngày đến ngày để dễ lưu trữ định kỳ.',
      },
      {
        senderRole: 'admin',
        senderPreferredId: 202,
        minutesAgo: 840,
        body: 'Cảm ơn góp ý rất hữu ích của bạn. Team sản phẩm đã ghi nhận yêu cầu này vào backlog cho đợt nâng cấp xuất dữ liệu sắp tới.',
      },
    ],
  },
  {
    ticketCode: 'SUP-MOCK08',
    guest: {
      name: 'Phạm Minh Khoa',
      email: 'minhkhoa.guest@example.com',
    },
    category: '2fa_recovery',
    priority: 'normal',
    status: 'in_progress',
    minutesAgo: 260,
    subject: 'Khách chưa đăng nhập cần tra cứu trạng thái mở khóa 2FA',
    message:
      'Mình gửi yêu cầu từ màn hình hỗ trợ công khai vì không thể đăng nhập được vào tài khoản. Nhờ bộ phận hỗ trợ xác nhận email và gửi hướng dẫn bước tiếp theo.',
    assignedTo: 2,
    repliedBy: 2,
    adminReply:
      'Hệ thống đã tiếp nhận yêu cầu tra cứu của bạn. Bạn vui lòng kiểm tra hộp thư đến để xác nhận quyền sở hữu email trước khi đội ngũ hỗ trợ đặt lại 2FA.',
    messages: [
      {
        senderRole: 'user',
        minutesAgo: 260,
        body: 'Mình gửi yêu cầu từ màn hình hỗ trợ công khai vì không thể đăng nhập được vào tài khoản. Nhờ bộ phận hỗ trợ xác nhận email và gửi hướng dẫn bước tiếp theo.',
      },
      {
        senderRole: 'admin',
        senderPreferredId: 2,
        minutesAgo: 210,
        body: 'Hệ thống đã tiếp nhận yêu cầu tra cứu của bạn. Bạn vui lòng kiểm tra hộp thư đến để xác nhận quyền sở hữu email trước khi đội ngũ hỗ trợ đặt lại 2FA.',
      },
    ],
  },
]

function minutesAgoDate(baseMs, minutes) {
  return new Date(baseMs - minutes * 60 * 1000)
}

async function cleanMockTickets() {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [tickets] = await connection.query(
      'SELECT id FROM support_tickets WHERE ticket_code LIKE ?',
      [`${MOCK_TICKET_PREFIX}%`],
    )
    const ids = tickets.map((row) => Number(row.id)).filter((id) => Number.isSafeInteger(id) && id > 0)

    let deletedMessages = 0
    if (ids.length > 0) {
      const [msgRes] = await connection.query(
        'DELETE FROM support_ticket_messages WHERE ticket_id IN (?)',
        [ids],
      )
      deletedMessages = msgRes.affectedRows
    }

    const [delRes] = await connection.query(
      'DELETE FROM support_tickets WHERE ticket_code LIKE ?',
      [`${MOCK_TICKET_PREFIX}%`],
    )
    await connection.commit()
    console.log(
      JSON.stringify(
        {
          mode: 'clean',
          deletedTickets: delRes.affectedRows,
          deletedMessages,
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

async function seedMockTickets() {
  const baseMs = Date.now()
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()

    const [users] = await connection.query(
      `SELECT id, full_name, display_name, email, role
       FROM users
       WHERE deleted_at IS NULL
       ORDER BY id ASC`,
    )
    if (!users.length) {
      throw new Error('No users found in local database')
    }

    const userById = new Map(users.map((u) => [Number(u.id), u]))
    const fallbackUsers = users.filter((u) => u.role === 'user')
    const regularPool = fallbackUsers.length ? fallbackUsers : users
    const staffUser = users.find((u) => u.role === 'admin') || users.find((u) => u.role === 'owner') || users[0]

    const resolveRegularUser = (preferredId, index) =>
      userById.get(preferredId) || regularPool[index % regularPool.length]
    const resolveStaffId = (preferredId) => {
      if (!preferredId) return null
      const found = userById.get(preferredId)
      return found ? Number(found.id) : Number(staffUser.id)
    }

    const summary = []
    let totalMessages = 0

    for (let i = 0; i < MOCK_TICKETS.length; i += 1) {
      const spec = MOCK_TICKETS[i]
      const isGuest = Boolean(spec.guest)
      const requesterUser = isGuest ? null : resolveRegularUser(spec.preferredUserId, i)
      const userId = requesterUser ? Number(requesterUser.id) : null
      const name = isGuest ? spec.guest.name : requesterUser.full_name || requesterUser.display_name || requesterUser.email
      const email = isGuest ? spec.guest.email : requesterUser.email
      const assignedTo = resolveStaffId(spec.assignedTo)
      const repliedBy = resolveStaffId(spec.repliedBy)
      const createdAt = minutesAgoDate(baseMs, spec.minutesAgo)

      const lastAdminMsg = [...spec.messages].reverse().find((m) => m.senderRole === 'admin')
      const repliedAt = spec.adminReply && lastAdminMsg ? minutesAgoDate(baseMs, lastAdminMsg.minutesAgo) : null

      await connection.execute(
        `INSERT INTO support_tickets (
           ticket_code, user_id, name, email, category, subject, message,
           status, priority, admin_reply, replied_by, replied_at, assigned_to, created_at, closed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
         ON DUPLICATE KEY UPDATE
           user_id = VALUES(user_id),
           name = VALUES(name),
           email = VALUES(email),
           category = VALUES(category),
           subject = VALUES(subject),
           message = VALUES(message),
           status = VALUES(status),
           priority = VALUES(priority),
           admin_reply = VALUES(admin_reply),
           replied_by = VALUES(replied_by),
           replied_at = VALUES(replied_at),
           assigned_to = VALUES(assigned_to),
           created_at = VALUES(created_at),
           closed_at = NULL`,
        [
          spec.ticketCode,
          userId,
          name,
          email,
          spec.category,
          spec.subject,
          spec.message,
          spec.status,
          spec.priority,
          spec.adminReply,
          repliedBy,
          repliedAt,
          assignedTo,
          createdAt,
        ],
      )

      const [ticketRows] = await connection.execute(
        'SELECT id FROM support_tickets WHERE ticket_code = ? LIMIT 1',
        [spec.ticketCode],
      )
      const ticketId = Number(ticketRows[0].id)

      await connection.execute('DELETE FROM support_ticket_messages WHERE ticket_id = ?', [ticketId])

      for (const msg of spec.messages) {
        const senderUserId = msg.senderRole === 'admin' ? resolveStaffId(msg.senderPreferredId || staffUser.id) : userId
        const msgCreatedAt = minutesAgoDate(baseMs, msg.minutesAgo)
        await connection.execute(
          `INSERT INTO support_ticket_messages (ticket_id, sender_role, sender_user_id, body, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          [ticketId, msg.senderRole, senderUserId, msg.body, msgCreatedAt],
        )
        totalMessages += 1
      }

      summary.push({
        ticketCode: spec.ticketCode,
        userId,
        name,
        email,
        category: spec.category,
        priority: spec.priority,
        status: spec.status,
        messagesCount: spec.messages.length,
      })
    }

    await connection.commit()
    console.log(
      JSON.stringify(
        {
          mode: 'seed',
          ticketsUpserted: summary.length,
          totalMessages,
          tickets: summary,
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
    throw new Error('Refusing to seed mock support tickets when NODE_ENV=production')
  }
  if (args.has('--clean')) {
    await cleanMockTickets()
  } else {
    await seedMockTickets()
  }
}

main()
  .catch((error) => {
    console.error('[seed-mock-support-tickets] Failed:', error.message)
    process.exitCode = 1
  })
  .finally(async () => {
    await pool.end().catch(() => {})
  })
