const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const { emitToAdmins, emitToUsers } = require('../../realtime/socket')
const { invalidateAdminStatsCache } = require('../system/admin.controller')
const { applyTextModeration } = require('../../services/platformSettings.service')
const { assertSchemaReady } = require('../../services/schemaReadiness.service')
const { canManageGroup } = require('../../utils/groupRoles')
const { isCallSummaryMessageBody } = require('../../utils/callFormatters')
const MAX_MESSAGE_LENGTH = 4000
const MAX_PINNED_MESSAGES_PER_CONVERSATION = 10
const {
  emitConversationChanged,
  findActiveParticipant,
  hasBlockedDirectContact,
  hasUnavailableDirectPeer,
  isGroupSendRestricted,
  loadConversationMembers,
  loadConversationPushRecipientIds,
  pushWebNotificationToUsers,
  unhideAndUnarchiveParticipantsOnNewMessage,
  updateConversationLastMessage,
} = require('../../services/conversations/conversationMembership.service')
const { syncMentionNotifications } = require('../../services/conversations/mention.service')
const {
  loadConversationMessages,
  loadConversationPinnedMessages,
  loadConversationSummary,
} = require('../../services/conversations/messageHydration.service')

async function updateMessage(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)
    const text = typeof request.body.text === 'string' ? request.body.text.trim() : ''

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({
        message: 'Đường dẫn tin nhắn không hợp lệ',
      })
    }

    if (!text) {
      return response.status(422).json({
        message: 'Nội dung tin nhắn là bắt buộc',
      })
    }

    if (text.length > MAX_MESSAGE_LENGTH) {
      return response.status(422).json({
        code: 'MESSAGE_TOO_LONG',
        message: `Tin nhắn không được vượt quá ${MAX_MESSAGE_LENGTH} ký tự`,
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn',
      })
    }

    if (await hasUnavailableDirectPeer(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        code: 'PEER_UNAVAILABLE',
        message: 'Người dùng hiện không khả dụng',
      })
    }

    if (await isGroupSendRestricted(connection, conversationId, participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        code: 'ONLY_ADMINS_CAN_SEND',
        message: 'Chỉ quản trị viên nhóm mới có thể chỉnh sửa tin nhắn lúc này',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, sender_id, type, status, is_e2ee, recalled_at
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
        message: 'Không tìm thấy tin nhắn',
      })
    }

    if (message.recalled_at) {
      await connection.rollback()
      return response.status(409).json({
        code: 'MESSAGE_RECALLED',
        message: 'Tin nhắn đã được thu hồi',
      })
    }

    if (message.type !== 'text' || message.is_e2ee) {
      await connection.rollback()
      return response.status(422).json({
        message: message.is_e2ee
          ? 'Không thể chỉnh sửa tin nhắn mã hóa đầu cuối'
          : 'Chỉ có thể chỉnh sửa tin nhắn văn bản',
      })
    }

    if (message.sender_id !== currentUserId) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Bạn chỉ có thể sửa tin nhắn của mình',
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
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({
        message: 'Đường dẫn tin nhắn không hợp lệ',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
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
        message: 'Không tìm thấy tin nhắn',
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
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({
        message: 'Đường dẫn tin nhắn không hợp lệ',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, sender_id, type, recalled_at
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
        message: 'Không tìm thấy tin nhắn',
      })
    }

    if (message.sender_id !== currentUserId || message.type === 'system') {
      await connection.rollback()
      return response.status(403).json({
        message: 'Bạn chỉ có thể thu hồi tin nhắn do mình đã gửi',
      })
    }

    if (message.recalled_at) {
      const { messages: existingMessages } = await loadConversationMessages(
        connection,
        conversationId,
        currentUserId,
        { messageId },
      )
      const existingRecalledMessage = existingMessages.find((item) => item.id === String(messageId)) || null
      const conversation = await loadConversationSummary(connection, conversationId, currentUserId)
      await connection.commit()
      return response.json({
        conversation,
        message: existingRecalledMessage,
        messageId: String(messageId),
        recalledAt: message.recalled_at,
        alreadyRecalled: true,
      })
    }

    await connection.execute(
      `UPDATE messages
      SET recalled_at = CURRENT_TIMESTAMP,
        body = NULL,
        metadata = NULL,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [messageId],
    )

    await connection.execute(
      `DELETE FROM message_pins
      WHERE message_id = ?
        AND (conversation_id = ? OR conversation_id IS NULL)`,
      [messageId, conversationId],
    )

    await connection.execute(
      `DELETE FROM message_reactions
      WHERE message_id = ?`,
      [messageId],
    )

    const [affectedNotifRows] = await connection.execute(
      `SELECT DISTINCT user_id FROM notifications
       WHERE conversation_id = ? AND message_id = ?`,
      [conversationId, messageId],
    )
    const affectedNotifUserIds = affectedNotifRows.map((r) => Number(r.user_id))
    if (affectedNotifUserIds.length > 0) {
      await connection.execute(
        `DELETE FROM notifications
         WHERE conversation_id = ? AND message_id = ?`,
        [conversationId, messageId],
      )
    }

    await updateConversationLastMessage(connection, conversationId)

    const { messages: recalledMessages } = await loadConversationMessages(
      connection,
      conversationId,
      currentUserId,
      { messageId },
    )
    const recalledMessage = recalledMessages.find((item) => item.id === String(messageId)) || null
    const conversation = await loadConversationSummary(connection, conversationId, currentUserId)
    const [participantRows] = await connection.execute(
      `SELECT user_id
      FROM conversation_participants
      WHERE conversation_id = ? AND left_at IS NULL`,
      [conversationId],
    )
    const participantUserIds = [...new Set(participantRows.map((row) => Number(row.user_id)).filter(Boolean))]

    await connection.commit()

    const recalledAt = recalledMessage?.recalledAt || new Date().toISOString()
    const senderName =
      request.user.display_name ||
      request.user.full_name ||
      recalledMessage?.senderName ||
      ''

    emitToUsers(participantUserIds, 'message:recalled', {
      conversationId: String(conversationId),
      messageId: String(messageId),
      recalledAt,
      senderId: currentUserId,
      senderName,
    })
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
      message: recalledMessage,
      messageId: String(messageId),
      recalledAt,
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
    await assertSchemaReady()

    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({
        message: 'Đường dẫn tin nhắn không hợp lệ',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn',
      })
    }

    const [pinConvRows] = await connection.execute(
      `SELECT type FROM conversations WHERE id = ? LIMIT 1`,
      [conversationId],
    )
    if (pinConvRows[0]?.type === 'group' && !canManageGroup(participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        code: 'GROUP_PIN_FORBIDDEN',
        message: 'Chỉ Owner, Admin hoặc Phó nhóm mới có thể ghim hoặc bỏ ghim tin nhắn',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, type, recalled_at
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
        message: 'Không tìm thấy tin nhắn',
      })
    }

    if (messageRows[0].recalled_at) {
      await connection.rollback()
      return response.status(409).json({
        code: 'MESSAGE_RECALLED',
        message: 'Tin nhắn đã được thu hồi',
      })
    }

    if (messageRows[0].type === 'system') {
      await connection.rollback()
      return response.status(422).json({
        message: 'Không thể ghim tin nhắn hệ thống',
      })
    }

    const [existingRows] = await connection.execute(
      `SELECT id FROM message_pins
      WHERE message_id = ?
        AND (conversation_id = ? OR conversation_id IS NULL)
      LIMIT 1`,
      [messageId, conversationId],
    )

    let isPinned = false
    if (existingRows[0]) {
      await connection.execute(
        `DELETE FROM message_pins
        WHERE message_id = ?
          AND (conversation_id = ? OR conversation_id IS NULL)`,
        [messageId, conversationId],
      )
      isPinned = false
    } else {
      const [pinCountRows] = await connection.execute(
        `SELECT COUNT(*) AS total
         FROM message_pins
         WHERE conversation_id = ?`,
        [conversationId],
      )
      if (Number(pinCountRows[0]?.total || 0) >= MAX_PINNED_MESSAGES_PER_CONVERSATION) {
        await connection.rollback()
        return response.status(409).json({
          code: 'PIN_LIMIT_REACHED',
          message: `Mỗi cuộc trò chuyện chỉ có thể ghim tối đa ${MAX_PINNED_MESSAGES_PER_CONVERSATION} tin nhắn`,
        })
      }
      await connection.execute(
        `INSERT INTO message_pins (message_id, user_id, conversation_id)
        VALUES (?, ?, ?)`,
        [messageId, currentUserId, conversationId],
      )
      isPinned = true
    }

    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, {
      messageId,
    })
    const message = messages.find((item) => item.id === String(messageId))
    const [participantRows] = await connection.execute(
      `SELECT cp.user_id, users.public_id
      FROM conversation_participants AS cp
      INNER JOIN users ON users.id = cp.user_id
      WHERE cp.conversation_id = ? AND cp.left_at IS NULL`,
      [conversationId],
    )
    const participantUserIds = [...new Set(participantRows.map((row) => Number(row.user_id)).filter(Boolean))]
    const actorPublicId =
      participantRows.find((row) => Number(row.user_id) === Number(currentUserId))?.public_id || null

    await connection.commit()

    emitToUsers(participantUserIds, 'message:pinned', {
      conversationId: String(conversationId),
      messageId: String(messageId),
      isPinned,
      pinnedAt: isPinned ? (message?.pinnedAt || new Date().toISOString()) : null,
      pinnedBy: isPinned ? (message?.pinnedBy || request.user.display_name || request.user.full_name || null) : null,
      actorUserId: String(currentUserId),
      ...(actorPublicId ? { actorPublicId: String(actorPublicId) } : {}),
    })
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

async function listPinnedMessages(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await assertSchemaReady()

    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Hội thoại không hợp lệ',
      })
    }

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    const pinnedMessages = await loadConversationPinnedMessages(
      connection,
      conversationId,
      currentUserId,
    )

    response.json({
      pinnedMessages,
    })
  } catch (error) {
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
        message: 'Yêu cầu chuyển tiếp tin nhắn không hợp lệ',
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
        message: 'Không tìm thấy hội thoại phù hợp',
      })
    }

    if (await hasBlockedDirectContact(connection, targetConversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đích đã bị chặn',
      })
    }

    if (await hasUnavailableDirectPeer(connection, targetConversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        code: 'PEER_UNAVAILABLE',
        message: 'Người nhận hiện không khả dụng do tài khoản đã vô hiệu hóa hoặc đang chờ xóa.',
      })
    }

    if (await isGroupSendRestricted(connection, targetConversationId, targetParticipant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Nhóm đích chỉ cho phép Quản trị viên gửi tin nhắn',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, type, body, is_e2ee, recalled_at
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
        message: 'Không tìm thấy tin nhắn cần chuyển tiếp',
      })
    }

    if (sourceMessage.recalled_at) {
      await connection.rollback()
      return response.status(409).json({
        code: 'MESSAGE_RECALLED',
        message: 'Không thể chuyển tiếp tin nhắn đã thu hồi',
      })
    }

    const [targetConvRows] = await connection.execute(
      `SELECT type FROM conversations WHERE id = ? LIMIT 1`,
      [targetConversationId],
    )
    if (sourceMessage.is_e2ee || targetConvRows[0]?.type === 'secret') {
      await connection.rollback()
      return response.status(422).json({
        message: 'Không thể chuyển tiếp tin nhắn mã hóa đầu cuối',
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
      await assertSchemaReady()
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
        if (sourceOpts.length > 0) {
          const optPlaceholders = sourceOpts.map(() => '(?, ?, ?)').join(', ')
          const optParams = sourceOpts.flatMap((opt) => [newPollRes.insertId, opt.option_text, opt.position])
          await connection.execute(
            `INSERT INTO message_poll_options (poll_id, option_text, position) VALUES ${optPlaceholders}`,
            optParams,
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
        ? 'Đã chuyển tiếp một tin nhắn được mã hóa'
        : sourceMessage.type === 'image'
          ? 'Đã chuyển tiếp một hình ảnh'
          : sourceMessage.type === 'video'
            ? 'Đã chuyển tiếp một video'
            : sourceMessage.type === 'audio'
              ? 'Đã chuyển tiếp một tin nhắn thoại'
              : sourceMessage.type === 'file'
                ? 'Đã chuyển tiếp một tệp'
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
        message: 'Đường dẫn tin nhắn không hợp lệ',
      })
    }

    if (!emoji || emoji.length > 16) {
      return response.status(422).json({
        message: 'Emoji không hợp lệ',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, sender_id, type, recalled_at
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
        message: 'Không tìm thấy tin nhắn',
      })
    }

    if (messageRows[0].recalled_at) {
      await connection.rollback()
      return response.status(409).json({
        code: 'MESSAGE_RECALLED',
        message: 'Tin nhắn đã được thu hồi',
      })
    }

    if (messageRows[0].type === 'system') {
      await connection.rollback()
      return response.status(422).json({
        message: 'Không thể bày tỏ cảm xúc với tin nhắn hệ thống',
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
        title: `${reactorName} đã thả cảm xúc vào tin nhắn`,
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
        message: 'Biểu cảm không hợp lệ',
      })
    }

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId) || !emoji) {
      return response.status(400).json({
        message: 'Yêu cầu thu hồi reaction không hợp lệ',
      })
    }

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    if (await hasBlockedDirectContact(connection, conversationId, currentUserId)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Hội thoại đã bị chặn',
      })
    }

    const [targetMsgRows] = await connection.execute(
      `SELECT id, recalled_at
      FROM messages
      WHERE id = ?
        AND conversation_id = ?
        AND deleted_at IS NULL
      LIMIT 1`,
      [messageId, conversationId],
    )

    if (targetMsgRows[0]?.recalled_at) {
      await connection.rollback()
      return response.status(409).json({
        code: 'MESSAGE_RECALLED',
        message: 'Tin nhắn đã được thu hồi',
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

const MESSAGE_REPORT_PRESET_LABELS = {
  spam: 'Spam hoặc quảng cáo rác',
  harassment: 'Quấy rối, bắt nạt hoặc đe dọa',
  scam: 'Lừa đảo hoặc liên kết độc hại',
  hate_speech: 'Ngôn từ thù ghét hoặc xúc phạm',
  inappropriate: 'Nội dung nhạy cảm hoặc không phù hợp',
  misinformation: 'Thông tin sai lệch hoặc giả mạo',
}
const MESSAGE_REPORT_MIN_CUSTOM_LEN = 10
const MESSAGE_REPORT_MAX_CUSTOM_LEN = 200
const MESSAGE_REPORT_MAX_PRESET_DETAILS_LEN = 180
const MESSAGE_REPORT_HAS_ALNUM_RE = /[\p{L}\p{N}]/u
const MESSAGE_REPORT_CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

function normalizeReportText(value) {
  return String(value ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseMessageReportPayload(body = {}) {
  const source = body && typeof body === 'object' ? body : {}
  const hasReasonCode = source.reasonCode !== undefined && source.reasonCode !== null && String(source.reasonCode).trim() !== ''
  const reasonCode = hasReasonCode ? String(source.reasonCode).trim().toLowerCase() : ''
  const rawCustom = source.customReason !== undefined ? source.customReason : source.details
  const normalizedCustom = normalizeReportText(rawCustom)

  if (hasReasonCode) {
    if (reasonCode === 'other') {
      if (!normalizedCustom) {
        return { error: 'Vui lòng nhập lý do báo cáo cụ thể' }
      }
      if (MESSAGE_REPORT_CONTROL_RE.test(String(rawCustom ?? '')) || !MESSAGE_REPORT_HAS_ALNUM_RE.test(normalizedCustom)) {
        return { error: 'Lý do báo cáo phải chứa chữ cái hoặc chữ số hợp lệ' }
      }
      if (normalizedCustom.length < MESSAGE_REPORT_MIN_CUSTOM_LEN) {
        return { error: 'Vui lòng mô tả lý do báo cáo tối thiểu 10 ký tự' }
      }
      if (normalizedCustom.length > MESSAGE_REPORT_MAX_CUSTOM_LEN) {
        return { error: 'Lý do báo cáo tối đa 200 ký tự' }
      }
      return { reason: `Khác: ${normalizedCustom}`.slice(0, 255) }
    }

    const presetLabel = MESSAGE_REPORT_PRESET_LABELS[reasonCode]
    if (!presetLabel) {
      return { error: 'Lý do báo cáo tin nhắn không hợp lệ' }
    }

    if (normalizedCustom) {
      if (MESSAGE_REPORT_CONTROL_RE.test(String(rawCustom ?? ''))) {
        return { error: 'Chi tiết bổ sung chứa ký tự không hợp lệ' }
      }
      if (normalizedCustom.length > MESSAGE_REPORT_MAX_PRESET_DETAILS_LEN) {
        return { error: 'Chi tiết bổ sung tối đa 180 ký tự' }
      }
      return { reason: `${presetLabel} — ${normalizedCustom}`.slice(0, 255) }
    }

    return { reason: presetLabel }
  }

  // Backward-compatible direct `reason` string support with validation
  const directReason = normalizeReportText(source.reason)
  if (!directReason) {
    return { error: 'Vui lòng chọn hoặc nhập lý do báo cáo tin nhắn' }
  }
  if (MESSAGE_REPORT_CONTROL_RE.test(String(source.reason ?? '')) || !MESSAGE_REPORT_HAS_ALNUM_RE.test(directReason)) {
    return { error: 'Lý do báo cáo phải chứa chữ cái hoặc chữ số hợp lệ' }
  }
  if (directReason.length < 3) {
    return { error: 'Lý do báo cáo tin nhắn quá ngắn' }
  }
  if (directReason.length > 255) {
    return { error: 'Lý do báo cáo không được vượt quá 255 ký tự' }
  }
  return { reason: directReason }
}

async function reportMessage(request, response, next) {
  const connection = await pool.getConnection()

  try {
    await assertSchemaReady()

    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)

    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({
        message: 'Đường dẫn báo cáo tin nhắn không hợp lệ',
      })
    }

    const parsedReport = parseMessageReportPayload(request.body)
    if (parsedReport.error) {
      return response.status(422).json({
        message: parsedReport.error,
      })
    }
    const reason = parsedReport.reason

    await connection.beginTransaction()

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      await connection.rollback()
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    const [messageRows] = await connection.execute(
      `SELECT id, sender_id, type, body, deleted_at, recalled_at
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
        message: 'Không tìm thấy tin nhắn cần báo cáo',
      })
    }

    const isCallSummary = message.type === 'system' && isCallSummaryMessageBody(message.body)

    if (message.recalled_at) {
      await connection.rollback()
      return response.status(409).json({
        code: 'MESSAGE_RECALLED',
        message: 'Không thể báo cáo tin nhắn đã thu hồi',
      })
    }

    if (message.sender_id === currentUserId) {
      await connection.rollback()
      return response.status(422).json({
        message: isCallSummary
          ? 'Bạn không thể báo cáo cuộc gọi của chính mình'
          : 'Bạn không thể báo cáo tin nhắn của chính mình',
      })
    }

    if (message.type === 'system' && !isCallSummary) {
      await connection.rollback()
      return response.status(422).json({
        message: 'Không thể báo cáo tin nhắn hệ thống',
      })
    }

    const alreadyReportedMessage = isCallSummary
      ? 'Bạn đã báo cáo cuộc gọi này trước đó'
      : 'Bạn đã báo cáo tin nhắn này trước đó'

    const [existingReportRows] = await connection.execute(
      `SELECT id
      FROM message_reports
      WHERE message_id = ?
        AND reporter_id = ?
      LIMIT 1`,
      [messageId, currentUserId],
    )
    if (existingReportRows[0]) {
      await connection.rollback()
      return response.status(409).json({
        code: 'MESSAGE_ALREADY_REPORTED',
        message: alreadyReportedMessage,
      })
    }

    try {
      await connection.execute(
        `INSERT INTO message_reports (
          public_id,
          message_id,
          conversation_id,
          reporter_id,
          reported_user_id,
          reason
        )
        VALUES (?, ?, ?, ?, ?, ?)`,
        [randomUUID(), messageId, conversationId, currentUserId, message.sender_id, reason],
      )
    } catch (insertError) {
      if (insertError && insertError.code === 'ER_DUP_ENTRY') {
        await connection.rollback()
        return response.status(409).json({
          code: 'MESSAGE_ALREADY_REPORTED',
          message: alreadyReportedMessage,
        })
      }
      throw insertError
    }

    await connection.commit()
    if (typeof invalidateAdminStatsCache === 'function') {
      invalidateAdminStatsCache()
    }
    if (typeof emitToAdmins === 'function') {
      emitToAdmins('admin:alerts-changed', { source: 'message_report' })
    }

    response.status(201).json({
      message: isCallSummary ? 'Đã gửi báo cáo cuộc gọi đến Admin' : 'Đã gửi báo cáo đến Admin',
      reportedByMe: true,
      reason,
    })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

module.exports = {
  deleteMessage,
  forwardMessage,
  listPinnedMessages,
  recallMessage,
  removeMessageReaction,
  reportMessage,
  toggleMessagePin,
  toggleMessageReaction,
  updateMessage,
}
