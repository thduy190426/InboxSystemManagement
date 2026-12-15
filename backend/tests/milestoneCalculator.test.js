const test = require('node:test')
const assert = require('node:assert/strict')
const {
  computeUpcomingMilestones,
  evaluateMilestoneDueCandidates,
  getLocalDateTimeParts,
  isValidTimeZone,
  normalizePreferences,
  resolveOccurrenceDateForYear,
} = require('../src/services/notifications/milestoneCalculator')

test('resolves Feb 29 leap-day events onto Feb 28 in non-leap years', () => {
  assert.deepEqual(resolveOccurrenceDateForYear(2, 29, 2024), { year: 2024, month: 2, day: 29 })
  assert.deepEqual(resolveOccurrenceDateForYear(2, 29, 2025), { year: 2025, month: 2, day: 28 })
})

test('evaluates due birthday and anniversary reminders respecting timezone and hour gate', () => {
  const recipient = {
    userId: 10,
    birthdayNotificationsEnabled: true,
    anniversaryNotificationsEnabled: true,
    notifyOnDay: true,
    daysBefore: 1,
    reminderHour: 9,
    timezone: 'Asia/Ho_Chi_Minh',
    shareBirthdayMilestone: true,
    shareFriendshipAnniversary: true,
  }

  const peers = [
    {
      id: 20,
      fullName: 'Alice Friend',
      friendshipStatus: 'accepted',
      isBlocked: false,
      isActive: true,
      birthDate: '1999-12-15',
      showBirthDate: true,
      shareBirthdayMilestone: true,
      friendshipSince: '2025-12-16T02:00:00.000Z',
      shareFriendshipAnniversary: true,
      directConversationId: 500,
    },
  ]

  // 2026-12-15 08:30 in GMT+7 (01:30 UTC) -> before reminderHour (9) -> should return []
  const tooEarly = new Date('2026-12-15T01:30:00.000Z')
  assert.equal(evaluateMilestoneDueCandidates({ recipient, peers, now: tooEarly }).length, 0)

  // 2026-12-15 09:15 in GMT+7 (02:15 UTC) -> both on-day birthday + 1-day-before 1-year anniversary
  const dueNow = new Date('2026-12-15T02:15:00.000Z')
  const due = evaluateMilestoneDueCandidates({ recipient, peers, now: dueNow })
  assert.equal(due.length, 2)

  const birthday = due.find((item) => item.eventType === 'birthday')
  assert.equal(birthday.leadDays, 0)
  assert.equal(birthday.milestoneYear, 2026)
  assert.equal(birthday.eventDate, '2026-12-15')

  const anniversary = due.find((item) => item.eventType === 'friendship_anniversary')
  assert.equal(anniversary.leadDays, 1)
  assert.equal(anniversary.milestoneYear, 2026)
  assert.equal(anniversary.yearsCount, 1)
  assert.equal(anniversary.eventDate, '2026-12-16')
})

test('handles year-boundary advance reminders cleanly with target milestone_year', () => {
  const recipient = {
    userId: 1,
    birthdayNotificationsEnabled: true,
    anniversaryNotificationsEnabled: false,
    notifyOnDay: false,
    daysBefore: 3,
    reminderHour: 8,
    timezone: 'Asia/Ho_Chi_Minh',
  }

  const peers = [
    {
      id: 2,
      fullName: 'New Year Peer',
      friendshipStatus: 'accepted',
      isBlocked: false,
      isActive: true,
      birthDate: '1998-01-02',
      showBirthDate: true,
      shareBirthdayMilestone: true,
    },
  ]

  // 2026-12-30 10:00 GMT+7 -> 3 days before 2027-01-02 -> milestoneYear must be 2027
  const dec30 = new Date('2026-12-30T03:00:00.000Z')
  const due = evaluateMilestoneDueCandidates({ recipient, peers, now: dec30 })
  assert.equal(due.length, 1)
  assert.equal(due[0].milestoneYear, 2027)
  assert.equal(due[0].eventDate, '2027-01-02')
  assert.equal(due[0].leadDays, 3)
})

test('enforces bidirectional privacy, blocked status, and skips year-0 friendships', () => {
  const recipient = {
    userId: 1,
    birthdayNotificationsEnabled: true,
    anniversaryNotificationsEnabled: true,
    notifyOnDay: true,
    daysBefore: 1,
    reminderHour: 9,
    timezone: 'Asia/Ho_Chi_Minh',
    shareFriendshipAnniversary: true,
  }

  const peers = [
    {
      id: 2,
      fullName: 'Hidden Birthday Profile',
      friendshipStatus: 'accepted',
      isBlocked: false,
      isActive: true,
      birthDate: '1995-12-15',
      showBirthDate: false,
      shareBirthdayMilestone: true,
    },
    {
      id: 3,
      fullName: 'Opted Out Birthday Milestone',
      friendshipStatus: 'accepted',
      isBlocked: false,
      isActive: true,
      birthDate: '1995-12-15',
      showBirthDate: true,
      shareBirthdayMilestone: false,
    },
    {
      id: 4,
      fullName: 'Blocked Peer',
      friendshipStatus: 'accepted',
      isBlocked: true,
      isActive: true,
      birthDate: '1995-12-15',
      showBirthDate: true,
      shareBirthdayMilestone: true,
    },
    {
      id: 5,
      fullName: 'Same Year Friendship',
      friendshipStatus: 'accepted',
      isBlocked: false,
      isActive: true,
      friendshipSince: '2026-12-15T01:00:00.000Z',
      shareFriendshipAnniversary: true,
    },
    {
      id: 6,
      fullName: 'Peer Disabled Anniversary Privacy',
      friendshipStatus: 'accepted',
      isBlocked: false,
      isActive: true,
      friendshipSince: '2023-12-15T01:00:00.000Z',
      shareFriendshipAnniversary: false,
    },
  ]

  const now = new Date('2026-12-15T04:00:00.000Z')
  const due = evaluateMilestoneDueCandidates({ recipient, peers, now })
  assert.equal(due.length, 0)

  // Recipient turning off own shareFriendshipAnniversary hides anniversary alerts too
  const restrictedRecipient = { ...recipient, shareFriendshipAnniversary: false }
  const openPeer = [
    {
      id: 7,
      fullName: 'Open Peer',
      friendshipStatus: 'accepted',
      isBlocked: false,
      isActive: true,
      friendshipSince: '2024-12-15T01:00:00.000Z',
      shareFriendshipAnniversary: true,
    },
  ]
  assert.equal(
    evaluateMilestoneDueCandidates({ recipient: restrictedRecipient, peers: openPeer, now }).length,
    0,
  )
})

test('computes sorted upcoming milestones within horizon', () => {
  const recipient = {
    userId: 1,
    birthdayNotificationsEnabled: true,
    anniversaryNotificationsEnabled: true,
    shareFriendshipAnniversary: true,
    timezone: 'Asia/Ho_Chi_Minh',
  }
  const peers = [
    {
      id: 2,
      fullName: 'Bao Tran',
      friendshipStatus: 'accepted',
      isBlocked: false,
      isActive: true,
      birthDate: '2000-12-25',
      showBirthDate: true,
      shareBirthdayMilestone: true,
      friendshipSince: '2024-12-17T02:00:00.000Z',
      shareFriendshipAnniversary: true,
    },
  ]

  const now = new Date('2026-12-15T03:00:00.000Z')
  const upcoming = computeUpcomingMilestones({ recipient, peers, now, horizonDays: 30 })
  assert.equal(upcoming.length, 2)
  assert.equal(upcoming[0].eventType, 'friendship_anniversary')
  assert.equal(upcoming[0].daysUntil, 2)
  assert.equal(upcoming[0].yearsCount, 2)
  assert.equal(upcoming[1].eventType, 'birthday')
  assert.equal(upcoming[1].daysUntil, 10)
  assert.equal(isValidTimeZone('Asia/Ho_Chi_Minh'), true)
  assert.equal(isValidTimeZone('Invalid/Zone_XYZ'), false)
  assert.equal(getLocalDateTimeParts(now, 'Asia/Ho_Chi_Minh').hour, 10)
})

test('normalizePreferences falls back cleanly when SQL LEFT JOIN returns null columns', () => {
  const normalized = normalizePreferences({
    birthday_notifications_enabled: null,
    anniversary_notifications_enabled: null,
    notify_on_day: null,
    days_before: null,
    reminder_hour: null,
    timezone: null,
    share_birthday_milestone: null,
    share_friendship_anniversary: null,
  })
  assert.equal(normalized.birthdayNotificationsEnabled, true)
  assert.equal(normalized.anniversaryNotificationsEnabled, true)
  assert.equal(normalized.notifyOnDay, true)
  assert.equal(normalized.daysBefore, 1)
  assert.equal(normalized.reminderHour, 9)
  assert.equal(normalized.timezone, 'Asia/Ho_Chi_Minh')
  assert.equal(normalized.shareBirthdayMilestone, true)
  assert.equal(normalized.shareFriendshipAnniversary, true)
})
