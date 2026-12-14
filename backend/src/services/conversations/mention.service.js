const { emitToUsers } = require('../../realtime/socket')
const { pushWebNotificationToUsers } = require('./conversationMembership.service')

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

module.exports = {
  getMentionCandidates,
  normalizeMentionToken,
  resolveMentionedMembers,
  syncMentionNotifications,
}
