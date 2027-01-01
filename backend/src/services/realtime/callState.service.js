const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const { sendWebPushToUsers } = require('../push.service')
const logger = require('../../utils/logger')
const { assertSchemaReady } = require('../schemaReadiness.service')
const {
  formatCallDateTime,
  formatCallDuration,
  getCallMediaLabel,
  getRealtimeCallStatusLabel,
} = require('../../utils/callFormatters')
const { emitToConversation, emitToUsers } = require('../../realtime/socketEmitters')

const activeCallTimers = new Map()
const CALL_ANSWER_TIMEOUT_MS = 60_000
const activeCallSignalCache = new Map()
const CALL_SIGNAL_CACHE_TTL_MS = 30_000
const CALL_SIGNAL_CACHE_MAX_ENTRIES = 2000

function getCachedCallSignalMembership(callId) {
  const entry = activeCallSignalCache.get(callId)
  if (!entry) return null
  if (entry.expiresAt <= Date.now()) {
    activeCallSignalCache.delete(callId)
    return null
  }
  return entry
}

function cacheCallSignalMembership(callId, { conversationId, participantIds = [], conversationMemberIds = [] }) {
  if (!callId || !Number.isInteger(Number(conversationId))) return
  const convId = Number(conversationId)
  const existing = getCachedCallSignalMembership(callId)
  let entry
  if (existing && existing.conversationId === convId) {
    entry = existing
    activeCallSignalCache.delete(callId)
  } else {
    entry = {
      conversationId: convId,
      participantIds: new Set(),
      conversationMemberIds: new Set(),
      expiresAt: 0,
    }
  }
  for (const id of participantIds) {
    const num = Number(id)
    if (Number.isInteger(num) && num > 0) entry.participantIds.add(num)
  }
  for (const id of conversationMemberIds) {
    const num = Number(id)
    if (Number.isInteger(num) && num > 0) entry.conversationMemberIds.add(num)
  }
  entry.expiresAt = Date.now() + CALL_SIGNAL_CACHE_TTL_MS
  if (!activeCallSignalCache.has(callId) && activeCallSignalCache.size >= CALL_SIGNAL_CACHE_MAX_ENTRIES) {
    const oldestKey = activeCallSignalCache.keys().next().value
    if (oldestKey !== undefined) activeCallSignalCache.delete(oldestKey)
  }
  activeCallSignalCache.set(callId, entry)
}

function invalidateCallSignalMembership(callId, userId = null) {
  if (!callId) return
  if (userId === null || userId === undefined) {
    activeCallSignalCache.delete(callId)
    return
  }
  const entry = activeCallSignalCache.get(callId)
  if (entry) {
    entry.participantIds.delete(Number(userId))
  }
}

function formatDateTime(value) {
  return formatCallDateTime(value, 'Chưa có')
}

async function ensureCallLogsSchemaOnce() {
  await assertSchemaReady()
}

function pushWebNotificationToUsers(userIds, payload, options = undefined) {
  sendWebPushToUsers(userIds, payload, options).catch((error) => {
    logger.error('Không thể gửi thông báo đẩy trên Web:', error)
  })
}

async function findConversationParticipant(connection, conversationId, userId) {
  const [rows] = await connection.execute(
    `SELECT
      cp.id,
      cp.role,
      cp.is_restricted,
      cp.message_request_status,
      c.type AS conversation_type,
      c.only_admins_can_send
    FROM conversation_participants AS cp
    INNER JOIN conversations AS c ON c.id = cp.conversation_id
    WHERE cp.conversation_id = ?
      AND cp.user_id = ?
      AND cp.left_at IS NULL
      AND c.deleted_at IS NULL
    LIMIT 1`,
    [conversationId, userId],
  )

  return rows[0]
}

async function loadConversationCallPayload(connection, conversationId, currentUserId) {
  const [conversationRows] = await connection.execute(
    `SELECT
      conversations.id,
      conversations.type,
      conversations.title,
      conversations.avatar_url,
      direct_users.full_name AS direct_name,
      direct_users.avatar_url AS direct_avatar_url
    FROM conversations
    LEFT JOIN conversation_participants AS direct_participants
      ON direct_participants.conversation_id = conversations.id
      AND direct_participants.user_id <> ?
      AND direct_participants.left_at IS NULL
    LEFT JOIN users AS direct_users
      ON direct_users.id = direct_participants.user_id
    WHERE conversations.id = ?
      AND conversations.deleted_at IS NULL
    LIMIT 1`,
    [currentUserId, conversationId],
  )

  const conversation = conversationRows[0]

  if (!conversation) {
    return null
  }

  const [participantRows] = await connection.execute(
    `SELECT
      users.id,
      users.public_id,
      users.full_name,
      users.avatar_url
    FROM conversation_participants
    INNER JOIN users ON users.id = conversation_participants.user_id
    WHERE conversation_participants.conversation_id = ?
      AND conversation_participants.left_at IS NULL
      AND users.is_active = 1
      AND users.deleted_at IS NULL`,
    [conversationId],
  )

  return {
    conversationId: String(conversation.id),
    conversationName:
      conversation.type === 'direct' || conversation.type === 'secret'
        ? conversation.direct_name || 'Hội thoại'
        : conversation.title || 'Nhóm chat',
    conversationAvatar:
      conversation.type === 'direct' || conversation.type === 'secret'
        ? conversation.direct_avatar_url || null
        : conversation.avatar_url || null,
    participants: participantRows.map((row) => ({
      id: String(row.public_id),
      userId: Number(row.id),
      fullName: row.full_name,
      avatarUrl: row.avatar_url || null,
    })),
  }
}

async function loadCall(connection, callId) {
  await ensureCallLogsSchemaOnce()
  const [rows] = await connection.execute(
    `SELECT
      call_logs.id,
      call_logs.public_id,
      call_logs.conversation_id,
      call_logs.started_by,
      call_logs.type,
      call_logs.status,
      call_logs.started_at,
      call_logs.answered_at,
      call_logs.ended_at,
      call_logs.duration_seconds,
      conversations.type AS conversation_type,
      users.public_id AS caller_public_id,
      users.full_name AS caller_name,
      users.avatar_url AS caller_avatar_url
    FROM call_logs
    INNER JOIN conversations ON conversations.id = call_logs.conversation_id
    INNER JOIN users ON users.id = call_logs.started_by
    WHERE call_logs.public_id = ?
    LIMIT 1`,
    [callId],
  )

  return rows[0]
}

async function loadActiveCallParticipants(connection, callLogId) {
  const [rows] = await connection.execute(
    `SELECT
      users.id,
      users.public_id,
      users.full_name,
      users.avatar_url
    FROM call_participants
    INNER JOIN users ON users.id = call_participants.user_id
    WHERE call_participants.call_log_id = ?
      AND call_participants.status = 'joined'
      AND users.is_active = 1
      AND users.deleted_at IS NULL`,
    [callLogId],
  )

  return rows.map((row) => ({
    id: String(row.public_id),
    userId: Number(row.id),
    fullName: row.full_name,
    avatarUrl: row.avatar_url || null,
  }))
}

function formatCallDurationOverHour(seconds) {
  return formatCallDuration(seconds, true)
}

async function createCallDetailMessage(connection, call, endedAt, durationSeconds, endedByUserId) {
  const mediaLabel = getCallMediaLabel(call.type)
  const durationLabel = formatCallDurationOverHour(durationSeconds)
  const body =
    call.status === 'missed'
      ? `${mediaLabel}: Không bắt máy.`
      : call.status === 'cancelled'
        ? `${mediaLabel}: Đã hủy`
        : call.status === 'declined'
          ? `${mediaLabel}: Đã từ chối`
          : call.status === 'completed'
            ? `${mediaLabel}: Kết thúc, Thời lượng: ${durationLabel}`
            : call.status === 'ongoing'
              ? `${mediaLabel} đang diễn ra: Thời lượng ${durationLabel}`
              : `${mediaLabel}: ${getRealtimeCallStatusLabel(call.status)}`
  const [result] = await connection.execute(
    `INSERT INTO messages (
      public_id,
      conversation_id,
      sender_id,
      type,
      body,
      status
    ) VALUES (?, ?, ?, 'system', ?, 'sent')`,
    [randomUUID(), call.conversation_id, call.started_by, body],
  )

  await connection.execute(
    `UPDATE conversations
    SET last_message_id = ?, last_message_at = CURRENT_TIMESTAMP
    WHERE id = ?`,
    [result.insertId, call.conversation_id],
  )

  return result.insertId
}

async function createMissedCallNotifications(connection, call, messageId) {
  const [missedRows] = await connection.execute(
    `SELECT cp.user_id
    FROM call_participants AS cp
    INNER JOIN conversation_participants AS member
      ON member.conversation_id = ?
      AND member.user_id = cp.user_id
      AND member.left_at IS NULL
    WHERE cp.call_log_id = ?
      AND cp.status = 'missed'
      AND cp.user_id <> ?
      AND COALESCE(member.message_request_status, 'none') <> 'pending'
      AND COALESCE(member.is_restricted, 0) = 0
      AND (member.is_muted = 0 OR (member.muted_until IS NOT NULL AND member.muted_until <= CURRENT_TIMESTAMP))
      AND NOT EXISTS (
        SELECT 1 FROM contacts blk
        WHERE ((blk.owner_user_id = cp.user_id AND blk.contact_user_id = ?)
            OR (blk.owner_user_id = ? AND blk.contact_user_id = cp.user_id))
          AND blk.status = 'blocked'
      )`,
    [call.conversation_id, call.id, call.started_by, call.started_by, call.started_by],
  )

  const missedUserIds = missedRows.map((row) => Number(row.user_id))
  if (missedUserIds.length === 0) return []

  const title =
    call.type === 'video'
      ? `${call.caller_name || 'Ai đó'} — Cuộc gọi video nhỡ`
      : `${call.caller_name || 'Ai đó'} — Cuộc gọi thoại nhỡ`
  const body = 'Cuộc gọi nhỡ'

  const notifValues = missedUserIds.map((uid) => [
    uid,
    call.started_by,
    call.conversation_id,
    messageId || null,
    'call',
    title.slice(0, 160),
    body,
  ])
  if (notifValues.length > 0) {
    await connection.query(
      `INSERT INTO notifications (
        user_id,
        actor_id,
        conversation_id,
        message_id,
        type,
        title,
        body
      ) VALUES ?`,
      [notifValues],
    )
  }

  return missedUserIds
}

async function emitCallChanged(connection, call, eventName, extraPayload = {}) {
  const conversationPayload = await loadConversationCallPayload(
    connection,
    call.conversation_id,
    call.started_by,
  )

  if (!conversationPayload) {
    return
  }

  const payload = {
    callId: call.public_id,
    conversationId: String(call.conversation_id),
    conversationName: conversationPayload.conversationName,
    conversationAvatar: conversationPayload.conversationAvatar,
    type: call.type,
    status: call.status,
    startedAt: call.started_at,
    caller: {
      id: String(call.caller_public_id),
      userId: Number(call.started_by),
      fullName: call.caller_name,
      avatarUrl: call.caller_avatar_url || null,
    },
    participants: conversationPayload.participants,
    activeParticipants: await loadActiveCallParticipants(connection, call.id),
    ...extraPayload,
  }

  emitToConversation(call.conversation_id, eventName, payload)
}

function clearCallTimer(callId) {
  const timer = activeCallTimers.get(callId)

  if (timer) {
    clearTimeout(timer)
    activeCallTimers.delete(callId)
  }
}

function scheduleMissedCall(callId) {
  clearCallTimer(callId)

  activeCallTimers.set(
    callId,
    setTimeout(async () => {
      const connection = await pool.getConnection()

      try {
        await connection.beginTransaction()
        const call = await loadCall(connection, callId)

        if (!call || call.status !== 'ringing') {
          await connection.rollback()
          return
        }

        await connection.execute(
          `UPDATE call_logs
          SET status = 'missed', ended_at = CURRENT_TIMESTAMP, duration_seconds = 0
          WHERE id = ?`,
          [call.id],
        )
        await connection.execute(
          `UPDATE call_participants
          SET status = CASE WHEN user_id = ? THEN 'left' ELSE 'missed' END,
            left_at = CURRENT_TIMESTAMP
          WHERE call_log_id = ?`,
          [call.started_by, call.id],
        )

        const endedAt = new Date()
        const updatedCall = {
          ...call,
          status: 'missed',
          ended_at: endedAt,
          duration_seconds: 0,
        }

        const callMessageId = await createCallDetailMessage(connection, updatedCall, endedAt, 0, call.started_by)
        const missedNotifiedUserIds = await createMissedCallNotifications(connection, updatedCall, callMessageId)

        await connection.commit()
        invalidateCallSignalMembership(callId)
        await emitCallChanged(connection, updatedCall, 'call:missed')
        if (missedNotifiedUserIds.length > 0) {
          emitToUsers(missedNotifiedUserIds, 'notifications:changed', {
            type: 'call',
            conversationId: String(call.conversation_id),
          })
          pushWebNotificationToUsers(
            missedNotifiedUserIds,
            {
              type: 'dismiss',
              tag: `call:${call.public_id}`,
            },
            { TTL: 60, urgency: 'high', topic: `call-${String(call.public_id).slice(0, 24)}` },
          )
        }
        emitToConversation(call.conversation_id, 'conversation:changed', {
          conversationId: String(call.conversation_id),
          actorUserId: String(call.started_by),
          eventType: 'call:missed',
        })
      } catch (error) {
        await connection.rollback()
        logger.error('Không đánh dấu cuộc gọi nhỡ:', error)
      } finally {
        connection.release()
        activeCallTimers.delete(callId)
      }
    }, CALL_ANSWER_TIMEOUT_MS),
  )
}

module.exports = {
  activeCallTimers,
  cacheCallSignalMembership,
  clearCallTimer,
  createCallDetailMessage,
  createMissedCallNotifications,
  emitCallChanged,
  ensureCallLogsSchemaOnce,
  findConversationParticipant,
  getCachedCallSignalMembership,
  invalidateCallSignalMembership,
  loadActiveCallParticipants,
  loadCall,
  loadConversationCallPayload,
  pushWebNotificationToUsers,
  scheduleMissedCall,
}
