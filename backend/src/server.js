require('dotenv').config()
const dns = require('node:dns');
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}
const http = require('http')
const app = require('./app')
const { pool, testConnection } = require('./config/db')
const { ensureConversationSchemaOnce } = require('./controllers/core/conversation.controller')
const { ensureUserProfileColumns } = require('./utils/userProfileColumns')
const { initRealtime, getIO } = require('./realtime/socket')
const { getAllowedOrigins } = require('./utils/allowedOrigins')
const logger = require('./utils/logger')

const port = Number(process.env.PORT || 4000)
const server = http.createServer(app)
let isShuttingDown = false

async function ensureOptimalIndexes() {
  const connection = await pool.getConnection()
  try {
    const indexes = [
      "ALTER TABLE notifications MODIFY COLUMN type ENUM('message', 'mention', 'reaction', 'contact_request', 'contact_accepted', 'story_reply', 'story_reaction', 'call', 'system') NOT NULL",
      'ALTER TABLE notifications ADD INDEX idx_notifications_user_created_id (user_id, created_at DESC, id DESC)',
      'ALTER TABLE users ADD INDEX idx_users_active_lookup (is_active, deleted_at, deactivated_at, created_at)',
      'ALTER TABLE users ADD FULLTEXT INDEX ft_users_search (full_name, display_name, handle)',
      'ALTER TABLE contacts ADD INDEX idx_contacts_owner_status_contact (owner_user_id, status, contact_user_id)',
      'ALTER TABLE contacts ADD INDEX idx_contacts_contact_status_created (contact_user_id, status, created_at)',
      'ALTER TABLE conversation_participants ADD INDEX idx_cp_user_conv_left (user_id, left_at, hidden_at, conversation_id)',
      'ALTER TABLE conversation_participants ADD INDEX idx_cp_user_active_conv (user_id, left_at, hidden_at, archived_at, conversation_id)',
      'ALTER TABLE conversation_participants ADD INDEX idx_cp_conv_left_user (conversation_id, left_at, user_id)',
      'ALTER TABLE messages ADD INDEX idx_messages_conv_del_created_id (conversation_id, deleted_at, created_at DESC, id DESC)',
      'ALTER TABLE messages ADD INDEX idx_messages_conv_del_id (conversation_id, deleted_at, id)',
      'ALTER TABLE messages ADD INDEX idx_messages_del_created (deleted_at, created_at)',
      'ALTER TABLE message_attachments ADD INDEX idx_msg_attachments_msg_created (message_id, created_at, id)',
      'ALTER TABLE messages ADD INDEX idx_messages_sender_conv (sender_id, conversation_id, deleted_at)',
      'ALTER TABLE admin_audit_logs ADD INDEX idx_admin_audit_target_created (target_id, created_at DESC, id DESC)',
      'ALTER TABLE user_sessions ADD INDEX idx_user_sessions_active (user_id, revoked_at, expires_at)'
    ]
    for (const sql of indexes) {
      try {
        await connection.query(sql)
      } catch (err) {
        if (err.code !== 'ER_DUP_KEYNAME' && err.code !== 'ER_DUP_FIELDNAME') {
          logger.debug('Index warning:', err.message)
        }
      }
    }
  } catch (err) {
    logger.warn('Error ensuring indexes:', err.message || err)
  } finally {
    connection.release()
  }
}

async function gracefulShutdown(signal) {
  if (isShuttingDown) return
  isShuttingDown = true
  logger.info(`Nhận tín hiệu ${signal}, đang dừng máy chủ an toàn...`)

  const forceTimer = setTimeout(() => {
    logger.error('Hết thời gian chờ dừng máy chủ an toàn, buộc thoát.')
    process.exit(1)
  }, 10000)
  if (forceTimer.unref) forceTimer.unref()

  try {
    let io = null
    try {
      io = typeof getIO === 'function' ? getIO() : null
    } catch {
      io = null
    }
    if (io) {
      await new Promise((resolve) => io.close(() => resolve()))
    }
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections()
    }
    await new Promise((resolve) => server.close(() => resolve()))
    await pool.end()
    clearTimeout(forceTimer)
    logger.info('Máy chủ đã dừng sạch sẽ.')
    process.exit(0)
  } catch (error) {
    logger.error('Lỗi khi dừng máy chủ an toàn:', error)
    process.exit(1)
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('SIGINT', () => gracefulShutdown('SIGINT'))
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection:', reason)
})
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error)
  gracefulShutdown('uncaughtException')
})

async function startServer() {
  try {
    await testConnection()
    logger.info('Kết nối cơ sở dữ liệu thành công.')
    await ensureUserProfileColumns()
    if (process.env.SKIP_STARTUP_DDL !== 'true') {
      await ensureOptimalIndexes()
      await ensureConversationSchemaOnce()
    }
    initRealtime(server, getAllowedOrigins())

    server.listen(port, () => {
      logger.info(`Máy chủ API đang chạy ở cổng http://127.0.0.1:${port}!`)
    })
  } catch (error) {
    logger.error('Khởi động máy chủ API thất bại!', error)
    process.exit(1)
  }
}

startServer()
