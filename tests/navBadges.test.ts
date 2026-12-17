import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  EMPTY_NAV_BADGE_COUNTS,
  countPendingFriendRequests,
  countUnreadChatMessages,
  countUnreadNotifications,
  detectIncreasedNavKeys,
  formatNavBadgeCount,
  isProfileRealtimeEventType,
  reconcileAcknowledgedNavCounts,
  shouldNavItemRing,
} from '../src/utils/navBadges.ts'

describe('NavRail real-time badge utilities', () => {
  it('sums unread messages only from non-archived conversations', () => {
    const total = countUnreadChatMessages([
      { unread: 3, archived: false },
      { unread: 5, archived: true },
      { unread: 2 },
      { unread: -4 },
      { unread: Number.NaN },
    ])
    assert.equal(total, 5)
  })

  it('counts pending friend requests and unread notifications accurately', () => {
    assert.equal(countPendingFriendRequests([{ id: '1' }, { id: '2' }]), 2)
    assert.equal(countPendingFriendRequests([]), 0)
    assert.equal(
      countUnreadNotifications([
        { readAt: null },
        { readAt: '2026-12-16T00:00:00Z' },
        { readAt: undefined },
      ]),
      2,
    )
  })

  it('matches profile-related realtime event types without false positives', () => {
    assert.equal(isProfileRealtimeEventType('post_comment'), true)
    assert.equal(isProfileRealtimeEventType('post_reaction'), true)
    assert.equal(isProfileRealtimeEventType('story_reply'), true)
    assert.equal(isProfileRealtimeEventType('story_reaction'), true)
    assert.equal(isProfileRealtimeEventType('note_reply'), true)
    assert.equal(isProfileRealtimeEventType('story:viewed'), true)
    assert.equal(isProfileRealtimeEventType('milestone:birthday'), true)
    assert.equal(isProfileRealtimeEventType('milestone:friendship_anniversary'), true)
    assert.equal(isProfileRealtimeEventType('contact_request'), false)
    assert.equal(isProfileRealtimeEventType('mention'), false)
    assert.equal(isProfileRealtimeEventType(''), false)
  })

  it('detects only keys whose badge counts increased above zero', () => {
    const prev = { ...EMPTY_NAV_BADGE_COUNTS, chat: 3, contacts: 1, more: 2 }
    const next = {
      ...EMPTY_NAV_BADGE_COUNTS,
      chat: 4,
      contacts: 1,
      profile: 1,
      admin: 0,
      notifications: 2,
      settings: 1,
      more: 3,
    }
    assert.deepEqual(detectIncreasedNavKeys(prev, next), [
      'chat',
      'profile',
      'notifications',
      'settings',
      'more',
    ])
  })

  it('formats badge counts cleanly with 99+ cap', () => {
    assert.equal(formatNavBadgeCount(0), '')
    assert.equal(formatNavBadgeCount(-2), '')
    assert.equal(formatNavBadgeCount(7), '7')
    assert.equal(formatNavBadgeCount(99), '99')
    assert.equal(formatNavBadgeCount(120), '99+')
  })

  it('triggers continuous ringing for unacknowledged badge counts and reconciles downward cleanly', () => {
    assert.equal(shouldNavItemRing(0, 0), false)
    assert.equal(shouldNavItemRing(1, 0), true)
    assert.equal(shouldNavItemRing(1, 1), false)
    assert.equal(shouldNavItemRing(2, 1), true)

    const initialAck = { notifications: 3, contacts: 2 }
    const unchangedCounts = { ...EMPTY_NAV_BADGE_COUNTS, notifications: 3, contacts: 2 }
    assert.equal(reconcileAcknowledgedNavCounts(initialAck, unchangedCounts), initialAck)

    const reducedCounts = { ...EMPTY_NAV_BADGE_COUNTS, notifications: 1, contacts: 0 }
    assert.deepEqual(reconcileAcknowledgedNavCounts(initialAck, reducedCounts), {
      notifications: 1,
    })
  })
})
