const test = require('node:test')
const assert = require('node:assert/strict')
const {
  ROOT_DEFAULT_LIMIT,
  REPLY_DEFAULT_LIMIT,
  MAX_PAGE_LIMIT,
  parsePageLimit,
  isValidCommentId,
  mapCommentRow,
  listMessageComments,
  createMessageComment,
  toggleMessageCommentLike,
  deleteMessageComment,
} = require('../src/controllers/core/messageComment.controller')
const { pool } = require('../src/config/db')
const schemaReadiness = require('../src/services/schemaReadiness.service')
const platformSettings = require('../src/services/platformSettings.service')

function createMockResponse() {
  return {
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
}

test('parsePageLimit and isValidCommentId enforce safe bounds and UUID format', () => {
  assert.equal(parsePageLimit(undefined, ROOT_DEFAULT_LIMIT), 10)
  assert.equal(parsePageLimit(undefined, REPLY_DEFAULT_LIMIT), 5)
  assert.equal(parsePageLimit('0', 10), 10)
  assert.equal(parsePageLimit('-3', 5), 5)
  assert.equal(parsePageLimit('999', 10), MAX_PAGE_LIMIT)
  assert.equal(parsePageLimit('7', 10), 7)

  assert.equal(isValidCommentId('11111111-1111-4111-8111-111111111111'), true)
  assert.equal(isValidCommentId('not-a-uuid'), false)
  assert.equal(isValidCommentId(''), false)
})

test('mapCommentRow sets author badge, replyTo mention metadata, and permissions', () => {
  const row = {
    id: '44444444-4444-4444-8444-444444444444',
    conversation_id: 10,
    message_id: 100,
    user_id: 2,
    parent_comment_id: '33333333-3333-4333-8333-333333333333',
    root_comment_id: '11111111-1111-4111-8111-111111111111',
    depth: 3,
    content: 'Phản hồi D cho C',
    created_at: '2026-12-20T05:00:00.000Z',
    updated_at: '2026-12-20T05:00:00.000Z',
    author_public_id: 'pub-2',
    author_full_name: 'Người Hai',
    author_display_name: 'Hai',
    author_handle: 'hai',
    author_avatar_url: null,
    reply_to_user_public_id: 'pub-3',
    reply_to_full_name: 'Người Ba',
    reply_to_display_name: 'Ba',
    reply_to_handle: 'ba',
  }

  const mapped = mapCommentRow(row, {
    currentUserId: 9,
    messageSenderId: 2,
    canModerateConversation: false,
    likesByComment: { [row.id]: { count: 4, likedByMe: true } },
    directRepliesByComment: { [row.id]: 2 },
  })

  assert.equal(mapped.depth, 3)
  assert.equal(mapped.parentCommentId, '33333333-3333-4333-8333-333333333333')
  assert.equal(mapped.author.isMessageAuthor, true)
  assert.equal(mapped.replyTo.fullName, 'Ba')
  assert.equal(mapped.likesCount, 4)
  assert.equal(mapped.likedByMe, true)
  assert.equal(mapped.directReplyCount, 2)
  assert.equal(mapped.canDelete, false)
})

test('outsider cannot list or create comments on conversation they are not part of', async (t) => {
  const origReady = schemaReadiness.assertSchemaReady
  const origGetConn = pool.getConnection
  t.after(() => {
    schemaReadiness.assertSchemaReady = origReady
    pool.getConnection = origGetConn
  })

  const fakeConn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      if (sql.includes('FROM conversation_participants')) return [[]]
      return [[]]
    },
  }
  schemaReadiness.assertSchemaReady = async () => {}
  pool.getConnection = async () => fakeConn

  const getRes = createMockResponse()
  await listMessageComments(
    { user: { id: 99, role: 'user' }, params: { conversationId: '10', messageId: '100' }, query: {} },
    getRes,
    (err) => { throw err },
  )
  assert.equal(getRes.statusCode, 404)
  assert.equal(getRes.body.code, 'CONVERSATION_NOT_FOUND')

  const postRes = createMockResponse()
  await createMessageComment(
    {
      user: { id: 99, role: 'user' },
      params: { conversationId: '10', messageId: '100' },
      body: { content: 'Xin chào' },
    },
    postRes,
    (err) => { throw err },
  )
  assert.equal(postRes.statusCode, 404)
  assert.equal(postRes.body.code, 'CONVERSATION_NOT_FOUND')
})

test('createMessageComment rejects empty content and parent comment belonging to another message', async (t) => {
  const origReady = schemaReadiness.assertSchemaReady
  const origGetConn = pool.getConnection
  t.after(() => {
    schemaReadiness.assertSchemaReady = origReady
    pool.getConnection = origGetConn
  })
  schemaReadiness.assertSchemaReady = async () => {}

  const parentId = '22222222-2222-4222-8222-222222222222'
  let rolledBack = false
  const fakeConn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() { rolledBack = true },
    release() {},
    async execute(sql) {
      if (sql.includes('FROM conversation_participants')) return [[{ id: 1, role: 'member' }]]
      if (sql.includes('FROM messages m')) {
        return [[{ id: 100, conversation_id: 10, sender_id: 2, type: 'text', is_e2ee: 0, conversation_type: 'direct', created_at: '2026-12-20T00:00:00Z', cleared_at: null, hidden_entry_id: null }]]
      }
      if (sql.includes('FROM conversations') && sql.includes('contacts')) return [[]]
      if (sql.includes('FROM conversations') && sql.includes('users')) return [[]]
      if (sql.includes('FROM message_comments') && sql.includes('WHERE id = ?')) {
        return [[{ id: parentId, conversation_id: 10, message_id: 999, user_id: 2, root_comment_id: null, depth: 0, deleted_at: null }]]
      }
      return [[]]
    },
  }
  pool.getConnection = async () => fakeConn

  // Empty comment rejected
  const emptyRes = createMockResponse()
  await createMessageComment(
    { user: { id: 2, role: 'user' }, params: { conversationId: '10', messageId: '100' }, body: { content: '   ' } },
    emptyRes,
    (err) => { throw err },
  )
  assert.equal(emptyRes.statusCode, 422)
  assert.equal(emptyRes.body.code, 'EMPTY_COMMENT')

  // Wrong parent message rejected
  const mismatchRes = createMockResponse()
  await createMessageComment(
    {
      user: { id: 2, role: 'user' },
      params: { conversationId: '10', messageId: '100' },
      body: { content: 'Trả lời nhầm tin nhắn', parentCommentId: parentId },
    },
    mismatchRes,
    (err) => { throw err },
  )
  assert.equal(mismatchRes.statusCode, 422)
  assert.equal(mismatchRes.body.code, 'PARENT_MESSAGE_MISMATCH')
  assert.equal(rolledBack, true)
})

test('E2EE messages reject comments with 422', async (t) => {
  const origReady = schemaReadiness.assertSchemaReady
  const origGetConn = pool.getConnection
  t.after(() => {
    schemaReadiness.assertSchemaReady = origReady
    pool.getConnection = origGetConn
  })
  schemaReadiness.assertSchemaReady = async () => {}

  const fakeConn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      if (sql.includes('FROM conversation_participants')) return [[{ id: 1, role: 'member' }]]
      if (sql.includes('FROM messages m')) {
        return [[{ id: 101, conversation_id: 11, sender_id: 2, type: 'text', is_e2ee: 1, conversation_type: 'secret', created_at: '2026-12-20T00:00:00Z', cleared_at: null, hidden_entry_id: null }]]
      }
      return [[]]
    },
  }
  pool.getConnection = async () => fakeConn

  const res = createMockResponse()
  await listMessageComments(
    { user: { id: 2, role: 'user' }, params: { conversationId: '11', messageId: '101' }, query: {} },
    res,
    (err) => { throw err },
  )
  assert.equal(res.statusCode, 422)
  assert.equal(res.body.code, 'E2EE_COMMENTS_UNSUPPORTED')
})

test('non-author member cannot delete another user comment, author can delete own', async (t) => {
  const origReady = schemaReadiness.assertSchemaReady
  const origGetConn = pool.getConnection
  t.after(() => {
    schemaReadiness.assertSchemaReady = origReady
    pool.getConnection = origGetConn
  })
  schemaReadiness.assertSchemaReady = async () => {}

  const commentId = '55555555-5555-4555-8555-555555555555'
  const fakeConn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      if (sql.includes('FROM conversation_participants') && sql.includes('SELECT id, role')) return [[{ id: 1, role: 'member' }]]
      if (sql.includes('FROM messages m')) {
        return [[{ id: 100, conversation_id: 10, sender_id: 2, type: 'text', is_e2ee: 0, conversation_type: 'group', created_at: '2026-12-20T00:00:00Z', cleared_at: null, hidden_entry_id: null }]]
      }
      if (sql.includes('FROM message_comments') && sql.includes('WHERE id = ?')) {
        return [[{ id: commentId, conversation_id: 10, message_id: 100, user_id: 2, parent_comment_id: null, deleted_at: null }]]
      }
      if (sql.includes('WHERE parent_comment_id IN')) return [[]]
      if (sql.includes('SELECT COUNT(*) AS total')) return [[{ total: 0 }]]
      if (sql.includes('FROM conversation_participants cp')) return [[{ user_id: 2, public_id: 'p2' }]]
      return [[]]
    },
  }
  pool.getConnection = async () => fakeConn

  const forbiddenRes = createMockResponse()
  await deleteMessageComment(
    { user: { id: 3, role: 'user' }, params: { conversationId: '10', messageId: '100', commentId } },
    forbiddenRes,
    (err) => { throw err },
  )
  assert.equal(forbiddenRes.statusCode, 403)
  assert.equal(forbiddenRes.body.code, 'FORBIDDEN')

  const okRes = createMockResponse()
  await deleteMessageComment(
    { user: { id: 2, role: 'user' }, params: { conversationId: '10', messageId: '100', commentId } },
    okRes,
    (err) => { throw err },
  )
  assert.equal(okRes.statusCode, 200)
  assert.equal(okRes.body.success, true)
  assert.deepEqual(okRes.body.deletedCommentIds, [commentId])
})
