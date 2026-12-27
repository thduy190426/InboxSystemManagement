import type { TFunction } from 'i18next'
import type { Conversation } from '../types'
import { formatLocalizedCallDuration, parseCallSummaryText } from './callFormatters'
import { translateSystemMessageText } from './systemMessageFormatters'
import {
  RECALLED_MESSAGE_SENTINEL,
  formatRecalledMessagePlaceholder,
} from './messageRecall'

function getStartOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function getStartOfWeek(date: Date) {
  const startOfDay = getStartOfDay(date)
  const day = startOfDay.getDay()
  const daysFromMonday = day === 0 ? 6 : day - 1

  startOfDay.setDate(startOfDay.getDate() - daysFromMonday)
  return startOfDay
}

const inboxFormatterCache = new Map<string, Intl.DateTimeFormat>()

function getCachedInboxFormatter(locale: string, key: string, options: Intl.DateTimeFormatOptions) {
  const cacheKey = `${locale}:${key}`
  let formatter = inboxFormatterCache.get(cacheKey)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options)
    inboxFormatterCache.set(cacheKey, formatter)
  }
  return formatter
}

export function formatConversationLastTime(conversation: Conversation, locale = 'vi-VN') {
  if (!conversation.lastMessageAt) {
    return conversation.lastTime
  }

  const sentAt = new Date(conversation.lastMessageAt)

  if (Number.isNaN(sentAt.getTime())) {
    return conversation.lastTime
  }

  const now = new Date()
  const sentDay = getStartOfDay(sentAt)
  const today = getStartOfDay(now)

  if (sentDay.getTime() === today.getTime()) {
    return getCachedInboxFormatter(locale, 'time', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(sentAt)
  }

  if (sentDay >= getStartOfWeek(now)) {
    return getCachedInboxFormatter(locale, 'weekday', {
      weekday: 'short',
    }).format(sentAt)
  }

  return getCachedInboxFormatter(locale, 'date', {
    day: '2-digit',
    month: '2-digit',
  })
    .format(sentAt)
    .replace(/-/g, '/')
}

export function getLastNameWord(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)

  return words.at(-1) || name
}

export function getResolvedConversationName(conversation: { type?: string; name: string }, t: TFunction) {
  if (conversation.type !== 'group' && conversation.name === 'Hội thoại') {
    return t('unknownUser')
  }
  return conversation.name
}

export function translateConversationPreviewText(
  message: string,
  t: TFunction,
  localeLanguage?: string,
  systemActorName?: string | null,
) {
  const text = message.trim()
  const normalized = text.replace(/\s+/g, ' ')
  const isEnglish = (localeLanguage || 'vi').startsWith('en')
  const parsedCall = parseCallSummaryText(normalized)

  if (parsedCall) {
    if (parsedCall.status === 'ended' && parsedCall.durationRaw) {
      return t('inboxCallEndedDuration', {
        duration: formatLocalizedCallDuration(parsedCall.durationRaw, isEnglish),
      })
    }
    if (parsedCall.status === 'ongoing' && parsedCall.durationRaw) {
      return t('inboxCallOngoingDuration', {
        duration: formatLocalizedCallDuration(parsedCall.durationRaw, isEnglish),
      })
    }
    if (parsedCall.status === 'missed') {
      return /^Cuộc gọi nhỡ!?$/i.test(normalized) ? t('inboxMissedCall') : t('inboxCallNoAnswer')
    }
    if (parsedCall.status === 'canceled') {
      return t('inboxCallCanceled')
    }
    if (parsedCall.status === 'declined') {
      return t('inboxDeclined')
    }
  }

  const knownPreviews: Record<string, string> = {
    'Chưa có tin nhắn!': t('inboxNoMessages', { defaultValue: 'Chưa có tin nhắn!' }),
    'Chưa có tin nhắn': t('inboxNoMessages', { defaultValue: 'Chưa có tin nhắn!' }),
    'No messages yet!': t('inboxNoMessages', { defaultValue: 'No messages yet!' }),
    'Đã gửi một GIF!': t('inboxSentGif'),
    'Đã gửi một ảnh!': t('inboxSentImage'),
    'Đã gửi một tin nhắn thoại!': t('inboxSentVoice'),
    'Đã gửi một video!': t('inboxSentVideo'),
    'Đã gửi một tệp!': t('inboxSentFile'),
    'Đã gửi một nhãn dán!': t('inboxSentSticker'),
    'Đã tạo một bình chọn': t('inboxPollCreated'),
    'Đã gửi một tin nhắn được mã hóa đầu cuối!': t('inboxSentEncrypted', { defaultValue: 'Đã gửi một tin nhắn được mã hóa đầu cuối!' }),
    'Đã gửi một tin nhắn mới!': t('inboxSentNewMessage', { defaultValue: 'Đã gửi một tin nhắn mới!' }),
    'Đã chuyển tiếp một tin nhắn được mã hóa!': t('inboxForwardedEncrypted', { defaultValue: 'Đã chuyển tiếp một tin nhắn được mã hóa!' }),
    'Đã chuyển tiếp một hình ảnh!': t('inboxForwardedImage', { defaultValue: 'Đã chuyển tiếp một hình ảnh!' }),
    'Đã chuyển tiếp một video!': t('inboxForwardedVideo', { defaultValue: 'Đã chuyển tiếp một video!' }),
    'Đã chuyển tiếp một tin nhắn thoại!': t('inboxForwardedVoice', { defaultValue: 'Đã chuyển tiếp một tin nhắn thoại!' }),
    'Đã chuyển tiếp một tệp!': t('inboxForwardedFile', { defaultValue: 'Đã chuyển tiếp một tệp!' }),
    'Đã chuyển tiếp một tin nhắn!': t('inboxForwardedMessage', { defaultValue: 'Đã chuyển tiếp một tin nhắn!' }),
    '[Tin nhắn được mã hóa đầu cuối]': t('e2eeEncryptedPreview', { defaultValue: 'Tin nhắn được mã hóa đầu cuối' }),
  }

  if (knownPreviews[normalized]) {
    return knownPreviews[normalized]
  }

  const translatedSystem = translateSystemMessageText(normalized, t, systemActorName)
  return translatedSystem ?? message
}

export function getConversationPreview(conversation: Conversation, t: TFunction, localeLanguage?: string) {
  const normalizedLastMessage = conversation.lastMessage.trim().replace(/\s+/g, ' ')
  if (conversation.lastMessageRecalled || normalizedLastMessage === RECALLED_MESSAGE_SENTINEL) {
    return formatRecalledMessagePlaceholder(
      {
        isOwnMessage: Boolean(conversation.lastMessageByMe),
        senderName: conversation.lastMessageSenderName || conversation.name,
      },
      (key, options) => t(key, options),
    )
  }

  const systemActorName =
    conversation.lastMessageType === 'system' || conversation.lastMessageType == null
      ? conversation.lastMessageSenderName
      : undefined
  const translatedSystem = translateSystemMessageText(normalizedLastMessage, t, systemActorName)
  if (translatedSystem && (conversation.lastMessageType === 'system' || conversation.lastMessageType == null)) {
    return translatedSystem
  }

  const translatedLastMessage = translateConversationPreviewText(conversation.lastMessage, t, localeLanguage)

  if (!conversation.lastMessageByMe) {
    return translatedLastMessage
  }

  return `${t('youSent')} ${translatedLastMessage}`
}
