const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const { deleteStoredMedia } = require('../../config/upload')
const { emitToUsers } = require('../../realtime/socket')
const { applyTextModeration } = require('../../services/platformSettings.service')
const { sanitizeClientLinkPreviewMetadata } = require('../../services/linkPreview.service')
const { assertSchemaReady } = require('../../services/schemaReadiness.service')
const {
  buildFastSqlFoldedExpr,
  buildNgramBooleanQuery,
  escapeLikePattern,
  foldVietnamese,
  normalizeSearchQuery,
} = require('../../utils/searchNormalization')
const {
  formatRelativeTime,
  mapAttachment,
  mapMessage,
} = require('../../services/conversations/conversationFormatters.service')
const {
  emitConversationChanged,
  findActiveParticipant,
  hasBlockedDirectContact,
  hasUnavailableDirectPeer,
  isAllowedGifOrStickerUrl,
  isGroupSendRestricted,
  loadConversationMembers,
  loadConversationPushRecipientIds,
  pushWebNotificationToUsers,
  unhideAndUnarchiveParticipantsOnNewMessage,
} = require('../../services/conversations/conversationMembership.service')
const { syncMentionNotifications } = require('../../services/conversations/mention.service')
const {
  loadConversationMessages,
  touchDeliveredReceipts,
} = require('../../services/conversations/messageHydration.service')

async function getMessages(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isSafeInteger(conversationId) || conversationId <= 0) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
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
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    const participant = await findActiveParticipant(connection, conversationId, currentUserId)

    if (!participant) {
      return response.status(404).json({
        message: 'Không tìm thấy hội thoại',
      })
    }

    const rawQuery = normalizeSearchQuery(request.query.q)
    const foldedQuery = foldVietnamese(rawQuery)
    const senderId = Number(request.query.senderId)
    const hasSenderId = Number.isInteger(senderId) && senderId > 0
    const type = typeof request.query.type === 'string' ? request.query.type : 'all'
    const dateFrom = typeof request.query.dateFrom === 'string' ? request.query.dateFrom : ''
    const dateTo = typeof request.query.dateTo === 'string' ? request.query.dateTo : ''
    const requestedLimit = Number(request.query.limit)
    const limit =
      Number.isInteger(requestedLimit) && requestedLimit > 0
        ? Math.min(requestedLimit, 100)
        : 50

    const filters = [
      'messages.conversation_id = ?',
      'messages.deleted_at IS NULL',
      'messages.recalled_at IS NULL',
      'COALESCE(messages.is_e2ee, 0) = 0',
      'message_hidden_entries.id IS NULL',
      '(viewer_participant.cleared_at IS NULL OR messages.created_at > viewer_participant.cleared_at)',
    ]
    const params = [currentUserId, currentUserId, conversationId]

    if (foldedQuery) {
      const escapedPattern = `%${escapeLikePattern(foldedQuery)}%`
      const ngramQuery = buildNgramBooleanQuery(foldedQuery)
      if (ngramQuery) {
        filters.push(`(
          (MATCH(messages.body_folded) AGAINST (? IN BOOLEAN MODE) AND messages.body_folded LIKE ? ESCAPE '\\\\')
          OR EXISTS (
            SELECT 1 FROM message_attachments ma
            WHERE ma.message_id = messages.id
              AND MATCH(ma.original_name_folded) AGAINST (? IN BOOLEAN MODE)
              AND ma.original_name_folded LIKE ? ESCAPE '\\\\'
          )
        )`)
        params.push(ngramQuery, escapedPattern, ngramQuery, escapedPattern)
      } else {
        const bodyExpr = buildFastSqlFoldedExpr('messages.body', foldedQuery)
        const nameExpr = buildFastSqlFoldedExpr('ma.original_name', foldedQuery)
        filters.push(`(
          ${bodyExpr} LIKE ? ESCAPE '\\\\'
          OR EXISTS (
            SELECT 1 FROM message_attachments ma
            WHERE ma.message_id = messages.id
              AND ${nameExpr} LIKE ? ESCAPE '\\\\'
          )
        )`)
        params.push(escapedPattern, escapedPattern)
      }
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

    const [[countRow]] = await connection.execute(
      `SELECT COUNT(*) AS total
      FROM messages
      LEFT JOIN conversation_participants AS viewer_participant
        ON viewer_participant.conversation_id = messages.conversation_id
        AND viewer_participant.user_id = ?
      LEFT JOIN message_hidden_entries
        ON message_hidden_entries.message_id = messages.id
        AND message_hidden_entries.user_id = ?
      WHERE ${filters.join('\n        AND ')}`,
      params,
    )
    const totalMatches = Number(countRow?.total || 0)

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
        messages.recalled_at,
        messages.created_at,
        messages.updated_at,
        users.full_name AS sender_name,
        users.avatar_url AS sender_avatar_url,
        parent_messages.sender_id AS parent_sender_id,
        parent_messages.type AS parent_type,
        parent_messages.body AS parent_body,
        parent_messages.is_e2ee AS parent_is_e2ee,
        parent_messages.deleted_at AS parent_deleted_at,
        parent_messages.recalled_at AS parent_recalled_at,
        parent_users.full_name AS parent_sender_name
      FROM messages
      INNER JOIN users ON users.id = messages.sender_id
      LEFT JOIN conversation_participants AS viewer_participant
        ON viewer_participant.conversation_id = messages.conversation_id
        AND viewer_participant.user_id = ?
      LEFT JOIN messages AS parent_messages
        ON parent_messages.id = messages.parent_message_id
        AND parent_messages.conversation_id = messages.conversation_id
      LEFT JOIN users AS parent_users ON parent_users.id = parent_messages.sender_id
      LEFT JOIN message_hidden_entries
        ON message_hidden_entries.message_id = messages.id
        AND message_hidden_entries.user_id = ?
      WHERE ${filters.join('\n        AND ')}
      ORDER BY messages.created_at DESC, messages.id DESC
      LIMIT ${limit}`,
      params,
    )

    const messageIds = messageRows.map((row) => row.id)
    let attachmentRows = []
    let reportedByMeRows = []

    if (messageIds.length > 0) {
      const placeholders = messageIds.map(() => '?').join(',')
      const [[attRes], [reportRes], [receiptSummaryRows], [pinSummaryRows]] = await Promise.all([
        pool.execute(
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
        ),
        pool.execute(
          `SELECT message_id
          FROM message_reports
          WHERE reporter_id = ?
            AND message_id IN (${placeholders})`,
          [currentUserId, ...messageIds],
        ),
        pool.execute(
          `SELECT
            mr.message_id,
            MAX(mr.delivered_at) AS latest_delivered_at,
            MAX(mr.read_at) AS latest_read_at
          FROM message_receipts mr
          INNER JOIN messages m ON m.id = mr.message_id
          WHERE mr.message_id IN (${placeholders})
            AND mr.user_id <> m.sender_id
          GROUP BY mr.message_id`,
          messageIds,
        ),
        pool.execute(
          `SELECT
            message_id,
            MIN(created_at) AS pinned_at
          FROM message_pins
          WHERE message_id IN (${placeholders})
            AND (conversation_id = ? OR conversation_id IS NULL)
          GROUP BY message_id`,
          [...messageIds, conversationId],
        ),
      ])
      attachmentRows = attRes
      reportedByMeRows = reportRes
      const receiptByMessageId = new Map(receiptSummaryRows.map((r) => [Number(r.message_id), r]))
      const pinByMessageId = new Map(pinSummaryRows.map((r) => [Number(r.message_id), r]))
      for (const row of messageRows) {
        const receipt = receiptByMessageId.get(Number(row.id))
        const pin = pinByMessageId.get(Number(row.id))
        row.latest_delivered_at = receipt?.latest_delivered_at ?? null
        row.latest_read_at = receipt?.latest_read_at ?? null
        row.pinned_at = pin?.pinned_at ?? null
      }
    }

    const attachmentsByMessage = attachmentRows.reduce((result, row) => {
      result[row.message_id] = result[row.message_id] || []
      result[row.message_id].push(mapAttachment(row))
      return result
    }, {})

    const reportedMessageIdSet = new Set(reportedByMeRows.map((row) => Number(row.message_id)))

    response.json({
      messages: messageRows.map((row) =>
        mapMessage(row, currentUserId, attachmentsByMessage, {}, {}, {}, reportedMessageIdSet),
      ),
      total: Math.max(totalMatches, messageRows.length),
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

    if (!Number.isSafeInteger(conversationId) || conversationId <= 0) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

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
        message: 'Không tìm thấy hội thoại',
      })
    }

    const isSecretConversation = participantRow.conversation_type === 'secret'
    if (isSecretConversation && !isE2ee) {
      return response.status(422).json({
        message: 'Hội thoại bí mật chỉ chấp nhận tin nhắn được mã hóa đầu cuối (E2EE)',
      })
    }
    if (!isSecretConversation && isE2ee) {
      return response.status(422).json({
        message: 'Chỉ có thể gửi tin nhắn E2EE trong hội thoại bí mật',
      })
    }

    let finalBody = ''
    let finalE2eeType = null
    let messageMetadataJson = null
    if (isE2ee) {
      if (e2eeType !== 1 && e2eeType !== 3) {
        return response.status(422).json({
          message: 'Loại gói mã hóa E2EE không hợp lệ',
        })
      }
      if (!rawText || !/^[A-Za-z0-9+/=]{8,}$/.test(rawText)) {
        return response.status(422).json({
          message: 'Dữ liệu mã hóa E2EE phải là chuỗi Base64 hợp lệ',
        })
      }
      finalBody = rawText
      finalE2eeType = e2eeType
    } else {
      const trimmed = rawText.trim()
      if (!trimmed) {
        return response.status(422).json({
          message: 'Nội dung tin nhắn là bắt buộc',
        })
      }
      if (trimmed.length > 4000) {
        return response.status(422).json({
          code: 'MESSAGE_TOO_LONG',
          message: 'Tin nhắn vượt quá giới hạn tối đa 4000 ký tự',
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
      const cleanMeta = sanitizeClientLinkPreviewMetadata(request.body.metadata)
      if (cleanMeta) {
        messageMetadataJson = JSON.stringify(cleanMeta)
      }
    }

    await assertSchemaReady()
    const connection = await pool.getConnection()

    try {
      await connection.beginTransaction()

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
          message: 'Người nhận hiện không khả dụng do tài khoản đã vô hiệu hóa hoặc đang chờ xóa.',
        })
      }

      if (await isGroupSendRestricted(connection, conversationId, participantRow.role)) {
        await connection.rollback()
        return response.status(403).json({
          message: 'Nhóm này chỉ cho phép Quản trị viên gửi tin nhắn',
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
            metadata,
            status,
            is_e2ee,
            e2ee_type,
            client_message_id
          ) VALUES (?, ?, ?, ?, 'text', ?, ?, 'sent', ?, ?, ?)`,
          [randomUUID(), conversationId, currentUserId, parentMessageId, finalBody, messageMetadataJson, isE2ee, finalE2eeType, clientMessageId],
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
        ? 'Đã gửi một tin nhắn được mã hóa đầu cuối'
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
            title: `${senderLabel} đã nhắc đến bạn`,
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
        message: 'Vui lòng chọn file cần gửi',
      })
    }

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    await assertSchemaReady()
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
        message: 'Người nhận hiện không khả dụng do tài khoản đã vô hiệu hóa hoặc đang chờ xóa.',
      })
    }

    const [convTypeRows] = await connection.execute(
      `SELECT type FROM conversations WHERE id = ? LIMIT 1`,
      [conversationId],
    )
    if (convTypeRows[0]?.type === 'secret') {
      await connection.rollback()
      return response.status(422).json({
        message: 'Hội thoại bí mật E2EE hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối',
      })
    }

    if (await isGroupSendRestricted(connection, conversationId, participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Nhóm này chỉ cho phép Quản trị viên gửi tin nhắn',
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
          ? 'Đã gửi một ảnh'
          : messageType === 'video'
            ? 'Đã gửi một video'
            : messageType === 'audio'
              ? 'Đã gửi một tin nhắn thoại'
              : 'Đã gửi một tệp',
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
        message: 'Đường dẫn hội thoại không hợp lệ',
      })
    }

    if (!isAllowedGifOrStickerUrl(gifUrl)) {
      return response.status(422).json({
        message: 'Đường dẫn GIF hoặc Sticker không được hỗ trợ',
      })
    }

    await assertSchemaReady()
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
        message: 'Người nhận hiện không khả dụng do tài khoản đã vô hiệu hóa hoặc đang chờ xóa.',
      })
    }

    const [convTypeRows] = await connection.execute(
      `SELECT type FROM conversations WHERE id = ? LIMIT 1`,
      [conversationId],
    )
    if (convTypeRows[0]?.type === 'secret') {
      await connection.rollback()
      return response.status(422).json({
        message: 'Hội thoại bí mật E2EE hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối',
      })
    }

    if (await isGroupSendRestricted(connection, conversationId, participant.role)) {
      await connection.rollback()
      return response.status(403).json({
        message: 'Nhóm này chỉ cho phép Quản trị viên gửi tin nhắn',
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
      body: 'Đã gửi một GIF',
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

async function markConversationRead(request, response, next) {
  const connection = await pool.getConnection()

  try {
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)

    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({
        message: 'Đường dẫn hội thoại không hợp lệ',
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
        message: 'Đường dẫn hội thoại không hợp lệ',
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

async function markAttachmentViewedOnce(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const messageId = Number(request.params.messageId)
    if (!Number.isInteger(conversationId) || !Number.isInteger(messageId)) {
      return response.status(400).json({ message: 'Yêu cầu xem ảnh một lần không hợp lệ' })
    }
    await connection.beginTransaction()
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy hội thoại' })
    }
    const [attRows] = await connection.execute(
      `SELECT ma.id, ma.storage_url, ma.mime_type, ma.view_once, ma.viewed_at,
              m.sender_id, c.type AS conversation_type
       FROM message_attachments ma
       INNER JOIN messages m ON m.id = ma.message_id
       INNER JOIN conversations c ON c.id = m.conversation_id
       WHERE ma.message_id = ?
         AND m.conversation_id = ?
         AND m.deleted_at IS NULL
         AND m.recalled_at IS NULL
       LIMIT 1`,
      [messageId, conversationId],
    )
    const attachment = attRows[0]
    if (!attachment || !attachment.view_once) {
      await connection.rollback()
      return response.status(404).json({ message: 'Không tìm thấy nội dung xem một lần' })
    }
    const isGroupChat = attachment.conversation_type === 'group'
    const isSender = Number(attachment.sender_id) === currentUserId

    if (isGroupChat && !isSender) {
      const [seenRows] = await connection.execute(
        `SELECT 1 FROM message_attachment_views
         WHERE attachment_id = ? AND user_id = ? LIMIT 1`,
        [attachment.id, currentUserId],
      )
      if (seenRows[0]) {
        await connection.rollback()
        return response.status(410).json({ message: 'Nội dung này đã được mở và không còn khả dụng' })
      }
    } else if (!isGroupChat && attachment.viewed_at) {
      await connection.rollback()
      return response.status(410).json({ message: 'Nội dung này đã được mở và không còn khả dụng' })
    }

    const revealUrl = attachment.storage_url
    let shouldDeleteMedia = false
    if (!isSender) {
      if (isGroupChat) {
        await connection.execute(
          `INSERT INTO message_attachment_views (attachment_id, user_id)
           VALUES (?, ?)
           ON DUPLICATE KEY UPDATE viewed_at = viewed_at`,
          [attachment.id, currentUserId],
        )
        const [remainingRows] = await connection.execute(
          `SELECT COUNT(*) AS remaining
           FROM conversation_participants cp
           WHERE cp.conversation_id = ?
             AND cp.left_at IS NULL
             AND cp.user_id <> ?
             AND NOT EXISTS (
               SELECT 1 FROM message_attachment_views mav
               WHERE mav.attachment_id = ? AND mav.user_id = cp.user_id
             )`,
          [conversationId, attachment.sender_id, attachment.id],
        )
        if (Number(remainingRows[0]?.remaining || 0) === 0) {
          await connection.execute(
            `UPDATE message_attachments
             SET viewed_at = CURRENT_TIMESTAMP
             WHERE id = ? AND viewed_at IS NULL`,
            [attachment.id],
          )
          shouldDeleteMedia = true
        }
      } else {
        await connection.execute(
          `UPDATE message_attachments
           SET viewed_at = CURRENT_TIMESTAMP
           WHERE id = ? AND viewed_at IS NULL`,
          [attachment.id],
        )
        shouldDeleteMedia = true
      }
    }
    const { messages } = await loadConversationMessages(connection, conversationId, currentUserId, { messageId })
    const updatedMessage = messages.find((m) => m.id === String(messageId))
    await connection.commit()
    if (!isSender) {
      await emitConversationChanged(connection, conversationId, currentUserId, 'message:updated')
      if (shouldDeleteMedia && typeof revealUrl === 'string' && revealUrl) {
        const resourceType = String(attachment.mime_type || '').startsWith('video/')
          ? 'video'
          : String(attachment.mime_type || '').startsWith('image/')
            ? 'image'
            : 'raw'
        const cleanupTimer = setTimeout(() => {
          void deleteStoredMedia(revealUrl, null, resourceType).catch(() => undefined)
        }, 45000)
        if (cleanupTimer.unref) cleanupTimer.unref()
      }
    }
    response.json({ url: revealUrl, message: updatedMessage })
  } catch (error) {
    await connection.rollback()
    next(error)
  } finally {
    connection.release()
  }
}

async function listConversationMedia(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ' })
    }
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      return response.status(404).json({ message: 'Không tìm thấy hội thoại' })
    }

    const rawType = String(request.query?.type || 'all').trim().toLowerCase()
    const mediaFilter = rawType === 'image' || rawType === 'file' ? rawType : 'all'
    const search = String(request.query?.q || '').trim().toLowerCase().slice(0, 100)
    const parsedLimit = Number.parseInt(String(request.query?.limit || '30'), 10)
    const limit = Number.isInteger(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 60) : 30
    const parsedOffset = Number.parseInt(String(request.query?.offset || '0'), 10)
    const offset = Number.isInteger(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0

    const baseWhere = `
      messages.conversation_id = ?
      AND messages.deleted_at IS NULL
      AND messages.recalled_at IS NULL
      AND message_hidden_entries.id IS NULL
      AND (viewer_cp.cleared_at IS NULL OR messages.created_at > viewer_cp.cleared_at)
      AND (COALESCE(message_attachments.view_once, 0) = 0 OR message_attachments.viewed_at IS NULL)
      AND LOWER(message_attachments.original_name) NOT LIKE '%gif%'
      AND LOWER(message_attachments.original_name) NOT LIKE '%emoji%'
      AND LOWER(message_attachments.original_name) NOT LIKE '%sticker%'
    `
    const baseJoins = `
      FROM message_attachments
      INNER JOIN messages ON messages.id = message_attachments.message_id
      INNER JOIN users ON users.id = messages.sender_id
      INNER JOIN conversation_participants AS viewer_cp
        ON viewer_cp.conversation_id = messages.conversation_id
        AND viewer_cp.user_id = ?
      LEFT JOIN message_hidden_entries
        ON message_hidden_entries.message_id = messages.id
        AND message_hidden_entries.user_id = ?
    `

    const [countRows] = await connection.execute(
      `SELECT
        SUM(CASE WHEN message_attachments.mime_type LIKE 'image/%' OR message_attachments.mime_type LIKE 'video/%' THEN 1 ELSE 0 END) AS image_count,
        SUM(CASE WHEN message_attachments.mime_type NOT LIKE 'image/%' AND message_attachments.mime_type NOT LIKE 'video/%' THEN 1 ELSE 0 END) AS file_count
      ${baseJoins}
      WHERE ${baseWhere}`,
      [currentUserId, currentUserId, conversationId],
    )
    const imageCount = Number(countRows[0]?.image_count || 0)
    const fileCount = Number(countRows[0]?.file_count || 0)

    const conditions = [baseWhere]
    const params = [currentUserId, currentUserId, conversationId]
    if (mediaFilter === 'image') {
      conditions.push("(message_attachments.mime_type LIKE 'image/%' OR message_attachments.mime_type LIKE 'video/%')")
    } else if (mediaFilter === 'file') {
      conditions.push("(message_attachments.mime_type NOT LIKE 'image/%' AND message_attachments.mime_type NOT LIKE 'video/%')")
    }
    if (search) {
      const foldedSearch = foldVietnamese(search)
      const likePattern = `%${escapeLikePattern(foldedSearch || search)}%`
      const ngramQuery = buildNgramBooleanQuery(foldedSearch)
      if (ngramQuery) {
        conditions.push(
          `((MATCH(message_attachments.original_name_folded) AGAINST (? IN BOOLEAN MODE) AND message_attachments.original_name_folded LIKE ? ESCAPE '\\\\') OR (MATCH(users.search_folded) AGAINST (? IN BOOLEAN MODE) AND users.search_folded LIKE ? ESCAPE '\\\\'))`,
        )
        params.push(ngramQuery, likePattern, ngramQuery, likePattern)
      } else {
        conditions.push(`(message_attachments.original_name_folded LIKE ? ESCAPE '\\\\' OR users.search_folded LIKE ? ESCAPE '\\\\')`)
        params.push(likePattern, likePattern)
      }
    }

    const whereSql = conditions.join(' AND ')
    const [filteredCountRows] = await connection.execute(
      `SELECT COUNT(*) AS total ${baseJoins} WHERE ${whereSql}`,
      params,
    )
    const total = Number(filteredCountRows[0]?.total || 0)

    const [rows] = await connection.execute(
      `SELECT
        message_attachments.id,
        message_attachments.message_id,
        message_attachments.original_name,
        message_attachments.mime_type,
        message_attachments.file_size_bytes,
        message_attachments.storage_url,
        message_attachments.created_at,
        users.full_name AS sender_name
      ${baseJoins}
      WHERE ${whereSql}
      ORDER BY message_attachments.created_at DESC, message_attachments.id DESC
      LIMIT ${limit} OFFSET ${offset}`,
      params,
    )

    const items = rows.map((row) => ({
      id: String(row.id),
      messageId: String(row.message_id),
      ...mapAttachment(row),
      senderName: row.sender_name || '',
      createdAt: row.created_at,
    }))

    response.json({
      items,
      counts: { image: imageCount, file: fileCount },
      total,
      hasMore: offset + items.length < total,
    })
  } catch (error) {
    next(error)
  } finally {
    connection.release()
  }
}

function extractYouTubeThumbnailUrl(parsedUrl) {
  try {
    const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '')
    let videoId = ''
    if (host === 'youtu.be') {
      videoId = parsedUrl.pathname.split('/').filter(Boolean)[0] || ''
    } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      if (parsedUrl.pathname === '/watch') {
        videoId = parsedUrl.searchParams.get('v') || ''
      } else {
        const match = parsedUrl.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/i)
        videoId = match ? match[1] : ''
      }
    }
    if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
    }
  } catch {
    // ignore malformed URL
  }
  return null
}

function sanitizePreviewAssetUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href
    }
  } catch {
    // ignore invalid URL
  }
  return null
}

function parseLinkPreviewFromMetadata(rawMetadata) {
  if (!rawMetadata) return null
  let parsed = rawMetadata
  if (typeof rawMetadata === 'string') {
    try {
      parsed = JSON.parse(rawMetadata)
    } catch {
      return null
    }
  }
  if (!parsed || typeof parsed !== 'object' || parsed.linkPreviewDisabled === true) {
    return null
  }
  const preview = parsed.linkPreview
  if (!preview || typeof preview !== 'object') return null
  const images = Array.isArray(preview.images) ? preview.images : []
  const favicons = Array.isArray(preview.favicons) ? preview.favicons : []
  return {
    title: typeof preview.title === 'string' && preview.title.trim() ? preview.title.trim() : null,
    siteName: typeof preview.siteName === 'string' && preview.siteName.trim() ? preview.siteName.trim() : null,
    url: sanitizePreviewAssetUrl(preview.url),
    thumbnailUrl: images.map(sanitizePreviewAssetUrl).find(Boolean) || null,
    faviconUrl: favicons.map(sanitizePreviewAssetUrl).find(Boolean) || null,
  }
}

async function listConversationLinks(request, response, next) {
  const connection = await pool.getConnection()
  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId)) {
      return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ' })
    }
    const participant = await findActiveParticipant(connection, conversationId, currentUserId)
    if (!participant) {
      return response.status(404).json({ message: 'Không tìm thấy hội thoại' })
    }
    const [rows] = await connection.execute(
      `SELECT
        messages.id,
        messages.body,
        messages.metadata,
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
        AND messages.recalled_at IS NULL
        AND message_hidden_entries.id IS NULL
        AND messages.type = 'text'
        AND COALESCE(messages.is_e2ee, 0) = 0
        AND (viewer_cp.cleared_at IS NULL OR messages.created_at > viewer_cp.cleared_at)
        AND messages.has_url = 1
      ORDER BY messages.created_at DESC, messages.id DESC
      LIMIT 100`,
      [currentUserId, currentUserId, conversationId],
    )
    const urlRegex = /https?:\/\/[^\s<>"'`)\]]+/gi
    const seen = new Set()
    const links = []
    for (const row of rows) {
      const storedPreview = parseLinkPreviewFromMetadata(row.metadata)
      const matches = String(row.body || '').match(urlRegex) || []
      let firstUrlInRow = true
      for (const rawUrl of matches) {
        const cleaned = rawUrl.replace(/[.,;:!?]+$/, '')
        if (seen.has(cleaned)) continue
        try {
          const parsed = new URL(cleaned)
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue
          seen.add(cleaned)
          const matchesStored = storedPreview && (storedPreview.url === parsed.href || firstUrlInRow)
          firstUrlInRow = false
          const preview = matchesStored ? storedPreview : null
          const youtubeThumb = extractYouTubeThumbnailUrl(parsed)
          const thumbnailUrl = preview?.thumbnailUrl || youtubeThumb || null
          const faviconUrl = preview?.faviconUrl || null
          links.push({
            id: `${row.id}-${links.length}`,
            messageId: String(row.id),
            url: cleaned,
            hostname: parsed.hostname.replace(/^www\./, ''),
            title: preview?.title || null,
            siteName: preview?.siteName || null,
            thumbnailUrl,
            faviconUrl,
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

async function streamConversationAttachmentMedia(request, response, next) {
  try {
    await assertSchemaReady()
    const currentUserId = request.user.id
    const conversationId = Number(request.params.conversationId)
    const attachmentId = Number(request.params.attachmentId)
    if (!Number.isInteger(conversationId) || !Number.isInteger(attachmentId)) {
      return response.status(400).json({ message: 'Tham số tệp đính kèm không hợp lệ' })
    }
    const participant = await findActiveParticipant(pool, conversationId, currentUserId)
    if (!participant) {
      return response.status(403).json({ message: 'Bạn không có quyền truy cập tệp đính kèm này' })
    }
    const [rows] = await pool.execute(
      `SELECT ma.id, ma.storage_url, ma.mime_type, ma.original_name, ma.view_once, ma.viewed_at, m.sender_id
       FROM message_attachments ma
       INNER JOIN messages m ON m.id = ma.message_id
       WHERE ma.id = ?
         AND m.conversation_id = ?
         AND m.deleted_at IS NULL
         AND m.recalled_at IS NULL
       LIMIT 1`,
      [attachmentId, conversationId],
    )
    const att = rows[0]
    if (!att) {
      return response.status(404).json({ message: 'Không tìm thấy tệp đính kèm' })
    }
    if (att.view_once && att.viewed_at && Number(att.sender_id) !== currentUserId) {
      return response.status(410).json({ message: 'Nội dung xem một lần đã hết hạn' })
    }
    const storageUrl = String(att.storage_url || '')
    if (/^https?:\/\//i.test(storageUrl)) {
      return response.redirect(302, storageUrl)
    }
    if (!storageUrl.startsWith('/uploads/')) {
      return response.status(404).json({ message: 'Không tìm thấy tệp đính kèm' })
    }
    const uploadsRoot = path.resolve(__dirname, '../../../uploads')
    const resolvedFile = path.resolve(uploadsRoot, storageUrl.replace(/^\/uploads\//, ''))
    if (!resolvedFile.startsWith(uploadsRoot + path.sep)) {
      return response.status(403).json({ message: 'Đường dẫn tệp không hợp lệ' })
    }
    response.setHeader('Cache-Control', 'private, max-age=300')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    if (path.extname(resolvedFile).toLowerCase() === '.pdf') {
      response.setHeader('Content-Disposition', 'attachment')
    }
    return response.sendFile(resolvedFile, (err) => {
      if (err && !response.headersSent) {
        response.status(err.statusCode || 404).json({ message: 'Không tìm thấy tệp đính kèm' })
      }
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  createAttachmentMessage,
  createGifMessage,
  createMessage,
  getMessages,
  listConversationLinks,
  listConversationMedia,
  markAttachmentViewedOnce,
  markConversationDelivered,
  markConversationRead,
  searchConversationMessages,
  streamConversationAttachmentMedia,
}
