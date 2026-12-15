const test = require('node:test')
const assert = require('node:assert/strict')
const {
  buildMilestoneNotificationCopy,
  deliverMilestoneCandidate,
} = require('../src/services/notifications/milestoneScheduler.service')
const {
  validateMilestonePreferencesPayload,
} = require('../src/services/notifications/milestonePreferences.service')

function createMockDbPool() {
  const seenDeliveries = new Set()
  const notifications = []
  let nextDeliveryId = 1
  let nextNotifId = 100

  return {
    seenDeliveries,
    notifications,
    async getConnection() {
      let committed = false
      let pendingKey = null
      let pendingNotif = null

      return {
        async beginTransaction() {},
        async execute(sql, params) {
          if (sql.includes('INSERT IGNORE INTO milestone_notification_deliveries')) {
            const [recipientId, peerId, eventType, year, leadDays] = params
            const key = `${recipientId}:${peerId}:${eventType}:${year}:${leadDays}`
            if (seenDeliveries.has(key)) {
              return [{ affectedRows: 0, insertId: 0 }]
            }
            seenDeliveries.add(key)
            pendingKey = key
            return [{ affectedRows: 1, insertId: nextDeliveryId++ }]
          }
          if (sql.includes('INSERT INTO notifications')) {
            const id = nextNotifId++
            pendingNotif = { id, params }
            notifications.push(pendingNotif)
            return [{ affectedRows: 1, insertId: id }]
          }
          if (sql.includes('UPDATE milestone_notification_deliveries')) {
            return [{ affectedRows: 1 }]
          }
          throw new Error(`Unexpected SQL in mock: ${sql}`)
        },
        async commit() {
          committed = true
        },
        async rollback() {
          if (!committed && pendingKey) {
            if (!pendingNotif) seenDeliveries.delete(pendingKey)
          }
        },
        release() {},
      }
    },
  }
}

test('deliverMilestoneCandidate guarantees idempotent zero-duplicate delivery', async () => {
  const mockPool = createMockDbPool()
  const emitted = []
  const pushed = []

  const candidate = {
    recipientUserId: 10,
    peerUserId: 20,
    peerName: 'Linh Pham',
    directConversationId: 42,
    eventType: 'friendship_anniversary',
    milestoneYear: 2026,
    leadDays: 0,
    eventDate: '2026-12-15',
    yearsCount: 2,
  }

  const first = await deliverMilestoneCandidate(candidate, {
    pool: mockPool,
    emitToUsers: (ids, evt, payload) => emitted.push({ ids, evt, payload }),
    sendWebPushToUsers: async (ids, payload) => pushed.push({ ids, payload }),
  })
  assert.equal(first.delivered, true)
  assert.equal(mockPool.notifications.length, 1)
  assert.equal(emitted.length, 1)
  assert.equal(pushed.length, 1)

  // Duplicate trigger in the same year & lead_days must be rejected silently
  const second = await deliverMilestoneCandidate(candidate, {
    pool: mockPool,
    emitToUsers: (ids, evt, payload) => emitted.push({ ids, evt, payload }),
    sendWebPushToUsers: async (ids, payload) => pushed.push({ ids, payload }),
  })
  assert.equal(second.delivered, false)
  assert.equal(second.reason, 'duplicate')
  assert.equal(mockPool.notifications.length, 1)
  assert.equal(emitted.length, 1)
  assert.equal(pushed.length, 1)
})

test('validateMilestonePreferencesPayload enforces domain bounds and rejects invalid values', () => {
  const valid = validateMilestonePreferencesPayload({
    birthdayNotificationsEnabled: true,
    anniversaryNotificationsEnabled: false,
    notifyOnDay: true,
    daysBefore: 3,
    reminderHour: 18,
    timezone: 'Asia/Ho_Chi_Minh',
    shareBirthdayMilestone: false,
    shareFriendshipAnniversary: true,
  })
  assert.equal(valid.isValid, true)
  assert.equal(valid.data.daysBefore, 3)
  assert.equal(valid.data.reminderHour, 18)

  const invalid = validateMilestonePreferencesPayload({
    daysBefore: 5,
    reminderHour: 29,
    timezone: 'Mars/Olympus',
  })
  assert.equal(invalid.isValid, false)
  assert.ok(invalid.errors.daysBefore)
  assert.ok(invalid.errors.reminderHour)
  assert.ok(invalid.errors.timezone)

  const coercedReject = validateMilestonePreferencesPayload({
    daysBefore: null,
    reminderHour: '',
  })
  assert.equal(coercedReject.isValid, false)
  assert.ok(coercedReject.errors.daysBefore)
  assert.ok(coercedReject.errors.reminderHour)

  const boolReject = validateMilestonePreferencesPayload({
    daysBefore: true,
    reminderHour: false,
  })
  assert.equal(boolReject.isValid, false)
  assert.ok(boolReject.errors.daysBefore)
  assert.ok(boolReject.errors.reminderHour)
})

test('buildMilestoneNotificationCopy formats clear Vietnamese birthday and anniversary copy', () => {
  const bdayToday = buildMilestoneNotificationCopy({
    peerName: 'An Nguyen',
    eventType: 'birthday',
    leadDays: 0,
    eventDate: '2026-12-15',
  })
  assert.match(bdayToday.title, /An Nguyen/)
  assert.match(bdayToday.title, /sinh nhật/i)

  const annivSoon = buildMilestoneNotificationCopy({
    peerName: 'An Nguyen',
    eventType: 'friendship_anniversary',
    leadDays: 3,
    eventDate: '2026-12-18',
    yearsCount: 3,
  })
  assert.match(annivSoon.title, /3 năm/)
  assert.match(annivSoon.body, /18\/12/)
})
