import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computePostReactionSummary,
  filterReactionsByType,
  getSortedSummaryEntries,
  getTopReactionTypes,
  getTotalReactionsCount,
  normalizePostReactionType,
} from '../src/utils/postReactions.ts'

test('normalizePostReactionType keeps valid types and maps legacy/unknown values to like', () => {
  assert.equal(normalizePostReactionType('love'), 'love')
  assert.equal(normalizePostReactionType('HAHA'), 'haha')
  assert.equal(normalizePostReactionType('care'), 'like')
  assert.equal(normalizePostReactionType(''), 'like')
})

test('computePostReactionSummary prefers server summary and merges legacy types', () => {
  const summary = computePostReactionSummary(
    [{ userId: '1', userName: 'A', type: 'haha', createdAt: '2026-12-30T00:00:00Z' }],
    { care: 2, like: 3, love: 5 },
  )
  assert.deepEqual(summary, { like: 5, love: 5 })

  const fallback = computePostReactionSummary([
    { userId: '1', userName: 'A', type: 'wow', createdAt: '2026-12-30T00:00:00Z' },
    { userId: '2', userName: 'B', type: 'wow', createdAt: '2026-12-30T00:00:00Z' },
    { userId: '3', userName: 'C', type: 'like', createdAt: '2026-12-30T00:00:00Z' },
  ])
  assert.deepEqual(fallback, { wow: 2, like: 1 })
})

test('getSortedSummaryEntries and getTopReactionTypes sort descending with stable order', () => {
  const summary = { sad: 1, love: 4, like: 4, haha: 2 }
  assert.deepEqual(getSortedSummaryEntries(summary), [
    ['like', 4],
    ['love', 4],
    ['haha', 2],
    ['sad', 1],
  ])
  assert.deepEqual(getTopReactionTypes(summary, 3), ['like', 'love', 'haha'])
  assert.deepEqual(getTopReactionTypes(summary, 2), ['like', 'love'])
  assert.deepEqual(getTopReactionTypes({}, 3), [])
})

test('getTotalReactionsCount falls back from server total to summary sum to list length', () => {
  assert.equal(getTotalReactionsCount([], 42, { like: 1 }), 42)
  assert.equal(getTotalReactionsCount([], undefined, { like: 3, love: 2 }), 5)
  assert.equal(
    getTotalReactionsCount([{ userId: '1', userName: 'A', type: 'like', createdAt: '2026-12-30T00:00:00Z' }]),
    1,
  )
})

test('filterReactionsByType filters cached reactions cleanly including legacy care', () => {
  const sample = [
    { userId: '1', userName: 'A', type: 'like' as const, createdAt: '2026-12-30T00:00:00Z' },
    { userId: '2', userName: 'B', type: 'care' as unknown as 'like', createdAt: '2026-12-30T00:00:00Z' },
    { userId: '3', userName: 'C', type: 'love' as const, createdAt: '2026-12-30T00:00:00Z' },
  ]
  assert.equal(filterReactionsByType(sample, 'all').length, 3)
  assert.deepEqual(filterReactionsByType(sample, 'like').map((r) => r.userId), ['1', '2'])
  assert.deepEqual(filterReactionsByType(sample, 'love').map((r) => r.userId), ['3'])
  assert.deepEqual(filterReactionsByType(sample, 'angry'), [])
})
