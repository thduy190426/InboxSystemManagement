import type { AppNotification } from '../types'

const notificationTimeFormatCache = new Map<string, Intl.DateTimeFormat>()
const notificationDateTimeFormatCache = new Map<string, Intl.DateTimeFormat>()

function getCachedTimeFormatter(locale: string) {
  let formatter = notificationTimeFormatCache.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })
    notificationTimeFormatCache.set(locale, formatter)
  }
  return formatter
}

function getCachedDateTimeFormatter(locale: string) {
  let formatter = notificationDateTimeFormatCache.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    notificationDateTimeFormatCache.set(locale, formatter)
  }
  return formatter
}

export function formatNotificationTimestamp(createdAt: string | undefined, fallbackTime: string, language: string) {
  if (!createdAt) return fallbackTime || ''
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) return fallbackTime || ''
  const locale = language?.startsWith('en') ? 'en-US' : 'vi-VN'
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (sameDay) {
    return getCachedTimeFormatter(locale).format(date)
  }
  return getCachedDateTimeFormatter(locale).format(date)
}

export function formatNotificationDisplay(
  notification: AppNotification,
  t: (key: string, options?: Record<string, unknown>) => string,
) {
  let actorName = notification.actor?.fullName?.trim() || ''
  if (!actorName && notification.title) {
    const match = notification.title.match(
      /^(.*?)(?:\s+(?:đã gửi lời mời kết bạn!|sent you a friend request!|đã chấp nhận lời mời kết bạn!|accepted your friend request!|đã nhắc đến bạn!|mentioned you!|đã thả cảm xúc|reacted to|đã trả lời tin của bạn|replied to your story))/i,
    )
    if (match && match[1]) {
      actorName = match[1].trim()
    }
  }

  const isContactReq = notification.type === 'contact_request'
  const isContactAccepted = notification.type === 'contact_accepted'
  const isMention = notification.type === 'mention'
  const isReaction = notification.type === 'reaction'
  const isStoryReply = notification.type === 'story_reply'
  const isStoryReaction = notification.type === 'story_reaction'
  const isCallNotification = notification.type === 'call'

  let title = notification.title
  if (isContactReq) {
    title = actorName ? t('contactRequestTitle', { name: actorName }) : t('friendRequestsTitle')
  } else if (isContactAccepted) {
    title = actorName
      ? t('contactAcceptedTitle', {
          name: actorName,
          defaultValue: `${actorName} đã chấp nhận lời mời kết bạn!`,
        })
      : t('contactAcceptedGeneric', { defaultValue: 'Lời mời kết bạn đã được chấp nhận!' })
  } else if (isMention) {
    title = actorName ? t('mentionTitle', { name: actorName }) : t('mentionsTitle')
  } else if (isReaction) {
    title = actorName
      ? t('reactionTitle', { name: actorName })
      : notification.title
  } else if (isStoryReply) {
    title = actorName
      ? t('storyReplyTitle', { name: actorName, defaultValue: `${actorName} đã trả lời tin của bạn!` })
      : notification.title
  } else if (isStoryReaction) {
    title = actorName
      ? t('storyReactionTitle', { name: actorName, defaultValue: `${actorName} đã thả cảm xúc vào tin của bạn!` })
      : notification.title
  } else if (isCallNotification) {
    title = actorName
      ? t('missedCallNotifTitle', { name: actorName, defaultValue: `${actorName} — Cuộc gọi nhỡ` })
      : notification.title
  }

  let body = notification.body
  if (isContactReq) {
    body = t('wantsToConnect')
  } else if (isContactAccepted && (!body || body === 'Hai bạn đã trở thành bạn bè.')) {
    body = t('nowFriendsDesc', { defaultValue: 'Hai bạn đã trở thành bạn bè.' })
  } else if (isCallNotification && (!body || body === 'Cuộc gọi nhỡ')) {
    body = t('missedCallBody', { defaultValue: 'Cuộc gọi nhỡ' })
  }

  let category = ''
  if (isContactReq || isContactAccepted) {
    category = t('contactRequestNotificationLabel')
  } else if (isStoryReply || isStoryReaction) {
    category = t('storyCategoryLabel', { defaultValue: 'Tin 24h' })
  } else if (notification.conversationName && notification.conversationName !== 'Hội thoại') {
    category = notification.conversationName
  } else if (notification.conversationId || isMention) {
    category = t('defaultConversation')
  } else {
    category = t('systemNotificationsTitle')
  }

  return {
    actorName: actorName || notification.actor?.fullName || notification.conversationName || '?',
    title,
    body,
    category,
  }
}
