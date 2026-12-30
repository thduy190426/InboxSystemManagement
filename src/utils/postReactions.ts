import type { PostReaction, PostReactionSummary, PostReactionType } from '../types/timeline'

export const POST_REACTION_TYPES: readonly PostReactionType[] = [
  'like',
  'love',
  'haha',
  'wow',
  'sad',
  'angry',
] as const

const VALID_TYPE_SET = new Set<string>(POST_REACTION_TYPES)

export function normalizePostReactionType(raw: unknown): PostReactionType {
  const value = String(raw || '').trim().toLowerCase()
  return VALID_TYPE_SET.has(value) ? (value as PostReactionType) : 'like'
}

export function computePostReactionSummary(
  reactions: PostReaction[],
  serverSummary?: PostReactionSummary | null,
): PostReactionSummary {
  const summary: PostReactionSummary = {}

  if (serverSummary && typeof serverSummary === 'object') {
    for (const [rawType, rawCount] of Object.entries(serverSummary)) {
      const count = Number(rawCount || 0)
      if (count > 0) {
        const type = normalizePostReactionType(rawType)
        summary[type] = (summary[type] ?? 0) + count
      }
    }
    if (Object.keys(summary).length > 0) return summary
  }

  for (const reaction of reactions) {
    const type = normalizePostReactionType(reaction.type)
    summary[type] = (summary[type] ?? 0) + 1
  }
  return summary
}

export function getSortedSummaryEntries(
  summary: PostReactionSummary,
): Array<[PostReactionType, number]> {
  const orderIndex = new Map<PostReactionType, number>(
    POST_REACTION_TYPES.map((type, index) => [type, index]),
  )
  return (Object.entries(summary) as Array<[PostReactionType, number | undefined]>)
    .filter((entry): entry is [PostReactionType, number] => typeof entry[1] === 'number' && entry[1] > 0)
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1]
      return (orderIndex.get(a[0]) ?? 99) - (orderIndex.get(b[0]) ?? 99)
    })
}

export function getTopReactionTypes(
  summary: PostReactionSummary,
  maxCount = 3,
): PostReactionType[] {
  if (maxCount <= 0) return []
  return getSortedSummaryEntries(summary)
    .slice(0, maxCount)
    .map(([type]) => type)
}

export function getTotalReactionsCount(
  reactions: PostReaction[],
  serverTotal?: number | null,
  summary?: PostReactionSummary | null,
): number {
  if (typeof serverTotal === 'number' && Number.isFinite(serverTotal) && serverTotal >= 0) {
    return serverTotal
  }
  if (summary && typeof summary === 'object') {
    const sum = Object.values(summary).reduce((acc, val) => acc + Math.max(0, Number(val || 0)), 0)
    if (sum > 0) return sum
  }
  return reactions.length
}

export function filterReactionsByType(
  reactions: PostReaction[],
  filter: 'all' | PostReactionType,
): PostReaction[] {
  if (filter === 'all') return reactions
  return reactions.filter((reaction) => normalizePostReactionType(reaction.type) === filter)
}
