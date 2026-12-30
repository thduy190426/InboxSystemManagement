export type NavBadgeKey =
  | 'chat'
  | 'contacts'
  | 'profile'
  | 'admin'
  | 'notifications'
  | 'settings'
  | 'more'

export type NavBadgeCounts = {
  chat: number
  contacts: number
  profile: number
  admin: number
  notifications: number
  settings: number
}

export const EMPTY_NAV_BADGE_COUNTS: NavBadgeCounts = {
  chat: 0,
  contacts: 0,
  profile: 0,
  admin: 0,
  notifications: 0,
  settings: 0,
}

const PROFILE_EVENT_TYPES = new Set([
  'post_comment',
  'post_reaction',
  'post_tag',
  'post_tag_review',
  'story_reply',
  'story_reaction',
  'note_reply',
  'story:viewed',
])

export function isProfileRealtimeEventType(eventType?: string | null): boolean {
  if (!eventType || typeof eventType !== 'string') return false
  const normalized = eventType.trim()
  return PROFILE_EVENT_TYPES.has(normalized) || normalized.startsWith('milestone:')
}

export function countUnreadChatMessages(
  conversations: Array<{ unread?: number; archived?: boolean }> = [],
): number {
  return conversations.reduce((total, conversation) => {
    if (conversation?.archived) return total
    const unread = Number(conversation?.unread) || 0
    return total + (unread > 0 ? unread : 0)
  }, 0)
}

export function countPendingFriendRequests(friendRequests: Array<unknown> = []): number {
  return Array.isArray(friendRequests) ? friendRequests.length : 0
}

export function countUnreadNotifications(
  notifications: Array<{ readAt?: string | null }> = [],
): number {
  if (!Array.isArray(notifications)) return 0
  return notifications.filter((item) => !item?.readAt).length
}

export function formatNavBadgeCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return ''
  return count > 99 ? '99+' : String(Math.floor(count))
}

export function shouldNavItemRing(
  badgeCount: number,
  acknowledgedCount: number = 0,
): boolean {
  return (
    Number.isFinite(badgeCount) &&
    badgeCount > 0 &&
    badgeCount > Math.max(0, Number(acknowledgedCount) || 0)
  )
}

export function reconcileAcknowledgedNavCounts(
  currentAck: Partial<Record<NavBadgeKey, number>>,
  nextCounts: Record<NavBadgeKey, number>,
): Partial<Record<NavBadgeKey, number>> {
  let changed = false
  const nextAck: Partial<Record<NavBadgeKey, number>> = {}

  for (const [rawKey, ackVal] of Object.entries(currentAck)) {
    const key = rawKey as NavBadgeKey
    const currentCount = Math.max(0, Number(nextCounts[key] ?? 0))
    const safeAck = Math.max(0, Number(ackVal ?? 0))
    if (currentCount <= 0) {
      changed = true
      continue
    }
    const clamped = Math.min(safeAck, currentCount)
    if (clamped !== safeAck) {
      changed = true
    }
    nextAck[key] = clamped
  }

  return changed ? nextAck : currentAck
}

export function detectIncreasedNavKeys(
  prevCounts: Record<NavBadgeKey, number>,
  nextCounts: Record<NavBadgeKey, number>,
): NavBadgeKey[] {
  const keys: NavBadgeKey[] = [
    'chat',
    'contacts',
    'profile',
    'admin',
    'notifications',
    'settings',
    'more',
  ]
  return keys.filter((key) => (nextCounts[key] || 0) > (prevCounts[key] || 0) && (nextCounts[key] || 0) > 0)
}
