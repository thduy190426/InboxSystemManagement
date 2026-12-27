const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')

// Replace dependencies before import: no real pool, socket, settings or logger I/O.
function replaceModule(path, exports) {
  const id = require.resolve(path)
  require.cache[id] = { id, filename: id, loaded: true, exports }
}

let state
function permissionResult() {
  const viewer = state.viewer
  const isOwner = String(viewer.id) === String(state.note.user_id)
  const authorEligible = state.author.active && !state.author.deleted
  const roleEligible = !['admin', 'owner'].includes(state.author.role) || isOwner ||
    ['admin', 'owner'].includes(viewer.role) || state.friendFromViewer
  const inAudience = isOwner || (state.note.privacy === 'friends'
    ? state.friendFromViewer || state.friendFromAuthor
    : state.note.privacy === 'close_friends' && state.closeFriend)
  return Number(authorEligible && roleEligible && !state.blockedByAuthor && !state.blockedByViewer && inAudience)
}
const pool = {
  execute: async (sql) => {
    assert.match(sql, /^\s*CREATE TABLE IF NOT EXISTS user_notes/)
    return [[], []]
  },
  query: async (sql, params) => {
    state.calls.push({ sql, params })
    if (sql.includes('FROM user_notes n')) {
      if (state.lookupError) throw state.lookupError
      const access = Object.hasOwn(state, 'permissionOverride') ? state.permissionOverride : state.note && permissionResult()
      return [state.note ? [{ ...state.note, can_access: access }] : [], []]
    }
    if (sql.includes('FROM conversations c')) return [state.existing ? [{ id: 70 }] : [], []]
    if (sql.includes('INSERT INTO conversations')) return [{ insertId: 70 }, []]
    if (sql.includes('INSERT INTO conversation_participants')) return [{ affectedRows: 2 }, []]
    if (sql.includes('INSERT INTO messages')) return [{ insertId: 80 }, []]
    if (sql.includes('UPDATE conversation_participants')) return [{ affectedRows: 2 }, []]
    if (sql.includes('UPDATE conversations')) return [{ affectedRows: 1 }, []]
    if (sql.includes('INSERT INTO notifications')) return [{ insertId: 90 }, []]
    throw new Error(`Unexpected mocked query: ${sql}`)
  },
}
replaceModule('../src/config/db', { pool })
replaceModule('../src/realtime/socket', { getIO: () => null, emitToUsers: () => assert.fail('unexpected emit') })
replaceModule('../src/services/platformSettings.service', {
  applyTextModeration: async (text) => {
    state.moderations.push(text)
    return state.moderation || { text, blocked: false }
  },
})
replaceModule('../src/services/push.service', { sendWebPushToUsers: async () => undefined })
replaceModule('../src/utils/logger', { debug() {}, warn() {} })
const controller = require('../src/controllers/core/note.controller')

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
}
function request(user = { id: 21, role: 'user' }) {
  return { user, params: { id: 'note-fixture' }, body: { message: 'Test reply' } }
}
async function reply(req = request()) {
  const res = response()
  state.viewer = req.user
  await controller.replyToNote(req, res, (error) => { throw error })
  return res
}
function assertNoChatAccess() {
  assert.equal(state.calls.filter(({ sql }) => /\b(conversations|conversation_participants|messages)\b/.test(sql)).length, 0)
}

beforeEach(() => {
  state = {
    // Fixtures model the SQL result; SQL structure/bindings are checked separately.
    note: { id: 'note-fixture', user_id: 42, content: 'Fixture note', privacy: 'friends' },
    author: { active: true, deleted: false, role: 'user' }, viewer: { id: 21, role: 'user' },
    friendFromViewer: true, friendFromAuthor: false, closeFriend: false,
    blockedByAuthor: false, blockedByViewer: false,
    calls: [], moderations: [], existing: false,
  }
})

describe('P0 Note reply permission gate', () => {
  for (const [scenario, setup] of [
    ['friends note outside accepted audience', () => { state.friendFromViewer = false }],
    ['close-friends note outside author close-friends list', () => { state.note.privacy = 'close_friends' }],
    ['accepted friend blocked by author', () => { state.blockedByAuthor = true }],
    ['author blocked by sender', () => { state.blockedByViewer = true }],
    ['inactive author', () => { state.author.active = false }],
    ['deleted author', () => { state.author.deleted = true }],
    ['privileged author without directed accepted contact', () => {
      state.author.role = 'admin'
      state.friendFromViewer = false
      state.friendFromAuthor = true
    }],
    ['privileged viewer without note audience membership', () => {
      state.viewer.role = 'admin'
      state.friendFromViewer = false
    }],
  ]) {
    it(`denies ${scenario} before moderation or any chat access`, async () => {
      setup()
      const res = await reply(request(state.viewer))
      assert.equal(res.statusCode, 403)
      assert.equal(res.body.success, false)
      assertNoChatAccess()
      assert.deepEqual(state.moderations, [])
    })
  }

  it('fails closed for a missing/NULL permission result', async () => {
    state.permissionOverride = null
    const res = await reply()
    assert.equal(res.statusCode, 403)
    assertNoChatAccess()
  })

  for (const scenario of ['accepted friend', 'close-friends member without a general contact']) {
    it(`allows an eligible ${scenario} and creates the expected direct reply`, async () => {
      if (scenario.startsWith('close-friends')) {
        state.note.privacy = 'close_friends'
        state.friendFromViewer = false
        state.closeFriend = true
      }
      const res = await reply()
      assert.equal(res.statusCode, 200)
      assert.deepEqual(res.body, { success: true, data: { conversationId: 70, messageId: 80 } })
      const writes = state.calls.filter(({ sql }) => /^\s*(INSERT|UPDATE)/.test(sql))
      assert.equal(writes.length, 4)
      assert.match(writes[2].sql, /INSERT INTO messages/)
      assert.equal(writes[2].params[3], '[Note Reply "Fixture note"]: Test reply')
      assert.ok(state.calls[0].sql.includes('FROM user_notes n'))
      assert.deepEqual(state.moderations, ['Test reply'])
    })
  }

  it('reuses an existing direct conversation after permission succeeds', async () => {
    state.existing = true
    const res = await reply()
    assert.equal(res.statusCode, 200)
    assert.equal(state.calls.filter(({ sql }) => /INSERT INTO conversations|INSERT INTO conversation_participants/.test(sql)).length, 0)
    assert.equal(state.calls.filter(({ sql }) => /INSERT INTO messages/.test(sql)).length, 1)
  })

  it('preserves self-reply rejection even when eligibility would deny', async () => {
    state.note.user_id = '21'
    state.author.active = false
    const res = await reply()
    assert.equal(res.statusCode, 400)
    assertNoChatAccess()
    assert.deepEqual(state.moderations, [])
  })

  it('preserves missing/expired note rejection', async () => {
    state.note = null
    const res = await reply()
    assert.equal(res.statusCode, 404)
    assertNoChatAccess()
    assert.match(state.calls[0].sql, /n\.expires_at > NOW\(\)/)
  })

  it('rejects empty replies without looking up a note or writing', async () => {
    const req = request()
    req.body.message = '  '
    const res = await reply(req)
    assert.equal(res.statusCode, 400)
    assert.deepEqual(state.calls, [])
  })

  it('preserves moderation rejection after permission and before chat writes', async () => {
    state.moderation = { blocked: true, reason: 'Fixture moderation rule' }
    const res = await reply()
    assert.equal(res.statusCode, 422)
    assertNoChatAccess()
  })

  it('propagates permission lookup errors without chat access', async () => {
    state.lookupError = new Error('Fixture lookup failure')
    await assert.rejects(reply(), state.lookupError)
    assertNoChatAccess()
  })

  it('uses the exact list visibility predicate and correctly ordered viewer bindings for replies', async () => {
    const viewer = { id: 21, role: 'user' }
    const listRes = response()
    await controller.getActiveNotes({ user: viewer }, listRes, (error) => { throw error })
    await reply(request(viewer))
    const [listQuery, replyQuery] = state.calls
    const listPredicate = listQuery.sql.match(/WHERE\s+([\s\S]+)\s+ORDER BY n\.created_at DESC/)[1].trim()
    assert.ok(replyQuery.sql.includes(`(${listPredicate}) AS can_access`))
    const expected = [0, 21, 21, 21, 21, 21, 21, 21, 21]
    assert.deepEqual(listQuery.params, expected)
    assert.deepEqual(replyQuery.params, [...expected, 'note-fixture'])
    assert.equal((listPredicate.match(/\?/g) || []).length, expected.length)
    for (const pattern of [
      /u\.is_active = 1/, /u\.deleted_at IS NULL/, /u\.role NOT IN/,
      /ac\.owner_user_id = \? AND ac\.contact_user_id = u\.id AND ac\.status = 'accepted'/,
      /blk\.owner_user_id = \? AND blk\.contact_user_id = n\.user_id/,
      /blk\.owner_user_id = n\.user_id AND blk\.contact_user_id = \?/,
      /blk\.status = 'blocked'/, /n\.user_id = \?/,
      /n\.privacy = 'close_friends'/, /scf\.user_id = n\.user_id AND scf\.friend_id = \?/,
      /n\.privacy = 'friends'/, /c\.status = 'accepted'/,
      /c\.owner_user_id = \? AND c\.contact_user_id = n\.user_id/,
      /c\.owner_user_id = n\.user_id AND c\.contact_user_id = \?/,
    ]) assert.match(listPredicate, pattern)
  })

  it('binds privileged viewer eligibility first without bypassing audience/block checks', async () => {
    await reply(request({ id: 21, role: 'admin' }))
    assert.deepEqual(state.calls[0].params, [1, 21, 21, 21, 21, 21, 21, 21, 21, 'note-fixture'])
  })
})
