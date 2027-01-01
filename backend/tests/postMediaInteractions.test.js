const test = require('node:test')
const assert = require('node:assert/strict')
const {
  createPostMediaInteractionController,
  parsePositiveIntId,
} = require('../src/controllers/core/postMediaInteraction.controller')

const VALID_POST_ID = '11111111-1111-4111-8111-111111111111'
const VALID_COMMENT_ID = '22222222-2222-4222-8222-222222222222'

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
  return res
}

function createDeps(overrides = {}) {
  return {
    ensureTimelineSchema: async () => {},
    ensureUserProfileColumns: async () => {},
    assertTargetUserAccess: async () => ({ allowed: true }),
    canViewPost: async () => true,
    applyTextModeration: async (text) => ({ text, blocked: false }),
    resolveVerifiedBadge: () => false,
    emitToUsers: () => {},
    sendWebPushToUsers: async () => {},
    ...overrides,
  }
}

test('parsePositiveIntId accepts positive integers and rejects invalid inputs', () => {
  assert.equal(parsePositiveIntId('42'), 42)
  assert.equal(parsePositiveIntId(7), 7)
  assert.equal(parsePositiveIntId('0'), null)
  assert.equal(parsePositiveIntId('-5'), null)
  assert.equal(parsePositiveIntId('abc'), null)
  assert.equal(parsePositiveIntId('12.5'), null)
})

test('resolveAccessiblePostMedia returns 404 for deleted/missing post or mismatched media', async () => {
  const missingPool = {
    query: async () => [[]],
    execute: async () => [[]],
  }
  const ctrlMissing = createPostMediaInteractionController(createDeps({ pool: missingPool }))
  const notFound = await ctrlMissing.resolveAccessiblePostMedia(
    { id: 10, role: 'user' },
    VALID_POST_ID,
    '5',
  )
  assert.equal(notFound.ok, false)
  assert.equal(notFound.statusCode, 404)
  assert.equal(notFound.code, 'POST_NOT_FOUND')

  let queryCount = 0
  const mismatchedMediaPool = {
    query: async () => {
      queryCount += 1
      if (queryCount === 1) {
        return [[{ id: VALID_POST_ID, user_id: 20, privacy: 'public', deleted_at: null, author_role: 'user' }]]
      }
      return [[]]
    },
    execute: async () => [[]],
  }
  const ctrlMismatch = createPostMediaInteractionController(createDeps({ pool: mismatchedMediaPool }))
  const mediaMissing = await ctrlMismatch.resolveAccessiblePostMedia(
    { id: 10, role: 'user' },
    VALID_POST_ID,
    '999',
  )
  assert.equal(mediaMissing.ok, false)
  assert.equal(mediaMissing.statusCode, 404)
  assert.equal(mediaMissing.code, 'MEDIA_NOT_FOUND')
})

test('resolveAccessiblePostMedia returns 403 when post privacy denies viewer', async () => {
  const pool = {
    query: async () => [
      [{ id: VALID_POST_ID, user_id: 20, privacy: 'only_me', deleted_at: null, author_role: 'user' }],
    ],
    execute: async () => [[]],
  }
  const ctrl = createPostMediaInteractionController(
    createDeps({
      pool,
      canViewPost: async () => false,
    }),
  )
  const denied = await ctrl.resolveAccessiblePostMedia(
    { id: 10, role: 'user' },
    VALID_POST_ID,
    '5',
  )
  assert.equal(denied.ok, false)
  assert.equal(denied.statusCode, 403)
  assert.equal(denied.code, 'POST_ACCESS_DENIED')
})

test('togglePostMediaReaction inserts, updates, toggles off, and rejects invalid reaction types', async () => {
  const likes = []
  const pool = {
    query: async (rawSql, params) => {
      const sql = rawSql.trim()
      if (sql.includes('FROM profile_posts p')) {
        return [[{ id: VALID_POST_ID, user_id: 20, content: 'Album', privacy: 'public', deleted_at: null, author_role: 'user' }]]
      }
      if (/FROM profile_post_media\b/.test(sql)) {
        return [[{ id: 5, post_id: VALID_POST_ID, media_type: 'image', order_index: 0 }]]
      }
      if (sql.startsWith('SELECT id, reaction FROM profile_post_media_likes')) {
        const match = likes.find((l) => l.media_id === params[0] && l.user_id === params[1])
        return [match ? [match] : []]
      }
      if (sql.startsWith('INSERT INTO profile_post_media_likes')) {
        likes.push({ id: likes.length + 1, post_id: params[0], media_id: params[1], user_id: params[2], reaction: params[3] })
        return [{ insertId: likes.length }]
      }
      if (sql.startsWith('UPDATE profile_post_media_likes SET reaction')) {
        const row = likes.find((l) => l.id === params[1])
        if (row) row.reaction = params[0]
        return [{ affectedRows: 1 }]
      }
      if (sql.startsWith('DELETE FROM profile_post_media_likes')) {
        const idx = likes.findIndex((l) => l.id === params[0])
        if (idx >= 0) likes.splice(idx, 1)
        return [{ affectedRows: 1 }]
      }
      if (sql.includes('FROM profile_post_media_likes l')) {
        return [
          likes.map((l) => ({
            ...l,
            created_at: new Date('2026-01-01T00:00:00Z'),
            user_public_id: `u_${l.user_id}`,
            full_name: 'Tester',
            display_name: 'Tester',
            avatar_url: null,
            handle: 'tester',
            user_role: 'user',
            user_verified_badge: 0,
          })),
        ]
      }
      return [[]]
    },
    execute: async () => [[]],
  }

  const ctrl = createPostMediaInteractionController(createDeps({ pool }))
  const baseReq = {
    user: { id: 10, role: 'user', full_name: 'Tester' },
    params: { postId: VALID_POST_ID, mediaId: '5' },
  }

  // Invalid type -> 422
  const resInvalid = createMockRes()
  await ctrl.togglePostMediaReaction({ ...baseReq, body: { type: 'invalid_emoji' } }, resInvalid, (e) => { throw e })
  assert.equal(resInvalid.statusCode, 422)

  // Insert 'like'
  const resLike = createMockRes()
  await ctrl.togglePostMediaReaction({ ...baseReq, body: { type: 'like' } }, resLike, (e) => { throw e })
  assert.equal(resLike.statusCode, 200)
  assert.equal(resLike.body.reactionsCount, 1)
  assert.equal(resLike.body.myReaction, 'like')

  // Switch to 'love'
  const resLove = createMockRes()
  await ctrl.togglePostMediaReaction({ ...baseReq, body: { type: 'love' } }, resLove, (e) => { throw e })
  assert.equal(resLove.body.reactionsCount, 1)
  assert.equal(resLove.body.myReaction, 'love')
  assert.equal(resLove.body.reactionSummary.love, 1)

  // Toggle 'love' off
  const resOff = createMockRes()
  await ctrl.togglePostMediaReaction({ ...baseReq, body: { type: 'love' } }, resOff, (e) => { throw e })
  assert.equal(resOff.body.reactionsCount, 0)
  assert.equal(resOff.body.myReaction, null)
})

test('addPostMediaComment and deletePostMediaComment enforce validation and delete permissions', async () => {
  const comments = []
  const pool = {
    query: async (rawSql, params) => {
      const sql = rawSql.trim()
      if (sql.includes('FROM profile_posts p')) {
        return [[{ id: VALID_POST_ID, user_id: 20, content: 'Album', privacy: 'public', deleted_at: null, author_role: 'user' }]]
      }
      if (/FROM profile_post_media\b/.test(sql)) {
        return [[{ id: 5, post_id: VALID_POST_ID, media_type: 'image', order_index: 0 }]]
      }
      if (sql.startsWith('INSERT INTO profile_post_media_comments')) {
        comments.push({
          id: params[0],
          post_id: params[1],
          media_id: params[2],
          user_id: params[3],
          content: params[4],
          deleted_at: null,
          created_at: new Date('2026-01-01T00:00:00Z'),
          updated_at: new Date('2026-01-01T00:00:00Z'),
        })
        return [{ affectedRows: 1 }]
      }
      if (sql.includes('FROM profile_post_media_comments c')) {
        const match = comments.find((c) => c.id === params[0])
        return [
          match
            ? [
                {
                  ...match,
                  user_public_id: `u_${match.user_id}`,
                  full_name: 'Commenter',
                  display_name: 'Commenter',
                  avatar_url: null,
                  handle: 'commenter',
                  user_role: 'user',
                  user_verified_badge: 0,
                },
              ]
            : [],
        ]
      }
      if (sql.includes('SELECT id, user_id') && sql.includes('FROM profile_post_media_comments')) {
        const match = comments.find((c) => c.id === params[0] && !c.deleted_at)
        return [match ? [match] : []]
      }
      if (sql.startsWith('UPDATE profile_post_media_comments SET deleted_at')) {
        const match = comments.find((c) => c.id === params[0])
        if (match) match.deleted_at = new Date()
        return [{ affectedRows: 1 }]
      }
      if (sql.includes('SELECT COUNT(*) AS total')) {
        const activeCount = comments.filter((c) => !c.deleted_at).length
        return [[{ total: activeCount }]]
      }
      return [[]]
    },
    execute: async () => [[]],
  }

  const ctrl = createPostMediaInteractionController(createDeps({ pool }))

  // Empty comment -> 422
  const resEmpty = createMockRes()
  await ctrl.addPostMediaComment(
    { user: { id: 10, role: 'user' }, params: { postId: VALID_POST_ID, mediaId: '5' }, body: { content: '   ' } },
    resEmpty,
    (e) => { throw e },
  )
  assert.equal(resEmpty.statusCode, 422)

  // Valid comment -> 201
  const resCreate = createMockRes()
  await ctrl.addPostMediaComment(
    {
      user: { id: 10, role: 'user', full_name: 'Commenter' },
      params: { postId: VALID_POST_ID, mediaId: '5' },
      body: { content: 'Ảnh rất đẹp' },
    },
    resCreate,
    (e) => { throw e },
  )
  assert.equal(resCreate.statusCode, 201)
  assert.equal(resCreate.body.commentsCount, 1)
  assert.equal(resCreate.body.comment.canDelete, true)
  const createdId = resCreate.body.comment.id

  // Unrelated user cannot delete -> 403
  const resForbidden = createMockRes()
  await ctrl.deletePostMediaComment(
    {
      user: { id: 99, role: 'user' },
      params: { postId: VALID_POST_ID, mediaId: '5', commentId: createdId },
    },
    resForbidden,
    (e) => { throw e },
  )
  assert.equal(resForbidden.statusCode, 403)

  // Post author can delete -> 200
  const resDelete = createMockRes()
  await ctrl.deletePostMediaComment(
    {
      user: { id: 20, role: 'user' },
      params: { postId: VALID_POST_ID, mediaId: '5', commentId: createdId },
    },
    resDelete,
    (e) => { throw e },
  )
  assert.equal(resDelete.statusCode, 200)
  assert.equal(resDelete.body.success, true)
  assert.equal(resDelete.body.commentsCount, 0)

  // Non-existent comment UUID -> 404
  const resMissing = createMockRes()
  await ctrl.deletePostMediaComment(
    {
      user: { id: 20, role: 'user' },
      params: { postId: VALID_POST_ID, mediaId: '5', commentId: VALID_COMMENT_ID },
    },
    resMissing,
    (e) => { throw e },
  )
  assert.equal(resMissing.statusCode, 404)
})
