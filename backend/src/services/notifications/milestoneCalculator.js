const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh'
const ALLOWED_DAYS_BEFORE = new Set([0, 1, 3, 7])
const MS_PER_DAY = 86_400_000

const DEFAULT_PREFERENCES = Object.freeze({
  birthdayNotificationsEnabled: true,
  anniversaryNotificationsEnabled: true,
  notifyOnDay: true,
  daysBefore: 1,
  reminderHour: 9,
  timezone: DEFAULT_TIMEZONE,
  shareBirthdayMilestone: true,
  shareFriendshipAnniversary: true,
})

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

function isValidTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || !timeZone.trim()) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timeZone.trim() }).format(new Date())
    return true
  } catch {
    return false
  }
}

function normalizeTimeZone(timeZone) {
  if (isValidTimeZone(timeZone)) return timeZone.trim()
  return DEFAULT_TIMEZONE
}

function getLocalDateTimeParts(now = new Date(), timeZone = DEFAULT_TIMEZONE) {
  const safeNow = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()
  const safeTz = normalizeTimeZone(timeZone)
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const parts = {}
  for (const part of formatter.formatToParts(safeNow)) {
    if (part.type !== 'literal') {
      parts[part.type] = Number(part.value)
    }
  }
  return {
    year: parts.year,
    month: parts.month,
    day: parts.day,
    hour: parts.hour === 24 ? 0 : parts.hour,
    minute: parts.minute,
  }
}

function parseCalendarDate(value, timeZoneForTimestamp = DEFAULT_TIMEZONE) {
  if (!value) return null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
    if (dateOnlyMatch) {
      const year = Number(dateOnlyMatch[1])
      const month = Number(dateOnlyMatch[2])
      const day = Number(dateOnlyMatch[3])
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return { year, month, day }
      }
      return null
    }
    const isoDate = new Date(trimmed)
    if (Number.isNaN(isoDate.getTime())) return null
    const local = getLocalDateTimeParts(isoDate, timeZoneForTimestamp)
    return { year: local.year, month: local.month, day: local.day }
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const local = getLocalDateTimeParts(value, timeZoneForTimestamp)
    return { year: local.year, month: local.month, day: local.day }
  }

  return null
}

function formatCalendarDate({ year, month, day }) {
  const y = String(year).padStart(4, '0')
  const m = String(month).padStart(2, '0')
  const d = String(day).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function resolveOccurrenceDateForYear(month, day, year) {
  if (month === 2 && day === 29 && !isLeapYear(year)) {
    return { year, month: 2, day: 28 }
  }
  return { year, month, day }
}

function addDaysToCalendarDate({ year, month, day }, deltaDays) {
  const utc = Date.UTC(year, month - 1, day) + deltaDays * MS_PER_DAY
  const shifted = new Date(utc)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  }
}

function diffCalendarDays(fromDate, toDate) {
  const fromUtc = Date.UTC(fromDate.year, fromDate.month - 1, fromDate.day)
  const toUtc = Date.UTC(toDate.year, toDate.month - 1, toDate.day)
  return Math.round((toUtc - fromUtc) / MS_PER_DAY)
}

function sameCalendarDate(a, b) {
  return Boolean(a && b && a.year === b.year && a.month === b.month && a.day === b.day)
}

function resolveBooleanPref(camelVal, snakeVal, fallback) {
  if (camelVal != null) return Boolean(camelVal)
  if (snakeVal != null) return Boolean(snakeVal)
  return fallback
}

function normalizePreferences(raw = {}) {
  const source = raw || {}
  const reminderHourRaw = Number(
    source.reminderHour ?? source.reminder_hour ?? DEFAULT_PREFERENCES.reminderHour,
  )
  const daysBeforeRaw = Number(
    source.daysBefore ?? source.days_before ?? DEFAULT_PREFERENCES.daysBefore,
  )
  return {
    birthdayNotificationsEnabled: resolveBooleanPref(
      source.birthdayNotificationsEnabled,
      source.birthday_notifications_enabled,
      DEFAULT_PREFERENCES.birthdayNotificationsEnabled,
    ),
    anniversaryNotificationsEnabled: resolveBooleanPref(
      source.anniversaryNotificationsEnabled,
      source.anniversary_notifications_enabled,
      DEFAULT_PREFERENCES.anniversaryNotificationsEnabled,
    ),
    notifyOnDay: resolveBooleanPref(
      source.notifyOnDay,
      source.notify_on_day,
      DEFAULT_PREFERENCES.notifyOnDay,
    ),
    daysBefore: ALLOWED_DAYS_BEFORE.has(daysBeforeRaw)
      ? daysBeforeRaw
      : DEFAULT_PREFERENCES.daysBefore,
    reminderHour:
      Number.isInteger(reminderHourRaw) && reminderHourRaw >= 0 && reminderHourRaw <= 23
        ? reminderHourRaw
        : DEFAULT_PREFERENCES.reminderHour,
    timezone: normalizeTimeZone(source.timezone),
    shareBirthdayMilestone: resolveBooleanPref(
      source.shareBirthdayMilestone,
      source.share_birthday_milestone,
      DEFAULT_PREFERENCES.shareBirthdayMilestone,
    ),
    shareFriendshipAnniversary: resolveBooleanPref(
      source.shareFriendshipAnniversary,
      source.share_friendship_anniversary,
      DEFAULT_PREFERENCES.shareFriendshipAnniversary,
    ),
  }
}

function isPeerEligibleForConnection(peer) {
  if (!peer || peer.isBlocked || peer.isActive === false) return false
  return peer.friendshipStatus === 'accepted'
}

function canNotifyBirthdayForPeer(recipientPrefs, peer) {
  if (!recipientPrefs.birthdayNotificationsEnabled) return false
  if (!isPeerEligibleForConnection(peer)) return false
  if (!peer.showBirthDate || !peer.shareBirthdayMilestone) return false
  return Boolean(parseCalendarDate(peer.birthDate, recipientPrefs.timezone))
}

function canNotifyAnniversaryForPeer(recipientPrefs, peer) {
  if (!recipientPrefs.anniversaryNotificationsEnabled) return false
  if (!isPeerEligibleForConnection(peer)) return false
  if (!recipientPrefs.shareFriendshipAnniversary || !peer.shareFriendshipAnniversary) {
    return false
  }
  return Boolean(parseCalendarDate(peer.friendshipSince, recipientPrefs.timezone))
}

function evaluateMilestoneDueCandidates({ recipient, peers, now = new Date() }) {
  const prefs = normalizePreferences(recipient)
  const localNow = getLocalDateTimeParts(now, prefs.timezone)
  if (localNow.hour < prefs.reminderHour) {
    return []
  }

  const activeLeads = []
  if (prefs.notifyOnDay) activeLeads.push(0)
  if (prefs.daysBefore > 0 && !activeLeads.includes(prefs.daysBefore)) {
    activeLeads.push(prefs.daysBefore)
  }
  if (activeLeads.length === 0) return []

  const todayCalendar = { year: localNow.year, month: localNow.month, day: localNow.day }
  const candidates = []

  for (const peer of peers) {
    if (!isPeerEligibleForConnection(peer)) continue

    if (canNotifyBirthdayForPeer(prefs, peer)) {
      const birthCal = parseCalendarDate(peer.birthDate, prefs.timezone)
      for (const leadDays of activeLeads) {
        const targetDate = addDaysToCalendarDate(todayCalendar, leadDays)
        const occ = resolveOccurrenceDateForYear(birthCal.month, birthCal.day, targetDate.year)
        if (sameCalendarDate(occ, targetDate)) {
          const turningAge = targetDate.year - birthCal.year
          candidates.push({
            recipientUserId: recipient.userId ?? recipient.id,
            peerUserId: peer.userId ?? peer.id,
            peerPublicId: peer.publicId || null,
            peerName: peer.displayName || peer.fullName || '',
            directConversationId: peer.directConversationId || null,
            eventType: 'birthday',
            milestoneYear: targetDate.year,
            leadDays,
            eventDate: formatCalendarDate(targetDate),
            yearsCount: turningAge > 0 ? turningAge : null,
          })
        }
      }
    }

    if (canNotifyAnniversaryForPeer(prefs, peer)) {
      const friendCal = parseCalendarDate(peer.friendshipSince, prefs.timezone)
      for (const leadDays of activeLeads) {
        const targetDate = addDaysToCalendarDate(todayCalendar, leadDays)
        const occ = resolveOccurrenceDateForYear(friendCal.month, friendCal.day, targetDate.year)
        const yearsTogether = targetDate.year - friendCal.year
        if (yearsTogether >= 1 && sameCalendarDate(occ, targetDate)) {
          candidates.push({
            recipientUserId: recipient.userId ?? recipient.id,
            peerUserId: peer.userId ?? peer.id,
            peerPublicId: peer.publicId || null,
            peerName: peer.displayName || peer.fullName || '',
            directConversationId: peer.directConversationId || null,
            eventType: 'friendship_anniversary',
            milestoneYear: targetDate.year,
            leadDays,
            eventDate: formatCalendarDate(targetDate),
            yearsCount: yearsTogether,
          })
        }
      }
    }
  }

  return candidates
}

function computeUpcomingMilestones({ recipient, peers, now = new Date(), horizonDays = 30 }) {
  const prefs = normalizePreferences(recipient)
  const localNow = getLocalDateTimeParts(now, prefs.timezone)
  const todayCalendar = { year: localNow.year, month: localNow.month, day: localNow.day }
  const safeHorizon = Math.max(0, Math.min(365, Number(horizonDays) || 30))
  const upcoming = []

  for (const peer of peers) {
    if (!isPeerEligibleForConnection(peer)) continue

    if (canNotifyBirthdayForPeer(prefs, peer)) {
      const birthCal = parseCalendarDate(peer.birthDate, prefs.timezone)
      let occ = resolveOccurrenceDateForYear(birthCal.month, birthCal.day, todayCalendar.year)
      let diff = diffCalendarDays(todayCalendar, occ)
      if (diff < 0) {
        occ = resolveOccurrenceDateForYear(birthCal.month, birthCal.day, todayCalendar.year + 1)
        diff = diffCalendarDays(todayCalendar, occ)
      }
      if (diff >= 0 && diff <= safeHorizon) {
        upcoming.push({
          peerUserId: String(peer.userId ?? peer.id),
          peerPublicId: peer.publicId || null,
          peerName: peer.displayName || peer.fullName || '',
          peerAvatarUrl: peer.avatarUrl || null,
          directConversationId: peer.directConversationId ? String(peer.directConversationId) : null,
          eventType: 'birthday',
          milestoneYear: occ.year,
          eventDate: formatCalendarDate(occ),
          daysUntil: diff,
          yearsCount: occ.year - birthCal.year > 0 ? occ.year - birthCal.year : null,
        })
      }
    }

    if (canNotifyAnniversaryForPeer(prefs, peer)) {
      const friendCal = parseCalendarDate(peer.friendshipSince, prefs.timezone)
      let occ = resolveOccurrenceDateForYear(friendCal.month, friendCal.day, todayCalendar.year)
      let diff = diffCalendarDays(todayCalendar, occ)
      if (diff < 0) {
        occ = resolveOccurrenceDateForYear(friendCal.month, friendCal.day, todayCalendar.year + 1)
        diff = diffCalendarDays(todayCalendar, occ)
      }
      const yearsTogether = occ.year - friendCal.year
      if (yearsTogether >= 1 && diff >= 0 && diff <= safeHorizon) {
        upcoming.push({
          peerUserId: String(peer.userId ?? peer.id),
          peerPublicId: peer.publicId || null,
          peerName: peer.displayName || peer.fullName || '',
          peerAvatarUrl: peer.avatarUrl || null,
          directConversationId: peer.directConversationId ? String(peer.directConversationId) : null,
          eventType: 'friendship_anniversary',
          milestoneYear: occ.year,
          eventDate: formatCalendarDate(occ),
          daysUntil: diff,
          yearsCount: yearsTogether,
        })
      }
    }
  }

  upcoming.sort((a, b) => a.daysUntil - b.daysUntil || a.peerName.localeCompare(b.peerName))
  return upcoming
}

module.exports = {
  ALLOWED_DAYS_BEFORE,
  DEFAULT_PREFERENCES,
  DEFAULT_TIMEZONE,
  addDaysToCalendarDate,
  computeUpcomingMilestones,
  diffCalendarDays,
  evaluateMilestoneDueCandidates,
  formatCalendarDate,
  getLocalDateTimeParts,
  isLeapYear,
  isValidTimeZone,
  normalizePreferences,
  normalizeTimeZone,
  parseCalendarDate,
  resolveOccurrenceDateForYear,
}
