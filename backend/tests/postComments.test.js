const test = require('node:test')
const assert = require('node:assert/strict')
const {
  ROOT_DEFAULT_LIMIT,
  REPLY_DEFAULT_LIMIT,
  MAX_PAGE_LIMIT,
  parsePageLimit,
  isValidCommentId,
  mapPostCommentRow,
} = require('../src/controllers/core/postComment.controller')

test('post comment parsePageLimit and isValidCommentId enforce defaults and UUID format', () => {
  assert.equal(parsePageLimit(undefined, ROOT_DEFAULT_LIMIT), 10)
  assert.equal(parsePageLimit(undefined, REPLY_DEFAULT_LIMIT), 5)
  assert.equal(parsePageLimit('0', 10), 10)
  assert.equal(parsePageLimit('999', 10), MAX_PAGE_LIMIT)
  assert.equal(parsePageLimit('4', 5), 4)

  assert.equal(isValidCommentId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), true)
  assert.equal(isValidCommentId('bad-id'), false)
})

test('mapPostCommentRow maps author badge, replyTo mention, likes, and permissions', () => {
  const row = {
    id: '44444444-4444-4444-8444-444444444444',
    post_id: 'post-1',
    user_id: 4,
    parent_comment_id: '33333333-3333-4333-8333-333333333333',
    root_comment_id: '11111111-1111-4111-8111-111111111111',
    depth: 3,
    content: 'Cổng phía hồ phải không?',
    created_at: '2026-12-20T07:00:00.000Z',
    updated_at: '2026-12-20T07:00:00.000Z',
    user_public_id: 'pub-4',
    full_name: 'Tuấn Huy',
    display_name: 'Tuấn Huy',
    avatar_url: null,
    handle: 'tuanhuy',
    reply_to_user_public_id: 'pub-5',
    reply_to_full_name: 'Mai Anh',
    reply_to_display_name: 'Mai Anh',
    reply_to_handle: 'maianh',
  }

  const mapped = mapPostCommentRow(row, {
    currentUserId: 9,
    postAuthorId: 4,
    isAdmin: false,
    likesByComment: { [row.id]: { count: 2, likedByMe: true } },
    directRepliesByComment: { [row.id]: 1 },
  })
  assert.equal(mapped.depth, 3)
  assert.equal(mapped.parentCommentId, '33333333-3333-4333-8333-333333333333')
  assert.equal(mapped.isPostAuthor, true)
  assert.equal(mapped.replyTo.fullName, 'Mai Anh')
  assert.equal(mapped.likesCount, 2)
  assert.equal(mapped.likedByMe, true)
  assert.equal(mapped.directReplyCount, 1)
  assert.equal(mapped.canEdit, false)
  assert.equal(mapped.canDelete, false)

  const asPostAuthor = mapPostCommentRow(row, { currentUserId: 4, postAuthorId: 4 })
  assert.equal(asPostAuthor.canEdit, true)
  assert.equal(asPostAuthor.canDelete, true)
})
