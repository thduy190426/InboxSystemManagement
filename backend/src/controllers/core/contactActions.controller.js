const { pool } = require('../../config/db')
const {
  emitToUsers,
  evictUsersFromConversation,
  joinUsersToConversation,
} = require('../../realtime/socket')
const { isPrivilegedAccountRole } = require('../../utils/adminAccessPolicy')
const {
  cleanupSocialLinksOnBlock,
  ensureDirectConversation,
  ensureMessageRequestStatusColumn,
  findDirectConversation,
  normalizeNickname,
  parsePositiveId,
  pushWebNotificationToUsers,
} = require('../../services/contact/contactRelationship.service')

async function sendFriendRequest(request, response, next) {
  try {
    const currentUserId = request.user.id
    const targetPublicId = typeof request.body.userId === 'string' ? request.body.userId.trim() : ''

    if (!targetPublicId) {
      return response.status(400).json({ message: 'Thiếu mã người dùng!' })
    }

    const [targetRows] = await pool.execute(
      `SELECT id, public_id, full_name, role FROM users
      WHERE public_id = ? AND deleted_at IS NULL AND deactivated_at IS NULL AND is_active = 1
      LIMIT 1`,
      [targetPublicId],
    )
    const targetUser = targetRows[0]

    if (!targetUser || targetUser.id === currentUserId) {
      return response.status(404).json({
        message: 'Không tìm thấy người dùng phù hợp!',
      })
    }

    if (isPrivilegedAccountRole(targetUser.role) && !isPrivilegedAccountRole(request.user.role)) {
      return response.status(403).json({
        message: 'Bạn không có quyền gửi lời mời kết bạn tới tài khoản quản trị viên!',
      })
    }

    const [blockRows] = await pool.execute(
      `SELECT owner_user_id FROM contacts
       WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
         AND status = 'blocked'
       LIMIT 1`,
      [currentUserId, targetUser.id, targetUser.id, currentUserId],
    )
    if (blockRows[0]) {
      return response.status(403).json({
        message: 'Không thể gửi lời mời kết bạn cho người dùng này!',
      })
    }

    const connection = await pool.getConnection()

    try {
      await connection.beginTransaction()

      const minId = Math.min(currentUserId, targetUser.id)
      const maxId = Math.max(currentUserId, targetUser.id)
      await connection.execute(
        'SELECT id FROM users WHERE id IN (?, ?) ORDER BY id ASC FOR UPDATE',
        [minId, maxId],
      )

      const [existingRows] = await connection.execute(
        `SELECT id, owner_user_id, status, requested_by
         FROM contacts
         WHERE (owner_user_id = ? AND contact_user_id = ?)
            OR (owner_user_id = ? AND contact_user_id = ?)
         FOR UPDATE`,
        [currentUserId, targetUser.id, targetUser.id, currentUserId],
      )

      if (existingRows.length > 0) {
        await connection.rollback()
        if (existingRows.some((r) => r.status === 'blocked')) {
          return response.status(403).json({
            message: 'Không thể gửi lời mời kết bạn cho người dùng này!',
          })
        }
        if (existingRows.some((r) => r.status === 'accepted')) {
          return response.status(409).json({ message: 'Hai người đã là bạn bè!' })
        }
        const incoming = existingRows.find((r) => Number(r.requested_by) === Number(targetUser.id))
        if (incoming) {
          return response.status(409).json({
            message: 'Người này đã gửi lời mời kết bạn cho bạn. Hãy kiểm tra mục Lời mời kết bạn!',
          })
        }
        return response.status(409).json({ message: 'Lời mời kết bạn đã tồn tại!' })
      }

      const pairRows =
        minId === currentUserId
          ? [
              [currentUserId, targetUser.id, currentUserId],
              [targetUser.id, currentUserId, currentUserId],
            ]
          : [
              [targetUser.id, currentUserId, currentUserId],
              [currentUserId, targetUser.id, currentUserId],
            ]

      for (const params of pairRows) {
        await connection.execute(
          `INSERT INTO contacts (
            owner_user_id,
            contact_user_id,
            status,
            requested_by
          ) VALUES (?, ?, 'pending', ?)`,
          params,
        )
      }

      const senderName = request.user.display_name || request.user.full_name
      await connection.execute(
        `INSERT INTO notifications (
          user_id,
          actor_id,
          type,
          title,
          body
        ) VALUES (?, ?, 'contact_request', ?, ?)`,
        [
          targetUser.id,
          currentUserId,
          `${senderName} đã gửi lời mời kết bạn!`,
          'Muốn kết bạn với bạn!',
        ],
      )

      await connection.commit()
      emitToUsers([currentUserId, targetUser.id], 'contacts:changed', {
        eventType: 'contact:request',
        actorUserId: String(currentUserId),
      })
      emitToUsers([targetUser.id], 'notifications:changed', {
        eventType: 'contact_request',
        actorUserId: String(currentUserId),
      })
      pushWebNotificationToUsers([targetUser.id], {
        title: `${senderName} đã gửi lời mời kết bạn!`,
        body: 'Muốn kết bạn với bạn!',
        tag: `contact-request:${currentUserId}`,
        url: '/notifications',
      })

      response.status(201).json({
        message: 'Đã gửi lời mời kết bạn!',
      })
    } catch (error) {
      await connection.rollback()

      if (error.code === 'ER_DUP_ENTRY') {
        return response.status(409).json({
          message: 'Lời mời kết bạn đã tồn tại!',
        })
      }

      throw error
    } finally {
      connection.release()
    }
  } catch (error) {
    next(error)
  }
}

async function acceptFriendRequest(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    if (!contactId) {
      return response.status(400).json({ message: 'Liên hệ không hợp lệ!' })
    }

    await ensureMessageRequestStatusColumn()
    const connection = await pool.getConnection()

    try {
      await connection.beginTransaction()

      const [requestRows] = await connection.execute(
        `SELECT contacts.id, contacts.owner_user_id, contacts.contact_user_id, contacts.requested_by, contacts.status,
                requester.role AS requester_role
        FROM contacts
        INNER JOIN users AS requester ON requester.id = contacts.owner_user_id
        WHERE contacts.id = ?
          AND contacts.contact_user_id = ?
          AND contacts.requested_by <> ?
          AND contacts.status = 'pending'
        LIMIT 1
        FOR UPDATE`,
        [contactId, currentUserId, currentUserId],
      )
      const friendRequest = requestRows[0]

      if (!friendRequest) {
        await connection.rollback()
        return response.status(404).json({
          message: 'Không tìm thấy lời mời kết bạn!',
        })
      }

      if (isPrivilegedAccountRole(friendRequest.requester_role) && !isPrivilegedAccountRole(request.user.role)) {
        await connection.rollback()
        return response.status(403).json({
          message: 'Bạn không có quyền kết bạn với tài khoản quản trị viên này!',
        })
      }

      const requesterId = friendRequest.owner_user_id
      const [blockRows] = await connection.execute(
        `SELECT 1 FROM contacts
         WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
           AND status = 'blocked'
         LIMIT 1
         FOR UPDATE`,
        [currentUserId, requesterId, requesterId, currentUserId],
      )
      if (blockRows[0]) {
        await connection.rollback()
        return response.status(403).json({
          message: 'Không thể chấp nhận lời mời kết bạn khi đang có trạng thái chặn!',
        })
      }

      const [updateResult] = await connection.execute(
        `UPDATE contacts
        SET status = 'accepted', accepted_at = CURRENT_TIMESTAMP
        WHERE ((owner_user_id = ? AND contact_user_id = ?)
            OR (owner_user_id = ? AND contact_user_id = ?))
          AND status = 'pending'
          AND requested_by = ?`,
        [currentUserId, requesterId, requesterId, currentUserId, friendRequest.requested_by],
      )
      if (!updateResult.affectedRows) {
        await connection.rollback()
        return response.status(409).json({
          message: 'Lời mời kết bạn không còn hiệu lực!',
        })
      }

      const conversationId = await ensureDirectConversation(
        connection,
        currentUserId,
        requesterId,
      )

      await connection.execute(
        `DELETE FROM notifications
         WHERE user_id = ? AND actor_id = ? AND type = 'contact_request'`,
        [currentUserId, requesterId],
      )

      const accepterName = request.user.display_name || request.user.full_name
      await connection.execute(
        `INSERT INTO notifications (
          user_id,
          actor_id,
          conversation_id,
          type,
          title,
          body
        ) VALUES (?, ?, ?, 'contact_accepted', ?, ?)`,
        [
          requesterId,
          currentUserId,
          conversationId,
          `${accepterName} đã chấp nhận lời mời kết bạn!`,
          'Hai bạn đã trở thành bạn bè.',
        ],
      )

      await connection.commit()

      joinUsersToConversation(conversationId, [currentUserId, requesterId])
      emitToUsers([currentUserId, requesterId], 'contacts:changed', {
        conversationId: String(conversationId),
        eventType: 'contact:accepted',
        actorUserId: String(currentUserId),
      })
      emitToUsers([currentUserId, requesterId], 'conversation:changed', {
        conversationId: String(conversationId),
        eventType: 'contact:accepted',
        actorUserId: String(currentUserId),
      })
      emitToUsers([currentUserId, requesterId], 'notifications:changed', {
        eventType: 'contact_accepted',
        actorUserId: String(currentUserId),
      })
      pushWebNotificationToUsers([requesterId], {
        title: `${accepterName} đã chấp nhận lời mời kết bạn!`,
        body: 'Hai bạn đã trở thành bạn bè.',
        tag: `contact-accepted:${currentUserId}`,
        url: '/contacts',
      })

      response.json({
        message: 'Đã chấp nhận lời mời kết bạn!',
        conversationId: String(conversationId),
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

async function cancelFriendRequest(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    if (!contactId) {
      return response.status(400).json({ message: 'Liên hệ không hợp lệ!' })
    }

    const [requestRows] = await pool.execute(
      `SELECT owner_user_id, contact_user_id, requested_by, status
      FROM contacts
      WHERE id = ?
        AND owner_user_id = ?
        AND requested_by = ?
        AND status = 'pending'
      LIMIT 1`,
      [contactId, currentUserId, currentUserId],
    )
    const friendRequest = requestRows[0]

    if (!friendRequest) {
      return response.status(404).json({
        message: 'Không tìm thấy lời mời kết bạn phù hợp để hủy!',
      })
    }

    await pool.execute(
      `DELETE FROM contacts
      WHERE ((owner_user_id = ? AND contact_user_id = ?)
         OR (owner_user_id = ? AND contact_user_id = ?))
        AND status = 'pending'`,
      [
        currentUserId,
        friendRequest.contact_user_id,
        friendRequest.contact_user_id,
        currentUserId,
      ],
    )
    await pool.execute(
      `DELETE FROM notifications
       WHERE user_id = ? AND actor_id = ? AND type = 'contact_request'`,
      [friendRequest.contact_user_id, currentUserId],
    )

    emitToUsers([currentUserId, friendRequest.contact_user_id], 'contacts:changed', {
      eventType: 'contact:cancelled',
      actorUserId: String(currentUserId),
    })
    emitToUsers([friendRequest.contact_user_id], 'notifications:changed', {
      eventType: 'contact:cancelled',
      actorUserId: String(currentUserId),
    })

    response.json({
      message: 'Đã hủy lời mời kết bạn!',
    })
  } catch (error) {
    next(error)
  }
}

async function declineFriendRequest(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    if (!contactId) {
      return response.status(400).json({ message: 'Liên hệ không hợp lệ!' })
    }

    const [requestRows] = await pool.execute(
      `SELECT owner_user_id, contact_user_id, requested_by, status
      FROM contacts
      WHERE id = ?
        AND contact_user_id = ?
        AND requested_by <> ?
        AND status = 'pending'
      LIMIT 1`,
      [contactId, currentUserId, currentUserId],
    )
    const friendRequest = requestRows[0]

    if (!friendRequest) {
      return response.status(404).json({
        message: 'Không tìm thấy lời mời kết bạn phù hợp để từ chối!',
      })
    }

    await pool.execute(
      `DELETE FROM contacts
      WHERE ((owner_user_id = ? AND contact_user_id = ?)
         OR (owner_user_id = ? AND contact_user_id = ?))
        AND status = 'pending'`,
      [
        currentUserId,
        friendRequest.owner_user_id,
        friendRequest.owner_user_id,
        currentUserId,
      ],
    )
    await pool.execute(
      `DELETE FROM notifications
       WHERE user_id = ? AND actor_id = ? AND type = 'contact_request'`,
      [currentUserId, friendRequest.owner_user_id],
    )

    emitToUsers([currentUserId, friendRequest.owner_user_id], 'contacts:changed', {
      eventType: 'contact:declined',
      actorUserId: String(currentUserId),
    })
    emitToUsers([currentUserId], 'notifications:changed', {
      eventType: 'contact:declined',
      actorUserId: String(currentUserId),
    })

    response.json({
      message: 'Đã từ chối lời mời kết bạn!',
    })
  } catch (error) {
    next(error)
  }
}

async function blockContact(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    if (!contactId) {
      return response.status(400).json({ message: 'Liên hệ không hợp lệ!' })
    }

    const [contactRows] = await pool.execute(
      `SELECT owner_user_id, contact_user_id, status
      FROM contacts
      WHERE id = ?
        AND owner_user_id = ?
        AND status IN ('accepted', 'blocked')
      LIMIT 1`,
      [contactId, currentUserId],
    )
    const contact = contactRows[0]

    if (!contact) {
      return response.status(404).json({
        message: 'Không tìm thấy liên hệ phù hợp để chặn!',
      })
    }

    await pool.execute(
      `UPDATE contacts
      SET status = 'blocked', updated_at = CURRENT_TIMESTAMP
      WHERE owner_user_id = ? AND contact_user_id = ?`,
      [currentUserId, contact.contact_user_id],
    )
    await pool.execute(
      `DELETE FROM contacts
      WHERE owner_user_id = ? AND contact_user_id = ? AND status <> 'blocked'`,
      [contact.contact_user_id, currentUserId],
    )
    await cleanupSocialLinksOnBlock(currentUserId, contact.contact_user_id)
    await pool.execute(
      `DELETE FROM notifications
       WHERE (user_id = ? AND actor_id = ?)
          OR (user_id = ? AND actor_id = ?)`,
      [currentUserId, contact.contact_user_id, contact.contact_user_id, currentUserId],
    )
    emitToUsers([currentUserId, contact.contact_user_id], 'notifications:changed', {
      eventType: 'contact:blocked',
      actorUserId: String(currentUserId),
    })

    const directId = await findDirectConversation(pool, currentUserId, contact.contact_user_id)
    if (directId) {
      evictUsersFromConversation(directId, [contact.contact_user_id])
      emitToUsers([currentUserId, contact.contact_user_id], 'conversation:changed', {
        conversationId: String(directId),
        actorUserId: String(currentUserId),
        eventType: 'contact:blocked',
      })
    }
    emitToUsers([currentUserId, contact.contact_user_id], 'contacts:changed', {
      eventType: 'contact:blocked',
      actorUserId: String(currentUserId),
    })

    response.json({
      message: 'Đã chặn người dùng!',
      contactId: String(contactId),
      friendshipStatus: 'blocked',
    })
  } catch (error) {
    next(error)
  }
}

async function unblockContact(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    if (!contactId) {
      return response.status(400).json({ message: 'Liên hệ không hợp lệ!' })
    }

    const connection = await pool.getConnection()
    let targetUserId = null
    let nextStatus = 'none'
    let hasReverseBlock = false

    try {
      await connection.beginTransaction()

      const [contactRows] = await connection.execute(
        `SELECT owner_user_id, contact_user_id, status
        FROM contacts
        WHERE id = ?
          AND owner_user_id = ?
          AND status = 'blocked'
        LIMIT 1
        FOR UPDATE`,
        [contactId, currentUserId],
      )
      const contact = contactRows[0]

      if (!contact) {
        await connection.rollback()
        return response.status(404).json({
          message: 'Không tìm thấy liên hệ phù hợp để bỏ chặn!',
        })
      }

      targetUserId = contact.contact_user_id
      const [reciprocalRows] = await connection.execute(
        `SELECT status FROM contacts
         WHERE owner_user_id = ? AND contact_user_id = ?
         LIMIT 1
         FOR UPDATE`,
        [targetUserId, currentUserId],
      )

      const reciprocalStatus = reciprocalRows[0]?.status || null
      hasReverseBlock = reciprocalStatus === 'blocked'

      if (reciprocalStatus === 'accepted') {
        await connection.execute(
          `UPDATE contacts
          SET status = 'accepted',
            accepted_at = COALESCE(accepted_at, CURRENT_TIMESTAMP),
            updated_at = CURRENT_TIMESTAMP
          WHERE owner_user_id = ? AND contact_user_id = ?`,
          [currentUserId, targetUserId],
        )
        nextStatus = 'accepted'
      } else {
        await connection.execute(
          `DELETE FROM contacts WHERE owner_user_id = ? AND contact_user_id = ?`,
          [currentUserId, targetUserId],
        )
      }

      await connection.commit()
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }

    if (!hasReverseBlock && targetUserId) {
      const directId = await findDirectConversation(pool, currentUserId, targetUserId)
      if (directId) {
        joinUsersToConversation(directId, [currentUserId, targetUserId])
        emitToUsers([currentUserId, targetUserId], 'conversation:changed', {
          conversationId: String(directId),
          actorUserId: String(currentUserId),
          eventType: 'contact:unblocked',
        })
      }
    }

    emitToUsers([currentUserId, targetUserId], 'contacts:changed', {
      eventType: 'contact:unblocked',
      actorUserId: String(currentUserId),
    })

    response.json({
      message: 'Đã bỏ chặn người dùng!',
      contactId: String(contactId),
      friendshipStatus: nextStatus,
    })
  } catch (error) {
    next(error)
  }
}

async function updateContactNickname(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    const nickname = normalizeNickname(request.body.nickname)

    if (!contactId) {
      return response.status(400).json({
        message: 'Liên hệ không hợp lệ!',
      })
    }

    if (nickname === false) {
      return response.status(400).json({
        message: 'Biệt danh không được vượt quá 80 ký tự!',
      })
    }

    const [contactRows] = await pool.execute(
      `SELECT id, contact_user_id, status
      FROM contacts
      WHERE id = ?
        AND owner_user_id = ?
        AND status = 'accepted'
      LIMIT 1`,
      [contactId, currentUserId],
    )
    const contact = contactRows[0]

    if (!contact) {
      return response.status(404).json({
        message: 'Không tìm thấy liên hệ phù hợp!',
      })
    }

    await pool.execute(
      `UPDATE contacts
      SET nickname = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND owner_user_id = ?`,
      [nickname, contactId, currentUserId],
    )

    emitToUsers([currentUserId], 'contacts:changed', {
      eventType: nickname ? 'contact:nickname' : 'contact:nickname:removed',
      actorUserId: String(currentUserId),
      contactId: String(contactId),
      nickname,
    })

    response.json({
      message: nickname ? 'Đã cập nhật biệt danh!' : 'Đã xóa biệt danh!',
      contactId: String(contactId),
      nickname,
    })
  } catch (error) {
    next(error)
  }
}

async function unfriend(request, response, next) {
  try {
    const currentUserId = request.user.id
    const contactId = parsePositiveId(request.params.contactId)
    if (!contactId) {
      return response.status(400).json({ message: 'Liên hệ không hợp lệ!' })
    }

    const [contactRows] = await pool.execute(
      `SELECT owner_user_id, contact_user_id, status
      FROM contacts
      WHERE id = ?
        AND owner_user_id = ?
        AND status = 'accepted'
      LIMIT 1`,
      [contactId, currentUserId],
    )
    const contact = contactRows[0]

    if (!contact) {
      return response.status(404).json({
        message: 'Không tìm thấy bạn bè phù hợp để hủy kết bạn!',
      })
    }

    await pool.execute(
      `DELETE FROM contacts
      WHERE ((owner_user_id = ? AND contact_user_id = ?)
         OR (owner_user_id = ? AND contact_user_id = ?))
        AND status <> 'blocked'`,
      [currentUserId, contact.contact_user_id, contact.contact_user_id, currentUserId],
    )
    emitToUsers([currentUserId, contact.contact_user_id], 'contacts:changed', {
      eventType: 'contact:unfriend',
      actorUserId: String(currentUserId),
    })

    response.json({
      message: 'Đã hủy kết bạn!',
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  acceptFriendRequest,
  blockContact,
  cancelFriendRequest,
  declineFriendRequest,
  sendFriendRequest,
  unblockContact,
  unfriend,
  updateContactNickname,
}
