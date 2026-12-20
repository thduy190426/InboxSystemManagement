import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyCreatedCommentToState,
  applyDeletedCommentsToState,
  applyLikeUpdateToState,
  countUnloadedReplies,
  createEmptyBranchState,
  createEmptyThreadState,
  getVisualCommentLevel,
  mergeCommentsById,
  shouldShowReplyMention,
} from '../src/utils/messageComments.ts'
import type { MessageComment } from '../src/types/chat.ts'

function makeComment(overrides: Partial<MessageComment> & { id: string }): MessageComment {
  return {
    id: overrides.id,
    conversationId: overrides.conversationId ?? '10',
    messageId: overrides.messageId ?? '100',
    parentCommentId: overrides.parentCommentId ?? null,
    rootCommentId: overrides.rootCommentId ?? null,
    depth: overrides.depth ?? 0,
    content: overrides.content ?? `Comment ${overrides.id}`,
    createdAt: overrides.createdAt ?? '2026-12-20T10:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-12-20T10:00:00.000Z',
    author: overrides.author ?? {
      id: `user-${overrides.id}`,
      fullName: `User ${overrides.id}`,
      displayName: `User ${overrides.id}`,
      handle: null,
      avatarUrl: null,
      isMessageAuthor: false,
    },
    replyTo: overrides.replyTo ?? null,
    likesCount: overrides.likesCount ?? 0,
    likedByMe: overrides.likedByMe ?? false,
    directReplyCount: overrides.directReplyCount ?? 0,
    canDelete: overrides.canDelete ?? false,
  }
}

test('visual level caps at 3 levels (0, 1, 2) for A-B-C-D chain and shows @mention at depth >= 2', () => {
  const A = makeComment({ id: 'a', depth: 0 })
  const B = makeComment({ id: 'b', depth: 1, parentCommentId: 'a', rootCommentId: 'a', replyTo: { id: 'ua', fullName: 'A' } })
  const C = makeComment({ id: 'c', depth: 2, parentCommentId: 'b', rootCommentId: 'a', replyTo: { id: 'ub', fullName: 'B' } })
  const D = makeComment({ id: 'd', depth: 3, parentCommentId: 'c', rootCommentId: 'a', replyTo: { id: 'uc', fullName: 'C' } })

  assert.equal(getVisualCommentLevel(A.depth), 0)
  assert.equal(getVisualCommentLevel(B.depth), 1)
  assert.equal(getVisualCommentLevel(C.depth), 2)
  assert.equal(getVisualCommentLevel(D.depth), 2)
  assert.equal(D.parentCommentId, 'c')

  assert.equal(shouldShowReplyMention(A), false)
  assert.equal(shouldShowReplyMention(B), false)
  assert.equal(shouldShowReplyMention(C), true)
  assert.equal(shouldShowReplyMention(D), true)
})

test('mergeCommentsById deduplicates realtime echoes and preserves local likedByMe', () => {
  const existing = [
    makeComment({ id: '1', content: 'old', likesCount: 2, likedByMe: true, canDelete: true }),
    makeComment({ id: '2', content: 'second', likesCount: 0, likedByMe: false }),
  ]
  const incoming = [
    makeComment({ id: '1', content: 'old', likesCount: 3, likedByMe: false, canDelete: false }),
    makeComment({ id: '3', content: 'new root' }),
  ]
  const merged = mergeCommentsById(existing, incoming, 'prepend-new')
  assert.deepEqual(merged.map((c) => c.id), ['3', '1', '2'])
  assert.equal(merged[1].likesCount, 3)
  assert.equal(merged[1].likedByMe, true)
  assert.equal(merged[1].canDelete, true)
})

test('replying to C when branch had unloaded pages opens C branch and appends D without losing unloaded count', () => {
  const A = makeComment({ id: 'a', depth: 0, directReplyCount: 1 })
  const B = makeComment({ id: 'b', depth: 1, parentCommentId: 'a', rootCommentId: 'a', directReplyCount: 1 })
  const C = makeComment({ id: 'c', depth: 2, parentCommentId: 'b', rootCommentId: 'a', directReplyCount: 3 })
  const D = makeComment({ id: 'd', depth: 3, parentCommentId: 'c', rootCommentId: 'a', replyTo: { id: 'uc', fullName: 'C' } })

  let state = createEmptyThreadState(6)
  state = {
    ...state,
    roots: [A],
    branches: {
      a: { ...createEmptyBranchState(), items: [B], hasLoadedOnce: true, isExpanded: true },
      b: { ...createEmptyBranchState(), items: [C], hasLoadedOnce: true, isExpanded: true },
    },
  }

  state = applyCreatedCommentToState(state, D, {
    totalCount: 7,
    parentDirectReplyCount: 4,
    autoExpandBranch: true,
    fromCurrentUser: true,
  })

  assert.equal(state.totalCount, 7)
  assert.equal(state.branches.b.items[0].directReplyCount, 4)
  assert.equal(state.branches.c.isExpanded, true)
  assert.deepEqual(state.branches.c.items.map((c) => c.id), ['d'])
  assert.equal(countUnloadedReplies(state.branches.b.items[0], state.branches.c), 3)

  // Receiving realtime echo of D must not duplicate it
  state = applyCreatedCommentToState(state, D, {
    totalCount: 7,
    parentDirectReplyCount: 4,
    autoExpandBranch: false,
  })
  assert.deepEqual(state.branches.c.items.map((c) => c.id), ['d'])
})

test('branches keep independent expand/collapse state and like/delete updates stay accurate', () => {
  const r1 = makeComment({ id: 'r1', directReplyCount: 2 })
  const r2 = makeComment({ id: 'r2', directReplyCount: 1 })
  const reply1 = makeComment({ id: 'rep1', depth: 1, parentCommentId: 'r1', rootCommentId: 'r1' })

  let state = createEmptyThreadState(5)
  state = {
    ...state,
    roots: [r1, r2],
    branches: {
      r1: { ...createEmptyBranchState(), items: [reply1], hasLoadedOnce: true, isExpanded: true },
      r2: { ...createEmptyBranchState(), isExpanded: false },
    },
  }

  state = applyLikeUpdateToState(state, 'rep1', 5, { likedByMe: true })
  assert.equal(state.branches.r1.items[0].likesCount, 5)
  assert.equal(state.branches.r1.items[0].likedByMe, true)
  assert.equal(state.branches.r2.isExpanded, false)

  // Another user's realtime like updates count without clobbering my likedByMe
  state = applyLikeUpdateToState(state, 'rep1', 6)
  assert.equal(state.branches.r1.items[0].likesCount, 6)
  assert.equal(state.branches.r1.items[0].likedByMe, true)

  state = applyDeletedCommentsToState(state, ['rep1'], {
    totalCount: 4,
    parentCommentId: 'r1',
    parentDirectReplyCount: 1,
  })
  assert.equal(state.totalCount, 4)
  assert.equal(state.branches.r1.items.length, 0)
  assert.equal(state.roots[0].directReplyCount, 1)
})
