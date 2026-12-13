import type { MessagePoll } from '../types'

export const POLL_SERIES_COLORS = [
  '#14b8a6',
  '#6366f1',
  '#f59e0b',
  '#ec4899',
  '#8b5cf6',
  '#06b6d4',
] as const

export type PollMemberInput = {
  id: string
  userId?: number | string
  fullName: string
  nickname?: string | null
  avatarUrl?: string | null
}

export type ResolvedPollVoter = {
  id: string
  displayName: string
  avatarUrl: string | null
  isCurrentUser: boolean
}

export type PollOptionAnalytics = {
  id: string
  text: string
  index: number
  color: string
  voteCount: number
  voterSharePct: number
  ballotSharePct: number
  isLeading: boolean
  isVotedByMe: boolean
  voters: ResolvedPollVoter[]
}

export type PollDonutSegment = {
  optionId: string
  text: string
  color: string
  voteCount: number
  ballotSharePct: number
  voterSharePct: number
  dashArray: string
  dashOffset: number
}

export type PollAnalyticsResult = {
  options: PollOptionAnalytics[]
  uniqueVoterIds: string[]
  uniqueVoterCount: number
  totalBallots: number
  participantCount: number
  participationRate: number | null
  unvotedMembers: ResolvedPollVoter[]
  maxVotes: number
}

function getMemberDisplayName(member: PollMemberInput): string {
  const nick = member.nickname?.trim()
  return nick || member.fullName || 'Member'
}

function findMemberByVoterId(
  members: PollMemberInput[],
  voterId: string,
): PollMemberInput | undefined {
  const normalized = String(voterId)
  return members.find(
    (member) =>
      String(member.id) === normalized ||
      (member.userId !== undefined && member.userId !== null && String(member.userId) === normalized),
  )
}

function deduplicateMembers(members: PollMemberInput[]): PollMemberInput[] {
  const seen = new Set<string>()
  const result: PollMemberInput[] = []
  for (const member of members) {
    const key = String(member.id || member.userId || '')
    if (!key || seen.has(key)) continue
    seen.add(key)
    result.push(member)
  }
  return result
}

/** Computes multi-perspective statistics for a conversation poll, including voters and non-voters. */
export function computePollAnalytics(
  poll: MessagePoll,
  members: PollMemberInput[],
  currentUserId: string,
  unknownVoterLabel = 'Participant',
): PollAnalyticsResult {
  const uniqueMembers = deduplicateMembers(members)
  const uniqueVoterSet = new Set<string>()
  let totalBallots = 0
  let maxVotes = 0

  for (const option of poll.options) {
    totalBallots += option.voterIds.length
    if (option.voterIds.length > maxVotes) {
      maxVotes = option.voterIds.length
    }
    for (const voterId of option.voterIds) {
      uniqueVoterSet.add(String(voterId))
    }
  }

  const uniqueVoterCount = uniqueVoterSet.size
  const currentIdStr = String(currentUserId || '')

  const options: PollOptionAnalytics[] = poll.options.map((option, index) => {
    const voteCount = option.voterIds.length
    const voterSharePct =
      uniqueVoterCount > 0 ? Math.round((voteCount / uniqueVoterCount) * 100) : 0
    const ballotSharePct = totalBallots > 0 ? (voteCount / totalBallots) * 100 : 0
    const isVotedByMe = Boolean(currentIdStr) && option.voterIds.some((id) => String(id) === currentIdStr)

    const voters: ResolvedPollVoter[] = option.voterIds.map((vid) => {
      const voterId = String(vid)
      const matched = findMemberByVoterId(uniqueMembers, voterId)
      return {
        id: matched ? String(matched.id) : voterId,
        displayName: matched ? getMemberDisplayName(matched) : unknownVoterLabel,
        avatarUrl: matched?.avatarUrl ?? null,
        isCurrentUser:
          Boolean(currentIdStr) &&
          (voterId === currentIdStr || String(matched?.id || '') === currentIdStr),
      }
    })

    return {
      id: option.id,
      text: option.text,
      index,
      color: POLL_SERIES_COLORS[index % POLL_SERIES_COLORS.length],
      voteCount,
      voterSharePct,
      ballotSharePct,
      isLeading: maxVotes > 0 && voteCount === maxVotes,
      isVotedByMe,
      voters,
    }
  })

  const unvotedMembers: ResolvedPollVoter[] = uniqueMembers
    .filter((member) => {
      const byPublic = uniqueVoterSet.has(String(member.id))
      const byNumeric =
        member.userId !== undefined && member.userId !== null && uniqueVoterSet.has(String(member.userId))
      return !byPublic && !byNumeric
    })
    .map((member) => ({
      id: String(member.id),
      displayName: getMemberDisplayName(member),
      avatarUrl: member.avatarUrl ?? null,
      isCurrentUser: Boolean(currentIdStr) && String(member.id) === currentIdStr,
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName))

  const participantCount = uniqueMembers.length
  const participationRate =
    participantCount > 0
      ? Math.min(100, Math.round((uniqueVoterCount / participantCount) * 100))
      : null

  return {
    options,
    uniqueVoterIds: Array.from(uniqueVoterSet),
    uniqueVoterCount,
    totalBallots,
    participantCount,
    participationRate,
    unvotedMembers,
    maxVotes,
  }
}

/** Builds normalized SVG stroke-dasharray / stroke-dashoffset segments summing cleanly to the circle circumference. */
export function buildPollDonutSegments(
  options: PollOptionAnalytics[],
  circumference: number,
): PollDonutSegment[] {
  const active = options.filter((option) => option.voteCount > 0)
  if (active.length === 0 || circumference <= 0) {
    return []
  }

  const totalVotesInActive = active.reduce((sum, opt) => sum + opt.voteCount, 0)
  if (totalVotesInActive <= 0) return []

  const gap = active.length > 1 ? Math.min(4, circumference * 0.015) : 0
  let cumulativeArc = 0

  return active.map((option, idx) => {
    const isLast = idx === active.length - 1
    const rawArc = isLast
      ? Math.max(0, circumference - cumulativeArc)
      : (option.voteCount / totalVotesInActive) * circumference
    const visibleArc = Math.max(0, rawArc - gap)
    const segment: PollDonutSegment = {
      optionId: option.id,
      text: option.text,
      color: option.color,
      voteCount: option.voteCount,
      ballotSharePct: Math.round((option.voteCount / totalVotesInActive) * 100),
      voterSharePct: option.voterSharePct,
      dashArray: `${visibleArc.toFixed(2)} ${(circumference - visibleArc).toFixed(2)}`,
      dashOffset: Number((-cumulativeArc).toFixed(2)),
    }
    cumulativeArc += rawArc
    return segment
  })
}
