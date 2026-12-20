import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyCreatedPostComment,
  applyDeletedPostComments,
  countUnloadedPostReplies,
  createEmptyPostBranchState,
  createEmptyPostThreadState,
  getPostCommentVisualLevel,
  mergePostCommentsById,
  shouldShowPostReplyMention,
} from '../src/utils/postComments.ts'
import type { PostComment } from '../src/types/timeline.ts'

function makePostComment(overrides: Partial<PostComment> & { id: string }): PostComment {
  return {
    id: overrides.id,
    postId: overrides.postId ?? 'post-1',
    parentCommentId: overrides.parentCommentId ?? null,
    rootCommentId: overrides.rootCommentId ?? null,
    depth: overrides.depth ?? 0,
    userId: overrides.userId ?? `u-${overrides.id}`,
    userName: overrides.userName ?? `User ${overrides.id}`,
    userAvatar: overrides.userAvatar ?? null,
    userHandle: overrides.userHandle ?? null,
    isPostAuthor: overrides.isPostAuthor ?? false,
    replyTo: overrides.replyTo ?? null,
    content: overrides.content ?? `Comment ${overrides.id}`,
    likesCount: overrides.likesCount ?? 0,
    likedByMe: overrides.likedByMe ?? false,
    directReplyCount: overrides.directReplyCount ?? 0,
    canEdit: overrides.canEdit ?? false,
    canDelete: overrides.canDelete ?? false,
    createdAt: overrides.createdAt ?? '2026-12-20T07:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-12-20T07:00:00.000Z',
  }
}

test('post comment visual depth caps at 3 levels and shows mention at depth >= 2', () => {
  const A = makePostComment({ id: 'a', depth: 0 })
  const B = makePostComment({ id: 'b', depth: 1, parentCommentId: 'a', rootCommentId: 'a', replyTo: { id: 'ua', fullName: 'Mai Anh' } })
  const C = makePostComment({ id: 'c', depth: 2, parentCommentId: 'b', rootCommentId: 'a', replyTo: { id: 'ub', fullName: 'Tuấn Huy' } })
  const D = makePostComment({ id: 'd', depth: 3, parentCommentId: 'c', rootCommentId: 'a', replyTo: { id: 'uc', fullName: 'Quốc Bảo' } })

  assert.equal(getPostCommentVisualLevel(A.depth), 0)
  assert.equal(getPostCommentVisualLevel(B.depth), 1)
  assert.equal(getPostCommentVisualLevel(C.depth), 2)
  assert.equal(getPostCommentVisualLevel(D.depth), 2)
  assert.equal(D.parentCommentId, 'c')
  assert.equal(shouldShowPostReplyMention(A), false)
  assert.equal(shouldShowPostReplyMention(B), false)
  assert.equal(shouldShowPostReplyMention(C), true)
  assert.equal(shouldShowPostReplyMention(D), true)
})

test('applyCreatedPostComment opens target branch and keeps unloaded count accurate', () => {
  const A = makePostComment({ id: 'a', depth: 0, directReplyCount: 1 })
  const B = makePostComment({ id: 'b', depth: 1, parentCommentId: 'a', rootCommentId: 'a', directReplyCount: 3 })
  const C = makePostComment({ id: 'c', depth: 2, parentCommentId: 'b', rootCommentId: 'a', replyTo: { id: 'ub', fullName: 'B' } })

  let state = createEmptyPostThreadState(5)
  state = {
    ...state,
    roots: [A],
    branches: {
      a: { ...createEmptyPostBranchState(), items: [B], hasLoadedOnce: true, isExpanded: true },
    },
  }

  state = applyCreatedPostComment(state, C, {
    totalCount: 6,
    parentDirectReplyCount: 4,
    autoExpandBranch: true,
  })
  assert.equal(state.totalCount, 6)
  assert.equal(state.branches.b.isExpanded, true)
  assert.deepEqual(state.branches.b.items.map((c) => c.id), ['c'])
  assert.equal(countUnloadedPostReplies(state.branches.a.items[0], state.branches.b), 3)

  // Dedupe same comment id
  state = applyCreatedPostComment(state, C, { totalCount: 6, parentDirectReplyCount: 4 })
  assert.deepEqual(state.branches.b.items.map((c) => c.id), ['c'])
})

test('mergePostCommentsById prepends fetched oldest replies before locally added new reply', () => {
  const localNew = makePostComment({ id: 'c4', depth: 1, parentCommentId: 'a' })
  const fetched = [
    makePostComment({ id: 'c1', depth: 1, parentCommentId: 'a' }),
    makePostComment({ id: 'c2', depth: 1, parentCommentId: 'a' }),
  ]
  const merged = mergePostCommentsById(fetched, [localNew], 'append')
  assert.deepEqual(merged.map((c) => c.id), ['c1', 'c2', 'c4'])
})

test('applyDeletedPostComments removes subtree and updates parent directReplyCount', () => {
  const A = makePostComment({ id: 'a', directReplyCount: 2 })
  const B = makePostComment({ id: 'b', depth: 1, parentCommentId: 'a', rootCommentId: 'a' })
  const C = makePostComment({ id: 'c', depth: 2, parentCommentId: 'b', rootCommentId: 'a' })
  let state = createEmptyPostThreadState(4)
  state = {
    ...state,
    roots: [A],
    branches: {
      a: { ...createEmptyPostBranchState(), items: [B], hasLoadedOnce: true, isExpanded: true },
      b: { ...createEmptyPostBranchState(), items: [C], hasLoadedOnce: true, isExpanded: true },
    },
  }
  state = applyDeletedPostComments(state, ['b', 'c'], {
    totalCount: 2,
    parentCommentId: 'a',
    parentDirectReplyCount: 1,
  })
  assert.equal(state.totalCount, 2)
  assert.equal(state.roots[0].directReplyCount, 1)
  assert.equal(state.branches.a.items.length, 0)
  assert.equal(state.branches.b, undefined)
})
