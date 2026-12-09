import type { TFunction } from 'i18next'
import type { Conversation } from '../types'

const SYSTEM_PRESENCE_PATTERN =
  /^(Đang trực tuyến|Tạm vắng|Đang bận|Ngoại tuyến|Online|Away|Busy|Offline|Hoạt động vài giây trước|Hoạt động \d+ (phút|giờ|ngày) trước|Active a few seconds ago|Active \d+ (minute|minutes|hour|hours|day|days) ago)$/i

function formatElapsedActivity(elapsedMs: number, t: TFunction<'panels'>): string | null {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return null
  }
  const elapsedSeconds = Math.floor(elapsedMs / 1000)
  const elapsedMinutes = Math.floor(elapsedSeconds / 60)
  const elapsedHours = Math.floor(elapsedMinutes / 60)
  const elapsedDays = Math.floor(elapsedHours / 24)

  if (elapsedSeconds < 60) {
    return t('activeJustNow', { defaultValue: 'Hoạt động vài giây trước' })
  }
  if (elapsedMinutes < 60) {
    return elapsedMinutes === 1
      ? t('activeMinuteAgo', { defaultValue: 'Hoạt động 1 phút trước' })
      : t('activeMinutesAgo', { count: elapsedMinutes, defaultValue: `Hoạt động ${elapsedMinutes} phút trước` })
  }
  if (elapsedHours < 24) {
    return elapsedHours === 1
      ? t('activeHourAgo', { defaultValue: 'Hoạt động 1 giờ trước' })
      : t('activeHoursAgo', { count: elapsedHours, defaultValue: `Hoạt động ${elapsedHours} giờ trước` })
  }
  if (elapsedDays <= 3) {
    return elapsedDays === 1
      ? t('activeDayAgo', { defaultValue: 'Hoạt động 1 ngày trước' })
      : t('activeDaysAgo', { count: elapsedDays, defaultValue: `Hoạt động ${elapsedDays} ngày trước` })
  }
  return null
}

export function formatConversationActivityStatus(
  conversation: Pick<Conversation, 'status' | 'presence' | 'restricted' | 'lastSeenAt'>,
  t: TFunction<'panels'>,
): string | null {
  if (conversation.restricted) {
    return t('statusOffline', { defaultValue: 'Ngoại tuyến' })
  }

  const rawStatus = (conversation.status || '').trim()

  if (!rawStatus || SYSTEM_PRESENCE_PATTERN.test(rawStatus)) {
    if (conversation.presence === 'online') {
      return t('presenceOnline', { defaultValue: 'Đang trực tuyến' })
    }
    if (conversation.presence === 'away') {
      return t('presenceAway', { defaultValue: 'Tạm vắng' })
    }
    if (conversation.presence === 'busy') {
      return t('presenceBusy', { defaultValue: 'Đang bận' })
    }

    if (conversation.lastSeenAt) {
      const elapsedMs = Date.now() - new Date(conversation.lastSeenAt).getTime()
      const liveText = formatElapsedActivity(elapsedMs, t)
      if (liveText) return liveText
      return null
    }
  }

  if (!rawStatus || /^Ngoại tuyến$/i.test(rawStatus) || /^Offline$/i.test(rawStatus)) {
    return null
  }
  if (/^Đang trực tuyến$/i.test(rawStatus) || /^Online$/i.test(rawStatus)) {
    return t('presenceOnline', { defaultValue: 'Đang trực tuyến' })
  }
  if (/^Tạm vắng$/i.test(rawStatus) || /^Away$/i.test(rawStatus)) {
    return t('presenceAway', { defaultValue: 'Tạm vắng' })
  }
  if (/^Đang bận$/i.test(rawStatus) || /^Busy$/i.test(rawStatus)) {
    return t('presenceBusy', { defaultValue: 'Đang bận' })
  }
  if (/^Hoạt động vài giây trước$/i.test(rawStatus) || /^Active a few seconds ago$/i.test(rawStatus)) {
    return t('activeJustNow', { defaultValue: 'Hoạt động vài giây trước' })
  }

  const minMatch =
    rawStatus.match(/^Hoạt động\s+(\d+)\s+phút trước$/i) ||
    rawStatus.match(/^Active\s+(\d+)\s+minutes?\s+ago$/i)
  if (minMatch) {
    const count = Number(minMatch[1])
    return count === 1
      ? t('activeMinuteAgo', { defaultValue: 'Hoạt động 1 phút trước' })
      : t('activeMinutesAgo', { count, defaultValue: `Hoạt động ${count} phút trước` })
  }

  const hourMatch =
    rawStatus.match(/^Hoạt động\s+(\d+)\s+giờ trước$/i) ||
    rawStatus.match(/^Active\s+(\d+)\s+hours?\s+ago$/i)
  if (hourMatch) {
    const count = Number(hourMatch[1])
    return count === 1
      ? t('activeHourAgo', { defaultValue: 'Hoạt động 1 giờ trước' })
      : t('activeHoursAgo', { count, defaultValue: `Hoạt động ${count} giờ trước` })
  }

  const dayMatch =
    rawStatus.match(/^Hoạt động\s+(\d+)\s+ngày trước$/i) ||
    rawStatus.match(/^Active\s+(\d+)\s+days?\s+ago$/i)
  if (dayMatch) {
    const count = Number(dayMatch[1])
    return count === 1
      ? t('activeDayAgo', { defaultValue: 'Hoạt động 1 ngày trước' })
      : t('activeDaysAgo', { count, defaultValue: `Hoạt động ${count} ngày trước` })
  }

  return rawStatus
}
