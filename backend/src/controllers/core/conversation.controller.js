const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const {
  emitToConversation,
  emitToConversationExceptUser,
  emitToUsers,
  evictUsersFromConversation,
  joinUsersToConversation,
} = require('../../realtime/socket')
const { sendWebPushToUsers } = require('../../services/push.service')
const { applyTextModeration } = require('../../services/platformSettings.service')
const {
  ASSIGNABLE_GROUP_ROLES,
  buildRoleChangeSystemMessage,
  canManageGroup,
  canManageMemberRole,
  canRemoveGroupMember,
} = require('../../utils/groupRoles')
const {
  areUsersAcceptedFriends,
  assertTargetUserAccess,
  isPrivilegedAccountRole,
} = require('../../utils/adminAccessPolicy')
const logger = require('../../utils/logger')

const accentColors = ['#14b8a6', '#f97316', '#4f46e5', '#db2777', '#2563eb']
const typingIndicators = new Map()
const TYPING_TTL_MS = 5000
const MAX_TYPING_INDICATORS = 10000
const SCHEMA_LOCK_TIMEOUT_SECONDS = 10
const RETRYABLE_SCHEMA_ERRORS = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT', 'ER_LOCK_NOWAIT'])

const typingCleanupInterval = setInterval(() => {
  pruneTypingIndicators()
}, 30000)
if (typingCleanupInterval.unref) {
  typingCleanupInterval.unref()
}

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function executeSchemaChangeWithRetry(connection, sql, retries = 3) {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await connection.execute(sql)
    } catch (error) {
      if (!error || !RETRYABLE_SCHEMA_ERRORS.has(error.code) || attempt === retries) {
        throw error
      }

      await delay(250 * (attempt + 1))
    }
  }
}

async function withSchemaLock(lockName, callback) {
  const connection = await pool.getConnection()

  try {
    const [rows] = await connection.execute('SELECT GET_LOCK(?, ?) AS acquired', [
      lockName,
      SCHEMA_LOCK_TIMEOUT_SECONDS,
    ])

    if (Number(rows[0]?.acquired || 0) !== 1) {
      const error = new Error(`Could not acquire schema lock: ${lockName}`)
      error.code = 'SCHEMA_LOCK_TIMEOUT'
      throw error
    }

    try {
      return await callback(connection)
    } finally {
      await connection.execute('SELECT RELEASE_LOCK(?)', [lockName])
    }
  } finally {
    connection.release()
  }
}

async function ensureMessageTypeSupportsPoll() {
  await withSchemaLock('inbox_system_management:messages:type:poll', async (connection) => {
    const [columns] = await connection.execute(
      `SELECT COLUMN_TYPE AS columnType
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'messages'
         AND COLUMN_NAME = 'type'
       LIMIT 1`,
    )
    const columnType = String(columns[0]?.columnType || '')

    if (columnType.includes("'poll'")) {
      return
    }

    await executeSchemaChangeWithRetry(
      connection,
      `ALTER TABLE messages
        MODIFY type ENUM('text', 'image', 'file', 'audio', 'video', 'system', 'poll') NOT NULL DEFAULT 'text'`,
    )
  })
}
const messagePinsTableReady = pool
  .execute(
    `CREATE TABLE IF NOT EXISTS message_pins (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      message_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      conversation_id BIGINT UNSIGNED NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY unique_message_pin (message_id, user_id),
      INDEX idx_message_pins_user (user_id, created_at),
      INDEX idx_message_pins_conversation (conversation_id, created_at)
    )`,
  )
  .then(async () => {
    await withSchemaLock('inbox_system_management:message_pins:conversation_id', async (connection) => {
      try {
        await executeSchemaChangeWithRetry(
          connection,
          `ALTER TABLE message_pins
            ADD COLUMN conversation_id BIGINT UNSIGNED NULL`
        )
      } catch (error) {
        if (error && error.code === 'ER_DUP_FIELDNAME') return
        throw error
      }
    })
    await withSchemaLock('inbox_system_management:message_pins:idx_conversation', async (connection) => {
      try {
        await executeSchemaChangeWithRetry(
          connection,
          `ALTER TABLE message_pins
            ADD INDEX idx_message_pins_conversation (conversation_id, created_at)`
        )
      } catch (error) {
        if (error && error.code === 'ER_DUP_KEYNAME') return
        throw error
      }
    })
  })
  .catch((error) => {
    logger.error('Không thể đảm bảo bảng message_pins:', error)
    throw error
  })
const messageHiddenEntriesTableReady = pool
  .execute(
    `CREATE TABLE IF NOT EXISTS message_hidden_entries (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      message_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY unique_message_hidden_entry (message_id, user_id),
      INDEX idx_message_hidden_entries_user (user_id, created_at)
    )`,
  )
  .catch((error) => {
    logger.error('Không thể đảm bảo bảng message_hidden_entries:', error)
    throw error
  })
const messagePollsTablesReady = pool
  .execute(
    `CREATE TABLE IF NOT EXISTS message_polls (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      message_id BIGINT UNSIGNED NOT NULL,
      question VARCHAR(255) NOT NULL,
      allow_multiple TINYINT(1) NOT NULL DEFAULT 0,
      is_closed TINYINT(1) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_message_polls_message (message_id)
    )`,
  )
  .catch((error) => {
    logger.error('Không thể đảm bảo loại tin nhắn khảo sát:', error)
    throw error
  })
  .then(async () => {
    await pool.execute(
      `CREATE TABLE IF NOT EXISTS message_poll_options (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        poll_id BIGINT UNSIGNED NOT NULL,
        option_text VARCHAR(120) NOT NULL,
        position INT UNSIGNED NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_message_poll_options_poll (poll_id, position)
      )`,
    )
    await pool.execute(
      `CREATE TABLE IF NOT EXISTS message_poll_votes (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        option_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_message_poll_votes_option_user (option_id, user_id),
        INDEX idx_message_poll_votes_user (user_id, created_at)
      )`,
    )
  })
  .catch((error) => {
    logger.error('Không thể đảm bảo bảng khảo sát tin nhắn:', error)
    throw error
  })
const conversationParticipantHiddenAtReady = withSchemaLock('inbox:cp:hidden_at', async (connection) => {
  try {
    await executeSchemaChangeWithRetry(
      connection,
      `ALTER TABLE conversation_participants
        ADD COLUMN hidden_at TIMESTAMP NULL DEFAULT NULL`
    )
  } catch (error) {
    if (error && error.code === 'ER_DUP_FIELDNAME') return
    logger.error('Không thể đảm bảo cột hidden_at cho người tham gia cuộc trò chuyện:', error)
    throw error
  }
})
const messagesE2EEReady = withSchemaLock('inbox_system_management:messages:e2ee', async (connection) => {
  try {
    await connection.execute('SET FOREIGN_KEY_CHECKS=0')
    for (const ddl of [
      `ALTER TABLE messages ADD COLUMN is_e2ee BOOLEAN NOT NULL DEFAULT FALSE`,
      `ALTER TABLE messages ADD COLUMN e2ee_type TINYINT NULL`,
      `ALTER TABLE conversations ADD COLUMN backgroundImage VARCHAR(700) NULL`,
    ]) {
      try {
        await executeSchemaChangeWithRetry(connection, ddl)
      } catch (err) {
        if (!err || err.code !== 'ER_DUP_FIELDNAME') {
          throw err
        }
      }
    }
  } catch (error) {
    logger.error('Không thể đảm bảo cột e2ee/background cho tin nhắn:', error)
    throw error
  } finally {
    await connection.execute('SET FOREIGN_KEY_CHECKS=1')
  }
})
const conversationParticipantMessageRequestStatusReady = conversationParticipantHiddenAtReady.then(() => 
  withSchemaLock('inbox:cp:msg_req_status', async (connection) => {
    try {
      await executeSchemaChangeWithRetry(
        connection,
        `ALTER TABLE conversation_participants
          ADD COLUMN message_request_status ENUM('none', 'pending') NOT NULL DEFAULT 'none'`
      )
    } catch (error) {
      if (error && error.code === 'ER_DUP_FIELDNAME') return
      logger.error('Không thể đảm bảo cột message_request_status cho người tham gia cuộc trò chuyện:', error)
      throw error
    }
  })
)
const groupInviteTokensTableReady = pool
  .execute(
    `CREATE TABLE IF NOT EXISTS group_invite_tokens (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      conversation_id BIGINT UNSIGNED NOT NULL,
      token CHAR(36) NOT NULL,
      created_by BIGINT UNSIGNED NOT NULL,
      revoked_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_group_invite_tokens_token (token),
      INDEX idx_group_invite_tokens_conversation (conversation_id, revoked_at)
    )`,
  )
  .catch((error) => {
    logger.error('Không thể đảm bảo bảng group_invite_tokens:', error)
    throw error
  })
const groupJoinRequestsTableReady = pool
  .execute(
    `CREATE TABLE IF NOT EXISTS group_join_requests (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      public_id CHAR(36) NOT NULL,
      conversation_id BIGINT UNSIGNED NOT NULL,
      user_id BIGINT UNSIGNED NOT NULL,
      invite_token_id BIGINT UNSIGNED NULL,
      status ENUM('pending', 'approved', 'declined') NOT NULL DEFAULT 'pending',
      reviewed_by BIGINT UNSIGNED NULL,
      reviewed_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_group_join_requests_public_id (public_id),
      UNIQUE KEY uq_group_join_requests_pending (conversation_id, user_id, status),
      INDEX idx_group_join_requests_conversation (conversation_id, status, created_at)
    )`,
  )
  .catch((error) => {
    logger.error('Không thể đảm bảo bảng group_join_requests:', error)
    throw error
  })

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

async function ensureMessagePinsTable() {
  await messagePinsTableReady
}

async function ensureMessageHiddenEntriesTable() {
  await messageHiddenEntriesTableReady
}

async function ensureMessagePollsTables() {
  await ensureMessageTypeSupportsPoll()
  await messagePollsTablesReady
}

async function ensureConversationParticipantHiddenAtColumn() {
  await conversationParticipantHiddenAtReady
}

const conversationQuickEmojiReady = withSchemaLock('inbox_system_management:conversations:quick_emoji', async (connection) => {
  try {
    await executeSchemaChangeWithRetry(
      connection,
      `ALTER TABLE conversations
        ADD COLUMN quick_emoji VARCHAR(20) NULL DEFAULT '👍'`
    )
  } catch (error) {
    if (error && error.code === 'ER_DUP_FIELDNAME') return
    throw error
  }
})

async function ensureConversationQuickEmojiColumn() {
  await conversationQuickEmojiReady
}

async function ensureConversationParticipantMessageRequestStatusColumn() {
  await conversationParticipantMessageRequestStatusReady
}

async function ensureSafeColumn(connection, tableName, columnName, columnDef) {
  try {
    await executeSchemaChangeWithRetry(
      connection,
      `ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`,
    )
  } catch (error) {
    if (error && error.code === 'ER_DUP_FIELDNAME') return
    throw error
  }
}

const messengerEnhancedColumnsReady = withSchemaLock('inbox_system_management:messenger_v2_columns', async (connection) => {
  await ensureSafeColumn(connection, 'conversation_participants', 'archived_at', 'DATETIME NULL')
  await ensureSafeColumn(connection, 'conversation_participants', 'cleared_at', 'DATETIME NULL')
  await ensureSafeColumn(connection, 'conversation_participants', 'muted_until', 'DATETIME NULL')
  await ensureSafeColumn(connection, 'conversation_participants', 'is_marked_unread', 'TINYINT(1) NOT NULL DEFAULT 0')
  await ensureSafeColumn(connection, 'conversation_participants', 'is_restricted', 'TINYINT(1) NOT NULL DEFAULT 0')
  await ensureSafeColumn(connection, 'conversations', 'theme_color', 'VARCHAR(32) NULL')
  await ensureSafeColumn(connection, 'conversations', 'require_join_approval', 'TINYINT(1) NOT NULL DEFAULT 1')
  await ensureSafeColumn(connection, 'conversations', 'only_admins_can_send', 'TINYINT(1) NOT NULL DEFAULT 0')
  await ensureSafeColumn(connection, 'message_attachments', 'view_once', 'TINYINT(1) NOT NULL DEFAULT 0')
  await ensureSafeColumn(connection, 'message_attachments', 'viewed_at', 'DATETIME NULL')
  await ensureSafeColumn(connection, 'messages', 'client_message_id', 'VARCHAR(80) NULL')
  try {
    await executeSchemaChangeWithRetry(
      connection,
      `ALTER TABLE messages
        ADD UNIQUE KEY uq_messages_conv_sender_client_id (conversation_id, sender_id, client_message_id)`,
    )
  } catch (error) {
    if (!error || (error.code !== 'ER_DUP_KEYNAME' && error.code !== 'ER_MULTIPLE_PRI_KEY')) {
      throw error
    }
  }
})

let isConversationSchemaEnsured = false
async function ensureConversationSchemaOnce() {
  if (isConversationSchemaEnsured) return
  await Promise.all([
    ensureMessageHiddenEntriesTable(),
    ensureConversationParticipantHiddenAtColumn(),
    ensureConversationParticipantMessageRequestStatusColumn(),
    ensureConversationQuickEmojiColumn(),
    messengerEnhancedColumnsReady,
    messagesE2EEReady,
  ])
  isConversationSchemaEnsured = true
}

async function ensureGroupInviteTables() {
  await groupInviteTokensTableReady
  await groupJoinRequestsTableReady
}

async function ensureMessageReportsTable() {
  await messageReportsTableReady
}

function formatOfflineDuration(lastSeenAt) {
  if (!lastSeenAt) {
    return 'Ngoại tuyến'
  }

  const elapsedMs = Date.now() - new Date(lastSeenAt).getTime()

  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return 'Ngoại tuyến'
  }

  const elapsedSeconds = Math.floor(elapsedMs / 1000)
  const elapsedMinutes = Math.floor(elapsedSeconds / 60)
  const elapsedHours = Math.floor(elapsedMinutes / 60)
  const elapsedDays = Math.floor(elapsedHours / 24)

  if (elapsedSeconds < 60) {
    return 'Hoạt động vài giây trước'
  }

  if (elapsedMinutes < 60) {
    return `Hoạt động ${elapsedMinutes} phút trước`
  }

  if (elapsedHours < 24) {
    return `Hoạt động ${elapsedHours} giờ trước`
  }

  if (elapsedDays <= 3) {
    return `Hoạt động ${elapsedDays} ngày trước`
  }

  return 'Ngoại tuyến'
}

function getPresenceLabel(presence, lastSeenAt = null) {
  if (presence === 'online') {
    return 'Đang trực tuyến'
  }

  if (presence === 'away') {
    return 'Tạm vắng'
  }

  if (presence === 'busy') {
    return 'Đang bận'
  }

  return formatOfflineDuration(lastSeenAt)
}

function formatRelativeTime(value) {
  if (!value) {
    return ''
  }

  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function formatCallDateTime(value) {
  if (!value) {
    return ''
  }

  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function formatCallDuration(seconds) {
  const safeSeconds = Math.max(Number(seconds || 0), 0)
  const minutes = Math.floor(safeSeconds / 60)
  const remainingSeconds = safeSeconds % 60

  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60)
    const remainingMinutes = minutes % 60

    return `${hours} giờ ${remainingMinutes} phút`
  }

  if (minutes > 0) {
    return `${minutes} phút ${remainingSeconds} giây`
  }

  return `${remainingSeconds} giây`
}

function getCallStatusLabel(status, participantStatus) {
  if (participantStatus === 'missed') {
    return 'Không bắt máy'
  }

  if (status === 'missed') {
    return 'Cuộc gọi nhỡ'
  }

  if (participantStatus === 'declined' || status === 'declined') {
    return 'Đã từ chối!'
  }

  if (status === 'cancelled') {
    return 'Đã hủy!'
  }

  if (status === 'ongoing') {
    return 'Đang diễn ra!'
  }

  if (status === 'ringing') {
    return 'Đang đổ chuông!'
  }

  return 'Đã kết thúc!'
}

function mapAttachment(row) {
  const attachmentType = row.mime_type.startsWith('image/')
    ? 'image'
    : row.mime_type.startsWith('audio/')
      ? 'audio'
      : row.mime_type.startsWith('video/')
        ? 'video'
        : 'file'

  return {
    name: row.original_name,
    meta: `${Math.max(row.file_size_bytes / 1024 / 1024, 0.01).toFixed(1)} MB`,
    type: attachmentType,
    url: row.storage_url,
    mimeType: row.mime_type,
    sizeBytes: Number(row.file_size_bytes || 0),
  }
}

function getAttachmentPreview(type, mimeType = '') {
  if (type === 'image' && mimeType === 'image/gif') {
    return 'Đã gửi một GIF!'
  }

  if (type === 'image') {
    return 'Đã gửi một ảnh!'
  }

  if (type === 'audio') {
    return 'Đã gửi một tin nhắn thoại!'
  }

  if (type === 'video') {
    return 'Đã gửi một video!'
  }

  if (type === 'file') {
    return 'Đã gửi một tệp!'
  }

  return ''
}

function getConversationLastMessagePreview(row) {
  if (row.last_message_is_e2ee) {
    return {
      text: '[Tin nhắn được mã hóa đầu cuối]',
      isAttachment: false,
      isE2ee: true,
    }
  }

  const attachmentPreview = getAttachmentPreview(
    row.last_message_type,
    row.last_message_attachment_mime,
  )

  if (attachmentPreview) {
    return {
      text: attachmentPreview,
      isAttachment: true,
      isE2ee: false,
    }
  }

  return {
    text: row.last_message_body || 'Chưa có tin nhắn!',
    isAttachment: false,
    isE2ee: false,
  }
}

function mapMessage(
  row,
  currentUserId,
  attachmentsByMessage = {},
  reactionsByMessage = {},
  mentionsByMessage = {},
) {
  const replyTo = row.parent_message_id
    ? {
        id: String(row.parent_message_id),
        author:
          row.parent_sender_id === currentUserId
            ? 'me'
            : row.parent_type === 'system'
              ? 'system'
              : 'them',
        text:
          row.parent_deleted_at
            ? 'Tin nhắn đã bị xoá!'
            : row.parent_is_e2ee
              ? '[Tin nhắn được mã hóa đầu cuối]'
              : row.parent_body ||
                (row.parent_type === 'image'
                  ? 'Hình ảnh'
                  : row.parent_type === 'audio'
                    ? 'Tin nhắn thoại'
                    : 'Tệp đính kèm'),
        isE2ee: Boolean(row.parent_is_e2ee),
        type: row.parent_type,
        senderName: row.parent_sender_name || null,
      }
    : null

  if (row.type === 'system') {
    return {
      id: String(row.id),
      author: 'system',
      senderId: row.sender_id,
      text: row.body || '',
      time: formatRelativeTime(row.created_at),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      readAt: null,
      type: 'system',
      senderAvatar: row.sender_avatar_url,
      senderName: row.sender_name,
      replyTo,
      mentions: [],
      reactions: [],
      attachments: [],
    }
  }

  const isOwnMessage = row.sender_id === currentUserId
  const messageState = isOwnMessage
    ? row.latest_read_at
      ? 'seen'
      : row.latest_delivered_at
        ? 'delivered'
        : row.status
    : undefined

  let parsedMetadata = null
  if (row.metadata) {
    try {
      parsedMetadata = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata
    } catch {
      parsedMetadata = null
    }
  }

  return {
    id: String(row.id),
    author: isOwnMessage ? 'me' : 'them',
    text: row.body || '',
    ...(parsedMetadata ? { metadata: parsedMetadata } : {}),
    isE2ee: Boolean(row.is_e2ee),
    e2eeType: row.e2ee_type,
    senderId: row.sender_id,
    time: formatRelativeTime(row.created_at),
    type: row.type,
    state: messageState,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    readAt: isOwnMessage ? row.latest_read_at : undefined,
    seenAt: isOwnMessage ? formatRelativeTime(row.latest_read_at) : undefined,
    isEdited: Boolean(row.edited_at),
    isPinned: Boolean(row.pinned_at),
    senderAvatar: row.sender_avatar_url,
    senderName: row.sender_name,
    replyTo,
    mentions: mentionsByMessage[row.id] || [],
    reactions: reactionsByMessage[row.id] || [],
    attachments: attachmentsByMessage[row.id] || [],
  }
}

async function findActiveParticipant(connection, conversationId, userId) {
  const [participantRows] = await connection.execute(
    `SELECT id, role FROM conversation_participants
    WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL
    LIMIT 1`,
    [conversationId, userId],
  )

  return participantRows[0]
}

async function findActiveGroupParticipant(connection, conversationId, userId) {
  const [participantRows] = await connection.execute(
    `SELECT conversation_participants.id, conversation_participants.role, conversations.title
    FROM conversations
    INNER JOIN conversation_participants
      ON conversation_participants.conversation_id = conversations.id
      AND conversation_participants.user_id = ?
      AND conversation_participants.left_at IS NULL
    WHERE conversations.id = ?
      AND conversations.type = 'group'
      AND conversations.deleted_at IS NULL
    LIMIT 1`,
    [userId, conversationId],
  )

  return participantRows[0]
}

function isCurrentlyMuted(isMuted, mutedUntil) {
  if (!isMuted) {
    return false
  }
  if (mutedUntil) {
    const untilTs = new Date(mutedUntil).getTime()
    if (Number.isFinite(untilTs) && untilTs <= Date.now()) {
      return false
    }
  }
  return true
}

function isAllowedGifOrStickerUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return false
  }
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return false
  }
  if (trimmed.startsWith('/uploads/') && !trimmed.includes('..')) {
    return true
  }
  try {
    const parsedUrl = new URL(trimmed)
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      return false
    }
    const hostname = parsedUrl.hostname.toLowerCase()
    const allowedDomains = [
      'giphy.com',
      'tenor.com',
      'i.pinimg.com',
      'upload.wikimedia.org',
      'e7.pngegg.com',
      'res.cloudinary.com',
    ]
    return allowedDomains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))
  } catch {
    return false
  }
}

async function isGroupSendRestricted(connection, conversationId, participantRole) {
  const [rows] = await connection.execute(
    `SELECT type, only_admins_can_send
    FROM conversations
    WHERE id = ?
    LIMIT 1`,
    [conversationId],
  )
  const conv = rows[0]
  if (!conv) {
    return false
  }
  return conv.type === 'group' && Boolean(conv.only_admins_can_send) && !canManageGroup(participantRole)
}

async function unhideAndUnarchiveParticipantsOnNewMessage(connection, conversationId) {
  await connection.execute(
    `UPDATE conversation_participants
    SET archived_at = NULL,
      hidden_at = IF(COALESCE(message_request_status, 'none') = 'pending', hidden_at, NULL)
    WHERE conversation_id = ?
      AND left_at IS NULL
      AND (hidden_at IS NOT NULL OR archived_at IS NOT NULL)`,
    [conversationId],
  )
}

async function emitConversationChanged(connection, conversationId, actorUserId, eventType, extraUserIds = []) {
  try {
    await ensureMessageHiddenEntriesTable()
    const [rows] = await connection.execute(
      `SELECT cp.user_id, users.public_id
      FROM conversation_participants AS cp
      INNER JOIN users ON users.id = cp.user_id
      WHERE cp.conversation_id = ? AND cp.left_at IS NULL`,
      [conversationId],
    )

    let actorPublicId = rows.find((row) => Number(row.user_id) === Number(actorUserId))?.public_id || null
    if (!actorPublicId && actorUserId) {
      const [actorRows] = await connection.execute(
        `SELECT public_id FROM users WHERE id = ? LIMIT 1`,
        [actorUserId],
      )
      actorPublicId = actorRows[0]?.public_id || null
    }

    const userIds = [...new Set([...rows.map((row) => Number(row.user_id)), ...extraUserIds.map(Number).filter(Boolean)])]
    const payload = {
      conversationId: String(conversationId),
      actorUserId: String(actorUserId),
      ...(actorPublicId ? { actorPublicId: String(actorPublicId) } : {}),
      eventType,
      userIds,
    }

    // Emit once per connected user via their dedicated user room (avoids duplicate room+user delivery)
    emitToUsers(userIds, 'conversation:changed', payload)
  } catch (error) {
    logger.error('Không thể phát ra sự kiện thời gian thực của cuộc trò chuyện:', error)
  }
}

async function loadConversationPushRecipientIds(connection, conversationId, actorUserId) {
  const [rows] = await connection.execute(
    `SELECT cp.user_id
    FROM conversation_participants AS cp
    WHERE cp.conversation_id = ?
      AND cp.user_id <> ?
      AND cp.left_at IS NULL
      AND COALESCE(cp.is_restricted, 0) = 0
      AND COALESCE(cp.message_request_status, 'none') <> 'pending'
      AND (
        cp.is_muted = 0
        OR (cp.muted_until IS NOT NULL AND cp.muted_until <= CURRENT_TIMESTAMP)
      )
      AND NOT EXISTS (
        SELECT 1 FROM contacts blk
        WHERE ((blk.owner_user_id = cp.user_id AND blk.contact_user_id = ?)
            OR (blk.owner_user_id = ? AND blk.contact_user_id = cp.user_id))
          AND blk.status = 'blocked'
      )`,
    [conversationId, actorUserId, actorUserId, actorUserId],
  )

  return rows.map((row) => row.user_id)
}

function pushWebNotificationToUsers(userIds, payload, options = {}) {
  sendWebPushToUsers(userIds, payload, options).catch((error) => {
    logger.error('Không thể gửi thông báo đẩy trên Web:', error)
  })
}

function getTypingKey(conversationId, userId) {
  return `${conversationId}:${userId}`
}

function pruneTypingIndicators(now = Date.now()) {
  for (const [key, indicator] of typingIndicators.entries()) {
    if (indicator.expiresAt <= now) {
      typingIndicators.delete(key)
    }
  }
  if (typingIndicators.size > MAX_TYPING_INDICATORS) {
    const excess = typingIndicators.size - MAX_TYPING_INDICATORS
    let removed = 0
    for (const key of typingIndicators.keys()) {
      typingIndicators.delete(key)
      removed += 1
      if (removed >= excess) break
    }
  }
}

async function hasBlockedDirectContact(connection, conversationId, currentUserId) {
  const [rows] = await connection.execute(
    `SELECT contacts.id
    FROM conversations
    INNER JOIN conversation_participants AS other_participants
      ON other_participants.conversation_id = conversations.id
      AND other_participants.user_id <> ?
      AND other_participants.left_at IS NULL
    INNER JOIN contacts
      ON (
        contacts.owner_user_id = ?
        AND contacts.contact_user_id = other_participants.user_id
      )
      OR (
        contacts.owner_user_id = other_participants.user_id
        AND contacts.contact_user_id = ?
      )
    WHERE conversations.id = ?
      AND conversations.type IN ('direct', 'secret')
      AND conversations.deleted_at IS NULL
      AND contacts.status = 'blocked'
    LIMIT 1`,
    [currentUserId, currentUserId, currentUserId, conversationId],
  )

  return Boolean(rows[0])
}

async function findDirectConversation(connection, userAId, userBId, conversationType = 'direct') {
  const safeType = conversationType === 'secret' ? 'secret' : 'direct'
  const [rows] = await connection.execute(
    `SELECT conversations.id
    FROM conversations
    INNER JOIN conversation_participants AS participant_a
      ON participant_a.conversation_id = conversations.id
      AND participant_a.user_id = ?
      AND participant_a.left_at IS NULL
    INNER JOIN conversation_participants AS participant_b
      ON participant_b.conversation_id = conversations.id
      AND participant_b.user_id = ?
      AND participant_b.left_at IS NULL
    WHERE conversations.type = ?
      AND conversations.deleted_at IS NULL
    LIMIT 1`,
    [userAId, userBId, safeType],
  )

  return rows[0]?.id || null
}

async function getDirectContactStatus(connection, userAId, userBId) {
  const [rows] = await connection.execute(
    `SELECT status
    FROM contacts
    WHERE (
        owner_user_id = ?
        AND contact_user_id = ?
      )
      OR (
        owner_user_id = ?
        AND contact_user_id = ?
      )
    ORDER BY FIELD(status, 'blocked', 'accepted', 'pending') ASC
    LIMIT 1`,
    [userAId, userBId, userBId, userAId],
  )

  return rows[0]?.status || 'none'
}

async function ensureDirectConversationForMessageRequest(
  connection,
  senderId,
  recipientId,
  conversationType = 'direct',
) {
  await ensureConversationParticipantMessageRequestStatusColumn()

  const safeType = conversationType === 'secret' ? 'secret' : 'direct'
  const contactStatus = await getDirectContactStatus(connection, senderId, recipientId)

  if (contactStatus === 'blocked') {
    const error = new Error('Không thể nhắn tin vì một trong hai bên đã chặn liên hệ này!')
    error.statusCode = 403
    throw error
  }

  const existingConversationId = await findDirectConversation(
    connection,
    senderId,
    recipientId,
    safeType,
  )

  if (existingConversationId) {
    await connection.execute(
      `UPDATE conversation_participants
      SET hidden_at = NULL,
        message_request_status = CASE
          WHEN user_id = ? OR ? = 'accepted' THEN 'none'
          ELSE message_request_status
        END
      WHERE conversation_id = ?
        AND user_id IN (?, ?)`,
      [senderId, contactStatus, existingConversationId, senderId, recipientId],
    )

    return existingConversationId
  }

  const recipientRequestStatus = contactStatus === 'accepted' ? 'none' : 'pending'
  const [conversationResult] = await connection.execute(
    `INSERT INTO conversations (
      public_id,
      type,
      created_by
    ) VALUES (?, ?, ?)`,
    [randomUUID(), safeType, senderId],
  )
  const conversationId = conversationResult.insertId

  await connection.execute(
    `INSERT INTO conversation_participants (
      conversation_id,
      user_id,
      role,
      last_read_at,
      message_request_status
    ) VALUES (?, ?, 'owner', CURRENT_TIMESTAMP, 'none'), (?, ?, 'member', CURRENT_TIMESTAMP, ?)`,
    [conversationId, senderId, conversationId, recipientId, recipientRequestStatus],
  )

  return conversationId
}

async function createSystemMessage(connection, conversationId, actorUserId, text) {
  const [result] = await connection.execute(
    `INSERT INTO messages (
      public_id,
      conversation_id,
      sender_id,
      type,
      body,
      status
    ) VALUES (?, ?, ?, 'system', ?, 'sent')`,
    [randomUUID(), conversationId, actorUserId, text],
  )

  await connection.execute(
    `UPDATE conversations
    SET last_message_id = ?, last_message_at = CURRENT_TIMESTAMP
    WHERE id = ?`,
    [result.insertId, conversationId],
  )

  return result.insertId
}

async function loadConversationMembers(connection, conversationId, currentUserId) {
  const participant = await findActiveParticipant(connection, conversationId, currentUserId)

  if (!participant) {
    return null
  }

  const [rows] = await connection.execute(
    `SELECT
      users.id,
      users.public_id,
      users.full_name,
      users.handle,
      users.email,
      users.avatar_url,
      users.show_activity_status,
      users.show_read_receipts,
      users.online_since,
      conversation_participants.role,
      conversation_participants.custom_title,
      conversation_participants.is_muted,
      conversation_participants.muted_until,
      conversation_participants.is_restricted,
      conversation_participants.message_request_status,
      conversation_participants.joined_at,
      conversation_participants.created_at,
      conversation_participants.updated_at,
      conversation_participants.last_read_message_id,
      conversation_participants.last_read_at,
      EXISTS (
        SELECT 1 FROM contacts blk
        WHERE ((blk.owner_user_id = users.id AND blk.contact_user_id = ?)
            OR (blk.owner_user_id = ? AND blk.contact_user_id = users.id))
          AND blk.status = 'blocked'
      ) AS is_blocked_with_actor,
      CASE
        WHEN users.show_activity_status = 1
          AND users.presence = 'online'
          AND users.last_seen_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 MINUTE)
          THEN 'online'
        WHEN users.show_activity_status = 1
          AND users.presence IN ('away', 'busy') THEN users.presence
        ELSE 'offline'
      END AS presence
    FROM conversation_participants
    INNER JOIN users ON users.id = conversation_participants.user_id
    WHERE conversation_participants.conversation_id = ?
      AND conversation_participants.left_at IS NULL
      AND users.deleted_at IS NULL
    ORDER BY
      FIELD(conversation_participants.role, 'owner', 'admin', 'moderator', 'member'),
      users.full_name ASC`,
    [currentUserId, currentUserId, conversationId],
  )

  const nowMs = Date.now()
  return rows.map((row) => {
    const muteActive =
      Boolean(row.is_muted) &&
      (!row.muted_until || new Date(row.muted_until).getTime() > nowMs)
    const canNotifyMention =
      !muteActive &&
      !row.is_restricted &&
      row.message_request_status !== 'pending' &&
      !row.is_blocked_with_actor

    const memberCanShowRead = row.id === currentUserId || Boolean(row.show_read_receipts)
    return {
      id: row.public_id,
      userId: Number(row.id),
      fullName: row.full_name,
      handle: row.handle,
      nickname: row.custom_title || null,
      email: row.email,
      avatarUrl: row.avatar_url,
      role: row.role,
      canNotifyMention,
      presence: row.presence,
      onlineSince: row.show_activity_status ? row.online_since || null : null,
      joinedAt: formatRelativeTime(row.joined_at),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastReadMessageId: memberCanShowRead && row.last_read_message_id ? String(row.last_read_message_id) : null,
      lastReadAt: memberCanShowRead ? row.last_read_at || null : null,
    }
  })
}

function normalizeNickname(value) {
  if (value === null || value === undefined) {
    return null
  }

  const nickname = String(value).trim()

  if (!nickname) {
    return null
  }

  if (nickname.length > 80) {
    return false
  }

  return nickname
}

function normalizeMentionToken(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('vi-VN')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function getMentionCandidates(text) {
  const matches = text.matchAll(/@([\p{L}\p{N}][\p{L}\p{N}\s._-]{0,80})/gu)

  return [...matches]
    .map((match) => match[1].replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

function resolveMentionedMembers(text, members, currentUserId) {
  const candidates = getMentionCandidates(text)
  const mentionedByUserId = new Map()

  candidates.forEach((candidate) => {
    const normalizedCandidate = normalizeMentionToken(candidate)

    if (!normalizedCandidate) {
      return
    }

    if (
      normalizedCandidate === 'all' ||
      normalizedCandidate === 'everyone' ||
      normalizedCandidate === 'moi nguoi' ||
      normalizedCandidate.startsWith('all ') ||
      normalizedCandidate.startsWith('everyone ') ||
      normalizedCandidate.startsWith('moi nguoi ')
    ) {
      members.forEach((member) => {
        if (member.userId !== currentUserId) {
          mentionedByUserId.set(member.userId, member)
        }
      })
      return
    }

    const matchingMembers = members
      .map((member) => {
        if (member.userId === currentUserId) {
          return null
        }

        const aliases = [
          member.handle,
          member.fullName,
          member.nickname,
          member.email?.split('@')[0],
        ].filter(Boolean)

        const matchedAliases = aliases
          .map((alias) => {
            const normalizedAlias = normalizeMentionToken(alias)

            if (
              normalizedAlias === normalizedCandidate ||
              normalizedAlias.startsWith(`${normalizedCandidate} `) ||
              normalizedCandidate.startsWith(`${normalizedAlias} `)
            ) {
              return normalizedAlias
            }

            return null
          })
          .filter(Boolean)

        if (matchedAliases.length === 0) {
          return null
        }

        return {
          member,
          score: Math.max(...matchedAliases.map((alias) => alias.length)),
        }
      })
      .filter(Boolean)
      .sort((left, right) => right.score - left.score)

    if (matchingMembers.length > 0 && matchingMembers[0].score > (matchingMembers[1]?.score || 0)) {
      mentionedByUserId.set(matchingMembers[0].member.userId, matchingMembers[0].member)
    }
  })

  return [...mentionedByUserId.values()]
}

async function syncMentionNotifications(
  connection,
  {
    conversationId,
    messageId,
    actorUserId,
    actorName,
    text,
    members,
    notifyNewMentions = false,
  },
) {
  const mentionedMembers = resolveMentionedMembers(text, members || [], actorUserId).filter(
    (member) => member.canNotifyMention !== false,
  )
  const mentionedUserIds = mentionedMembers.map((member) => member.userId)

  const [existingMentionRows] = await connection.execute(
    `SELECT user_id
    FROM notifications
    WHERE conversation_id = ?
      AND message_id = ?
      AND type = 'mention'`,
    [conversationId, messageId],
  )
  const existingMentionUserIds = existingMentionRows.map((row) => Number(row.user_id))
  const staleMentionUserIds = existingMentionUserIds.filter((userId) => !mentionedUserIds.includes(userId))
  const newMentionMembers = mentionedMembers.filter(
    (member) => !existingMentionUserIds.includes(member.userId),
  )

  if (staleMentionUserIds.length > 0) {
    const placeholders = staleMentionUserIds.map(() => '?').join(',')

    await connection.execute(
      `DELETE FROM notifications
      WHERE conversation_id = ?
        AND message_id = ?
        AND type = 'mention'
        AND user_id IN (${placeholders})`,
      [conversationId, messageId, ...staleMentionUserIds],
    )
  }

    if (newMentionMembers.length > 0) {
      const notificationPlaceholders = newMentionMembers
        .map(() => '(?, ?, ?, ?, \'mention\', ?, ?)')
        .join(', ')
      const notificationValues = newMentionMembers.flatMap((member) => [
        member.userId,
        actorUserId,
        conversationId,
        messageId,
        `${actorName} đã nhắc đến bạn!`,
        text.slice(0, 500),
      ])
      await connection.execute(
        `INSERT INTO notifications (
          user_id,
          actor_id,
          conversation_id,
          message_id,
          type,
          title,
          body
        ) VALUES ${notificationPlaceholders}`,
        notificationValues,
      )
    }

  const newMentionUserIds = newMentionMembers.map((member) => member.userId)

  if (notifyNewMentions && newMentionUserIds.length > 0) {
    emitToUsers(newMentionUserIds, 'notifications:changed', {
      eventType: 'mention',
      conversationId: String(conversationId),
      messageId: String(messageId),
      actorUserId: String(actorUserId),
    })
    pushWebNotificationToUsers(newMentionUserIds, {
      title: `${actorName} đã nhắc đến bạn!`,
      body: text.slice(0, 500),
      tag: `mention:${messageId}`,
      url: `/chat/${conversationId}`,
    })
  }

  return {
    mentionedMembers,
    mentionedUserIds,
    newMentionUserIds,
    staleMentionUserIds,
  }
}

async function updateConversationLastMessage(connection, conversationId) {
  const [lastMessageRows] = await connection.execute(
    `SELECT id, created_at FROM messages
    WHERE conversation_id = ?
      AND deleted_at IS NULL
    ORDER BY created_at DESC, id DESC
    LIMIT 1`,
    [conversationId],
  )

  const lastMessage = lastMessageRows[0]

  await connection.execute(
    `UPDATE conversations
    SET last_message_id = ?, last_message_at = ?
    WHERE id = ?`,
    [lastMessage?.id ?? null, lastMessage?.created_at ?? null, conversationId],
  )
}

async function loadConversationMessages(
  connection,
  conversationId,
  currentUserId,
  options = {},
) {
  await ensureMessagePinsTable()
  await ensureMessageHiddenEntriesTable()
  const requestedLimit = Number(options.limit)
  const limit =
    Number.isInteger(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, 100)
      : 40
  const targetMessageId = Number(options.messageId)
  const hasTargetMessageId = Number.isInteger(targetMessageId) && targetMessageId > 0
  const aroundMessageId = Number(options.aroundMessageId)
  const hasAroundMessageId = Number.isInteger(aroundMessageId) && aroundMessageId > 0
  const beforeMessageId = Number(options.beforeMessageId)
  let beforeCreatedAt = null
  let aroundCreatedAt = null

  if (!hasTargetMessageId && hasAroundMessageId) {
    const [targetRows] = await connection.execute(
      `SELECT id, created_at
      FROM messages
      WHERE id = ?
        AND conversation_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [aroundMessageId, conversationId],
    )

    if (!targetRows[0]) {
      return {
        messages: [],
        hasMore: false,
        nextCursor: null,
      }
    }

    aroundCreatedAt = targetRows[0].created_at
  }

  if (!hasTargetMessageId && !hasAroundMessageId && Number.isInteger(beforeMessageId) && beforeMessageId > 0) {
    const [cursorRows] = await connection.execute(
      `SELECT id, created_at
      FROM messages
      WHERE id = ?
        AND conversation_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [beforeMessageId, conversationId],
    )

    if (!cursorRows[0]) {
      return {
        messages: [],
        hasMore: false,
        nextCursor: null,
      }
    }

    beforeCreatedAt = cursorRows[0].created_at
  }

  const halfAroundLimit = Math.max(10, Math.floor(limit / 2))
  const olderAroundLimit = limit - halfAroundLimit + 1
  const messageFilterClause = hasTargetMessageId
    ? 'AND messages.id = ?'
    : hasAroundMessageId
      ? `AND (
        messages.created_at < ?
        OR (messages.created_at = ? AND messages.id <= ?)
      )`
    : beforeCreatedAt
      ? `AND (
        messages.created_at < ?
        OR (messages.created_at = ? AND messages.id < ?)
      )`
      : ''
  const messageFilterParams = hasTargetMessageId
    ? [targetMessageId]
    : hasAroundMessageId
      ? [aroundCreatedAt, aroundCreatedAt, aroundMessageId]
    : beforeCreatedAt
      ? [beforeCreatedAt, beforeCreatedAt, beforeMessageId]
      : []
  const messageQueryParams = [
    currentUserId,
    currentUserId,
    conversationId,
    ...messageFilterParams,
  ]
  const queryLimit = hasTargetMessageId ? 1 : hasAroundMessageId ? olderAroundLimit : limit + 1

  const baseSelectSql = `SELECT
      messages.id,
      messages.parent_message_id,
      messages.sender_id,
      messages.type,
      messages.body,
      messages.metadata,
      messages.is_e2ee,
      messages.e2ee_type,
      messages.status,
      messages.edited_at,
      messages.created_at,
      messages.updated_at,
      MIN(message_pins.created_at) AS pinned_at,
      users.full_name AS sender_name,
      users.avatar_url AS sender_avatar_url,
      parent_messages.sender_id AS parent_sender_id,
      parent_messages.type AS parent_type,
      parent_messages.body AS parent_body,
      parent_messages.is_e2ee AS parent_is_e2ee,
      parent_messages.deleted_at AS parent_deleted_at,
      parent_users.full_name AS parent_sender_name,
      MAX(message_receipts.delivered_at) AS latest_delivered_at,
      MAX(
        CASE
          WHEN COALESCE(receipt_users.show_read_receipts, 1) = 1 THEN message_receipts.read_at
          ELSE NULL
        END
      ) AS latest_read_at
    FROM messages
    INNER JOIN users ON users.id = messages.sender_id
    LEFT JOIN conversation_participants AS viewer_participant
      ON viewer_participant.conversation_id = messages.conversation_id
      AND viewer_participant.user_id = ?
    LEFT JOIN messages AS parent_messages
      ON parent_messages.id = messages.parent_message_id
      AND parent_messages.conversation_id = messages.conversation_id
    LEFT JOIN users AS parent_users ON parent_users.id = parent_messages.sender_id
    LEFT JOIN message_receipts
      ON message_receipts.message_id = messages.id
      AND message_receipts.user_id <> messages.sender_id
    LEFT JOIN users AS receipt_users ON receipt_users.id = message_receipts.user_id
    LEFT JOIN message_pins
      ON message_pins.message_id = messages.id
      AND (message_pins.conversation_id = messages.conversation_id OR message_pins.conversation_id IS NULL)
    LEFT JOIN message_hidden_entries
      ON message_hidden_entries.message_id = messages.id
      AND message_hidden_entries.user_id = ?`

  const baseGroupBySql = `GROUP BY
      messages.id,
      messages.parent_message_id,
      messages.sender_id,
      messages.type,
      messages.body,
      messages.metadata,
      messages.is_e2ee,
      messages.e2ee_type,
      messages.status,
      messages.edited_at,
      messages.created_at,
      messages.updated_at,
      users.full_name,
      users.avatar_url,
      parent_messages.sender_id,
      parent_messages.type,
      parent_messages.body,
      parent_messages.is_e2ee,
      parent_messages.deleted_at,
      parent_users.full_name`

  const [messageRows] = await connection.execute(
    `${baseSelectSql}
    WHERE messages.conversation_id = ?
      AND messages.deleted_at IS NULL
      AND message_hidden_entries.id IS NULL
      AND (viewer_participant.cleared_at IS NULL OR messages.created_at > viewer_participant.cleared_at)
      ${messageFilterClause}
    ${baseGroupBySql}
    ORDER BY messages.created_at DESC, messages.id DESC
    LIMIT ${queryLimit}`,
    messageQueryParams,
  )

  let hasMore = false
  let visibleMessageRows = []

  if (hasAroundMessageId) {
    hasMore = messageRows.length > limit - halfAroundLimit
    const olderRows = hasMore ? messageRows.slice(0, limit - halfAroundLimit) : messageRows
    olderRows.reverse()
    const [newerRows] = await connection.execute(
      `${baseSelectSql}
      WHERE messages.conversation_id = ?
        AND messages.deleted_at IS NULL
        AND message_hidden_entries.id IS NULL
        AND (viewer_participant.cleared_at IS NULL OR messages.created_at > viewer_participant.cleared_at)
        AND (
          messages.created_at > ?
          OR (messages.created_at = ? AND messages.id > ?)
        )
      ${baseGroupBySql}
      ORDER BY messages.created_at ASC, messages.id ASC
      LIMIT ${halfAroundLimit}`,
      [currentUserId, currentUserId, conversationId, aroundCreatedAt, aroundCreatedAt, aroundMessageId],
    )
    visibleMessageRows = [...olderRows, ...newerRows]
  } else {
    hasMore = !hasTargetMessageId && messageRows.length > limit
    visibleMessageRows = hasMore ? messageRows.slice(0, limit) : messageRows
    visibleMessageRows.reverse()
  }

  const messageIds = visibleMessageRows.map((row) => row.id)
  let attachmentRows = []
  let reactionRows = []
  let mentionRows = []

  if (messageIds.length > 0) {
    const placeholders = messageIds.map(() => '?').join(',')

    const [[attRes], [reactRes], [mentionRes]] = await Promise.all([
      pool.execute(
        `SELECT
          id,
          message_id,
          original_name,
          mime_type,
          file_size_bytes,
          storage_url,
          view_once,
          viewed_at
        FROM message_attachments
        WHERE message_id IN (${placeholders})
        ORDER BY created_at ASC`,
        messageIds,
      ),
      pool.execute(
        `SELECT
          mr.message_id,
          mr.emoji,
          mr.user_id,
          u.public_id AS user_public_id,
          COALESCE(NULLIF(u.display_name, ''), u.full_name) AS user_name,
          u.avatar_url AS user_avatar_url
        FROM message_reactions mr
        INNER JOIN users u ON u.id = mr.user_id
        WHERE mr.message_id IN (${placeholders})
        ORDER BY mr.created_at ASC`,
        messageIds,
      ),
      pool.execute(
        `SELECT
          notifications.message_id,
          users.public_id,
          users.full_name,
          users.handle,
          users.avatar_url
        FROM notifications
        INNER JOIN users ON users.id = notifications.user_id
        WHERE notifications.type = 'mention'
          AND notifications.message_id IN (${placeholders})
        ORDER BY users.full_name ASC`,
        messageIds,
      ),
    ])
    attachmentRows = attRes
    reactionRows = reactRes
    mentionRows = mentionRes
  }

  const attachmentsByMessage = attachmentRows.reduce((result, row) => {
    result[row.message_id] = result[row.message_id] || []
    const mapped = mapAttachment(row)
    const isViewOnce = Boolean(row.view_once)
    const isViewed = Boolean(row.viewed_at)
    result[row.message_id].push({
      ...mapped,
      id: row.id ? String(row.id) : undefined,
      messageId: row.message_id ? String(row.message_id) : undefined,
      viewOnce: isViewOnce,
      viewedAt: row.viewed_at || null,
      url: isViewOnce && isViewed ? '' : mapped.url,
    })
    return result
  }, {})

  const reactionsByMessage = reactionRows.reduce((result, row) => {
    const list = (result[row.message_id] = result[row.message_id] || [])
    let bucket = list.find((item) => item.emoji === row.emoji)
    if (!bucket) {
      bucket = {
        emoji: row.emoji,
        count: 0,
        reactedByMe: false,
        reactors: [],
      }
      list.push(bucket)
    }
    bucket.count += 1
    if (Number(row.user_id) === Number(currentUserId)) {
      bucket.reactedByMe = true
    }
    bucket.reactors.push({
      id: String(row.user_public_id),
      fullName: row.user_name,
      avatarUrl: row.user_avatar_url || null,
    })
    return result
  }, {})

  const mentionsByMessage = mentionRows.reduce((result, row) => {
    result[row.message_id] = result[row.message_id] || []
    result[row.message_id].push({
      id: row.public_id,
      fullName: row.full_name,
      handle: row.handle,
      avatarUrl: row.avatar_url,
    })
    return result
  }, {})

  const pollsByMessage = {}
  const pollMessageIds = visibleMessageRows
    .filter((row) => row.type === 'poll')
    .map((row) => row.id)

  if (pollMessageIds.length > 0) {
    await ensureMessagePollsTables()
    const pollPlaceholders = pollMessageIds.map(() => '?').join(', ')
    const [pollRows] = await connection.execute(
      `SELECT id, message_id, question, allow_multiple, is_closed
       FROM message_polls
       WHERE message_id IN (${pollPlaceholders})`,
      pollMessageIds,
    )
    const pollIds = pollRows.map((p) => p.id)
    let optionRows = []
    let voteRows = []
    if (pollIds.length > 0) {
      const optPlaceholders = pollIds.map(() => '?').join(', ')
      ;[optionRows] = await connection.execute(
        `SELECT id, poll_id, option_text, position
         FROM message_poll_options
         WHERE poll_id IN (${optPlaceholders})
         ORDER BY position ASC, id ASC`,
        pollIds,
      )
      ;[voteRows] = await connection.execute(
        `SELECT v.option_id, u.public_id AS voter_public_id
         FROM message_poll_votes v
         INNER JOIN message_poll_options o ON o.id = v.option_id
         INNER JOIN users u ON u.id = v.user_id
         WHERE o.poll_id IN (${optPlaceholders})`,
        pollIds,
      )
    }

    const votersByOption = voteRows.reduce((acc, row) => {
      acc[row.option_id] = acc[row.option_id] || []
      acc[row.option_id].push(String(row.voter_public_id))
      return acc
    }, {})

    for (const pollRow of pollRows) {
      const opts = optionRows
        .filter((o) => Number(o.poll_id) === Number(pollRow.id))
        .map((o) => ({
          id: String(o.id),
          text: o.option_text,
          voterIds: votersByOption[o.id] || [],
        }))
      const uniqueVoters = new Set(opts.flatMap((o) => o.voterIds))
      pollsByMessage[pollRow.message_id] = {
        id: String(pollRow.id),
        question: pollRow.question,
        options: opts,
        allowMultipleAnswers: Boolean(pollRow.allow_multiple),
        isAnonymous: false,
        hideResultsUntilEnd: false,
        isClosed: Boolean(pollRow.is_closed),
        totalVotes: uniqueVoters.size,
      }
    }
  }

  const messages = visibleMessageRows.map((row) => {
    const mapped = mapMessage(row, currentUserId, attachmentsByMessage, reactionsByMessage, mentionsByMessage)
    if (pollsByMessage[row.id]) {
      mapped.poll = pollsByMessage[row.id]
    }
    return mapped
  })

  return {
    messages,
    hasMore,
    nextCursor: hasMore && messages.length > 0 ? messages[0].id : null,
  }
}

async function touchDeliveredReceipts(connection, conversationId, currentUserId) {
  const [result] = await connection.execute(
    `INSERT INTO message_receipts (message_id, user_id, delivered_at)
    SELECT messages.id, ?, CURRENT_TIMESTAMP
    FROM messages
    INNER JOIN conversation_participants AS cp_self
      ON cp_self.conversation_id = messages.conversation_id
      AND cp_self.user_id = ?
      AND cp_self.left_at IS NULL
    LEFT JOIN message_receipts AS existing_receipts
      ON existing_receipts.message_id = messages.id
      AND existing_receipts.user_id = ?
    WHERE messages.conversation_id = ?
      AND messages.sender_id <> ?
      AND messages.deleted_at IS NULL
      AND messages.id > COALESCE(cp_self.last_read_message_id, 0)
      AND messages.created_at >= cp_self.joined_at
      AND (existing_receipts.delivered_at IS NULL OR existing_receipts.id IS NULL)
    ON DUPLICATE KEY UPDATE
      delivered_at = COALESCE(message_receipts.delivered_at, VALUES(delivered_at))`,
    [currentUserId, currentUserId, currentUserId, conversationId, currentUserId],
  )
  return Number(result?.affectedRows || 0)
}

async function loadConversationSummary(connection, conversationId, currentUserId) {
  await ensureConversationSchemaOnce()

  const [conversationRows] = await connection.execute(
    `SELECT
      conversations.id,
      conversations.public_id,
      conversations.type,
      conversations.title,
      conversations.avatar_url,
      conversations.quick_emoji,
      conversations.backgroundImage,
      conversations.theme_color,
      conversations.require_join_approval,
      conversations.only_admins_can_send,
      last_messages.created_at AS visible_last_message_at,
      participant_settings.archived_at,
      participant_settings.is_pinned,
      participant_settings.is_muted,
      participant_settings.muted_until,
      participant_settings.is_marked_unread,
      participant_settings.is_restricted,
      participant_settings.message_request_status,
      participant_settings.last_read_message_id,
      last_messages.body AS last_message_body,
      last_messages.is_e2ee AS last_message_is_e2ee,
      last_messages.type AS last_message_type,
      last_message_attachments.mime_type AS last_message_attachment_mime,
      last_messages.sender_id AS last_message_sender_id,
      last_message_sender.full_name AS last_message_sender_name,
      other_users.id AS direct_user_id,
      other_users.full_name AS direct_name,
      other_users.avatar_url AS direct_avatar_url,
      other_users.role AS direct_user_role,
      other_users.bio AS direct_role,
      other_users.show_bio AS direct_show_bio,
      other_users.status_message AS direct_status,
      other_users.show_status_message AS direct_show_status_message,
      other_users.status_expires_at AS direct_status_expires_at,
      other_users.show_activity_status AS direct_show_activity_status,
      other_users.last_seen_at AS direct_last_seen_at,
      other_users.online_since AS direct_online_since,
      direct_contacts.id AS direct_contact_id,
      direct_contacts.status AS direct_friendship_status,
      direct_contacts.nickname AS direct_nickname,
      member_counts.member_count,
      (
        SELECT COUNT(unread_msgs.id)
        FROM messages AS unread_msgs
        LEFT JOIN message_hidden_entries AS unread_hidden
          ON unread_hidden.message_id = unread_msgs.id
          AND unread_hidden.user_id = participant_settings.user_id
        WHERE unread_msgs.conversation_id = conversations.id
          AND unread_msgs.sender_id <> participant_settings.user_id
          AND unread_msgs.deleted_at IS NULL
          AND unread_msgs.type <> 'system'
          AND unread_hidden.id IS NULL
          AND (participant_settings.joined_at IS NULL OR unread_msgs.created_at >= participant_settings.joined_at)
          AND (participant_settings.cleared_at IS NULL OR unread_msgs.created_at > participant_settings.cleared_at)
          AND (
            participant_settings.last_read_message_id IS NULL
            OR unread_msgs.id > participant_settings.last_read_message_id
          )
      ) AS unread_count,
      CASE
        WHEN other_users.show_activity_status = 1
          AND other_users.presence = 'online'
          AND other_users.last_seen_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 MINUTE)
          THEN 'online'
        WHEN other_users.show_activity_status = 1
          AND other_users.presence IN ('away', 'busy') THEN other_users.presence
        ELSE 'offline'
      END AS direct_presence
    FROM conversations
    INNER JOIN conversation_participants AS participant_settings
      ON participant_settings.conversation_id = conversations.id
      AND participant_settings.user_id = ?
      AND participant_settings.left_at IS NULL
      AND participant_settings.hidden_at IS NULL
    LEFT JOIN messages AS last_messages
      ON last_messages.id = (
        SELECT visible_messages.id
        FROM messages AS visible_messages
        LEFT JOIN message_hidden_entries AS hidden_messages
          ON hidden_messages.message_id = visible_messages.id
          AND hidden_messages.user_id = ?
        WHERE visible_messages.conversation_id = conversations.id
          AND visible_messages.deleted_at IS NULL
          AND hidden_messages.id IS NULL
          AND (participant_settings.cleared_at IS NULL OR visible_messages.created_at > participant_settings.cleared_at)
        ORDER BY visible_messages.created_at DESC, visible_messages.id DESC
        LIMIT 1
      )
    LEFT JOIN users AS last_message_sender
      ON last_message_sender.id = last_messages.sender_id
    LEFT JOIN message_attachments AS last_message_attachments
      ON last_message_attachments.id = (
        SELECT message_attachments.id
        FROM message_attachments
        WHERE message_attachments.message_id = last_messages.id
        ORDER BY message_attachments.created_at ASC, message_attachments.id ASC
        LIMIT 1
      )
    LEFT JOIN (
      SELECT
        conversation_id,
        MIN(user_id) AS user_id
      FROM conversation_participants
      WHERE user_id <> ?
        AND left_at IS NULL
      GROUP BY conversation_id
    ) AS other_participants
      ON other_participants.conversation_id = conversations.id
    LEFT JOIN users AS other_users
      ON other_users.id = other_participants.user_id
    LEFT JOIN contacts AS direct_contacts
      ON direct_contacts.owner_user_id = ?
      AND direct_contacts.contact_user_id = other_users.id
    LEFT JOIN (
      SELECT conversation_id, COUNT(*) AS member_count
      FROM conversation_participants
      WHERE left_at IS NULL
      GROUP BY conversation_id
    ) AS member_counts
      ON member_counts.conversation_id = conversations.id
    WHERE conversations.id = ?
      AND conversations.deleted_at IS NULL
    LIMIT 1`,
    [currentUserId, currentUserId, currentUserId, currentUserId, conversationId],
  )

  const row = conversationRows[0]

  if (!row) {
    return null
  }

  const isDirect = row.type === 'direct' || row.type === 'secret'
  const name = isDirect ? row.direct_nickname || row.direct_name : row.title
  const avatar = isDirect ? row.direct_avatar_url : row.avatar_url
  const memberCount = Number(row.member_count || 0)
  const lastMessagePreview = getConversationLastMessagePreview(row)
  const directActivityVisible = row.direct_show_activity_status === undefined || Boolean(row.direct_show_activity_status)
  const directBioVisible = row.direct_show_bio === undefined || Boolean(row.direct_show_bio)
  const directStatusExpired = row.direct_status_expires_at && new Date(row.direct_status_expires_at).getTime() <= Date.now()
  const directStatusVisible = !directStatusExpired && (row.direct_show_status_message === undefined || Boolean(row.direct_show_status_message))
  const computedUnread = Math.max(Number(row.unread_count || 0), row.is_marked_unread ? 1 : 0)

  return {
    id: String(row.id),
    publicId: row.public_id,
    type: row.type,
    name: name || 'Hội thoại',
    role: isDirect ? (directBioVisible ? row.direct_role : null) || 'Thành viên' : row.type === 'support' ? 'Nhóm hỗ trợ' : `${memberCount} thành viên`,
    userRole: isDirect ? (row.direct_user_role || 'user') : null,
    status: isDirect
      ? (directStatusVisible ? row.direct_status : null) || (directActivityVisible ? getPresenceLabel(row.direct_presence, row.direct_last_seen_at) : 'Ngoại tuyến')
      : row.type === 'support'
        ? 'Đang xử lý hỗ trợ'
        : `${memberCount} thành viên`,
    avatar: avatar || null,
    quickEmoji: row.quick_emoji || '👍',
    backgroundImage: row.backgroundImage || null,
    themeColor: row.theme_color || null,
    requireJoinApproval: row.require_join_approval === undefined || row.require_join_approval === null ? true : Boolean(row.require_join_approval),
    onlyAdminsCanSend: Boolean(row.only_admins_can_send),
    accent: accentColors[0],
    lastMessage: lastMessagePreview.text,
    lastMessageType: row.last_message_type || null,
    lastMessageByMe: row.last_message_sender_id === currentUserId,
    lastMessageSenderName: row.last_message_sender_name || null,
    lastMessageIsAttachment: lastMessagePreview.isAttachment,
    lastMessageIsE2ee: Boolean(lastMessagePreview.isE2ee),
    lastTime: formatRelativeTime(row.visible_last_message_at),
    lastMessageAt: row.visible_last_message_at || null,
    unread: computedUnread,
    markedUnread: Boolean(row.is_marked_unread),
    pinned: Boolean(row.is_pinned),
    muted: isCurrentlyMuted(row.is_muted, row.muted_until),
    mutedUntil: row.muted_until || null,
    restricted: Boolean(row.is_restricted),
    archived: Boolean(row.archived_at),
    messageRequestStatus: row.message_request_status || 'none',
    contactId: row.direct_contact_id ? String(row.direct_contact_id) : null,
    userId: isDirect ? row.direct_user_id : undefined,
    nickname: isDirect ? row.direct_nickname || null : null,
    onlineSince: isDirect && directActivityVisible ? row.direct_online_since || null : null,
    lastSeenAt: isDirect && directActivityVisible ? row.direct_last_seen_at || null : null,
    friendshipStatus: row.direct_friendship_status || null,
    blocked: row.direct_friendship_status === 'blocked',
    presence: isDirect ? row.direct_presence || 'offline' : 'online',
    memberCount,
    messages: [],
    attachments: [],
  }
}

async function listConversations(request, response, next) {
  try {
    const currentUserId = request.user.id
    const includeArchived = request.query.archived === 'true'

    await ensureConversationSchemaOnce()

    const [conversationRows] = await pool.execute(
      `SELECT
        conversations.id,
        conversations.public_id,
        conversations.type,
        conversations.title,
        conversations.avatar_url,
        conversations.quick_emoji,
        conversations.backgroundImage,
        conversations.theme_color,
        conversations.require_join_approval,
        conversations.only_admins_can_send,
        last_messages.created_at AS visible_last_message_at,
        participant_settings.archived_at,
        participant_settings.is_pinned,
        participant_settings.is_muted,
        participant_settings.muted_until,
        participant_settings.is_marked_unread,
        participant_settings.is_restricted,
        participant_settings.message_request_status,
        participant_settings.last_read_message_id,
        last_messages.body AS last_message_body,
        last_messages.is_e2ee AS last_message_is_e2ee,
        last_messages.type AS last_message_type,
        last_messages.id AS last_message_id,
        last_message_attachments.mime_type AS last_message_attachment_mime,
        last_messages.sender_id AS last_message_sender_id,
        last_message_sender.full_name AS last_message_sender_name,
        other_users.id AS direct_user_id,
        other_users.full_name AS direct_name,
        other_users.avatar_url AS direct_avatar_url,
        other_users.role AS direct_user_role,
        other_users.bio AS direct_role,
        other_users.status_message AS direct_status,
        other_users.show_activity_status AS direct_show_activity_status,
        other_users.last_seen_at AS direct_last_seen_at,
        other_users.online_since AS direct_online_since,
        direct_contacts.id AS direct_contact_id,
        direct_contacts.status AS direct_friendship_status,
        direct_contacts.nickname AS direct_nickname,
        member_counts.member_count,
        CASE
          WHEN other_users.show_activity_status = 1
            AND other_users.presence = 'online'
            AND other_users.last_seen_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 MINUTE)
            THEN 'online'
          WHEN other_users.show_activity_status = 1
            AND other_users.presence IN ('away', 'busy') THEN other_users.presence
          ELSE 'offline'
        END AS direct_presence
      FROM conversations
      INNER JOIN conversation_participants AS participant_settings
        ON participant_settings.conversation_id = conversations.id
        AND participant_settings.user_id = ?
        AND participant_settings.left_at IS NULL
        AND participant_settings.hidden_at IS NULL
      LEFT JOIN messages AS last_messages
        ON last_messages.id = (
          SELECT visible_messages.id
          FROM messages AS visible_messages
          LEFT JOIN message_hidden_entries AS hidden_messages
            ON hidden_messages.message_id = visible_messages.id
            AND hidden_messages.user_id = ?
          WHERE visible_messages.conversation_id = conversations.id
            AND visible_messages.deleted_at IS NULL
            AND hidden_messages.id IS NULL
            AND (participant_settings.cleared_at IS NULL OR visible_messages.created_at > participant_settings.cleared_at)
          ORDER BY visible_messages.created_at DESC, visible_messages.id DESC
          LIMIT 1
        )
      LEFT JOIN users AS last_message_sender
        ON last_message_sender.id = last_messages.sender_id
      LEFT JOIN message_attachments AS last_message_attachments
        ON last_message_attachments.id = (
          SELECT message_attachments.id
          FROM message_attachments
          WHERE message_attachments.message_id = last_messages.id
          ORDER BY message_attachments.created_at ASC, message_attachments.id ASC
          LIMIT 1
        )
      LEFT JOIN (
        SELECT
          conversation_id,
          MIN(user_id) AS user_id
        FROM conversation_participants
        WHERE user_id <> ?
          AND left_at IS NULL
        GROUP BY conversation_id
      ) AS other_participants
        ON other_participants.conversation_id = conversations.id
      LEFT JOIN users AS other_users
        ON other_users.id = other_participants.user_id
      LEFT JOIN contacts AS direct_contacts
        ON direct_contacts.owner_user_id = ?
        AND direct_contacts.contact_user_id = other_users.id
      LEFT JOIN (
        SELECT conversation_id, COUNT(*) AS member_count
        FROM conversation_participants
        WHERE left_at IS NULL
        GROUP BY conversation_id
      ) AS member_counts
        ON member_counts.conversation_id = conversations.id
      WHERE conversations.deleted_at IS NULL
        AND ${includeArchived ? 'participant_settings.archived_at IS NOT NULL' : 'participant_settings.archived_at IS NULL'}
      ORDER BY participant_settings.is_pinned DESC, visible_last_message_at DESC, conversations.updated_at DESC`,
      [currentUserId, currentUserId, currentUserId, currentUserId],
    )

    const conversationIds = conversationRows.map((row) => row.id)
    let attachmentRows = []
    let unreadRows = []
    let unreadSenderRows = []

    if (conversationIds.length > 0) {
      const placeholders = conversationIds.map(() => '?').join(',')

      const [
        [batchAttachmentRows],
        [batchUnreadRows],
        [batchUnreadSenderRows],
      ] = await Promise.all([
        pool.execute(
          `SELECT
            messages.conversation_id,
            message_attachments.id,
            message_attachments.message_id,
            message_attachments.original_name,
            message_attachments.mime_type,
            message_attachments.file_size_bytes,
            message_attachments.storage_url,
            message_attachments.view_once,
            message_attachments.viewed_at
          FROM message_attachments
          INNER JOIN messages ON messages.id = message_attachments.message_id
          INNER JOIN conversation_participants AS viewer_cp
            ON viewer_cp.conversation_id = messages.conversation_id
            AND viewer_cp.user_id = ?
          LEFT JOIN message_hidden_entries
            ON message_hidden_entries.message_id = messages.id
            AND message_hidden_entries.user_id = ?
          WHERE messages.conversation_id IN (${placeholders})
            AND messages.deleted_at IS NULL
            AND message_hidden_entries.id IS NULL
            AND (viewer_cp.cleared_at IS NULL OR messages.created_at > viewer_cp.cleared_at)
            AND (COALESCE(message_attachments.view_once, 0) = 0 OR message_attachments.viewed_at IS NULL)
          ORDER BY message_attachments.created_at DESC
          LIMIT 200`,
          [currentUserId, currentUserId, ...conversationIds],
        ),
        pool.execute(
          `SELECT
            conversation_participants.conversation_id,
            COUNT(messages.id) AS unread_count
          FROM conversation_participants
          LEFT JOIN messages
            ON messages.conversation_id = conversation_participants.conversation_id
            AND messages.sender_id <> conversation_participants.user_id
            AND messages.deleted_at IS NULL
            AND messages.type <> 'system'
            AND (conversation_participants.joined_at IS NULL OR messages.created_at >= conversation_participants.joined_at)
            AND (conversation_participants.cleared_at IS NULL OR messages.created_at > conversation_participants.cleared_at)
            AND (
              conversation_participants.last_read_message_id IS NULL
              OR messages.id > conversation_participants.last_read_message_id
            )
          LEFT JOIN message_hidden_entries
            ON message_hidden_entries.message_id = messages.id
            AND message_hidden_entries.user_id = conversation_participants.user_id
          WHERE conversation_participants.user_id = ?
            AND conversation_participants.conversation_id IN (${placeholders})
            AND (messages.id IS NULL OR message_hidden_entries.id IS NULL)
          GROUP BY conversation_participants.conversation_id`,
          [currentUserId, ...conversationIds],
        ),
        pool.execute(
          `SELECT
            messages.conversation_id,
            users.public_id,
            users.full_name,
            users.avatar_url,
            CASE
              WHEN users.show_activity_status = 1
                AND users.presence = 'online'
                AND users.last_seen_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 MINUTE)
                THEN 'online'
              WHEN users.show_activity_status = 1
                AND users.presence IN ('away', 'busy') THEN users.presence
              ELSE 'offline'
            END AS presence,
            MAX(messages.created_at) AS latest_unread_at
          FROM conversation_participants
          INNER JOIN messages
            ON messages.conversation_id = conversation_participants.conversation_id
            AND messages.sender_id <> conversation_participants.user_id
            AND messages.deleted_at IS NULL
            AND messages.type <> 'system'
            AND (conversation_participants.joined_at IS NULL OR messages.created_at >= conversation_participants.joined_at)
            AND (conversation_participants.cleared_at IS NULL OR messages.created_at > conversation_participants.cleared_at)
            AND (
              conversation_participants.last_read_message_id IS NULL
              OR messages.id > conversation_participants.last_read_message_id
            )
          LEFT JOIN message_hidden_entries
            ON message_hidden_entries.message_id = messages.id
            AND message_hidden_entries.user_id = conversation_participants.user_id
          INNER JOIN users ON users.id = messages.sender_id
          WHERE conversation_participants.user_id = ?
            AND conversation_participants.conversation_id IN (${placeholders})
            AND message_hidden_entries.id IS NULL
          GROUP BY
            messages.conversation_id,
            users.public_id,
            users.full_name,
            users.avatar_url,
            users.show_activity_status,
            users.presence,
            users.last_seen_at
          ORDER BY latest_unread_at DESC`,
          [currentUserId, ...conversationIds],
        ),
      ])

      attachmentRows = batchAttachmentRows
      unreadRows = batchUnreadRows
      unreadSenderRows = batchUnreadSenderRows
    }

    const attachmentsByConversation = attachmentRows.reduce((result, row) => {
      const key = row.conversation_id
      result[key] = result[key] || []
      result[key].push(mapAttachment(row))
      return result
    }, {})

    const unreadByConversation = unreadRows.reduce((result, row) => {
      result[row.conversation_id] = Number(row.unread_count || 0)
      return result
    }, {})

    const unreadSendersByConversation = unreadSenderRows.reduce((result, row) => {
      const key = row.conversation_id
      result[key] = result[key] || []
      result[key].push({
        id: row.public_id,
        fullName: row.full_name,
        avatarUrl: row.avatar_url,
        presence: row.presence,
      })
      return result
    }, {})

    const conversations = conversationRows.map((row, index) => {
      const isDirect = row.type === 'direct' || row.type === 'secret'
      const name = isDirect ? row.direct_nickname || row.direct_name : row.title
      const avatar = isDirect ? row.direct_avatar_url : row.avatar_url
      const memberCount = Number(row.member_count || 0)
      const lastMessagePreview = getConversationLastMessagePreview(row)
      const directActivityVisible = row.direct_show_activity_status === undefined || Boolean(row.direct_show_activity_status)
      const directBioVisible = row.direct_show_bio === undefined || Boolean(row.direct_show_bio)
      const directStatusExpired = row.direct_status_expires_at && new Date(row.direct_status_expires_at).getTime() <= Date.now()
      const directStatusVisible = !directStatusExpired && (row.direct_show_status_message === undefined || Boolean(row.direct_show_status_message))
      const unreadCount = Math.max(unreadByConversation[row.id] || 0, row.is_marked_unread ? 1 : 0)

      return {
        id: String(row.id),
        publicId: row.public_id,
        type: row.type,
        name: name || 'Hội thoại',
        role: isDirect ? (directBioVisible ? row.direct_role : null) || 'Thành viên' : row.type === 'support' ? 'Nhóm hỗ trợ' : `${memberCount} thành viên`,
        userRole: isDirect ? (row.direct_user_role || 'user') : null,
        status: isDirect
          ? (directStatusVisible ? row.direct_status : null) || (directActivityVisible ? getPresenceLabel(row.direct_presence, row.direct_last_seen_at) : 'Ngoại tuyến')
          : row.type === 'support'
            ? 'Đang xử lý hỗ trợ'
            : `${memberCount} thành viên`,
        avatar: avatar || null,
        quickEmoji: row.quick_emoji || '👍',
        backgroundImage: row.backgroundImage || null,
        themeColor: row.theme_color || null,
        requireJoinApproval: row.require_join_approval === undefined || row.require_join_approval === null ? true : Boolean(row.require_join_approval),
        onlyAdminsCanSend: Boolean(row.only_admins_can_send),
        accent: accentColors[index % accentColors.length],
        lastMessage: lastMessagePreview.text,
        lastMessageType: row.last_message_type || null,
        lastMessageByMe: row.last_message_sender_id === currentUserId,
        lastMessageSenderName: row.last_message_sender_name || null,
        lastMessageIsAttachment: lastMessagePreview.isAttachment,
        lastMessageIsE2ee: Boolean(lastMessagePreview.isE2ee),
        lastTime: formatRelativeTime(row.visible_last_message_at),
        lastMessageAt: row.visible_last_message_at || null,
        unread: unreadCount,
        markedUnread: Boolean(row.is_marked_unread),
        pinned: Boolean(row.is_pinned),
        muted: isCurrentlyMuted(row.is_muted, row.muted_until),
        mutedUntil: row.muted_until || null,
        restricted: Boolean(row.is_restricted),
        archived: Boolean(row.archived_at),
        messageRequestStatus: row.message_request_status || 'none',
        contactId: row.direct_contact_id ? String(row.direct_contact_id) : null,
        userId: isDirect ? row.direct_user_id : undefined,
        nickname: isDirect ? row.direct_nickname || null : null,
        onlineSince: isDirect && directActivityVisible ? row.direct_online_since || null : null,
        lastSeenAt: isDirect && directActivityVisible ? row.direct_last_seen_at || null : null,
        friendshipStatus: row.direct_friendship_status || null,
        blocked: row.direct_friendship_status === 'blocked',
        presence: isDirect ? row.direct_presence || 'offline' : 'online',
        unreadSenders: unreadSendersByConversation[row.id] || [],
        memberCount,
        messages: [],
        attachments: attachmentsByConversation[row.id] || [],
      }
    })

    response.json({
      conversations,
    })
  } catch (error) {
    next(error)
  }
}

async function createOneToOneConversation(request, response, next, conversationType = 'direct') {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const targetPublicId = typeof request.body.userId === 'string' ? request.body.userId : ''

    if (!targetPublicId) {
      return response.status(422).json({
        message: 'Vui lòng chọn người nhận tin nhắn!',
      })
    }

    const [userRows] = await connection.execute(
      `SELECT id, role
      FROM users
      WHERE public_id = ?
        AND is_active = 1
        AND deleted_at IS NULL
        AND deactivated_at IS NULL
      LIMIT 1`,
      [targetPublicId],
    )
    const targetUser = userRows[0]

    if (!targetUser) {
      return response.status(404).json({
        message: 'Không tìm thấy người dùng!',
      })
    }

    if (targetUser.id === currentUserId) {
      return response.status(422).json({
        message: 'Bạn không thể tự nhắn tin cho chính mình!',
      })
    }

    if (isPrivilegedAccountRole(targetUser.role) && !isPrivilegedAccountRole(request.user.role)) {
      const existingDirectId = await findDirectConversation(connection, currentUserId, targetUser.id, conversationType)
      const isAcceptedFriend = existingDirectId ? true : await areUsersAcceptedFriends(connection, currentUserId, targetUser.id)
      if (!isAcceptedFriend) {
        return response.status(403).json({
          message: 'Bạn không có quyền nhắn tin trực tiếp cho tài khoản quản trị viên này!',
        })
      }
    }

    await connection.beginTransaction()
    const conversationId = await ensureDirectConversationForMessageRequest(
      connection,
      currentUserId,
      targetUser.id,
      conversationType,
    )
    await connection.commit()

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    emitToUsers([currentUserId, targetUser.id], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: conversationType === 'secret' ? 'conversation:secret' : 'conversation:direct',
      userIds: [currentUserId, targetUser.id],
    })

    response.status(201).json({
      conversation,
    })
  } catch (error) {
    await connection.rollback().catch(() => undefined)

    if (error.statusCode) {
      return response.status(error.statusCode).json({
        message: error.message,
      })
    }

    next(error)
  } finally {
    connection.release()
  }
}

async function createDirectConversation(request, response, next) {
  return createOneToOneConversation(request, response, next, 'direct')
}

async function createSecretConversation(request, response, next) {
  return createOneToOneConversation(request, response, next, 'secret')
}

async function createGroupConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const title = typeof request.body.title === 'string' ? request.body.title.trim() : ''
    const description = typeof request.body.description === 'string' ? request.body.description.trim() : null
    let memberIds = []

    try {
      memberIds = JSON.parse(request.body.memberIds || '[]')
    } catch {
      memberIds = []
    }

    if (!title) {
      return response.status(422).json({
        message: 'Tên nhóm là bắt buộc!',
      })
    }

    if (!Array.isArray(memberIds) || memberIds.length === 0) {
      return response.status(422).json({
        message: 'Cần chọn ít nhất một thành viên!',
      })
    }

    const uniquePublicIds = [...new Set(memberIds.filter((id) => typeof id === 'string'))]

    if (uniquePublicIds.length === 0) {
      return response.status(422).json({
        message: 'Danh sách thành viên không hợp lệ!',
      })
    }

    const placeholders = uniquePublicIds.map(() => '?').join(',')
    const [memberRows] = await connection.execute(
      `SELECT id, full_name, role
      FROM users
      WHERE public_id IN (${placeholders})
        AND id <> ?
        AND deleted_at IS NULL
        AND is_active = 1`,
      [...uniquePublicIds, currentUserId],
    )

    if (memberRows.length === 0) {
      return response.status(422).json({
        message: 'Không tìm thấy thành viên phù hợp!',
      })
    }

    if (!isPrivilegedAccountRole(request.user.role)) {
      for (const candidate of memberRows) {
        if (isPrivilegedAccountRole(candidate.role)) {
          const isFriend = await areUsersAcceptedFriends(connection, currentUserId, candidate.id)
          if (!isFriend) {
            return response.status(403).json({
              message: 'Bạn không có quyền thêm tài khoản quản trị viên này vào nhóm!',
            })
          }
        }
      }
    }

    const avatarUrl = request.file
      ? request.file.cloudinary?.secureUrl || request.file.cloudinary?.url
      : null

    await connection.beginTransaction()

    const [conversationResult] = await connection.execute(
      `INSERT INTO conversations (
        public_id,
        type,
        title,
        description,
        avatar_url,
        created_by,
        last_message_at
      ) VALUES (?, 'group', ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [randomUUID(), title, description || null, avatarUrl, currentUserId],
    )
    const conversationId = conversationResult.insertId

    await connection.execute(
      `INSERT INTO conversation_participants (
        conversation_id,
        user_id,
        role,
        last_read_at
      ) VALUES (?, ?, 'owner', CURRENT_TIMESTAMP)`,
      [conversationId, currentUserId],
    )

    if (memberRows.length > 0) {
      const participantPlaceholders = memberRows
        .map(() => '(?, ?, \'member\', CURRENT_TIMESTAMP)')
        .join(', ')
      const participantValues = memberRows.flatMap((member) => [conversationId, member.id])
      await connection.execute(
        `INSERT INTO conversation_participants (
          conversation_id,
          user_id,
          role,
          last_read_at
        ) VALUES ${participantPlaceholders}`,
        participantValues,
      )
    }

    await createSystemMessage(connection, conversationId, currentUserId, `Đã tạo nhóm ${title}!`)

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:created')

    response.status(201).json({
      conversation,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function getConversationMembers(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    if (!members) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    response.json({
      members,
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function getGroupInvite(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureGroupInviteTables()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (!canManageGroup(participant.role)) {
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể tạo liên kết mời!',
      })
    }

    const [existingRows] = await connection.execute(
      `SELECT token
      FROM group_invite_tokens
      WHERE conversation_id = ? AND revoked_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1`,
      [conversationId],
    )
    const existingToken = existingRows[0]?.token

    if (existingToken) {
      return response.json({
        token: existingToken,
      })
    }

    const token = randomUUID()

    await connection.execute(
      `INSERT INTO group_invite_tokens (
        conversation_id,
        token,
        created_by
      ) VALUES (?, ?, ?)`,
      [conversationId, token, currentUserId],
    )

    response.status(201).json({
      token,
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function resetGroupInvite(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureGroupInviteTables()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (!canManageGroup(participant.role)) {
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể đổi liên kết mời!',
      })
    }

    await connection.beginTransaction()
    await connection.execute(
      `UPDATE group_invite_tokens
      SET revoked_at = CURRENT_TIMESTAMP
      WHERE conversation_id = ? AND revoked_at IS NULL`,
      [conversationId],
    )

    const token = randomUUID()

    await connection.execute(
      `INSERT INTO group_invite_tokens (
        conversation_id,
        token,
        created_by
      ) VALUES (?, ?, ?)`,
      [conversationId, token, currentUserId],
    )

    await connection.commit()

    response.status(201).json({
      token,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function previewGroupInvite(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureGroupInviteTables()
    const currentUserId = request.user?.id ? Number(request.user.id) : null
    const token = typeof request.params.token === 'string' ? request.params.token.trim() : ''

    if (!token) {
      return response.status(400).json({
        status: 'invalid',
        message: 'Link mời không hợp lệ!',
      })
    }

    const [inviteRows] = await connection.execute(
      `SELECT
        group_invite_tokens.id,
        group_invite_tokens.conversation_id,
        conversations.public_id,
        conversations.title,
        conversations.avatar_url,
        conversations.require_join_approval
      FROM group_invite_tokens
      INNER JOIN conversations ON conversations.id = group_invite_tokens.conversation_id
      WHERE group_invite_tokens.token = ?
        AND group_invite_tokens.revoked_at IS NULL
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [token],
    )
    const invite = inviteRows[0]

    if (!invite) {
      return response.status(404).json({
        status: 'invalid',
        message: 'Link mời đã hết hạn hoặc không tồn tại!',
      })
    }

    const [countRows] = await connection.execute(
      `SELECT COUNT(*) AS member_count
      FROM conversation_participants
      WHERE conversation_id = ? AND left_at IS NULL`,
      [invite.conversation_id],
    )
    const memberCount = Number(countRows[0]?.member_count ?? 0)
    const requireJoinApproval =
      invite.require_join_approval === undefined || invite.require_join_approval === null
        ? true
        : Boolean(invite.require_join_approval)

    let status = 'unauthenticated'
    if (currentUserId) {
      const [memberRows] = await connection.execute(
        `SELECT role
        FROM conversation_participants
        WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL
        LIMIT 1`,
        [invite.conversation_id, currentUserId],
      )
      if (memberRows[0]) {
        status = 'joined'
      } else {
        const [pendingRows] = await connection.execute(
          `SELECT id
          FROM group_join_requests
          WHERE conversation_id = ? AND user_id = ? AND status = 'pending'
          LIMIT 1`,
          [invite.conversation_id, currentUserId],
        )
        status = pendingRows[0] ? 'pending' : 'eligible'
      }
    }

    return response.json({
      status,
      invite: {
        title: invite.title || 'Nhóm trò chuyện',
        avatarUrl: invite.avatar_url || null,
        memberCount,
        requireJoinApproval,
        conversationId: status === 'joined' ? String(invite.conversation_id) : null,
      },
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function requestGroupJoin(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureGroupInviteTables()
    const currentUserId = request.user.id
    const token = typeof request.params.token === 'string' ? request.params.token.trim() : ''

    if (!token) {
      return response.status(400).json({
        message: 'Link mời không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const [inviteRows] = await connection.execute(
      `SELECT
        group_invite_tokens.id,
        group_invite_tokens.conversation_id,
        conversations.title,
        conversations.require_join_approval,
        conversations.last_message_id
      FROM group_invite_tokens
      INNER JOIN conversations ON conversations.id = group_invite_tokens.conversation_id
      WHERE group_invite_tokens.token = ?
        AND group_invite_tokens.revoked_at IS NULL
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [token],
    )
    const invite = inviteRows[0]

    if (!invite) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Link mời đã hết hạn hoặc không tồn tại!',
      })
    }

    const [memberRows] = await connection.execute(
      `SELECT role
      FROM conversation_participants
      WHERE conversation_id = ?
        AND user_id = ?
        AND left_at IS NULL
      LIMIT 1`,
      [invite.conversation_id, currentUserId],
    )

    if (memberRows[0]) {
      const conversation = await loadConversationSummary(connection, invite.conversation_id, currentUserId)
      await connection.commit()
      return response.json({
        status: 'joined',
        conversation,
      })
    }

    const requireApproval =
      invite.require_join_approval === undefined || invite.require_join_approval === null
        ? true
        : Boolean(invite.require_join_approval)

    if (!requireApproval) {
      await connection.execute(
        `INSERT INTO conversation_participants (
          conversation_id,
          user_id,
          role,
          joined_at,
          left_at,
          hidden_at,
          archived_at,
          is_muted,
          muted_until,
          is_pinned,
          is_marked_unread,
          last_read_message_id,
          last_read_at
        ) VALUES (?, ?, 'member', CURRENT_TIMESTAMP, NULL, NULL, NULL, 0, NULL, 0, 0, ?, CURRENT_TIMESTAMP)
        ON DUPLICATE KEY UPDATE
          role = 'member',
          left_at = NULL,
          hidden_at = NULL,
          archived_at = NULL,
          is_muted = 0,
          muted_until = NULL,
          is_pinned = 0,
          is_marked_unread = 0,
          last_read_message_id = VALUES(last_read_message_id),
          joined_at = CURRENT_TIMESTAMP`,
        [invite.conversation_id, currentUserId, invite.last_message_id || null],
      )

      await createSystemMessage(
        connection,
        invite.conversation_id,
        currentUserId,
        `${request.user.full_name} đã tham gia nhóm qua link mời!`,
      )
      const conversation = await loadConversationSummary(connection, invite.conversation_id, currentUserId)
      await connection.commit()
      await joinUsersToConversation(invite.conversation_id, [currentUserId])
      await emitConversationChanged(connection, invite.conversation_id, currentUserId, 'group:members')
      return response.json({
        status: 'joined',
        conversation,
      })
    }

    const [existingPendingRows] = await connection.execute(
      `SELECT id
      FROM group_join_requests
      WHERE conversation_id = ? AND user_id = ? AND status = 'pending'
      LIMIT 1`,
      [invite.conversation_id, currentUserId],
    )

    if (existingPendingRows[0]) {
      await connection.execute(
        `UPDATE group_join_requests
        SET invite_token_id = ?,
          reviewed_by = NULL,
          reviewed_at = NULL,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
        [invite.id, existingPendingRows[0].id],
      )
    } else {
      await connection.execute(
        `INSERT INTO group_join_requests (
          public_id,
          conversation_id,
          user_id,
          invite_token_id,
          status
        ) VALUES (?, ?, ?, ?, 'pending')`,
        [randomUUID(), invite.conversation_id, currentUserId, invite.id],
      )
    }

    await connection.commit()
    await emitConversationChanged(connection, invite.conversation_id, currentUserId, 'group:join:requested')
    try {
      const [adminRows] = await pool.execute(
        `SELECT cp.user_id FROM conversation_participants cp
         WHERE cp.conversation_id = ?
           AND cp.role IN ('owner', 'admin', 'moderator')
           AND cp.left_at IS NULL
           AND cp.user_id <> ?
           AND COALESCE(cp.is_restricted, 0) = 0
           AND (cp.is_muted = 0 OR (cp.muted_until IS NOT NULL AND cp.muted_until <= CURRENT_TIMESTAMP))`,
        [invite.conversation_id, currentUserId],
      )
      const adminIds = adminRows.map((r) => Number(r.user_id))
      if (adminIds.length > 0) {
        const reqName = request.user.display_name || request.user.full_name
        const notifTitle = `${reqName} yêu cầu tham gia nhóm ${invite.title || ''}`.trim().slice(0, 160)
        const notifValues = adminIds.map((aid) => [
          aid,
          currentUserId,
          invite.conversation_id,
          'system',
          notifTitle,
          invite.title || 'Nhóm chat',
        ])
        await pool.query(
          `INSERT INTO notifications (user_id, actor_id, conversation_id, type, title, body) VALUES ?`,
          [notifValues],
        )
        emitToUsers(adminIds, 'notifications:changed', {
          eventType: 'group:join:requested',
          conversationId: String(invite.conversation_id),
        })
        pushWebNotificationToUsers(adminIds, {
          type: 'system',
          title: notifTitle,
          body: 'Nhấn để xem xét yêu cầu tham gia nhóm.',
          tag: `group-join:${invite.conversation_id}`,
          conversationId: String(invite.conversation_id),
          url: `/chat/${invite.conversation_id}`,
        })
      }
    } catch {
      // Non-fatal
    }

    response.status(202).json({
      status: 'pending',
      message: `Đã gửi yêu cầu tham gia ${invite.title || 'nhóm'}!`,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function listGroupJoinRequests(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureGroupInviteTables()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (!canManageGroup(participant.role)) {
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể xem yêu cầu tham gia!',
      })
    }

    const [rows] = await connection.execute(
      `SELECT
        group_join_requests.public_id,
        group_join_requests.created_at,
        users.public_id AS user_public_id,
        users.id AS user_id,
        users.full_name,
        users.email,
        users.avatar_url
      FROM group_join_requests
      INNER JOIN users ON users.id = group_join_requests.user_id
      WHERE group_join_requests.conversation_id = ?
        AND group_join_requests.status = 'pending'
        AND users.deleted_at IS NULL
      ORDER BY group_join_requests.created_at ASC`,
      [conversationId],
    )

    response.json({
      requests: rows.map((row) => ({
        id: row.public_id,
        user: {
          id: row.user_public_id,
          userId: Number(row.user_id),
          fullName: row.full_name,
          email: row.email,
          avatarUrl: row.avatar_url,
        },
        createdAt: row.created_at,
      })),
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function reviewGroupJoinRequest(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureGroupInviteTables()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const requestPublicId = request.params.requestId
    const action = request.body.action === 'approve' ? 'approve' : 'decline'

    if (!Number.isInteger(conversationId) || !requestPublicId) {
      return response.status(400).json({
        message: 'Yêu cầu duyệt thành viên không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (!canManageGroup(participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ owner hoặc admin mới có thể duyệt thành viên!',
      })
    }

    const [joinRequestRows] = await connection.execute(
      `SELECT
        group_join_requests.id,
        group_join_requests.user_id,
        users.full_name
      FROM group_join_requests
      INNER JOIN users ON users.id = group_join_requests.user_id
      WHERE group_join_requests.public_id = ?
        AND group_join_requests.conversation_id = ?
        AND group_join_requests.status = 'pending'
      LIMIT 1`,
      [requestPublicId, conversationId],
    )
    const joinRequest = joinRequestRows[0]

    if (!joinRequest) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy yêu cầu đang chờ!',
      })
    }

    const nextStatus = action === 'approve' ? 'approved' : 'declined'

    // Prevent unique key collision if this user had a prior approved/declined request row
    await connection.execute(
      `DELETE FROM group_join_requests
      WHERE conversation_id = ?
        AND user_id = ?
        AND status = ?
        AND id <> ?`,
      [conversationId, joinRequest.user_id, nextStatus, joinRequest.id],
    )

    await connection.execute(
      `UPDATE group_join_requests
      SET status = ?,
        reviewed_by = ?,
        reviewed_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [nextStatus, currentUserId, joinRequest.id],
    )

    if (action === 'approve') {
      const [convRows] = await connection.execute(
        `SELECT last_message_id FROM conversations WHERE id = ? LIMIT 1`,
        [conversationId],
      )
      const currentLastMessageId = convRows[0]?.last_message_id ?? null

      await connection.execute(
        `INSERT INTO conversation_participants (
          conversation_id,
          user_id,
          role,
          joined_at,
          left_at,
          hidden_at,
          archived_at,
          is_muted,
          muted_until,
          is_pinned,
          is_marked_unread,
          last_read_message_id,
          last_read_at
        ) VALUES (?, ?, 'member', CURRENT_TIMESTAMP, NULL, NULL, NULL, 0, NULL, 0, 0, ?, CURRENT_TIMESTAMP)
        ON DUPLICATE KEY UPDATE
          role = 'member',
          left_at = NULL,
          hidden_at = NULL,
          archived_at = NULL,
          is_muted = 0,
          muted_until = NULL,
          is_pinned = 0,
          is_marked_unread = 0,
          last_read_message_id = VALUES(last_read_message_id),
          joined_at = CURRENT_TIMESTAMP`,
        [conversationId, joinRequest.user_id, currentLastMessageId],
      )

      await createSystemMessage(connection, conversationId, currentUserId, `${joinRequest.full_name} đã tham gia nhóm chat!`)
    }

    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    await connection.commit()
    if (action === 'approve') {
      await joinUsersToConversation(conversationId, [joinRequest.user_id])
      try {
        const [convTitleRows] = await pool.execute('SELECT title FROM conversations WHERE id = ? LIMIT 1', [conversationId])
        const convTitle = convTitleRows[0]?.title || 'Nhóm chat'
        const notifTitle = `Bạn đã được duyệt tham gia ${convTitle}`.slice(0, 160)
        await pool.execute(
          `INSERT INTO notifications (user_id, actor_id, conversation_id, type, title, body)
           VALUES (?, ?, ?, 'system', ?, ?)`,
          [joinRequest.user_id, currentUserId, conversationId, notifTitle, 'Nhấn để mở cuộc trò chuyện.'],
        )
        emitToUsers([joinRequest.user_id], 'notifications:changed', {
          eventType: 'group:join:approved',
          conversationId: String(conversationId),
        })
        pushWebNotificationToUsers([joinRequest.user_id], {
          type: 'system',
          title: notifTitle,
          body: 'Nhấn để mở cuộc trò chuyện.',
          tag: `group-approved:${conversationId}`,
          conversationId: String(conversationId),
          url: `/chat/${conversationId}`,
        })
      } catch {
        // Non-fatal
      }
    }
    await emitConversationChanged(
      connection,
      conversationId,
      currentUserId,
      'group:join:reviewed',
      [joinRequest.user_id],
    )

    response.json({
      members,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function updateGroupMemberRole(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const targetPublicId = request.params.userId
    const nextRole = typeof request.body?.role === 'string' ? request.body.role.trim() : ''

    if (!Number.isInteger(conversationId) || !targetPublicId || !ASSIGNABLE_GROUP_ROLES.has(nextRole)) {
      return response.status(400).json({
        message: 'Yêu cầu cập nhật quyền không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const actor = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!actor) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (actor.role !== 'owner' && actor.role !== 'admin') {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể cập nhật quyền thành viên!',
      })
    }

    const [targetRows] = await connection.execute(
      `SELECT users.id, users.full_name, conversation_participants.role
      FROM users
      INNER JOIN conversation_participants
        ON conversation_participants.user_id = users.id
        AND conversation_participants.conversation_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE users.public_id = ?
      LIMIT 1`,
      [conversationId, targetPublicId],
    )
    const target = targetRows[0]

    if (!target) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy thành viên trong nhóm!',
      })
    }

    if (target.id === currentUserId) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Không thể tự thay đổi quyền của chính bạn!',
      })
    }

    if (!canManageMemberRole(actor.role, target.role, nextRole)) {
      await connection.rollback()
      return response.status(403).json({
        message: actor.role === 'admin'
          ? 'Admin chỉ có thể bổ nhiệm hoặc thu hồi quyền Phó nhóm!'
          : 'Không thể thay đổi quyền của Owner!',
      })
    }

    if (target.role !== nextRole) {
      await connection.execute(
        `UPDATE conversation_participants
        SET role = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL`,
        [nextRole, conversationId, target.id],
      )

      await createSystemMessage(
        connection,
        conversationId,
        currentUserId,
        buildRoleChangeSystemMessage(target.full_name, target.role, nextRole),
      )
    }

    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    await connection.commit()
    if (target.role !== nextRole) {
      await emitConversationChanged(connection, conversationId, currentUserId, 'group:member:role')
    }

    response.json({
      members,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function transferGroupOwner(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const targetPublicId = request.params.userId

    if (!Number.isInteger(conversationId) || !targetPublicId) {
      return response.status(400).json({
        message: 'Yêu cầu chuyển quyền Owner không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const actor = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!actor) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (actor.role !== 'owner') {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hiện tại mới có thể chuyển Owner!',
      })
    }

    const [targetRows] = await connection.execute(
      `SELECT users.id, users.full_name
      FROM users
      INNER JOIN conversation_participants
        ON conversation_participants.user_id = users.id
        AND conversation_participants.conversation_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE users.public_id = ?
        AND users.id <> ?
      LIMIT 1`,
      [conversationId, targetPublicId, currentUserId],
    )
    const target = targetRows[0]

    if (!target) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy thành viên nhận Owner!',
      })
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET role = CASE
          WHEN user_id = ? THEN 'owner'
          WHEN user_id = ? THEN 'admin'
          ELSE role
        END,
        updated_at = CURRENT_TIMESTAMP
      WHERE conversation_id = ?
        AND user_id IN (?, ?)
        AND left_at IS NULL`,
      [target.id, currentUserId, conversationId, target.id, currentUserId],
    )

    await createSystemMessage(connection, conversationId, currentUserId, `${target.full_name} đã trở thành owner nhóm`)
    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:owner:transferred')

    response.json({
      members,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function updateGroupConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const title = typeof request.body.title === 'string' ? request.body.title.trim() : ''

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    if (!title && !request.file) {
      return response.status(422).json({
        message: 'Cần tên nhóm hoặc avatar mới!',
      })
    }

    await connection.beginTransaction()

    const [conversationRows] = await connection.execute(
      `SELECT conversations.id
      FROM conversations
      INNER JOIN conversation_participants
        ON conversation_participants.conversation_id = conversations.id
        AND conversation_participants.user_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE conversations.id = ?
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, conversationId],
    )

    if (!conversationRows[0]) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!canManageGroup(participant?.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể cập nhật nhóm!',
      })
    }

    const updates = []
    const params = []

    if (title) {
      updates.push('title = ?')
      params.push(title)
    }

    if (request.file) {
      updates.push('avatar_url = ?')
      params.push(request.file.cloudinary?.secureUrl || request.file.cloudinary?.url)
    }

    await connection.execute(
      `UPDATE conversations
      SET ${updates.join(', ')}
      WHERE id = ?`,
      [...params, conversationId],
    )

    if (title) {
      await createSystemMessage(connection, conversationId, currentUserId, `Đã đổi tên nhóm thành ${title}`)
    }

    if (request.file) {
      await createSystemMessage(connection, conversationId, currentUserId, 'Đã cập nhật avatar nhóm')
    }

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:updated')

    response.json({
      conversation,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function addGroupMember(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const targetPublicId = typeof request.body.userId === 'string' ? request.body.userId : ''

    if (!Number.isInteger(conversationId) || !targetPublicId) {
      return response.status(400).json({
        message: 'Yêu cầu thêm thành viên không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const [groupRows] = await connection.execute(
      `SELECT conversations.id
      FROM conversations
      INNER JOIN conversation_participants
        ON conversation_participants.conversation_id = conversations.id
        AND conversation_participants.user_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE conversations.id = ?
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, conversationId],
    )

    if (!groupRows[0]) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!canManageGroup(participant?.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể thêm thành viên!',
      })
    }

    const [targetRows] = await connection.execute(
      `SELECT id, full_name, role
      FROM users
      WHERE public_id = ?
        AND id <> ?
        AND deleted_at IS NULL
        AND is_active = 1
      LIMIT 1`,
      [targetPublicId, currentUserId],
    )
    const targetUser = targetRows[0]

    if (!targetUser) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy thành viên!',
      })
    }

    const access = await assertTargetUserAccess(
      connection,
      request.user,
      targetUser,
      'Bạn không có quyền thêm tài khoản quản trị viên này vào nhóm!',
    )
    if (!access.allowed) {
      await connection.rollback()
      return response.status(access.statusCode).json({
        message: access.message,
      })
    }

    const [convLastRows] = await connection.execute(
      `SELECT last_message_id FROM conversations WHERE id = ? LIMIT 1`,
      [conversationId],
    )
    const currentLastMessageId = convLastRows[0]?.last_message_id ?? null

    await connection.execute(
      `INSERT INTO conversation_participants (
        conversation_id,
        user_id,
        role,
        joined_at,
        left_at,
        hidden_at,
        archived_at,
        is_muted,
        muted_until,
        is_pinned,
        is_marked_unread,
        last_read_message_id,
        last_read_at
      ) VALUES (?, ?, 'member', CURRENT_TIMESTAMP, NULL, NULL, NULL, 0, NULL, 0, 0, ?, CURRENT_TIMESTAMP)
      ON DUPLICATE KEY UPDATE
        role = 'member',
        left_at = NULL,
        hidden_at = NULL,
        archived_at = NULL,
        is_muted = 0,
        muted_until = NULL,
        is_pinned = 0,
        is_marked_unread = 0,
        last_read_message_id = VALUES(last_read_message_id),
        joined_at = CURRENT_TIMESTAMP`,
      [conversationId, targetUser.id, currentLastMessageId],
    )

    await createSystemMessage(connection, conversationId, currentUserId, `${targetUser.full_name} đã tham gia nhóm`)
    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    await connection.commit()
    await joinUsersToConversation(conversationId, [targetUser.id])
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:members')

    response.json({
      members,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function removeGroupMember(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const targetPublicId = request.params.userId

    if (!Number.isInteger(conversationId) || !targetPublicId) {
      return response.status(400).json({
        message: 'Yêu cầu xóa thành viên không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const [groupRows] = await connection.execute(
      `SELECT conversations.id
      FROM conversations
      INNER JOIN conversation_participants
        ON conversation_participants.conversation_id = conversations.id
        AND conversation_participants.user_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE conversations.id = ?
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, conversationId],
    )

    if (!groupRows[0]) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    const participant = await findActiveGroupParticipant(connection, conversationId, currentUserId)

    if (!canManageGroup(participant?.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin mới có thể xoá thành viên!',
      })
    }

    const [targetRows] = await connection.execute(
      `SELECT users.id, users.full_name, conversation_participants.role
      FROM users
      INNER JOIN conversation_participants
        ON conversation_participants.user_id = users.id
        AND conversation_participants.conversation_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE users.public_id = ?
      LIMIT 1`,
      [conversationId, targetPublicId],
    )
    const targetUser = targetRows[0]

    if (!targetUser) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy thành viên trong nhóm!',
      })
    }

    if (targetUser.id === currentUserId || targetUser.role === 'owner') {
      await connection.rollback()
      return response.status(403).json({
        message: 'Không thể xóa Owner hoặc chính bạn khỏi nhóm!',
      })
    }

    if (!canRemoveGroupMember(participant.role, targetUser.role, currentUserId, targetUser.id)) {
      await connection.rollback()
      return response.status(403).json({
        message: participant.role === 'admin'
          ? 'Admin chỉ có thể xóa Phó nhóm hoặc thành viên thường!'
          : 'Phó nhóm chỉ có thể xóa thành viên thường!',
      })
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET left_at = CURRENT_TIMESTAMP,
        role = 'member'
      WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, targetUser.id],
    )

    await createSystemMessage(connection, conversationId, currentUserId, `${targetUser.full_name} đã bị xóa khỏi nhóm!`)
    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    await connection.commit()
    await evictUsersFromConversation(conversationId, [targetUser.id])
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:members', [targetUser.id])

    response.json({
      members,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function updateGroupMemberNickname(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const targetPublicId = request.params.userId
    const nickname = normalizeNickname(request.body.nickname)

    if (!Number.isInteger(conversationId) || !targetPublicId) {
      return response.status(400).json({
        message: 'Yêu cầu cập nhật biệt danh không hợp lệ!',
      })
    }

    if (nickname === false) {
      return response.status(400).json({
        message: 'Biệt danh không được vượt quá 80 ký tự!',
      })
    }

    await connection.beginTransaction()

    const [groupRows] = await connection.execute(
      `SELECT conversations.id, conversation_participants.role AS caller_role
      FROM conversations
      INNER JOIN conversation_participants
        ON conversation_participants.conversation_id = conversations.id
        AND conversation_participants.user_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE conversations.id = ?
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, conversationId],
    )

    if (!groupRows[0]) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    const [targetRows] = await connection.execute(
      `SELECT users.id, users.full_name
      FROM users
      INNER JOIN conversation_participants
        ON conversation_participants.user_id = users.id
        AND conversation_participants.conversation_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE users.public_id = ?
      LIMIT 1`,
      [conversationId, targetPublicId],
    )
    const targetUser = targetRows[0]

    if (!targetUser) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy thành viên trong nhóm!',
      })
    }

    if (targetUser.id !== currentUserId && !canManageGroup(groupRows[0].caller_role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner, Admin hoặc chính thành viên đó mới có thể đổi biệt danh!',
      })
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET custom_title = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL`,
      [nickname, conversationId, targetUser.id],
    )

    const members = await loadConversationMembers(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:member:nickname')

    response.json({
      members,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function leaveGroupConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const [memberRows] = await connection.execute(
      `SELECT users.full_name, conversation_participants.role
      FROM conversations
      INNER JOIN conversation_participants
        ON conversation_participants.conversation_id = conversations.id
        AND conversation_participants.user_id = ?
        AND conversation_participants.left_at IS NULL
      INNER JOIN users ON users.id = conversation_participants.user_id
      WHERE conversations.id = ?
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, conversationId],
    )
    const currentMember = memberRows[0]

    if (!currentMember) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    const [remainingRows] = await connection.execute(
      `SELECT user_id
      FROM conversation_participants
      WHERE conversation_id = ?
        AND user_id <> ?
        AND left_at IS NULL
      ORDER BY FIELD(role, 'admin', 'moderator', 'member'), joined_at ASC
      LIMIT 1`,
      [conversationId, currentUserId],
    )

    if (currentMember.role === 'owner' && remainingRows[0]) {
      await connection.execute(
        `UPDATE conversation_participants
        SET role = 'owner'
        WHERE conversation_id = ? AND user_id = ?`,
        [conversationId, remainingRows[0].user_id],
      )
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET left_at = CURRENT_TIMESTAMP,
        role = 'member'
      WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )

    if (!remainingRows[0]) {
      await connection.execute(
        `UPDATE conversations
        SET deleted_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
        [conversationId],
      )
      await connection.execute(
        `UPDATE group_invite_tokens
        SET revoked_at = CURRENT_TIMESTAMP
        WHERE conversation_id = ? AND revoked_at IS NULL`,
        [conversationId],
      )
    } else {
      await createSystemMessage(connection, conversationId, currentUserId, `${currentMember.full_name} đã rời nhóm!`)
    }

    await connection.commit()
    await evictUsersFromConversation(conversationId, [currentUserId])
    await emitConversationChanged(connection, conversationId, currentUserId, 'group:members', [currentUserId])

    response.status(204).send()
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function disbandGroupConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const [groupRows] = await connection.execute(
      `SELECT conversations.id, conversations.title, conversation_participants.role
      FROM conversations
      INNER JOIN conversation_participants
        ON conversation_participants.conversation_id = conversations.id
        AND conversation_participants.user_id = ?
        AND conversation_participants.left_at IS NULL
      WHERE conversations.id = ?
        AND conversations.type = 'group'
        AND conversations.deleted_at IS NULL
      LIMIT 1`,
      [currentUserId, conversationId],
    )
    const group = groupRows[0]

    if (!group) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy nhóm!',
      })
    }

    if (group.role !== 'owner') {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ owner nhóm mới có quyền giải tán!',
      })
    }

    const [participantRows] = await connection.execute(
      `SELECT user_id
      FROM conversation_participants
      WHERE conversation_id = ? AND left_at IS NULL`,
      [conversationId],
    )
    const participantUserIds = participantRows.map((row) => Number(row.user_id))

    await createSystemMessage(
      connection,
      conversationId,
      currentUserId,
      `${group.title || 'Nhóm'} đã bị giải tán bởi ${request.user.full_name || 'Chủ nhóm'}!`,
    )

    await connection.execute(
      `UPDATE conversations
      SET deleted_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [conversationId],
    )

    await connection.execute(
      `UPDATE conversation_participants
      SET left_at = CURRENT_TIMESTAMP
      WHERE conversation_id = ? AND left_at IS NULL`,
      [conversationId],
    )

    await connection.commit()
    await evictUsersFromConversation(conversationId, participantUserIds)
    emitToUsers(participantUserIds, 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'group:disbanded',
      userIds: participantUserIds,
    })

    response.json({
      message: 'Nhóm đã được giải tán!',
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function getMessages(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    const messagePage = await loadConversationMessages(connection, conversationId, currentUserId, {
      aroundMessageId: request.query.around,
      beforeMessageId: request.query.before,
      limit: request.query.limit,
    })

    response.json({
      ...messagePage,
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function searchConversationMessages(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureMessagePinsTable()
    await ensureMessageHiddenEntriesTable()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    const rawQuery = typeof request.query.q === 'string' ? request.query.q.trim() : ''
    const senderId = Number(request.query.senderId)
    const hasSenderId = Number.isInteger(senderId) && senderId > 0
    const type = typeof request.query.type === 'string' ? request.query.type : 'all'
    const dateFrom = typeof request.query.dateFrom === 'string' ? request.query.dateFrom : ''
    const dateTo = typeof request.query.dateTo === 'string' ? request.query.dateTo : ''
    const requestedLimit = Number(request.query.limit)
    const limit =
      Number.isInteger(requestedLimit) && requestedLimit > 0
        ? Math.min(requestedLimit, 50)
        : 30

    const filters = [
      'messages.conversation_id = ?',
      'messages.deleted_at IS NULL',
      'COALESCE(messages.is_e2ee, 0) = 0',
      'message_hidden_entries.id IS NULL',
    ]
    const params = [currentUserId, conversationId]

    if (rawQuery) {
      filters.push(`(
        messages.body LIKE ?
        OR message_attachments.original_name LIKE ?
      )`)
      params.push(`%${rawQuery}%`, `%${rawQuery}%`)
    }

    if (hasSenderId) {
      filters.push('messages.sender_id = ?')
      params.push(senderId)
    }

    if (type === 'text') {
      filters.push("messages.type = 'text'")
    } else if (type === 'image') {
      filters.push("messages.type = 'image'")
    } else if (type === 'audio') {
      filters.push("messages.type = 'audio'")
    } else if (type === 'attachment') {
      filters.push("messages.type IN ('image', 'audio', 'file', 'video')")
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      filters.push('messages.created_at >= ?')
      params.push(`${dateFrom} 00:00:00`)
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      filters.push('messages.created_at <= ?')
      params.push(`${dateTo} 23:59:59`)
    }

    const [messageRows] = await connection.execute(
      `SELECT
        messages.id,
        messages.parent_message_id,
        messages.sender_id,
        messages.type,
        messages.body,
        messages.metadata,
        messages.is_e2ee,
        messages.e2ee_type,
        messages.status,
        messages.edited_at,
        messages.created_at,
        messages.updated_at,
        MIN(message_pins.created_at) AS pinned_at,
        users.full_name AS sender_name,
        users.avatar_url AS sender_avatar_url,
        parent_messages.sender_id AS parent_sender_id,
        parent_messages.type AS parent_type,
        parent_messages.body AS parent_body,
        parent_messages.is_e2ee AS parent_is_e2ee,
        parent_messages.deleted_at AS parent_deleted_at,
        parent_users.full_name AS parent_sender_name,
        MAX(message_receipts.delivered_at) AS latest_delivered_at,
        MAX(message_receipts.read_at) AS latest_read_at
      FROM messages
      INNER JOIN users ON users.id = messages.sender_id
      LEFT JOIN messages AS parent_messages
        ON parent_messages.id = messages.parent_message_id
        AND parent_messages.conversation_id = messages.conversation_id
      LEFT JOIN users AS parent_users ON parent_users.id = parent_messages.sender_id
      LEFT JOIN message_attachments ON message_attachments.message_id = messages.id
      LEFT JOIN message_receipts
        ON message_receipts.message_id = messages.id
        AND message_receipts.user_id <> messages.sender_id
      LEFT JOIN message_pins
        ON message_pins.message_id = messages.id
        AND (message_pins.conversation_id = messages.conversation_id OR message_pins.conversation_id IS NULL)
      LEFT JOIN message_hidden_entries
        ON message_hidden_entries.message_id = messages.id
        AND message_hidden_entries.user_id = ?
      WHERE ${filters.join('\n        AND ')}
      GROUP BY
        messages.id,
        messages.parent_message_id,
        messages.sender_id,
        messages.type,
        messages.body,
        messages.metadata,
        messages.is_e2ee,
        messages.e2ee_type,
        messages.status,
        messages.edited_at,
        messages.created_at,
        messages.updated_at,
        users.full_name,
        users.avatar_url,
        parent_messages.sender_id,
        parent_messages.type,
        parent_messages.body,
        parent_messages.is_e2ee,
        parent_messages.deleted_at,
        parent_users.full_name
      ORDER BY messages.created_at DESC, messages.id DESC
      LIMIT ${limit}`,
      params,
    )

    const messageIds = messageRows.map((row) => row.id)
    let attachmentRows = []

    if (messageIds.length > 0) {
      const placeholders = messageIds.map(() => '?').join(',')
      ;[attachmentRows] = await connection.execute(
        `SELECT
          message_id,
          original_name,
          mime_type,
          file_size_bytes,
          storage_url
        FROM message_attachments
        WHERE message_id IN (${placeholders})
        ORDER BY created_at ASC`,
        messageIds,
      )
    }

    const attachmentsByMessage = attachmentRows.reduce((result, row) => {
      result[row.message_id] = result[row.message_id] || []
      result[row.message_id].push(mapAttachment(row))
      return result
    }, {})

    response.json({
      messages: messageRows.map((row) => mapMessage(row, currentUserId, attachmentsByMessage)),
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function listConversationCalls(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    const [rows] = await connection.execute(
      `SELECT
        call_logs.public_id,
        call_logs.started_by,
        call_logs.type,
        call_logs.status,
        call_logs.started_at,
        call_logs.ended_at,
        call_logs.duration_seconds,
        callers.public_id AS caller_public_id,
        callers.full_name AS caller_name,
        callers.avatar_url AS caller_avatar_url,
        current_participant.status AS participant_status
      FROM call_logs
      INNER JOIN users AS callers ON callers.id = call_logs.started_by
      LEFT JOIN call_participants AS current_participant
        ON current_participant.call_log_id = call_logs.id
        AND current_participant.user_id = ?
      WHERE call_logs.conversation_id = ?
      ORDER BY call_logs.started_at DESC, call_logs.id DESC
      LIMIT 30`,
      [currentUserId, conversationId],
    )

    const calls = rows.map((row) => {
      const durationSeconds = Number(row.duration_seconds || 0)
      const direction = row.started_by === currentUserId ? 'outgoing' : 'incoming'
      const isMissed =
        row.participant_status === 'missed' ||
        (row.status === 'missed' && direction === 'incoming')

      return {
        id: String(row.public_id),
        type: row.type,
        status: row.status,
        direction,
        startedAt: row.started_at,
        endedAt: row.ended_at || null,
        durationSeconds,
        time: formatCallDateTime(row.started_at),
        durationLabel: formatCallDuration(durationSeconds),
        statusLabel: getCallStatusLabel(row.status, row.participant_status),
        isMissed,
        caller: {
          id: String(row.caller_public_id),
          userId: Number(row.started_by),
          fullName: row.caller_name,
          avatarUrl: row.caller_avatar_url || null,
        },
      }
    })

    response.json({
      calls,
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function getCallIceServers(_request, response) {
  const defaultIceServers = [{ urls: 'stun:stun.l.google.com:19302' }]
  let iceServers = defaultIceServers

  if (process.env.RTC_ICE_SERVERS) {
    try {
      const parsed = JSON.parse(process.env.RTC_ICE_SERVERS)
      if (Array.isArray(parsed) && parsed.length > 0) {
        const valid = parsed.filter((item) => item && typeof item === 'object' && Boolean(item.urls))
        if (valid.length > 0) {
          iceServers = valid
        }
      }
    } catch {
      // ignore malformed RTC_ICE_SERVERS
    }
  } else if (process.env.TURN_URLS) {
    const turnUrls = process.env.TURN_URLS.split(',')
      .map((u) => u.trim())
      .filter(Boolean)
    if (turnUrls.length > 0) {
      iceServers = [
        ...defaultIceServers,
        {
          urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls,
          ...(process.env.TURN_USERNAME ? { username: process.env.TURN_USERNAME } : {}),
          ...(process.env.TURN_CREDENTIAL ? { credential: process.env.TURN_CREDENTIAL } : {}),
        },
      ]
    }
  }

  response.json({ iceServers })
}

async function getActiveConversationCall(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    const [rows] = await connection.execute(
      `SELECT
        call_logs.id,
        call_logs.public_id,
        call_logs.conversation_id,
        call_logs.started_by,
        call_logs.type,
        call_logs.status,
        call_logs.started_at,
        conversations.type AS conversation_type,
        conversations.title AS conversation_title,
        conversations.avatar_url AS conversation_avatar_url,
        users.public_id AS caller_public_id,
        users.full_name AS caller_name,
        users.avatar_url AS caller_avatar_url
      FROM call_logs
      INNER JOIN conversations ON conversations.id = call_logs.conversation_id
      INNER JOIN users ON users.id = call_logs.started_by
      WHERE call_logs.conversation_id = ?
        AND call_logs.status IN ('ringing', 'ongoing')
      ORDER BY call_logs.id DESC
      LIMIT 1`,
      [conversationId],
    )

    const call = rows[0]
    if (!call) {
      return response.json({ activeCall: null })
    }

    const [participantRows] = await connection.execute(
      `SELECT users.id, users.public_id, users.full_name, users.avatar_url
      FROM conversation_participants
      INNER JOIN users ON users.id = conversation_participants.user_id
      WHERE conversation_participants.conversation_id = ?
        AND conversation_participants.left_at IS NULL
        AND users.is_active = 1
        AND users.deleted_at IS NULL`,
      [conversationId],
    )

    const [activeRows] = await connection.execute(
      `SELECT users.id, users.public_id, users.full_name, users.avatar_url
      FROM call_participants
      INNER JOIN users ON users.id = call_participants.user_id
      WHERE call_participants.call_log_id = ?
        AND call_participants.status = 'joined'
        AND users.is_active = 1
        AND users.deleted_at IS NULL`,
      [call.id],
    )

    let conversationName = call.conversation_title || 'Nhóm chat'
    let conversationAvatar = call.conversation_avatar_url || null
    if (call.conversation_type === 'direct' || call.conversation_type === 'secret') {
      const other = participantRows.find((row) => Number(row.id) !== Number(currentUserId))
      conversationName = other?.full_name || 'Hội thoại'
      conversationAvatar = other?.avatar_url || null
    }

    response.json({
      activeCall: {
        callId: String(call.public_id),
        conversationId: String(call.conversation_id),
        conversationName,
        conversationAvatar,
        type: call.type,
        status: call.status,
        startedAt: call.started_at,
        direction: Number(call.started_by) === Number(currentUserId) ? 'outgoing' : 'incoming',
        caller: {
          id: String(call.caller_public_id),
          userId: Number(call.started_by),
          fullName: call.caller_name,
          avatarUrl: call.caller_avatar_url || null,
        },
        participants: participantRows.map((row) => ({
          id: String(row.public_id),
          userId: Number(row.id),
          fullName: row.full_name,
          avatarUrl: row.avatar_url || null,
        })),
        activeParticipants: activeRows.map((row) => ({
          id: String(row.public_id),
          userId: Number(row.id),
          fullName: row.full_name,
          avatarUrl: row.avatar_url || null,
        })),
      },
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function getTypingStatus(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    const now = Date.now()
    pruneTypingIndicators(now)

    const typingUsers = Array.from(typingIndicators.values()).filter(
      (indicator) =>
        indicator.conversationId === conversationId &&
        indicator.userId !== currentUserId &&
        indicator.expiresAt > now,
    )

    response.json({
      isTyping: typingUsers.length > 0,
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function updateTypingStatus(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const isTyping = Boolean(request.body.isTyping)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn!',
      })
    }

    const [typingPrefRows] = await connection.execute(
      `SELECT show_typing_indicator FROM users WHERE id = ? LIMIT 1`,
      [currentUserId],
    )
    if (typingPrefRows[0]?.show_typing_indicator === 0) {
      typingIndicators.delete(getTypingKey(conversationId, currentUserId))
      return response.json({ isTyping: false })
    }

    const key = getTypingKey(conversationId, currentUserId)

    if (isTyping) {
      typingIndicators.set(key, {
        conversationId,
        userId: currentUserId,
        userName: request.user.display_name || request.user.full_name || 'Thành viên',
        expiresAt: Date.now() + TYPING_TTL_MS,
      })
    } else {
      typingIndicators.delete(key)
    }

    emitToConversationExceptUser(conversationId, currentUserId, 'conversation:typing', {
      conversationId: String(conversationId),
      userId: request.user.public_id || String(currentUserId),
      userNumericId: currentUserId,
      userName: request.user.display_name || request.user.full_name || 'Thành viên',
      isTyping,
    })

    response.json({
      isTyping,
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

async function createMessage(request, response, next) {
  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const rawText = typeof request.body.text === 'string' ? request.body.text : ''
    const parentMessageId =
      request.body.parentMessageId === null || request.body.parentMessageId === undefined
        ? null
        : Number(request.body.parentMessageId)
    const isE2ee = Boolean(request.body.isE2ee)
    const rawE2eeType = request.body.e2eeType
    const e2eeType = rawE2eeType !== undefined && rawE2eeType !== null ? Number(rawE2eeType) : null
    const rawClientMessageId = typeof request.body.clientMessageId === 'string' ? request.body.clientMessageId.trim() : ''
    const clientMessageId =
      rawClientMessageId && rawClientMessageId.length <= 80 && /^[A-Za-z0-9_.:-]+$/.test(rawClientMessageId)
        ? rawClientMessageId
        : null

    if (parentMessageId !== null && !Number.isInteger(parentMessageId)) {
      return response.status(400).json({
        message: 'Tin nhắn được trả lời không hợp lệ.',
      })
    }

    const [participantRows] = await pool.execute(
      `SELECT cp.id, cp.role, c.type AS conversation_type
      FROM conversation_participants cp
      INNER JOIN conversations c ON c.id = cp.conversation_id
      WHERE cp.conversation_id = ? AND cp.user_id = ? AND cp.left_at IS NULL AND c.deleted_at IS NULL
      LIMIT 1`,
      [conversationId, currentUserId],
    )

    const participantRow = participantRows[0]
    if (!participantRow) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    const isSecretConversation = participantRow.conversation_type === 'secret'
    if (isSecretConversation && !isE2ee) {
      return response.status(422).json({
        message: 'Hội thoại bí mật chỉ chấp nhận tin nhắn được mã hóa đầu cuối (E2EE)!',
      })
    }
    if (!isSecretConversation && isE2ee) {
      return response.status(422).json({
        message: 'Chỉ có thể gửi tin nhắn E2EE trong hội thoại bí mật!',
      })
    }

    let finalBody = ''
    let finalE2eeType = null
    if (isE2ee) {
      if (e2eeType !== 1 && e2eeType !== 3) {
        return response.status(422).json({
          message: 'Loại gói mã hóa E2EE không hợp lệ!',
        })
      }
      if (!rawText || !/^[A-Za-z0-9+/=]{8,}$/.test(rawText)) {
        return response.status(422).json({
          message: 'Dữ liệu mã hóa E2EE phải là chuỗi Base64 hợp lệ!',
        })
      }
      finalBody = rawText
      finalE2eeType = e2eeType
    } else {
      const trimmed = rawText.trim()
      if (!trimmed) {
        return response.status(422).json({
          message: 'Nội dung tin nhắn là bắt buộc!',
        })
      }
      const moderationResult = await applyTextModeration(trimmed, { isE2ee: false })
      if (moderationResult.blocked) {
        return response.status(422).json({
          code: 'MODERATION_BLOCKED',
          message: moderationResult.errorMessage,
        })
      }
      finalBody = moderationResult.text
    }

    await ensureConversationSchemaOnce()
    const connection = await pool.getConnection()

    try {
      await connection.beginTransaction()

      if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
        await connection.rollback()
        return response.status(403).json({
          message: 'Hội thoại đã bị chặn!',
        })
      }

      if (await isGroupSendRestricted(connection, conversationId, participantRow.role)) {
        await connection.rollback()
        return response.status(403).json({
          message: 'Nhóm này chỉ cho phép Quản trị viên gửi tin nhắn!',
        })
      }

      if (parentMessageId !== null) {
        const [parentRows] = await connection.execute(
          `SELECT id
          FROM messages
          WHERE id = ?
            AND conversation_id = ?
            AND deleted_at IS NULL
          LIMIT 1`,
          [parentMessageId, conversationId],
        )

        if (!parentRows[0]) {
          await connection.rollback()
          return response.status(404).json({
            message: 'Không tìm thấy tin nhắn được trả lời.',
          })
        }
      }

      if (clientMessageId) {
        const [duplicateRows] = await connection.execute(
          `SELECT id
          FROM messages
          WHERE conversation_id = ?
            AND sender_id = ?
            AND client_message_id = ?
            AND deleted_at IS NULL
          LIMIT 1`,
          [conversationId, currentUserId, clientMessageId],
        )

        if (duplicateRows[0]) {
          const { messages: existingMessages } = await loadConversationMessages(connection, conversationId, currentUserId, {
            messageId: duplicateRows[0].id,
          })
          const existingMessage = existingMessages.find((message) => message.id === String(duplicateRows[0].id))
          await connection.commit()
          return response.status(200).json({
            message: existingMessage,
            deduplicated: true,
          })
        }
      }

      let insertResult
      try {
        ;[insertResult] = await connection.execute(
          `INSERT INTO messages (
            public_id,
            conversation_id,
            sender_id,
            parent_message_id,
            type,
            body,
            status,
            is_e2ee,
            e2ee_type,
            client_message_id
          ) VALUES (?, ?, ?, ?, 'text', ?, 'sent', ?, ?, ?)`,
          [randomUUID(), conversationId, currentUserId, parentMessageId, finalBody, isE2ee, finalE2eeType, clientMessageId],
        )
      } catch (insertError) {
        if (insertError && insertError.code === 'ER_DUP_ENTRY' && clientMessageId) {
          const [winnerRows] = await connection.execute(
            `SELECT id
            FROM messages
            WHERE conversation_id = ?
              AND sender_id = ?
              AND client_message_id = ?
              AND deleted_at IS NULL
            LIMIT 1`,
            [conversationId, currentUserId, clientMessageId],
          )
          if (winnerRows[0]) {
            const { messages: existingMessages } = await loadConversationMessages(connection, conversationId, currentUserId, {
              messageId: winnerRows[0].id,
            })
            const existingMessage = existingMessages.find((message) => message.id === String(winnerRows[0].id))
            await connection.commit()
            return response.status(200).json({
              message: existingMessage,
              deduplicated: true,
            })
          }
        }
        throw insertError
      }
      const result = insertResult

      const moderatedText = finalBody

      const [conversationRows] = await connection.execute(
        `SELECT type, title
        FROM conversations
        WHERE id = ?
        LIMIT 1`,
        [conversationId],
      )
      const conversation = conversationRows[0]
      let mentionedMembers = []

      if (!isE2ee && (conversation?.type === 'group' || conversation?.type === 'support')) {
        const members = await loadConversationMembers(connection, conversationId, currentUserId)
        ;({ mentionedMembers } = await syncMentionNotifications(connection, {
          conversationId,
          messageId: result.insertId,
          actorUserId: currentUserId,
          actorName: request.user.display_name || request.user.full_name,
          text: moderatedText,
          members,
        }))

      }

      await connection.execute(
        `UPDATE conversations
        SET last_message_id = ?, last_message_at = CURRENT_TIMESTAMP
        WHERE id = ?`,
        [result.insertId, conversationId],
      )

      await unhideAndUnarchiveParticipantsOnNewMessage(connection, conversationId)

      await connection.execute(
        `UPDATE conversation_participants
        SET last_read_message_id = ?,
          last_read_at = CURRENT_TIMESTAMP,
          is_marked_unread = 0,
          message_request_status = 'none'
        WHERE conversation_id = ? AND user_id = ?`,
        [result.insertId, conversationId, currentUserId],
      )

      await connection.execute(
      `INSERT INTO message_receipts (message_id, user_id, delivered_at, read_at)
        VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON DUPLICATE KEY UPDATE
          delivered_at = COALESCE(delivered_at, VALUES(delivered_at)),
          read_at = COALESCE(read_at, VALUES(read_at))`,
        [result.insertId, currentUserId],
      )

      const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, {
        messageId: result.insertId,
      })
      const createdMessage = messages.find((message) => message.id === String(result.insertId))
      const mentionedUserIds = mentionedMembers.map((member) => member.userId)
      const pushRecipientIds = (
        await loadConversationPushRecipientIds(
        connection,
        conversationId,
        currentUserId,
        )
      ).filter((userId) => !mentionedUserIds.includes(userId))

      await connection.commit()
      await emitConversationChanged(connection, conversationId, currentUserId, 'message:created')
      const senderLabel = request.user.display_name || request.user.full_name
      const safePushBody = isE2ee
        ? 'Đã gửi một tin nhắn được mã hóa đầu cuối!'
        : (moderatedText || '').slice(0, 300) || 'Đã gửi một tin nhắn mới!'
      pushWebNotificationToUsers(pushRecipientIds, {
        type: 'message',
        title: senderLabel,
        body: safePushBody,
        tag: `conversation:${conversationId}`,
        renotify: true,
        conversationId: String(conversationId),
        messageId: String(result.insertId),
        url: `/chat/${conversationId}`,
      })
      if (mentionedUserIds.length > 0) {
        emitToUsers(
          mentionedUserIds,
          'notifications:changed',
          {
            eventType: 'mention',
            conversationId: String(conversationId),
            messageId: String(result.insertId),
            actorUserId: String(currentUserId),
          },
        )
        pushWebNotificationToUsers(
          mentionedUserIds,
          {
            type: 'mention',
            title: `${senderLabel} đã nhắc đến bạn!`,
            body: isE2ee ? 'Tin nhắn được mã hóa đầu cuối' : moderatedText.slice(0, 300),
            tag: `mention:${result.insertId}`,
            renotify: true,
            conversationId: String(conversationId),
            messageId: String(result.insertId),
            url: `/chat/${conversationId}`,
          },
        )
      }

      response.status(201).json({
        message: createdMessage,
      })
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
  } catch (error) {
    next(error)
  }
}

async function createAttachmentMessage(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!request.file) {
      return response.status(422).json({
        message: 'Vui lòng chọn file cần gửi!',
      })
    }

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    await ensureConversationSchemaOnce()
    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn!',
      })
    }

    const [convTypeRows] = await connection.execute(
      `SELECT type FROM conversations WHERE id = ? LIMIT 1`,
      [conversationId],
    )
    if (convTypeRows[0]?.type === 'secret') {
      await connection.rollback()
      return response.status(422).json({
        message: 'Hội thoại bí mật E2EE hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối!',
      })
    }

    if (await isGroupSendRestricted(connection, conversationId, participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Nhóm này chỉ cho phép Quản trị viên gửi tin nhắn!',
      })
    }

    const rawParentId = request.body?.parentMessageId
    const parentMessageId =
      rawParentId === null || rawParentId === undefined || rawParentId === ''
        ? null
        : Number(rawParentId)
    if (parentMessageId !== null) {
      if (!Number.isInteger(parentMessageId)) {
        await connection.rollback()
        return response.status(400).json({ message: 'Tin nhắn được trả lời không hợp lệ.' })
      }
      const [parentRows] = await connection.execute(
        `SELECT id FROM messages WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL LIMIT 1`,
        [parentMessageId, conversationId],
      )
      if (!parentRows[0]) {
        await connection.rollback()
        return response.status(404).json({ message: 'Không tìm thấy tin nhắn được trả lời.' })
      }
    }

    const rawCaption =
      typeof request.body?.caption === 'string'
        ? request.body.caption.trim()
        : typeof request.body?.text === 'string'
          ? request.body.text.trim()
          : ''
    const isCaptionE2ee = Boolean(request.body?.isE2ee)
    const captionModeration = rawCaption ? await applyTextModeration(rawCaption, { isE2ee: isCaptionE2ee }) : { text: '', blocked: false }
    if (captionModeration.blocked) {
      await connection.rollback()
      return response.status(422).json({
        code: 'MODERATION_BLOCKED',
        message: captionModeration.errorMessage,
      })
    }
    const moderatedCaption = captionModeration.text
    const viewOnce = request.body?.viewOnce === true || request.body?.viewOnce === 'true' || request.body?.viewOnce === '1'

    const normalizedFilename = request.file.cloudinary?.publicId || request.file.originalname
    const storageUrl = request.file.cloudinary?.secureUrl || request.file.cloudinary?.url
    const messageType = request.file.mimetype.startsWith('audio/')
      ? 'audio'
      : request.file.mimetype.startsWith('video/')
        ? 'video'
        : request.file.mimetype.startsWith('image/')
          ? 'image'
          : 'file'
    const body = moderatedCaption || request.file.originalname

    const [result] = await connection.execute(
      `INSERT INTO messages (
        public_id,
        conversation_id,
        sender_id,
        parent_message_id,
        type,
        body,
        status
      ) VALUES (?, ?, ?, ?, ?, ?, 'sent')`,
      [randomUUID(), conversationId, currentUserId, parentMessageId, messageType, body],
    )

    await connection.execute(
      `INSERT INTO message_attachments (
        message_id,
        uploader_id,
        file_name,
        original_name,
        mime_type,
        file_size_bytes,
        storage_url,
        thumbnail_url,
        view_once
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        result.insertId,
        currentUserId,
        normalizedFilename,
        request.file.originalname,
        request.file.mimetype,
        request.file.size,
        storageUrl,
        messageType === 'image' || messageType === 'video' ? storageUrl : null,
        viewOnce && (messageType === 'image' || messageType === 'video') ? 1 : 0,
      ],
    )

    await connection.execute(
      `UPDATE conversations
      SET last_message_id = ?, last_message_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [result.insertId, conversationId],
    )

    await unhideAndUnarchiveParticipantsOnNewMessage(connection, conversationId)

    await connection.execute(
      `UPDATE conversation_participants
      SET last_read_message_id = ?,
        last_read_at = CURRENT_TIMESTAMP,
        is_marked_unread = 0,
        message_request_status = 'none'
      WHERE conversation_id = ? AND user_id = ?`,
      [result.insertId, conversationId, currentUserId],
    )

    await connection.execute(
      `INSERT INTO message_receipts (message_id, user_id, delivered_at, read_at)
      VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON DUPLICATE KEY UPDATE
        delivered_at = COALESCE(delivered_at, VALUES(delivered_at)),
        read_at = COALESCE(read_at, VALUES(read_at))`,
      [result.insertId, currentUserId],
    )

    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, {
      messageId: result.insertId,
    })
    const createdMessage = messages.find((message) => message.id === String(result.insertId))
    const pushRecipientIds = await loadConversationPushRecipientIds(
      connection,
      conversationId,
      currentUserId,
    )

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'message:created')
    pushWebNotificationToUsers(pushRecipientIds, {
      type: 'message',
      title: request.user.display_name || request.user.full_name,
      body:
        messageType === 'image'
          ? 'Đã gửi một ảnh!'
          : messageType === 'video'
            ? 'Đã gửi một video!'
            : messageType === 'audio'
              ? 'Đã gửi một tin nhắn thoại!'
              : 'Đã gửi một tệp!',
      tag: `conversation:${conversationId}`,
      renotify: true,
      conversationId: String(conversationId),
      messageId: String(result.insertId),
      url: `/chat/${conversationId}`,
    })

    response.status(201).json({
      message: createdMessage,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function createGifMessage(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const title =
      typeof request.body.title === 'string' && request.body.title.trim()
        ? request.body.title.trim().slice(0, 120)
        : 'GIF'
    const gifUrl = typeof request.body.url === 'string' ? request.body.url.trim() : ''
    const sizeBytes = Number.isFinite(Number(request.body.sizeBytes))
      ? Math.max(0, Math.floor(Number(request.body.sizeBytes)))
      : 0

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    if (!isAllowedGifOrStickerUrl(gifUrl)) {
      return response.status(422).json({
        message: 'Đường dẫn GIF hoặc Sticker không được hỗ trợ!',
      })
    }

    await ensureConversationSchemaOnce()
    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn!',
      })
    }

    const [convTypeRows] = await connection.execute(
      `SELECT type FROM conversations WHERE id = ? LIMIT 1`,
      [conversationId],
    )
    if (convTypeRows[0]?.type === 'secret') {
      await connection.rollback()
      return response.status(422).json({
        message: 'Hội thoại bí mật E2EE hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối!',
      })
    }

    if (await isGroupSendRestricted(connection, conversationId, participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Nhóm này chỉ cho phép Quản trị viên gửi tin nhắn!',
      })
    }

    const [result] = await connection.execute(
      `INSERT INTO messages (
        public_id,
        conversation_id,
        sender_id,
        type,
        body,
        status
      ) VALUES (?, ?, ?, 'image', ?, 'sent')`,
      [randomUUID(), conversationId, currentUserId, title],
    )

    const isPngOrWebp = /\.(png|webp)(\?|$)/i.test(gifUrl)
    const mimeType = isPngOrWebp ? (gifUrl.toLowerCase().includes('.webp') ? 'image/webp' : 'image/png') : 'image/gif'

    await connection.execute(
      `INSERT INTO message_attachments (
        message_id,
        uploader_id,
        file_name,
        original_name,
        mime_type,
        file_size_bytes,
        storage_url,
        thumbnail_url
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [result.insertId, currentUserId, `media-${result.insertId}`, title, mimeType, sizeBytes, gifUrl, gifUrl],
    )

    await connection.execute(
      `UPDATE conversations
      SET last_message_id = ?, last_message_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [result.insertId, conversationId],
    )

    await unhideAndUnarchiveParticipantsOnNewMessage(connection, conversationId)

    await connection.execute(
      `UPDATE conversation_participants
      SET last_read_message_id = ?,
        last_read_at = CURRENT_TIMESTAMP,
        is_marked_unread = 0,
        message_request_status = 'none'
      WHERE conversation_id = ? AND user_id = ?`,
      [result.insertId, conversationId, currentUserId],
    )

    await connection.execute(
      `INSERT INTO message_receipts (message_id, user_id, delivered_at, read_at)
      VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON DUPLICATE KEY UPDATE
        delivered_at = COALESCE(delivered_at, VALUES(delivered_at)),
        read_at = COALESCE(read_at, VALUES(read_at))`,
      [result.insertId, currentUserId],
    )

    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, {
      messageId: result.insertId,
    })
    const createdMessage = messages.find((message) => message.id === String(result.insertId))
    const pushRecipientIds = await loadConversationPushRecipientIds(
      connection,
      conversationId,
      currentUserId,
    )

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'message:created')
    pushWebNotificationToUsers(pushRecipientIds, {
      type: 'message',
      title: request.user.display_name || request.user.full_name,
      body: 'Đã gửi một GIF!',
      tag: `conversation:${conversationId}`,
      renotify: true,
      conversationId: String(conversationId),
      messageId: String(result.insertId),
      url: `/chat/${conversationId}`,
    })

    response.status(201).json({
      message: createdMessage,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function updateMessage(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)
    const text = typeof request.body.text === 'string' ? request.body.text.trim() : ''

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({
        message: 'Đường dẫn tin nhắn không hợp lệ!',
      })
    }

    if (!text) {
      return response.status(422).json({
        message: 'Nội dung tin nhắn là bắt buộc!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn!',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, sender_id, type, status, is_e2ee
      FROM messages
      WHERE id = ?
        AND conversation_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [messageId, conversationId],
    )

    const message = messageRows[0]

    if (!message) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy tin nhắn!',
      })
    }

    if (message.type !== 'text' || message.is_e2ee) {
      await connection.rollback()
      return response.status(422).json({
        message: message.is_e2ee
          ? 'Không thể chỉnh sửa tin nhắn mã hóa đầu cuối!'
          : 'Chỉ có thể chỉnh sửa tin nhắn văn bản!',
      })
    }

    if (message.sender_id !== currentUserId) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Bạn chỉ có thể sửa tin nhắn của mình!',
      })
    }

    const editModeration = await applyTextModeration(text, { isE2ee: Boolean(message.is_e2ee) })
    if (editModeration.blocked) {
      await connection.rollback()
      return response.status(422).json({
        code: 'MODERATION_BLOCKED',
        message: editModeration.errorMessage,
      })
    }
    const moderatedEditText = editModeration.text

    await connection.execute(
      `UPDATE messages
      SET body = ?, edited_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [moderatedEditText, messageId],
    )

    const [conversationRows] = await connection.execute(
      `SELECT type
      FROM conversations
      WHERE id = ?
      LIMIT 1`,
      [conversationId],
    )
    const conversation = conversationRows[0]

    if (!message.is_e2ee && (conversation?.type === 'group' || conversation?.type === 'support')) {
      const members = await loadConversationMembers(connection, conversationId, currentUserId)
      await syncMentionNotifications(connection, {
        conversationId,
        messageId,
        actorUserId: currentUserId,
        actorName: request.user.display_name || request.user.full_name,
        text: moderatedEditText,
        members,
        notifyNewMentions: true,
      })
    }

    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, {
      messageId,
    })
    const updatedMessage = messages.find((item) => item.id === String(messageId))

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'message:updated')

    response.json({
      message: updatedMessage,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function deleteMessage(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureMessageHiddenEntriesTable()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({
        message: 'Đường dẫn tin nhắn không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, sender_id
      FROM messages
      WHERE id = ?
        AND conversation_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [messageId, conversationId],
    )

    const message = messageRows[0]

    if (!message) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy tin nhắn!',
      })
    }

    await connection.execute(
      `INSERT INTO message_hidden_entries (message_id, user_id)
      VALUES (?, ?)
      ON DUPLICATE KEY UPDATE created_at = created_at`,
      [messageId, currentUserId],
    )

    
    await connection.commit()
    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'message:hidden',
    })

    response.status(204).send()
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function recallMessage(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({
        message: 'Đường dẫn tin nhắn không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn!',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, sender_id, type
      FROM messages
      WHERE id = ?
        AND conversation_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [messageId, conversationId],
    )

    const message = messageRows[0]

    if (!message) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy tin nhắn!',
      })
    }

    if (message.sender_id !== currentUserId || message.type === 'system') {
      await connection.rollback()
      return response.status(403).json({
        message: 'Bạn chỉ có thể thu hồi tin nhắn do mình đã gửi!',
      })
    }

    await connection.execute(
      `UPDATE messages
      SET deleted_at = CURRENT_TIMESTAMP,
        status = 'deleted'
      WHERE id = ?`,
      [messageId],
    )

    const [affectedNotifRows] = await connection.execute(
      `SELECT DISTINCT user_id FROM notifications
       WHERE conversation_id = ? AND message_id = ? AND type IN ('mention', 'reaction')`,
      [conversationId, messageId],
    )
    const affectedNotifUserIds = affectedNotifRows.map((r) => Number(r.user_id))
    if (affectedNotifUserIds.length > 0) {
      await connection.execute(
        `DELETE FROM notifications
         WHERE conversation_id = ? AND message_id = ? AND type IN ('mention', 'reaction')`,
        [conversationId, messageId],
      )
    }

    await updateConversationLastMessage(connection, conversationId)

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'message:recalled')
    if (affectedNotifUserIds.length > 0) {
      emitToUsers(affectedNotifUserIds, 'notifications:changed', {
        eventType: 'message:recalled',
        conversationId: String(conversationId),
        messageId: String(messageId),
      })
    }

    response.json({
      conversation,
      messageId: String(messageId),
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function toggleMessagePin(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureMessagePinsTable()

    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({
        message: 'Đường dẫn tin nhắn không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn!',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, type
      FROM messages
      WHERE id = ?
        AND conversation_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [messageId, conversationId],
    )

    if (!messageRows[0]) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy tin nhắn!',
      })
    }

    if (messageRows[0].type === 'system') {
      await connection.rollback()
      return response.status(422).json({
        message: 'Không thể ghim tin nhắn hệ thống!',
      })
    }

    const [existingRows] = await connection.execute(
      `SELECT id FROM message_pins
      WHERE message_id = ?
        AND (conversation_id = ? OR conversation_id IS NULL)
      LIMIT 1`,
      [messageId, conversationId],
    )

    if (existingRows[0]) {
      await connection.execute(
        `DELETE FROM message_pins
        WHERE message_id = ?
          AND (conversation_id = ? OR conversation_id IS NULL)`,
        [messageId, conversationId],
      )
    } else {
      await connection.execute(
        `INSERT INTO message_pins (message_id, user_id, conversation_id)
        VALUES (?, ?, ?)`,
        [messageId, currentUserId, conversationId],
      )
    }

    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, {
      messageId,
    })
    const message = messages.find((item) => item.id === String(messageId))

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'message:pinned')

    response.json({
      message,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function forwardMessage(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)
    const targetConversationId = Number(request.body.targetConversationId)

    if (
      !Number.isInteger(conversationId) ||
      !Number.isInteger(messageId) ||
      !Number.isInteger(targetConversationId)
    ) {
      return response.status(400).json({
        message: 'Yêu cầu chuyển tiếp tin nhắn không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const sourceParticipant = await findActiveParticipant(connection, conversationId, currentUserId)
    const targetParticipant = await findActiveParticipant(
      connection,
      targetConversationId,
      currentUserId,
    )

    if (!sourceParticipant || !targetParticipant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại phù hợp!',
      })
    }

    if (await hasBlockedDirectContact(connection, targetConversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đích đã bị chặn!',
      })
    }

    if (await isGroupSendRestricted(connection, targetConversationId, targetParticipant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Nhóm đích chỉ cho phép Quản trị viên gửi tin nhắn!',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, type, body, is_e2ee
      FROM messages
      WHERE id = ?
        AND conversation_id = ?
        AND deleted_at IS NULL
        AND type <> 'system'
      LIMIT 1`,
      [messageId, conversationId],
    )

    const sourceMessage = messageRows[0]

    if (!sourceMessage) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy tin nhắn cần chuyển tiếp!',
      })
    }

    const [targetConvRows] = await connection.execute(
      `SELECT type FROM conversations WHERE id = ? LIMIT 1`,
      [targetConversationId],
    )
    if (sourceMessage.is_e2ee || targetConvRows[0]?.type === 'secret') {
      await connection.rollback()
      return response.status(422).json({
        message: 'Không thể chuyển tiếp tin nhắn mã hóa đầu cuối!',
      })
    }

    const [result] = await connection.execute(
      `INSERT INTO messages (
        public_id,
        conversation_id,
        sender_id,
        type,
        body,
        status
      ) VALUES (?, ?, ?, ?, ?, 'sent')`,
      [
        randomUUID(),
        targetConversationId,
        currentUserId,
        sourceMessage.type,
        sourceMessage.body,
      ],
    )

    await connection.execute(
      `INSERT INTO message_attachments (
        message_id,
        uploader_id,
        file_name,
        original_name,
        mime_type,
        file_size_bytes,
        storage_url,
        thumbnail_url
      )
      SELECT
        ?,
        ?,
        file_name,
        original_name,
        mime_type,
        file_size_bytes,
        storage_url,
        thumbnail_url
      FROM message_attachments
      WHERE message_id = ?
        AND COALESCE(view_once, 0) = 0`,
      [result.insertId, currentUserId, messageId],
    )

    if (sourceMessage.type === 'poll') {
      await ensureMessagePollsTables()
      const [sourcePolls] = await connection.execute(
        `SELECT id, question, allow_multiple FROM message_polls WHERE message_id = ? LIMIT 1`,
        [messageId],
      )
      if (sourcePolls[0]) {
        const [newPollRes] = await connection.execute(
          `INSERT INTO message_polls (message_id, question, allow_multiple, is_closed) VALUES (?, ?, ?, 0)`,
          [result.insertId, sourcePolls[0].question, sourcePolls[0].allow_multiple ? 1 : 0],
        )
        const [sourceOpts] = await connection.execute(
          `SELECT option_text, position FROM message_poll_options WHERE poll_id = ? ORDER BY position ASC, id ASC`,
          [sourcePolls[0].id],
        )
        for (const opt of sourceOpts) {
          await connection.execute(
            `INSERT INTO message_poll_options (poll_id, option_text, position) VALUES (?, ?, ?)`,
            [newPollRes.insertId, opt.option_text, opt.position],
          )
        }
      }
    }

    await connection.execute(
      `UPDATE conversations
      SET last_message_id = ?, last_message_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [result.insertId, targetConversationId],
    )

    await unhideAndUnarchiveParticipantsOnNewMessage(connection, targetConversationId)

    await connection.execute(
      `UPDATE conversation_participants
      SET last_read_message_id = ?,
        last_read_at = CURRENT_TIMESTAMP,
        is_marked_unread = 0,
        message_request_status = 'none'
      WHERE conversation_id = ? AND user_id = ?`,
      [result.insertId, targetConversationId, currentUserId],
    )

    await connection.execute(
      `INSERT INTO message_receipts (message_id, user_id, delivered_at, read_at)
      VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON DUPLICATE KEY UPDATE
        delivered_at = COALESCE(delivered_at, VALUES(delivered_at)),
        read_at = COALESCE(read_at, VALUES(read_at))`,
      [result.insertId, currentUserId],
    )

    const { messages } = await loadConversationMessages(connection, targetConversationId, currentUserId, {
      messageId: result.insertId,
    })
    const message = messages.find((item) => item.id === String(result.insertId))
    const conversation = await loadConversationSummary(connection, targetConversationId, currentUserId)
    const pushRecipientIds = await loadConversationPushRecipientIds(
      connection,
      targetConversationId,
      currentUserId,
    )

    await connection.commit()
    await emitConversationChanged(
      connection,
      targetConversationId,
      currentUserId,
      'message:forwarded',
    )
    if (pushRecipientIds.length > 0) {
      const fwdBody = sourceMessage.is_e2ee
        ? 'Đã chuyển tiếp một tin nhắn được mã hóa!'
        : sourceMessage.type === 'image'
          ? 'Đã chuyển tiếp một hình ảnh!'
          : sourceMessage.type === 'video'
            ? 'Đã chuyển tiếp một video!'
            : sourceMessage.type === 'audio'
              ? 'Đã chuyển tiếp một tin nhắn thoại!'
              : sourceMessage.type === 'file'
                ? 'Đã chuyển tiếp một tệp!'
                : (sourceMessage.body || 'Đã chuyển tiếp một tin nhắn!').slice(0, 250)
      pushWebNotificationToUsers(pushRecipientIds, {
        type: 'message',
        title: request.user.display_name || request.user.full_name,
        body: fwdBody,
        tag: `conversation:${targetConversationId}`,
        renotify: true,
        conversationId: String(targetConversationId),
        messageId: String(result.insertId),
        url: `/chat/${targetConversationId}`,
      })
    }

    response.status(201).json({
      message,
      conversation,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function toggleMessageReaction(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)
    const emoji = typeof request.body.emoji === 'string' ? request.body.emoji.trim() : ''

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({
        message: 'Đường dẫn tin nhắn không hợp lệ!',
      })
    }

    if (!emoji || emoji.length > 16) {
      return response.status(422).json({
        message: 'Emoji không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn!',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, sender_id, type
      FROM messages
      WHERE id = ?
        AND conversation_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [messageId, conversationId],
    )

    if (!messageRows[0]) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy tin nhắn!',
      })
    }

    if (messageRows[0].type === 'system') {
      await connection.rollback()
      return response.status(422).json({
        message: 'Không thể bày tỏ cảm xúc với tin nhắn hệ thống!',
      })
    }

    const [existingRows] = await connection.execute(
      `SELECT id
      FROM message_reactions
      WHERE message_id = ? AND user_id = ? AND emoji = ?
      LIMIT 1`,
      [messageId, currentUserId, emoji],
    )

    let reactionTargetUserId = null
    if (existingRows[0]) {
      await connection.execute(
        `DELETE FROM message_reactions
        WHERE message_id = ? AND user_id = ? AND emoji = ?`,
        [messageId, currentUserId, emoji],
      )
    } else {
      await connection.execute(
        `INSERT INTO message_reactions (message_id, user_id, emoji)
        VALUES (?, ?, ?)`,
        [messageId, currentUserId, emoji],
      )
      const targetSenderId = Number(messageRows[0].sender_id)
      if (targetSenderId && targetSenderId !== currentUserId) {
        const allowedRecipients = await loadConversationPushRecipientIds(
          connection,
          conversationId,
          currentUserId,
        )
        if (allowedRecipients.includes(targetSenderId)) {
          reactionTargetUserId = targetSenderId
          const reactorName = request.user.display_name || request.user.full_name
          await connection.execute(
            `INSERT INTO notifications (user_id, actor_id, conversation_id, message_id, type, title, body)
             VALUES (?, ?, ?, ?, 'reaction', ?, ?)`,
            [
              targetSenderId,
              currentUserId,
              conversationId,
              messageId,
              `${reactorName} đã thả cảm xúc vào tin nhắn!`.slice(0, 160),
              emoji,
            ],
          )
        }
      }
    }

    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, {
      messageId,
    })
    const message = messages.find((item) => item.id === String(messageId))

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'message:reaction')
    if (reactionTargetUserId) {
      const reactorName = request.user.display_name || request.user.full_name
      emitToUsers([reactionTargetUserId], 'notifications:changed', {
        eventType: 'reaction',
        conversationId: String(conversationId),
        messageId: String(messageId),
        actorUserId: String(currentUserId),
      })
      pushWebNotificationToUsers([reactionTargetUserId], {
        type: 'reaction',
        title: `${reactorName} đã thả cảm xúc vào tin nhắn!`,
        body: `Cảm xúc: ${emoji}`,
        tag: `reaction:${messageId}:${currentUserId}`,
        renotify: true,
        conversationId: String(conversationId),
        messageId: String(messageId),
        url: `/chat/${conversationId}`,
      })
    }

    response.json({
      message,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function removeMessageReaction(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)
    let emoji = ''
    try {
      emoji = typeof request.params.emoji === 'string' ? decodeURIComponent(request.params.emoji) : ''
    } catch {
      return response.status(400).json({
        message: 'Biểu cảm không hợp lệ!',
      })
    }

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId) || !emoji) {
      return response.status(400).json({
        message: 'Yêu cầu thu hồi reaction không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn!',
      })
    }

    await connection.execute(
      `DELETE mr FROM message_reactions mr
      INNER JOIN messages m ON m.id = mr.message_id
      WHERE mr.message_id = ? AND m.conversation_id = ? AND mr.user_id = ? AND mr.emoji = ?`,
      [messageId, conversationId, currentUserId, emoji],
    )

    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, {
      messageId,
    })
    const message = messages.find((item) => item.id === String(messageId))

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'message:reaction')

    response.json({
      message,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function reportMessage(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureMessageReportsTable()

    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)
    const reason =
      typeof request.body.reason === 'string' && request.body.reason.trim()
        ? request.body.reason.trim().slice(0, 255)
        : null

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({
        message: 'Đường dẫn báo cáo tin nhắn không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, sender_id, type, deleted_at
      FROM messages
      WHERE id = ?
        AND conversation_id = ?
      LIMIT 1`,
      [messageId, conversationId],
    )
    const message = messageRows[0]

    if (!message || message.deleted_at) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy tin nhắn cần báo cáo!',
      })
    }

    if (message.sender_id === currentUserId) {
      await connection.rollback()
      return response.status(422).json({
        message: 'Bạn không thể báo cáo tin nhắn của chính mình!',
      })
    }

    if (message.type === 'system') {
      await connection.rollback()
      return response.status(422).json({
        message: 'Không thể báo cáo tin nhắn hệ thống!',
      })
    }

    await connection.execute(
      `INSERT INTO message_reports (
        public_id,
        message_id,
        conversation_id,
        reporter_id,
        reported_user_id,
        reason
      )
      VALUES (?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        reason = IF(status = 'pending', VALUES(reason), reason),
        updated_at = CURRENT_TIMESTAMP`,
      [randomUUID(), messageId, conversationId, currentUserId, message.sender_id, reason],
    )

    await connection.commit()

    response.status(201).json({
      message: 'Đã gửi báo cáo đến Admin!',
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function markConversationRead(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    const [lastMessageRows] = await connection.execute(
      `SELECT id FROM messages
      WHERE conversation_id = ?
        AND deleted_at IS NULL
      ORDER BY created_at DESC, id DESC
      LIMIT 1`,
      [conversationId],
    )
    const lastMessageId = lastMessageRows[0]?.id ?? null

    const [participantStateRows] = await connection.execute(
      `SELECT last_read_message_id, is_marked_unread
      FROM conversation_participants
      WHERE conversation_id = ? AND user_id = ?
      LIMIT 1`,
      [conversationId, currentUserId],
    )
    const previousLastReadMessageId = participantStateRows[0]?.last_read_message_id ?? null
    const wasMarkedUnread = Boolean(participantStateRows[0]?.is_marked_unread)

    const [readPrefRows] = await connection.execute(
      `SELECT show_read_receipts FROM users WHERE id = ? LIMIT 1`,
      [currentUserId],
    )
    const canSendReadReceipts = readPrefRows[0]?.show_read_receipts !== 0

    let receiptAffectedRows = 0
    if (canSendReadReceipts) {
      const lowerMessageBound = Number(previousLastReadMessageId) > 0 ? Number(previousLastReadMessageId) : 0
      const [receiptResult] = await connection.execute(
        `INSERT INTO message_receipts (message_id, user_id, delivered_at, read_at)
        SELECT messages.id, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        FROM messages
        LEFT JOIN message_receipts AS existing_receipts
          ON existing_receipts.message_id = messages.id
          AND existing_receipts.user_id = ?
        WHERE messages.conversation_id = ?
          AND messages.id > ?
          AND messages.sender_id <> ?
          AND messages.deleted_at IS NULL
          AND (existing_receipts.read_at IS NULL OR existing_receipts.id IS NULL)
        ON DUPLICATE KEY UPDATE
          delivered_at = COALESCE(message_receipts.delivered_at, VALUES(delivered_at)),
          read_at = COALESCE(message_receipts.read_at, VALUES(read_at))`,
        [currentUserId, currentUserId, conversationId, lowerMessageBound, currentUserId],
      )
      receiptAffectedRows = Number(receiptResult?.affectedRows || 0)
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET last_read_message_id = ?,
        last_read_at = CURRENT_TIMESTAMP,
        is_marked_unread = 0
      WHERE conversation_id = ? AND user_id = ?`,
      [lastMessageId, conversationId, currentUserId],
    )

    const [notifReadResult] = await connection.execute(
      `UPDATE notifications
      SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
      WHERE user_id = ?
        AND conversation_id = ?
        AND read_at IS NULL`,
      [currentUserId, conversationId],
    )

    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId)

    const didReadStateChange =
      receiptAffectedRows > 0 ||
      wasMarkedUnread ||
      String(previousLastReadMessageId ?? '') !== String(lastMessageId ?? '')

    await connection.commit()
    if (didReadStateChange) {
      if (canSendReadReceipts) {
        await emitConversationChanged(connection, conversationId, currentUserId, 'message:read')
      } else {
        emitToUsers([currentUserId], 'conversation:changed', {
          conversationId: String(conversationId),
          actorUserId: String(currentUserId),
          eventType: 'message:read_self',
        })
      }
    }
    if (notifReadResult.affectedRows > 0) {
      emitToUsers([currentUserId], 'notifications:changed', {
        eventType: 'notification:conversation_read',
        conversationId: String(conversationId),
      })
    }

    response.json({
      messages,
      readMessageId: lastMessageId ? String(lastMessageId) : null,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function markConversationDelivered(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    const deliveredCount = await touchDeliveredReceipts(connection, conversationId, currentUserId)

    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId)

    await connection.commit()
    if (deliveredCount > 0) {
      await emitConversationChanged(connection, conversationId, currentUserId, 'message:delivered')
    }

    response.json({
      messages,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function updateConversationSettings(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureConversationSchemaOnce()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const hasPinned = typeof request.body.pinned === 'boolean'
    const hasMuted = typeof request.body.muted === 'boolean'
    const hasMutedUntil = Object.prototype.hasOwnProperty.call(request.body || {}, 'mutedUntil')
    const hasRestricted = typeof request.body.restricted === 'boolean'
    const hasThemeColor = Object.prototype.hasOwnProperty.call(request.body || {}, 'themeColor')
    const hasRequireJoinApproval = typeof request.body.requireJoinApproval === 'boolean'
    const hasOnlyAdminsCanSend = typeof request.body.onlyAdminsCanSend === 'boolean'

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    if (
      !hasPinned &&
      !hasMuted &&
      !hasMutedUntil &&
      !hasRestricted &&
      !hasThemeColor &&
      !hasRequireJoinApproval &&
      !hasOnlyAdminsCanSend
    ) {
      return response.status(422).json({
        message: 'Cần chọn thiết lập cần cập nhật!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    const [convRows] = await connection.execute(
      `SELECT type FROM conversations WHERE id = ? LIMIT 1`,
      [conversationId],
    )
    const convType = convRows[0]?.type

    if (
      (hasRequireJoinApproval || hasOnlyAdminsCanSend) &&
      (convType !== 'group' || !canManageGroup(participant.role))
    ) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin nhóm mới có quyền thay đổi cài đặt nhóm!',
      })
    }

    if (hasThemeColor && convType === 'group' && !canManageGroup(participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ Owner hoặc Admin nhóm mới có quyền đổi chủ đề màu!',
      })
    }

    const participantUpdates = []
    const participantParams = []

    if (hasPinned) {
      participantUpdates.push('is_pinned = ?')
      participantParams.push(request.body.pinned ? 1 : 0)
    }

    if (hasMuted || hasMutedUntil) {
      const nextMuted = hasMuted ? request.body.muted : Boolean(request.body.mutedUntil)
      participantUpdates.push('is_muted = ?')
      participantParams.push(nextMuted ? 1 : 0)
      if (!nextMuted) {
        participantUpdates.push('muted_until = NULL')
      } else if (hasMutedUntil) {
        const rawUntil = request.body.mutedUntil
        if (!rawUntil) {
          participantUpdates.push('muted_until = NULL')
        } else {
          const parsedDate = new Date(rawUntil)
          if (Number.isNaN(parsedDate.getTime())) {
            await connection.rollback()
            return response.status(422).json({ message: 'Thời gian tắt thông báo không hợp lệ!' })
          }
          participantUpdates.push('muted_until = ?')
          participantParams.push(parsedDate)
        }
      }
    }

    if (hasRestricted) {
      participantUpdates.push('is_restricted = ?')
      participantParams.push(request.body.restricted ? 1 : 0)
      if (request.body.restricted) {
        participantUpdates.push('is_muted = 1')
      }
    }

    if (participantUpdates.length > 0) {
      await connection.execute(
        `UPDATE conversation_participants
        SET ${participantUpdates.join(', ')}
        WHERE conversation_id = ? AND user_id = ?`,
        [...participantParams, conversationId, currentUserId],
      )
    }

    const convUpdates = []
    const convParams = []

    if (hasThemeColor) {
      const rawColor = request.body.themeColor
      if (rawColor === null || rawColor === '') {
        convUpdates.push('theme_color = NULL')
      } else if (typeof rawColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(rawColor.trim())) {
        convUpdates.push('theme_color = ?')
        convParams.push(rawColor.trim())
      } else {
        await connection.rollback()
        return response.status(422).json({ message: 'Mã màu chủ đề không hợp lệ!' })
      }
    }

    if (hasRequireJoinApproval) {
      convUpdates.push('require_join_approval = ?')
      convParams.push(request.body.requireJoinApproval ? 1 : 0)
    }

    if (hasOnlyAdminsCanSend) {
      convUpdates.push('only_admins_can_send = ?')
      convParams.push(request.body.onlyAdminsCanSend ? 1 : 0)
    }

    if (convUpdates.length > 0) {
      await connection.execute(
        `UPDATE conversations
        SET ${convUpdates.join(', ')}
        WHERE id = ?`,
        [...convParams, conversationId],
      )
    }

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()

    if (convUpdates.length > 0) {
      await emitConversationChanged(connection, conversationId, currentUserId, 'conversation:settings')
    } else {
      emitToUsers([currentUserId], 'conversation:changed', {
        conversationId: String(conversationId),
        actorUserId: String(currentUserId),
        eventType: 'conversation:settings',
      })
    }

    response.json({
      conversation,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function archiveConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureConversationSchemaOnce()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET archived_at = CURRENT_TIMESTAMP,
        is_pinned = 0
      WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'conversation:archived',
    })

    response.json({
      conversation,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function hideConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureConversationSchemaOnce()

    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET hidden_at = CURRENT_TIMESTAMP,
        cleared_at = CURRENT_TIMESTAMP,
        is_pinned = 0,
        is_marked_unread = 0
      WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )

    await connection.commit()

    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'conversation:hidden',
    })

    response.status(204).end()
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function unarchiveConversation(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await ensureConversationSchemaOnce()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    await connection.execute(
      `UPDATE conversation_participants
      SET archived_at = NULL
      WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'conversation:unarchived',
    })

    response.json({
      conversation,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}


async function updateConversationBackground(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const backgroundImage = request.file ? request.file.cloudinary.url : null
    const isRemoving = request.body.removeBackground === 'true'

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    if (!backgroundImage && !isRemoving) {
      return response.status(422).json({
        message: 'Vui lòng chọn ảnh nền để tải lên!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn!',
      })
    }

    const [convTypeRows] = await connection.execute('SELECT type FROM conversations WHERE id = ? LIMIT 1', [conversationId])
    if (convTypeRows[0]?.type === 'group' && !canManageGroup(participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ quản trị viên nhóm mới có quyền thay đổi ảnh nền!',
      })
    }

    const newBg = isRemoving ? null : backgroundImage
    await connection.execute('UPDATE conversations SET backgroundImage = ? WHERE id = ?', [newBg, conversationId])

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'background:changed')

    response.json({
      message: isRemoving ? 'Đã xoá ảnh nền hội thoại' : 'Cập nhật ảnh nền thành công!',
      conversation
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function updateConversationQuickEmoji(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const emoji = request.body.emoji

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ!',
      })
    }

    if (!emoji || typeof emoji !== 'string' || emoji.trim().length === 0 || emoji.trim().length > 20) {
      return response.status(422).json({
        message: 'Thiếu emoji hợp lệ!',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại!',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn!',
      })
    }

    const [convTypeRows] = await connection.execute('SELECT type FROM conversations WHERE id = ? LIMIT 1', [conversationId])
    if (convTypeRows[0]?.type === 'group' && !canManageGroup(participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Chỉ quản trị viên nhóm mới có quyền thay đổi emoji nhanh!',
      })
    }

    await connection.execute(
      `UPDATE conversations
      SET quick_emoji = ?
      WHERE id = ?`,
      [emoji.trim(), conversationId],
    )

    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'quick_emoji:changed')

    response.json({
      message: 'Cập nhật emoji thành công!',
      conversation
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function createPollMessage(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await ensureMessagePollsTables()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const pollBody = request.body?.poll && typeof request.body.poll === 'object' ? request.body.poll : request.body || {}
    const question = typeof pollBody.question === 'string' ? pollBody.question.trim() : ''
    const rawOptions = Array.isArray(pollBody.options) ? pollBody.options : []
    const options = rawOptions
      .map((item) => (typeof item === 'object' && item !== null ? String(item.text || '').trim() : String(item || '').trim()))
      .filter(Boolean)
      .slice(0, 10)
    const allowMultiple = Boolean(pollBody.allowMultipleAnswers ?? pollBody.allowMultiple)
    const parentMessageId = request.body?.parentMessageId ? Number(request.body.parentMessageId) : null

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ!' })
    }
    if (!question || question.length > 255 || options.length < 2) {
      return response.status(422).json({ message: 'Bình chọn cần câu hỏi và ít nhất 2 lựa chọn!' })
    }

    const questionMod = await applyTextModeration(question)
    if (questionMod.blocked) {
      return response.status(422).json({ code: 'MODERATION_BLOCKED', message: questionMod.errorMessage })
    }
    const moderatedQuestion = questionMod.text
    const moderatedOptions = []
    for (const optionText of options) {
      const optMod = await applyTextModeration(optionText)
      if (optMod.blocked) {
        return response.status(422).json({ code: 'MODERATION_BLOCKED', message: optMod.errorMessage })
      }
      moderatedOptions.push(optMod.text)
    }

    await ensureConversationSchemaOnce()
    await connection.beginTransaction()
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy hội thoại!' })
    }
    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({ message: 'Hội thoại đã bị chặn!' })
    }
    const [convTypeRows] = await connection.execute(
      `SELECT type FROM conversations WHERE id = ? LIMIT 1`,
      [conversationId],
    )
    if (convTypeRows[0]?.type === 'secret') {
      await connection.rollback()
      return response.status(422).json({
        message: 'Hội thoại bí mật E2EE hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối!',
      })
    }

    if (await isGroupSendRestricted(connection, conversationId, participant.role)) {
      await connection.rollback()
      return response.status(403).json({ message: 'Nhóm này chỉ cho phép Quản trị viên gửi tin nhắn!' })
    }
    if (parentMessageId !== null) {
      if (!Number.isInteger(parentMessageId)) {
        await connection.rollback()
        return response.status(400).json({ message: 'Tin nhắn được trả lời không hợp lệ.' })
      }
      const [parentRows] = await connection.execute(
        `SELECT id FROM messages WHERE id = ? AND conversation_id = ? AND deleted_at IS NULL LIMIT 1`,
        [parentMessageId, conversationId],
      )
      if (!parentRows[0]) {
        await connection.rollback()
        return response.status(404).json({ message: 'Không tìm thấy tin nhắn được trả lời.' })
      }
    }

    const [msgResult] = await connection.execute(
      `INSERT INTO messages (public_id, conversation_id, sender_id, parent_message_id, type, body, status)
       VALUES (?, ?, ?, ?, 'poll', ?, 'sent')`,
      [randomUUID(), conversationId, currentUserId, Number.isInteger(parentMessageId) ? parentMessageId : null, moderatedQuestion],
    )
    const messageId = msgResult.insertId

    const [pollResult] = await connection.execute(
      `INSERT INTO message_polls (message_id, question, allow_multiple, is_closed)
       VALUES (?, ?, ?, 0)`,
      [messageId, moderatedQuestion, allowMultiple ? 1 : 0],
    )
    const pollId = pollResult.insertId

    if (moderatedOptions.length > 0) {
      const optionValues = moderatedOptions.map((optText, i) => [pollId, optText.slice(0, 120), i])
      await connection.query(
        `INSERT INTO message_poll_options (poll_id, option_text, position) VALUES ?`,
        [optionValues],
      )
    }

    await connection.execute(
      `UPDATE conversations SET last_message_id = ?, last_message_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [messageId, conversationId],
    )
    await unhideAndUnarchiveParticipantsOnNewMessage(connection, conversationId)
    await connection.execute(
      `UPDATE conversation_participants
      SET last_read_message_id = ?,
        last_read_at = CURRENT_TIMESTAMP,
        is_marked_unread = 0,
        message_request_status = 'none'
      WHERE conversation_id = ? AND user_id = ?`,
      [messageId, conversationId, currentUserId],
    )
    await connection.execute(
      `INSERT INTO message_receipts (message_id, user_id, delivered_at, read_at)
      VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON DUPLICATE KEY UPDATE
        delivered_at = COALESCE(delivered_at, VALUES(delivered_at)),
        read_at = COALESCE(read_at, VALUES(read_at))`,
      [messageId, currentUserId],
    )

    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, { messageId })
    const createdMessage = messages.find((m) => m.id === String(messageId))
    const pushRecipientIds = await loadConversationPushRecipientIds(
      connection,
      conversationId,
      currentUserId,
    )

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'message:created')
    if (pushRecipientIds.length > 0) {
      pushWebNotificationToUsers(pushRecipientIds, {
        type: 'message',
        title: request.user.display_name || request.user.full_name,
        body: `Đã tạo bình chọn: ${moderatedQuestion.slice(0, 200)}`,
        tag: `conversation:${conversationId}`,
        renotify: true,
        conversationId: String(conversationId),
        messageId: String(messageId),
        url: `/chat/${conversationId}`,
      })
    }

    response.status(201).json({ message: createdMessage })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function votePollMessage(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await ensureMessagePollsTables()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const paramPollId = request.params.pollId ? Number(request.params.pollId) : null
    const paramMessageId = request.params.messageId ? Number(request.params.messageId) : null
    const optionIds = Array.isArray(request.body?.optionIds)
      ? request.body.optionIds.map(Number).filter((id) => Number.isInteger(id) && id > 0)
      : Number.isInteger(Number(request.body?.optionId))
        ? [Number(request.body.optionId)]
        : []

    if (!Number.isInteger(conversationId) || (!Number.isInteger(paramPollId) && !Number.isInteger(paramMessageId))) {
      return response.status(400).json({ message: 'Yêu cầu bình chọn không hợp lệ!' })
    }

    await connection.beginTransaction()
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy hội thoại!' })
    }
    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({ message: 'Hội thoại đã bị chặn!' })
    }

    const [pollRows] = await connection.execute(
      `SELECT p.id, p.message_id, p.allow_multiple, p.is_closed
       FROM message_polls p
       INNER JOIN messages m ON m.id = p.message_id
       WHERE ${Number.isInteger(paramPollId) ? 'p.id = ?' : 'p.message_id = ?'}
         AND m.conversation_id = ?
         AND m.deleted_at IS NULL
       LIMIT 1`,
      [Number.isInteger(paramPollId) ? paramPollId : paramMessageId, conversationId],
    )
    const poll = pollRows[0]
    if (!poll) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy bình chọn!' })
    }
    const pollId = Number(poll.id)
    if (poll.is_closed) {
      await connection.rollback()
      return response.status(422).json({ message: 'Bình chọn này đã đóng!' })
    }

    const [validOptions] = await connection.execute(
      `SELECT id FROM message_poll_options WHERE poll_id = ?`,
      [pollId],
    )
    const validIdSet = new Set(validOptions.map((o) => Number(o.id)))
    const selectedIds = (poll.allow_multiple ? optionIds : optionIds.slice(0, 1)).filter((id) => validIdSet.has(id))

    await connection.execute(
      `DELETE v FROM message_poll_votes v
       INNER JOIN message_poll_options o ON o.id = v.option_id
       WHERE o.poll_id = ? AND v.user_id = ?`,
      [pollId, currentUserId],
    )

    if (selectedIds.length > 0) {
      const voteValues = selectedIds.map((optId) => [optId, currentUserId])
      await connection.query(
        `INSERT IGNORE INTO message_poll_votes (option_id, user_id) VALUES ?`,
        [voteValues],
      )
    }

    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, {
      messageId: poll.message_id,
    })
    const updatedMessage = messages.find((m) => m.id === String(poll.message_id))

    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'message:poll:vote')

    response.json({ message: updatedMessage })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function acceptMessageRequest(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await ensureConversationSchemaOnce()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ!' })
    }
    await connection.beginTransaction()
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy hội thoại!' })
    }
    await connection.execute(
      `UPDATE conversation_participants SET message_request_status = 'none', hidden_at = NULL WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )
    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)
    await connection.commit()
    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'message_request:accepted',
    })
    response.json({ message: 'Đã chấp nhận tin nhắn chờ!', conversation })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function declineMessageRequest(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await ensureConversationSchemaOnce()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ!' })
    }
    await connection.beginTransaction()
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy hội thoại!' })
    }
    await connection.execute(
      `UPDATE conversation_participants
       SET message_request_status = 'pending',
         hidden_at = CURRENT_TIMESTAMP,
         cleared_at = CURRENT_TIMESTAMP,
         is_pinned = 0,
         is_marked_unread = 0
       WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )
    await connection.commit()
    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'message_request:declined',
    })
    response.json({ message: 'Đã từ chối và ẩn tin nhắn chờ!' })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function markConversationUnread(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await ensureConversationSchemaOnce()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ!' })
    }
    await connection.beginTransaction()
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy hội thoại!' })
    }
    await connection.execute(
      `UPDATE conversation_participants
       SET is_marked_unread = 1
       WHERE conversation_id = ? AND user_id = ?`,
      [conversationId, currentUserId],
    )
    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)
    await connection.commit()
    emitToUsers([currentUserId], 'conversation:changed', {
      conversationId: String(conversationId),
      actorUserId: String(currentUserId),
      eventType: 'conversation:unread',
    })
    response.json({ conversation })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function closePollMessage(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await ensureMessagePollsTables()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)
    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({ message: 'Yêu cầu đóng bình chọn không hợp lệ!' })
    }
    await connection.beginTransaction()
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy hội thoại!' })
    }
    const [rows] = await connection.execute(
      `SELECT p.id, m.sender_id
       FROM message_polls p
       INNER JOIN messages m ON m.id = p.message_id
       WHERE p.message_id = ?
         AND m.conversation_id = ?
         AND m.deleted_at IS NULL
       LIMIT 1`,
      [messageId, conversationId],
    )
    const poll = rows[0]
    if (!poll) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy bình chọn!' })
    }
    if (Number(poll.sender_id) !== currentUserId && !canManageGroup(participant.role)) {
      await connection.rollback()
      return response.status(403).json({ message: 'Chỉ người tạo hoặc Quản trị viên mới có thể đóng bình chọn!' })
    }
    await connection.execute(
      `UPDATE message_polls SET is_closed = 1 WHERE id = ?`,
      [poll.id],
    )
    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, { messageId })
    const updatedMessage = messages.find((m) => m.id === String(messageId))
    await connection.commit()
    await emitConversationChanged(connection, conversationId, currentUserId, 'message:poll:closed')
    response.json({ message: updatedMessage })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function markAttachmentViewedOnce(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await ensureConversationSchemaOnce()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)
    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({ message: 'Yêu cầu xem ảnh một lần không hợp lệ!' })
    }
    await connection.beginTransaction()
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy hội thoại!' })
    }
    const [attRows] = await connection.execute(
      `SELECT ma.id, ma.storage_url, ma.view_once, ma.viewed_at, m.sender_id
       FROM message_attachments ma
       INNER JOIN messages m ON m.id = ma.message_id
       WHERE ma.message_id = ?
         AND m.conversation_id = ?
         AND m.deleted_at IS NULL
       LIMIT 1`,
      [messageId, conversationId],
    )
    const attachment = attRows[0]
    if (!attachment || !attachment.view_once) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy nội dung xem một lần!' })
    }
    if (attachment.viewed_at) {
      await connection.rollback()
      return response.status(410).json({ message: 'Nội dung này đã được mở và không còn khả dụng!' })
    }
    const revealUrl = attachment.storage_url
    if (Number(attachment.sender_id) !== currentUserId) {
      await connection.execute(
        `UPDATE message_attachments
         SET viewed_at = CURRENT_TIMESTAMP
         WHERE id = ? AND viewed_at IS NULL`,
        [attachment.id],
      )
    }
    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, { messageId })
    const updatedMessage = messages.find((m) => m.id === String(messageId))
    await connection.commit()
    if (Number(attachment.sender_id) !== currentUserId) {
      await emitConversationChanged(connection, conversationId, currentUserId, 'message:updated')
    }
    response.json({ url: revealUrl, message: updatedMessage })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function listConversationLinks(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await ensureConversationSchemaOnce()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ!' })
    }
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      return response.status(404).json({ message: 'Không tìm thấy hội thoại!' })
    }
    const [rows] = await connection.execute(
      `SELECT
        messages.id,
        messages.body,
        messages.created_at,
        users.full_name AS sender_name
      FROM messages
      INNER JOIN users ON users.id = messages.sender_id
      INNER JOIN conversation_participants AS viewer_cp
        ON viewer_cp.conversation_id = messages.conversation_id
        AND viewer_cp.user_id = ?
      LEFT JOIN message_hidden_entries
        ON message_hidden_entries.message_id = messages.id
        AND message_hidden_entries.user_id = ?
      WHERE messages.conversation_id = ?
        AND messages.deleted_at IS NULL
        AND message_hidden_entries.id IS NULL
        AND messages.type = 'text'
        AND COALESCE(messages.is_e2ee, 0) = 0
        AND (viewer_cp.cleared_at IS NULL OR messages.created_at > viewer_cp.cleared_at)
        AND (messages.body LIKE '%https://%' OR messages.body LIKE '%http://%')
      ORDER BY messages.created_at DESC, messages.id DESC
      LIMIT 100`,
      [currentUserId, currentUserId, conversationId],
    )
    const urlRegex = /https?:\/\/[^\s<>"'`)\]]+/gi
    const seen = new Set()
    const links = []
    for (const row of rows) {
      const matches = String(row.body || '').match(urlRegex) || []
      for (const rawUrl of matches) {
        const cleaned = rawUrl.replace(/[.,;:!?]+$/, '')
        if (seen.has(cleaned)) continue
        try {
          const parsed = new URL(cleaned)
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue
          seen.add(cleaned)
          links.push({
            id: `${row.id}-${links.length}`,
            messageId: String(row.id),
            url: cleaned,
            hostname: parsed.hostname.replace(/^www\./, ''),
            senderName: row.sender_name || '',
            createdAt: row.created_at,
            time: formatRelativeTime(row.created_at),
          })
        } catch {
          // ignore malformed URL
        }
      }
    }
    response.json({ links })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

module.exports = {
  acceptMessageRequest,
  addGroupMember,
  archiveConversation,
  closePollMessage,
  createAttachmentMessage,
  createDirectConversation,
  createGifMessage,
  createPollMessage,
  declineMessageRequest,
  votePollMessage,
  createGroupConversation,
  createSecretConversation,
  createMessage,
  deleteMessage,
  disbandGroupConversation,
  forwardMessage,
  getActiveConversationCall,
  getCallIceServers,
  getConversationMembers,
  getGroupInvite,
  getMessages,
  getTypingStatus,
  hideConversation,
  leaveGroupConversation,
  listConversationCalls,
  listConversationLinks,
  listGroupJoinRequests,
  listConversations,
  markAttachmentViewedOnce,
  markConversationDelivered,
  markConversationRead,
  markConversationUnread,
  previewGroupInvite,
  requestGroupJoin,
  reportMessage,
  resetGroupInvite,
  removeMessageReaction,
  recallMessage,
  removeGroupMember,
  reviewGroupJoinRequest,
  searchConversationMessages,
  toggleMessageReaction,
  toggleMessagePin,
  transferGroupOwner,
  unarchiveConversation,
  updateConversationSettings,
  updateConversationQuickEmoji,
  updateGroupConversation,
  updateGroupMemberNickname,
  updateGroupMemberRole,
  updateTypingStatus,
  updateMessage,
  updateConversationBackground,
  ensureConversationSchemaOnce,
}
