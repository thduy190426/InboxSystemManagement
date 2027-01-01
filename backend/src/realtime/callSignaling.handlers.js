const { randomUUID } = require('crypto')
const { pool } = require('../config/db')
const logger = require('../utils/logger')
const { checkSocketRateLimit } = require('../middleware/rateLimit.middleware')
const { hasUnavailableDirectPeer } = require('../services/conversations/conversationMembership.service')
const { logSocketEvent } = require('./socketAuth')
const {
  emitToConversation,
  emitToUsers,
  getConversationRoom,
  getUserRoom,
} = require('./socketEmitters')
const {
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
} = require('../services/realtime/callState.service')

function registerCallSignalingHandlers(io, socket) {
    socket.on('call:start', async (payload = {}, ack) => {
      ack = logSocketEvent(socket, 'call:start', payload, ack)
      if (!checkSocketRateLimit(`call:start:${socket.user?.id || socket.id}`, 10, 30_000)) {
        ack?.({ ok: false, message: 'Bạn thực hiện cuộc gọi quá nhanh. Vui lòng thử lại sau.' })
        return
      }
      const connection = await pool.getConnection()

      try {
        await ensureCallLogsSchemaOnce()
        const conversationId = Number(payload.conversationId)
        const type = payload.type === 'video' ? 'video' : 'audio'

        if (!Number.isInteger(conversationId)) {
          ack?.({ ok: false, message: 'Hội thoại không hợp lệ' })
          return
        }

        await connection.beginTransaction()
        const participant = await findConversationParticipant(connection, conversationId, socket.user.id)

        if (!participant) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Bạn không có quyền gọi trong hội thoại này' })
          return
        }

        if (participant.is_restricted) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Bạn đang bị hạn chế nên không thể thực hiện cuộc gọi trong hội thoại này' })
          return
        }

        if (participant.message_request_status === 'pending') {
          await connection.rollback()
          ack?.({ ok: false, message: 'Hãy chấp nhận yêu cầu nhắn tin trước khi gọi' })
          return
        }

        if (
          participant.conversation_type === 'group' &&
          participant.only_admins_can_send &&
          participant.role === 'member'
        ) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Chỉ quản trị viên nhóm mới có thể bắt đầu cuộc gọi lúc này' })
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
            ack?.({ ok: false, message: 'Không thể bắt đầu cuộc gọi với người dùng này lúc này' })
            return
          }
          if (await hasUnavailableDirectPeer(connection, conversationId, socket.user.id)) {
            await connection.rollback()
            ack?.({ ok: false, code: 'PEER_UNAVAILABLE', message: 'Người dùng hiện không khả dụng' })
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
          ack?.({ ok: false, message: 'Không thể gọi trong hội thoại đã bị chặn' })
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
            message: 'Hội thoại này đang có cuộc gọi diễn ra',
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
          ack?.({ ok: false, code: 'CALLER_BUSY', message: 'Bạn đang tham gia một cuộc gọi khác' })
          return
        }

        const conversationPayload = await loadConversationCallPayload(
          connection,
          conversationId,
          socket.user.id,
        )

        if (!conversationPayload || conversationPayload.participants.length < 2) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Hội thoại cần ít nhất 2 thành viên để gọi' })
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
                AND call_logs.status IN ('ringing', 'ongoing')
              LIMIT 1`,
              [otherParticipant.userId],
            )
            if (calleeBusyRows[0]) {
              await connection.rollback()
              ack?.({ ok: false, code: 'USER_BUSY', message: 'Người nhận hiện đang bận trong cuộc gọi khác' })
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
        cacheCallSignalMembership(callId, {
          conversationId,
          participantIds: conversationPayload.participants.map((p) => p.userId),
          conversationMemberIds: conversationPayload.participants.map((p) => p.userId),
        })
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
        ack?.({ ok: false, message: 'Không thể bắt đầu cuộc gọi' })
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
          ack?.({ ok: false, message: 'Cuộc gọi không khả dụng' })
          return
        }

        const participant = await findConversationParticipant(
          connection,
          call.conversation_id,
          socket.user.id,
        )

        if (!participant || participant.is_restricted || participant.message_request_status === 'pending') {
          await connection.rollback()
          ack?.({ ok: false, message: 'Bạn không thể tham gia cuộc gọi trong hội thoại này' })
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
        cacheCallSignalMembership(callId, {
          conversationId: call.conversation_id,
          participantIds: [socket.user.id, ...activeParticipants.map((p) => p.userId)],
          conversationMemberIds: conversationPayload
            ? conversationPayload.participants.map((p) => p.userId)
            : [socket.user.id],
        })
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
        ack?.({ ok: false, message: 'Không thể nhận cuộc gọi' })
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

        if (status === 'cancelled' && Number(call.started_by) !== Number(socket.user.id)) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Chỉ người gọi mới có thể hủy cuộc gọi' })
          return
        }

        if (status === 'missed') {
          const [cpRows] = await connection.execute(
            `SELECT 1 FROM call_participants WHERE call_log_id = ? AND user_id = ? LIMIT 1`,
            [call.id, socket.user.id],
          )
          if (!cpRows[0]) {
            await connection.rollback()
            ack?.({ ok: false, message: 'Bạn không thuộc cuộc gọi này' })
            return
          }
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
            invalidateCallSignalMembership(callId, socket.user.id)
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
        invalidateCallSignalMembership(callId)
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

    async function upgradeCallToVideo(callId, ack) {
      const normalizedCallId = String(callId || '')
      if (!normalizedCallId) {
        ack?.({ ok: false, message: 'Cuộc gọi không hợp lệ' })
        return
      }
      const connection = await pool.getConnection()
      try {
        await connection.beginTransaction()
        const call = await loadCall(connection, normalizedCallId)

        if (!call || !['ringing', 'ongoing'].includes(call.status)) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Cuộc gọi không khả dụng' })
          return
        }

        const participant = await findConversationParticipant(
          connection,
          call.conversation_id,
          socket.user.id,
        )
        if (!participant) {
          await connection.rollback()
          ack?.({ ok: false, message: 'Bạn không thuộc cuộc gọi này' })
          return
        }

        if (call.type === 'video') {
          await connection.commit()
          ack?.({ ok: true, upgraded: false, type: 'video' })
          return
        }

        await connection.execute(
          `UPDATE call_logs
          SET type = 'video'
          WHERE id = ? AND type <> 'video'`,
          [call.id],
        )

        const upgradedCall = { ...call, type: 'video' }
        await connection.commit()
        await emitCallChanged(connection, upgradedCall, 'call:upgraded', {
          upgradedBy: {
            id: String(socket.user.public_id),
            userId: Number(socket.user.id),
            fullName: socket.user.full_name,
          },
        })
        ack?.({ ok: true, upgraded: true, type: 'video' })
      } catch (error) {
        await connection.rollback()
        logger.error('Không thể nâng cấp cuộc gọi sang video:', error)
        ack?.({ ok: false, message: 'Không thể cập nhật loại cuộc gọi' })
      } finally {
        connection.release()
      }
    }

    socket.on('call:upgrade-video', (payload = {}, ack) => {
      ack = logSocketEvent(socket, 'call:upgrade-video', payload, ack)
      if (!checkSocketRateLimit(`call:upgrade:${socket.user?.id || socket.id}`, 10, 30_000)) {
        ack?.({ ok: false, message: 'Bạn thao tác quá nhanh. Vui lòng thử lại sau.' })
        return
      }
      upgradeCallToVideo(payload.callId, ack)
    })

    socket.on('call:end', (payload = {}, ack) => {
      ack = logSocketEvent(socket, 'call:end', payload, ack)
      finishCall(String(payload.callId || ''), 'completed', 'left', ack)
    })

    const MAX_CALL_SIGNAL_BYTES = 32 * 1024
    const CALL_SIGNAL_WINDOW_MS = 10 * 1000
    const CALL_SIGNAL_LIMIT = 80
    const callSignalHits = []

    socket.on('call:signal', async (payload = {}) => {
      const callId = String(payload.callId || '')
      const conversationId = String(payload.conversationId || '')
      const convIdNum = Number(conversationId)

      if (!callId || !conversationId || !Number.isInteger(convIdNum) || convIdNum <= 0) return

      if (!socket.rooms.has(getConversationRoom(conversationId))) {
        return
      }

      const now = Date.now()
      while (callSignalHits.length && now - callSignalHits[0] >= CALL_SIGNAL_WINDOW_MS) {
        callSignalHits.shift()
      }
      if (callSignalHits.length >= CALL_SIGNAL_LIMIT) return
      callSignalHits.push(now)

      if (payload.data !== undefined) {
        try {
          if (Buffer.byteLength(JSON.stringify(payload.data), 'utf8') > MAX_CALL_SIGNAL_BYTES) {
            return
          }
        } catch {
          return
        }
      }

      const senderUserId = Number(socket.user.id)
      const targetUserId = Number(payload.toUserId) || undefined
      let cached = getCachedCallSignalMembership(callId)
      const senderCached = Boolean(
        cached && cached.conversationId === convIdNum && cached.participantIds.has(senderUserId),
      )

      if (!senderCached) {
        try {
          const [activeCallRows] = await pool.execute(
            `SELECT cl.id
             FROM call_logs cl
             INNER JOIN call_participants cp
               ON cp.call_log_id = cl.id AND cp.user_id = ?
             WHERE cl.public_id = ?
               AND cl.conversation_id = ?
               AND cl.status IN ('ringing', 'ongoing')
             LIMIT 1`,
            [senderUserId, callId, convIdNum],
          )
          if (!activeCallRows[0]) {
            return
          }
          cacheCallSignalMembership(callId, {
            conversationId: convIdNum,
            participantIds: [senderUserId],
            conversationMemberIds: [senderUserId],
          })
          cached = getCachedCallSignalMembership(callId)
        } catch {
          return
        }
      }

      if (targetUserId) {
        const targetCached = Boolean(
          cached && cached.conversationId === convIdNum && cached.conversationMemberIds.has(targetUserId),
        )
        if (!targetCached) {
          try {
            const [memberRows] = await pool.execute(
              `SELECT 1 FROM conversation_participants
               WHERE conversation_id = ? AND user_id = ? AND left_at IS NULL
               LIMIT 1`,
              [convIdNum, targetUserId],
            )
            if (!memberRows[0]) {
              return
            }
            cacheCallSignalMembership(callId, {
              conversationId: convIdNum,
              conversationMemberIds: [targetUserId],
            })
          } catch {
            return
          }
        }
      }

      if (
        payload.data &&
        typeof payload.data === 'object' &&
        payload.data.type === 'video-state' &&
        payload.data.hasVideo === true
      ) {
        upgradeCallToVideo(callId).catch(() => undefined)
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

  return finishCall
}

async function cleanupOrphanedCallsOnDisconnect(io, socket, finishCall) {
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
}

module.exports = {
  cleanupOrphanedCallsOnDisconnect,
  registerCallSignalingHandlers,
}
