export type PresencePayload = {
  userId?: string | number
  userPublicId?: string | null
  presence: string
}

export type PresenceAwareMember = {
  id?: string | number
  userId?: string | number
  presence?: string
}

/**
 * Matches a member against a realtime presence payload using numeric userId
 * or public_id so updates apply reliably across every conversation view.
 */
export function matchesPresencePayload(
  member: PresenceAwareMember,
  payload: PresencePayload,
): boolean {
  if (
    payload.userId !== undefined &&
    payload.userId !== null &&
    payload.userId !== '' &&
    member.userId !== undefined &&
    member.userId !== null &&
    String(member.userId) === String(payload.userId)
  ) {
    return true
  }
  if (
    payload.userPublicId &&
    member.id !== undefined &&
    member.id !== null &&
    String(member.id) === String(payload.userPublicId)
  ) {
    return true
  }
  return false
}

/**
 * Immutably updates member presence entries, returning the original array
 * reference when no member actually changed.
 */
export function applyPresenceToMembers<T extends PresenceAwareMember>(
  members: T[],
  payload: PresencePayload,
): T[] {
  let changed = false
  const next = members.map((member) => {
    if (matchesPresencePayload(member, payload) && member.presence !== payload.presence) {
      changed = true
      return { ...member, presence: payload.presence }
    }
    return member
  })
  return changed ? next : members
}

/**
 * Computes consistent total and active (online) member counts for a group
 * without flashing 0 while members are still being fetched.
 */
export function computeGroupMemberCounts(
  members: PresenceAwareMember[],
  fallbackMemberCount?: number,
): { total: number; online: number } {
  const total = members.length > 0 ? members.length : Math.max(0, fallbackMemberCount ?? 0)
  const online = members.reduce(
    (count, member) => (member.presence === 'online' ? count + 1 : count),
    0,
  )
  return { total, online }
}
