const { createHash } = require('crypto')
const { randomUUID } = require('crypto')
const { Server } = require('socket.io')
const { pool } = require('../config/db')
const { deletePushSubscriptionsByUser, sendWebPushToUsers } = require('../services/push.service')
const { sanitizeValue } = require('../middleware/requestLogger.middleware')
const logger = require('../utils/logger')

let io = null
const activeCallTimers = new Map()
const CALL_ANSWER_TIMEOUT_MS = 60_000
let callLogsSchemaPromise = null

async function ensureCallLogsSchemaOnce() {
  if (!callLogsSchemaPromise) {
    callLogsSchemaPromise = (async () => {
      try {
        await pool.execute('ALTER TABLE call_logs ADD COLUMN answered_at DATETIME NULL AFTER started_at')
      } catch (err) {
        if (err.code !== 'ER_DUP_FIELDNAME') {
          throw err
        }
      }
    })().catch((err) => {
      callLogsSchemaPromise = null
      logger.warn('Không thể cập nhật schema call_logs:', err.message || err)
    })
  }
  await callLogsSchemaPromise
}

function pushWebNotificationToUsers(userIds, payload) {
  sendWebPushToUsers(userIds, payload).catch((error) => {
    logger.error('Không thể gửi thông báo đẩy trên Web:', error)
  })
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function getUserRoom(userId) {
  return `user:${userId}`
}

function getConversationRoom(conversationId) {
  return `conversation:${conversationId}`
}

function getSocketUserContext(socket) {
  if (!socket.user) {
    return null
  }

  return {
    id: socket.user.public_id || socket.user.id,
    fullName: socket.user.full_name,
  }
}

function sanitizeSocketPayload(payload) {
  const sanitizedPayload = sanitizeValue(payload)

  if (sanitizedPayload && typeof sanitizedPayload === 'object' && 'data' in sanitizedPayload) {
    sanitizedPayload.data = '[REDACTED_SIGNAL_DATA]'
  }

  return sanitizedPayload
}

function logSocketEvent(socket, eventName, payload, ack) {
  const startedAt = process.hrtime.bigint()
  const isProduction = process.env.NODE_ENV === 'production'
  const isDebug = process.env.DEBUG === 'true' || process.env.LOG_LEVEL === 'debug'

  logger.debug('[BE][SOCKET][START]', {
    socketId: socket.id,
    event: eventName,
    user: getSocketUserContext(socket),
    payload: sanitizeSocketPayload(payload),
  })

  if (typeof ack !== 'function') {
    return ack
  }

  return (response) => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000
    const isError = response && response.ok === false

    if (isError || !isProduction || isDebug) {
      const level = isError ? 'warn' : 'info'
      const label = isError ? 'ERROR' : 'SUCCESS'

      logger[level](`[BE][SOCKET][${label}]`, {
        socketId: socket.id,
        event: eventName,
        durationMs: Number(durationMs.toFixed(2)),
        user: getSocketUserContext(socket),
        response: sanitizeValue(response),
      })
    }

    return ack(response)
  }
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

function formatDateTime(value) {
  if (!value) {
    return 'Chưa có!'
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

    return `${hours} giờ ${remainingMinutes} phút ${remainingSeconds} giây`
  }

  if (minutes > 0) {
    return `${minutes} phút ${remainingSeconds} giây`
  }

  return `${remainingSeconds} giây`
}

function getCallStatusLabel(status) {
  if (status === 'missed') {
    return 'Cuộc gọi nhỡ!'
  }

  if (status === 'completed') {
    return 'Đã kết thúc!'
  }

  if (status === 'declined') {
    return 'Đã từ chối!'
  }

  if (status === 'cancelled') {
    return 'Đã hủy!'
  }

  return status
}

function getCallMediaLabel(type) {
  return type === 'video' ? 'Cuộc gọi video' : 'Cuộc gọi thoại'
}

async function createCallDetailMessage(connection, call, endedAt, durationSeconds, endedByUserId) {
  const mediaLabel = getCallMediaLabel(call.type)
  const durationLabel = formatCallDuration(durationSeconds)
  const body =
    call.status === 'missed'
      ? `${mediaLabel}: Không bắt máy.`
      : call.status === 'cancelled'
        ? `${mediaLabel}: Đã hủy!`
        : call.status === 'declined'
          ? `${mediaLabel}: Đã từ chối!`
          : call.status === 'completed'
            ? `${mediaLabel}: Kết thúc, Thời lượng: ${durationLabel}`
            : call.status === 'ongoing'
              ? `${mediaLabel} đang diễn ra: Thời lượng ${durationLabel}`
              : `${mediaLabel}: ${getCallStatusLabel(call.status)}`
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

async function authenticateSocket(socket, next) {
  try {
    const token = socket.handshake.auth?.token

    if (!token) {
      next(new Error('Missing auth token!'))
      return
    }

    const [rows] = await pool.execute(
      `SELECT
        users.id,
        users.public_id,
        users.full_name,
        users.display_name,
        users.avatar_url,
        user_sessions.id AS session_id
      FROM user_sessions
      INNER JOIN users ON users.id = user_sessions.user_id
      WHERE user_sessions.refresh_token_hash = ?
        AND user_sessions.revoked_at IS NULL
        AND user_sessions.expires_at > CURRENT_TIMESTAMP
        AND users.is_active = 1
        AND users.deleted_at IS NULL
        AND users.deactivated_at IS NULL
      LIMIT 1`,
      [hashToken(token)],
    )

    if (!rows[0]) {
      next(new Error('Invalid auth token!'))
      return
    }

    socket.user = rows[0]
    socket.data.sessionId = Number(rows[0].session_id)
    next()
  } catch (error) {
    next(error)
  }
}

async function joinConversationRooms(socket) {
  const [rows] = await pool.execute(
    `SELECT conversation_id
    FROM conversation_participants
    WHERE user_id = ? AND left_at IS NULL`,
    [socket.user.id],
  )

  const activeRooms = new Set(rows.map((row) => getConversationRoom(row.conversation_id)))
  for (const room of socket.rooms) {
    if (room.startsWith('conversation:') && !activeRooms.has(room)) {
      socket.leave(room)
    }
  }
  activeRooms.forEach((room) => {
    socket.join(room)
  })
}

function initRealtime(server, corsOrigin) {
  io = new Server(server, {
    cors: {
      origin: corsOrigin,
      credentials: true,
    },
  })

  io.use(authenticateSocket)

  io.on('connection', async (socket) => {
    logger.info('[BE][SOCKET][CONNECTED]', {
      socketId: socket.id,
      user: getSocketUserContext(socket),
      ip: socket.handshake.address,
      userAgent: socket.handshake.headers['user-agent'],
    })

    try {
      socket.join(getUserRoom(socket.user.id))
      await joinConversationRooms(socket)
    } catch (error) {
      logger.error('[BE][SOCKET][ERROR]', {
        socketId: socket.id,
        event: 'connection:join-rooms',
        user: getSocketUserContext(socket),
        message: error.message,
        stack: error.stack,
      })
    }

    socket.data.typingConversations = new Set()
    socket.data.activeCallIds = new Set()

    socket.on('disconnect', async (reason) => {
      if (socket.data.typingConversations && socket.data.typingConversations.size > 0 && socket.user) {
        const publicUserId = socket.user.public_id || String(socket.user.id)
        for (const convId of socket.data.typingConversations) {
          io.to(getConversationRoom(convId))
            .except(getUserRoom(socket.user.id))
            .emit('conversation:typing', {
              conversationId: convId,
              userId: publicUserId,
              userNumericId: socket.user.id,
              userName: socket.user.display_name || socket.user.full_name,
              isTyping: false,
            })
        }
        socket.data.typingConversations.clear()
      }

      if (socket.data.activeCallIds && socket.data.activeCallIds.size > 0 && socket.user) {
        const orphanedCallIds = Array.from(socket.data.activeCallIds)
        socket.data.activeCallIds.clear()

        try {
          const siblingSockets = await io.in(getUserRoom(socket.user.id)).fetchSockets()
          for (const callId of orphanedCallIds) {
            const heldByAnotherTab = siblingSockets.some(
              (sibling) => sibling.id !== socket.id && sibling.data?.activeCallIds?.has(callId),
            )
            if (heldByAnotherTab) continue

            const connection = await pool.getConnection()
            let call = null
            try {
              call = await loadCall(connection, callId)
            } finally {
              connection.release()
            }
            if (!call || !['ringing', 'ongoing'].includes(call.status)) continue

            if (call.status === 'ringing' && Number(call.started_by) === Number(socket.user.id)) {
              await finishCall(callId, 'cancelled', 'left')
            } else if (call.status === 'ongoing') {
              await finishCall(callId, 'completed', 'left')
            }
          }
        } catch (err) {
          logger.error('Lỗi dọn cuộc gọi khi socket ngắt kết nối:', err)
        }
      }

      logger.info('[BE][SOCKET][DISCONNECTED]', {
        socketId: socket.id,
        user: getSocketUserContext(socket),
        reason,
      })
    })

    socket.on('realtime:refresh-conversations', async () => {
      try {
        logSocketEvent(socket, 'realtime:refresh-conversations')
        await joinConversationRooms(socket)
        logger.debug('[BE][SOCKET][SUCCESS]', {
          socketId: socket.id,
          event: 'realtime:refresh-conversations',
          user: getSocketUserContext(socket),
        })
      } catch (error) {
        logger.error('[BE][SOCKET][ERROR]', {
          socketId: socket.id,
          event: 'realtime:refresh-conversations',
          user: getSocketUserContext(socket),
          message: error.message,
        })
      }
    })

    socket.on('call:start', async (payload = {}, ack) => {
      ack = logSocketEvent(socket, 'call:start', payload, ack)
      const connection = await pool.getConnection()

      try {
        await ensureCallLogsSchemaOnce()
        const conversationId = Number(payload.conversationId)
        const type = payload.type === 'video' ? 'video' : 'audio'

        if (!Number.isInteger(conversationId)) {
          ack?.({ ok: false, message: 'Hội thoại không hợp lệ!' })
          return
        }

        await connection.beginTransaction()
        const participant = await findConversationParticipant(connection, conversationId, socket.user.id)

        if (!participant) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Bạn không có quyền gọi trong hội thoại này!' })
          return
        }

        if (participant.is_restricted) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Bạn đang bị hạn chế nên không thể thực hiện cuộc gọi trong hội thoại này!' })
          return
        }

        if (participant.message_request_status === 'pending') {
          await connection.rollback()
          ack?.({ ok: false, message: 'Hãy chấp nhận yêu cầu nhắn tin trước khi gọi!' })
          return
        }

        if (
          participant.conversation_type === 'group' &&
          participant.only_admins_can_send &&
          participant.role === 'member'
        ) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Chỉ quản trị viên nhóm mới có thể bắt đầu cuộc gọi lúc này!' })
          return
        }

        if (participant.conversation_type === 'direct' || participant.conversation_type === 'secret') {
          const [otherMemberRows] = await connection.execute(
            `SELECT user_id, is_restricted, message_request_status
            FROM conversation_participants
            WHERE conversation_id = ? AND user_id <> ? AND left_at IS NULL
            LIMIT 1`,
            [conversationId, socket.user.id],
          )
          const otherMember = otherMemberRows[0]
          if (otherMember && (otherMember.message_request_status === 'pending' || otherMember.is_restricted)) {
            await connection.rollback()
            ack?.({ ok: false, message: 'Không thể bắt đầu cuộc gọi với người dùng này lúc này!' })
            return
          }
        }

        const [blockedRows] = await connection.execute(
          `SELECT contacts.id
          FROM conversations
          INNER JOIN conversation_participants AS other_p
            ON other_p.conversation_id = conversations.id
            AND other_p.user_id <> ?
            AND other_p.left_at IS NULL
          INNER JOIN contacts
            ON (contacts.owner_user_id = ? AND contacts.contact_user_id = other_p.user_id)
            OR (contacts.owner_user_id = other_p.user_id AND contacts.contact_user_id = ?)
          WHERE conversations.id = ?
            AND conversations.type IN ('direct', 'secret')
            AND conversations.deleted_at IS NULL
            AND contacts.status = 'blocked'
          LIMIT 1`,
          [socket.user.id, socket.user.id, socket.user.id, conversationId],
        )
        if (blockedRows[0]) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Không thể gọi trong hội thoại đã bị chặn!' })
          return
        }

        const [existingConvCallRows] = await connection.execute(
          `SELECT public_id, status
          FROM call_logs
          WHERE conversation_id = ? AND status IN ('ringing', 'ongoing')
          LIMIT 1`,
          [conversationId],
        )
        if (existingConvCallRows[0]) {
          await connection.rollback()
          ack?.({
            ok: false,
            code: 'CALL_ALREADY_ACTIVE',
            activeCallId: existingConvCallRows[0].public_id,
            message: 'Hội thoại này đang có cuộc gọi diễn ra!',
          })
          return
        }

        const [callerBusyRows] = await connection.execute(
          `SELECT call_logs.public_id
          FROM call_participants
          INNER JOIN call_logs ON call_logs.id = call_participants.call_log_id
          WHERE call_participants.user_id = ?
            AND call_participants.status = 'joined'
            AND call_logs.status IN ('ringing', 'ongoing')
          LIMIT 1`,
          [socket.user.id],
        )
        if (callerBusyRows[0]) {
          await connection.rollback()
          ack?.({ ok: false, code: 'CALLER_BUSY', message: 'Bạn đang tham gia một cuộc gọi khác!' })
          return
        }

        const conversationPayload = await loadConversationCallPayload(
          connection,
          conversationId,
          socket.user.id,
        )

        if (!conversationPayload || conversationPayload.participants.length < 2) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Hội thoại cần ít nhất 2 thành viên để gọi!' })
          return
        }

        if (participant.conversation_type === 'direct' || participant.conversation_type === 'secret') {
          const otherParticipant = conversationPayload.participants.find(
            (p) => Number(p.userId) !== Number(socket.user.id),
          )
          if (otherParticipant) {
            const [calleeBusyRows] = await connection.execute(
              `SELECT call_logs.public_id
              FROM call_participants
              INNER JOIN call_logs ON call_logs.id = call_participants.call_log_id
              WHERE call_participants.user_id = ?
                AND call_participants.status = 'joined'
                AND call_logs.status = 'ongoing'
              LIMIT 1`,
              [otherParticipant.userId],
            )
            if (calleeBusyRows[0]) {
              await connection.rollback()
              ack?.({ ok: false, code: 'USER_BUSY', message: 'Người nhận hiện đang bận trong cuộc gọi khác!' })
              return
            }
          }
        }

        const callId = randomUUID()
        const [result] = await connection.execute(
          `INSERT INTO call_logs (public_id, conversation_id, started_by, type, status)
          VALUES (?, ?, ?, ?, 'ringing')`,
          [callId, conversationId, socket.user.id, type],
        )

        await connection.execute(
          `INSERT INTO call_participants (call_log_id, user_id, status, joined_at)
          VALUES (?, ?, 'joined', CURRENT_TIMESTAMP)`,
          [result.insertId, socket.user.id],
        )
        await connection.execute(
          `INSERT INTO call_participants (call_log_id, user_id, status)
          SELECT ?, conversation_participants.user_id, 'invited'
          FROM conversation_participants
          WHERE conversation_participants.conversation_id = ?
            AND conversation_participants.left_at IS NULL
            AND conversation_participants.user_id <> ?`,
          [result.insertId, conversationId, socket.user.id],
        )

        const call = await loadCall(connection, callId)
        await connection.commit()

        const callPayload = {
          callId,
          conversationId: String(conversationId),
          conversationName: conversationPayload.conversationName,
          conversationAvatar: conversationPayload.conversationAvatar,
          type,
          status: 'ringing',
          startedAt: call.started_at,
          callerSocketId: socket.id,
          caller: {
            id: String(socket.user.public_id),
            userId: Number(socket.user.id),
            fullName: socket.user.full_name,
            avatarUrl: socket.user.avatar_url || null,
          },
          participants: conversationPayload.participants,
          activeParticipants: conversationPayload.participants.filter(
            (participant) => participant.userId === Number(socket.user.id),
          ),
        }

        const [eligiblePushRows] = await pool.execute(
          `SELECT cp.user_id
          FROM conversation_participants AS cp
          WHERE cp.conversation_id = ?
            AND cp.user_id <> ?
            AND cp.left_at IS NULL
            AND (cp.is_muted = 0 OR (cp.muted_until IS NOT NULL AND cp.muted_until <= CURRENT_TIMESTAMP))
            AND COALESCE(cp.is_restricted, 0) = 0
            AND COALESCE(cp.message_request_status, 'none') <> 'pending'
            AND NOT EXISTS (
              SELECT 1 FROM contacts blk
              WHERE ((blk.owner_user_id = cp.user_id AND blk.contact_user_id = ?)
                  OR (blk.owner_user_id = ? AND blk.contact_user_id = cp.user_id))
                AND blk.status = 'blocked'
            )`,
          [conversationId, socket.user.id, socket.user.id, socket.user.id],
        )
        const eligiblePushUserIds = eligiblePushRows.map((row) => Number(row.user_id))

        socket.data.activeCallIds.add(callId)
        socket.emit('call:ringing', callPayload)
        socket.to(getConversationRoom(conversationId)).except(getUserRoom(socket.user.id)).emit('call:incoming', callPayload)
        if (eligiblePushUserIds.length > 0) {
          pushWebNotificationToUsers(
            eligiblePushUserIds,
            {
              type: 'call',
              title: `Cuộc gọi ${type === 'video' ? 'video' : 'audio'} đến`,
              body: socket.user.display_name || socket.user.full_name,
              tag: `call:${callId}`,
              requireInteraction: true,
              renotify: true,
              conversationId: String(conversationId),
              url: `/chat/${conversationId}`,
            },
            { TTL: 60, urgency: 'high', topic: `call-${String(callId).slice(0, 24)}` },
          )
        }
        scheduleMissedCall(callId)
        ack?.({ ok: true, call: callPayload })
      } catch (error) {
        await connection.rollback()
        logger.error('Không thể bắt đầu cuộc gọi:', error)
        ack?.({ ok: false, message: 'Không thể bắt đầu cuộc gọi!' })
      } finally {
        connection.release()
      }
    })

    socket.on('call:accept', async (payload = {}, ack) => {
      ack = logSocketEvent(socket, 'call:accept', payload, ack)
      const connection = await pool.getConnection()

      try {
        const callId = String(payload.callId || '')

        await connection.beginTransaction()
        const call = await loadCall(connection, callId)

        if (!call || !['ringing', 'ongoing'].includes(call.status)) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Cuộc gọi không khả dụng!' })
          return
        }

        const participant = await findConversationParticipant(
          connection,
          call.conversation_id,
          socket.user.id,
        )

        if (!participant || participant.is_restricted || participant.message_request_status === 'pending') {
          await connection.rollback()
          ack?.({ ok: false, message: 'Bạn không thể tham gia cuộc gọi trong hội thoại này!' })
          return
        }

        const answeredAt = call.answered_at || new Date()
        if (call.status === 'ringing') {
          await connection.execute(
            `UPDATE call_logs
            SET status = 'ongoing', answered_at = COALESCE(answered_at, CURRENT_TIMESTAMP)
            WHERE id = ?`,
            [call.id],
          )
        }
        await connection.execute(
          `INSERT INTO call_participants (call_log_id, user_id, status, joined_at, left_at)
          VALUES (?, ?, 'joined', CURRENT_TIMESTAMP, NULL)
          ON DUPLICATE KEY UPDATE
            status = 'joined',
            joined_at = COALESCE(joined_at, CURRENT_TIMESTAMP),
            left_at = NULL`,
          [call.id, socket.user.id],
        )

        const updatedCall = {
          ...call,
          status: 'ongoing',
          answered_at: answeredAt,
        }

        const conversationPayload = await loadConversationCallPayload(
          connection,
          call.conversation_id,
          socket.user.id,
        )
        const activeParticipants = await loadActiveCallParticipants(connection, call.id)

        await connection.commit()
        socket.data.activeCallIds.add(callId)
        clearCallTimer(callId)
        await emitCallChanged(connection, updatedCall, 'call:accepted', {
          acceptedSocketId: socket.id,
          acceptedBy: {
            id: String(socket.user.public_id),
            userId: Number(socket.user.id),
            fullName: socket.user.full_name,
            avatarUrl: socket.user.avatar_url || null,
          },
        })
        ack?.({
          ok: true,
          call: conversationPayload
            ? {
                callId: call.public_id,
                conversationId: String(call.conversation_id),
                conversationName: conversationPayload.conversationName,
                conversationAvatar: conversationPayload.conversationAvatar,
                type: call.type,
                status: 'ongoing',
                startedAt: call.started_at,
                caller: {
                  id: String(call.caller_public_id),
                  userId: Number(call.started_by),
                  fullName: call.caller_name,
                  avatarUrl: call.caller_avatar_url || null,
                },
                participants: conversationPayload.participants,
                activeParticipants,
              }
            : undefined,
        })
      } catch (error) {
        await connection.rollback()
        logger.error('Không thể nhận cuộc gọi:', error)
        ack?.({ ok: false, message: 'Không thể nhận cuộc gọi!' })
      } finally {
        connection.release()
      }
    })

    async function finishCall(callId, status, participantStatus, ack, extraOptions = {}) {
      const connection = await pool.getConnection()

      try {
        await connection.beginTransaction()
        const call = await loadCall(connection, callId)

        if (!call || !['ringing', 'ongoing'].includes(call.status)) {
          await connection.rollback()
          socket.data?.activeCallIds?.delete(callId)
          ack?.({ ok: false })
          return
        }

        const participant = await findConversationParticipant(
          connection,
          call.conversation_id,
          socket.user.id,
        )

        if (!participant) {
          await connection.rollback()
          ack?.({ ok: false })
          return
        }

        if (
          (call.status === 'ongoing' && status === 'completed') ||
          status === 'declined'
        ) {
          await connection.execute(
            `UPDATE call_participants
            SET status = ?, left_at = CURRENT_TIMESTAMP
            WHERE call_log_id = ? AND user_id = ?`,
            [participantStatus, call.id, socket.user.id],
          )

          const [remainingRows] = await connection.execute(
            `SELECT COUNT(*) AS remaining_count
            FROM call_participants
            WHERE call_log_id = ?
              AND status IN ('joined', 'invited')`,
            [call.id],
          )
          const remainingCount = Number(remainingRows[0]?.remaining_count || 0)
          const activeParticipants = await loadActiveCallParticipants(connection, call.id)

          if (
            (status === 'completed' && activeParticipants.length >= 2) ||
            (status === 'declined' && remainingCount >= 2)
          ) {
            const updatedCall = {
              ...call,
              status: call.status,
            }

            await connection.commit()
            socket.data?.activeCallIds?.delete(callId)
            await emitCallChanged(connection, updatedCall, status === 'declined' ? 'call:declined' : 'call:left', {
              leftBy: {
                id: String(socket.user.public_id),
                userId: Number(socket.user.id),
                fullName: socket.user.full_name,
                avatarUrl: socket.user.avatar_url || null,
              },
            })
            ack?.({ ok: true })
            return
          }
        }

        const nextStatus = call.status === 'ongoing' && status === 'cancelled' ? 'completed' : status
        const endedAt = new Date()
        const wasConnected = call.status === 'ongoing' || Boolean(call.answered_at)
        const durationAnchor = call.answered_at || call.started_at
        const durationSeconds = wasConnected
          ? Math.max(Math.floor((endedAt.getTime() - new Date(durationAnchor).getTime()) / 1000), 0)
          : 0

        await connection.execute(
          `UPDATE call_logs
          SET status = ?, ended_at = CURRENT_TIMESTAMP,
            duration_seconds = ?
          WHERE id = ?`,
          [nextStatus, durationSeconds, call.id],
        )
        await connection.execute(
          `UPDATE call_participants
          SET status = CASE
              WHEN user_id = ? THEN ?
              WHEN status = 'invited' THEN 'missed'
              ELSE 'left'
            END,
            left_at = CURRENT_TIMESTAMP
          WHERE call_log_id = ?`,
          [socket.user.id, participantStatus, call.id],
        )

        const updatedCall = {
          ...call,
          status: nextStatus,
          ended_at: endedAt,
          duration_seconds: durationSeconds,
        }

        const callMessageId = await createCallDetailMessage(
          connection,
          updatedCall,
          endedAt,
          durationSeconds,
          socket.user.id,
        )
        const missedNotifiedUserIds =
          nextStatus === 'missed' || nextStatus === 'cancelled'
            ? await createMissedCallNotifications(connection, updatedCall, callMessageId)
            : []

        await connection.commit()
        socket.data?.activeCallIds?.delete(callId)
        clearCallTimer(callId)
        await emitCallChanged(
          connection,
          updatedCall,
          `call:${nextStatus}`,
          extraOptions.reason ? { reason: extraOptions.reason } : {},
        )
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
          actorUserId: String(socket.user.id),
          eventType: `call:${nextStatus}`,
        })
        ack?.({ ok: true })
      } catch (error) {
        await connection.rollback()
        logger.error('Không thể hoàn thành cuộc gọi:', error)
        ack?.({ ok: false })
      } finally {
        connection.release()
      }
    }

    socket.on('call:decline', (payload = {}, ack) => {
      ack = logSocketEvent(socket, 'call:decline', payload, ack)
      finishCall(String(payload.callId || ''), 'declined', 'declined', ack, {
        reason: payload.reason === 'busy' ? 'busy' : undefined,
      })
    })

    socket.on('call:cancel', (payload = {}, ack) => {
      ack = logSocketEvent(socket, 'call:cancel', payload, ack)
      finishCall(String(payload.callId || ''), 'cancelled', 'left', ack)
    })

    socket.on('call:miss', (payload = {}, ack) => {
      ack = logSocketEvent(socket, 'call:miss', payload, ack)
      finishCall(String(payload.callId || ''), 'missed', 'left', ack)
    })

    socket.on('call:end', (payload = {}, ack) => {
      ack = logSocketEvent(socket, 'call:end', payload, ack)
      finishCall(String(payload.callId || ''), 'completed', 'left', ack)
    })

    socket.on('call:signal', async (payload = {}) => {
      const callId = String(payload.callId || '')
      const conversationId = String(payload.conversationId || '')

      if (!callId || !conversationId) return

      if (!socket.rooms.has(getConversationRoom(conversationId))) {
        return
      }

      const targetUserId = Number(payload.toUserId) || undefined
      if (targetUserId) {
        try {
          const [memberRows] = await pool.execute(
            `SELECT 1 FROM conversation_participants
             WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL
             LIMIT 1`,
            [Number(conversationId), targetUserId],
          )
          if (!memberRows[0]) {
            return
          }
        } catch {
          return
        }
      }

      const signalPayload = {
        callId,
        conversationId,
        toUserId: targetUserId,
        from: {
          id: String(socket.user.public_id),
          userId: Number(socket.user.id),
          fullName: socket.user.full_name,
          avatarUrl: socket.user.avatar_url || null,
        },
        data: payload.data,
      }

      if (signalPayload.toUserId) {
        io.to(getUserRoom(signalPayload.toUserId)).emit('call:signal', signalPayload)
        return
      }

      socket.to(getConversationRoom(conversationId)).emit('call:signal', signalPayload)
    })

    socket.on('typing:start', async (payload = {}) => {
      const conversationId = String(payload.conversationId || '')
      const numericConvId = Number(conversationId)
      if (!conversationId || !Number.isInteger(numericConvId) || !socket.user) return
      if (!socket.rooms.has(getConversationRoom(conversationId))) return

      try {
        const [memberRows] = await pool.execute(
          `SELECT cp.id, c.type AS conversation_type, u.show_typing_indicator
           FROM conversation_participants cp
           INNER JOIN conversations c ON c.id = cp.conversation_id
           INNER JOIN users u ON u.id = cp.user_id
           WHERE cp.conversation_id = ? AND cp.user_id = ? AND cp.left_at IS NULL AND c.deleted_at IS NULL
           LIMIT 1`,
          [numericConvId, socket.user.id],
        )
        if (!memberRows[0]) {
          socket.leave(getConversationRoom(conversationId))
          return
        }
        if (memberRows[0].show_typing_indicator === 0) {
          return
        }
        if (memberRows[0].conversation_type === 'direct' || memberRows[0].conversation_type === 'secret') {
          const [otherRows] = await pool.execute(
            `SELECT cp.user_id, cp.is_restricted
             FROM conversation_participants cp
             WHERE cp.conversation_id = ? AND cp.user_id <> ? AND cp.left_at IS NULL
             LIMIT 1`,
            [numericConvId, socket.user.id],
          )
          const other = otherRows[0]
          if (other) {
            if (other.is_restricted) return
            const [blockedRows] = await pool.execute(
              `SELECT 1 FROM contacts
               WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
                 AND status = 'blocked'
               LIMIT 1`,
              [socket.user.id, other.user_id, other.user_id, socket.user.id],
            )
            if (blockedRows[0]) return
          }
        }
      } catch {
        return
      }

      socket.data.typingConversations?.add(conversationId)
      io.to(getConversationRoom(conversationId))
        .except(getUserRoom(socket.user.id))
        .emit('conversation:typing', {
          conversationId,
          userId: socket.user.public_id || String(socket.user.id),
          userNumericId: socket.user.id,
          userName: socket.user.display_name || socket.user.full_name,
          isTyping: true,
        })
    })

    socket.on('typing:stop', (payload = {}) => {
      const conversationId = String(payload.conversationId || '')
      if (!conversationId || !socket.user) return
      socket.data.typingConversations?.delete(conversationId)
      if (!socket.rooms.has(getConversationRoom(conversationId))) return

      io.to(getConversationRoom(conversationId))
        .except(getUserRoom(socket.user.id))
        .emit('conversation:typing', {
          conversationId,
          userId: socket.user.public_id || String(socket.user.id),
          userNumericId: socket.user.id,
          userName: socket.user.display_name || socket.user.full_name,
          isTyping: false,
        })
    })
  })

  return io
}

function emitToUsers(userIds, eventName, payload = {}) {
  if (!io) {
    return
  }

  const rooms = [...new Set(userIds.filter(Boolean))].map(getUserRoom)
  if (rooms.length > 0) {
    io.to(rooms).emit(eventName, payload)
  }
}

function emitToConversation(conversationId, eventName, payload = {}) {
  if (!io) {
    return
  }

  io.to(getConversationRoom(conversationId)).emit(eventName, payload)
}

function emitToConversationExceptUser(conversationId, excludeUserId, eventName, payload = {}) {
  if (!io) {
    return
  }

  const room = getConversationRoom(conversationId)
  if (excludeUserId) {
    io.to(room).except(getUserRoom(excludeUserId)).emit(eventName, payload)
    return
  }
  io.to(room).emit(eventName, payload)
}

function emitBroadcast(eventName, payload = {}) {
  if (!io) {
    return
  }

  io.emit(eventName, payload)
}

async function disconnectUserSockets(userIds = [], payload = {}) {
  const uniqueIds = [...new Set(userIds.filter(Boolean))]
  for (const uid of uniqueIds) {
    deletePushSubscriptionsByUser(uid).catch(() => undefined)
    if (!io) continue
    const userRoom = getUserRoom(uid)
    io.to(userRoom).emit('auth:force-logout', {
      reason: payload.reason || 'session_revoked',
      message: payload.message || 'Phiên đăng nhập của bạn đã bị thu hồi.',
    })
    try {
      const sockets = await io.in(userRoom).fetchSockets()
      for (const socketInstance of sockets) {
        socketInstance.disconnect(true)
      }
    } catch {
      io.in(userRoom).disconnectSockets(true)
    }
  }
}

async function disconnectUserSessions(userId, options = {}) {
  const {
    targetSessionIds = null,
    excludeSessionId = null,
    reason = 'session_revoked',
    message = 'Phiên đăng nhập của bạn đã bị thu hồi.',
  } = options
  if (!io || !userId) return
  try {
    const sockets = await io.in(getUserRoom(userId)).fetchSockets()
    const targetSet = Array.isArray(targetSessionIds)
      ? new Set(targetSessionIds.map((id) => Number(id)))
      : null
    for (const socketInstance of sockets) {
      const sid = Number(socketInstance.data?.sessionId)
      const shouldDisconnect = targetSet
        ? targetSet.has(sid)
        : excludeSessionId
          ? sid !== Number(excludeSessionId)
          : true
      if (!shouldDisconnect) continue
      socketInstance.emit('auth:force-logout', { reason, message })
      socketInstance.disconnect(true)
    }
  } catch (err) {
    logger.debug('disconnectUserSessions note:', err?.message || err)
  }
}

function evictUsersFromConversation(conversationId, userIds = []) {
  if (!io) return
  const room = getConversationRoom(conversationId)
  const uniqueIds = [...new Set(userIds.filter(Boolean))]
  for (const uid of uniqueIds) {
    io.in(getUserRoom(uid)).socketsLeave(room)
  }
}

function joinUsersToConversation(conversationId, userIds = []) {
  if (!io) return
  const room = getConversationRoom(conversationId)
  const uniqueIds = [...new Set(userIds.filter(Boolean))]
  for (const uid of uniqueIds) {
    io.in(getUserRoom(uid)).socketsJoin(room)
  }
}

function getIO() {
  if (!io) {
    throw new Error('Socket.io is not initialized!')
  }
  return io
}

module.exports = {
  disconnectUserSessions,
  disconnectUserSockets,
  emitBroadcast,
  emitToConversation,
  emitToConversationExceptUser,
  emitToUsers,
  evictUsersFromConversation,
  joinUsersToConversation,
  initRealtime,
  getIO,
}
