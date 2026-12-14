const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const { applyTextModeration } = require('../../services/platformSettings.service')
const { canManageGroup } = require('../../utils/groupRoles')
const { assertSchemaReady } = require('../../services/schemaReadiness.service')
const {
  emitConversationChanged,
  findActiveParticipant,
  hasBlockedDirectContact,
  isGroupSendRestricted,
  loadConversationPushRecipientIds,
  pushWebNotificationToUsers,
  unhideAndUnarchiveParticipantsOnNewMessage,
} = require('../../services/conversations/conversationMembership.service')
const { loadConversationMessages } = require('../../services/conversations/messageHydration.service')

async function createPollMessage(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await assertSchemaReady()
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

    await assertSchemaReady()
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
    await assertSchemaReady()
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

async function closePollMessage(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await assertSchemaReady()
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

module.exports = {
  closePollMessage,
  createPollMessage,
  votePollMessage,
}
