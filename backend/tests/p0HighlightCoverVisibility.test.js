const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')

function replaceModule(path, exports) {
  const id = require.resolve(path)
  require.cache[id] = { id, filename: id, loaded: true, exports }
}

let state
const pool = {
  execute: async (sql, params) => {
    // story.controller initializes schema at import; intercept it before loading.
    if (/^\s*(CREATE|ALTER)\b/.test(sql)) return [[], []]
    state.calls.push({ sql, params })
    if (sql.includes('FROM users')) return [state.active ? [{ id: 42, role: state.ownerRole }] : [], []]
    if (sql.includes('FROM contacts')) return [state.friend ? [{ accepted: 1 }] : [], []]
    throw new Error(`Unexpected mocked execute: ${sql}`)
  },
  query: async (sql, params) => {
    if (/^\s*SHOW INDEX/.test(sql)) return [[], []]
    state.calls.push({ sql, params })
    if (/^\s*SELECT 1 FROM contacts/.test(sql)) return [state.blocked ? [{ blocked: 1 }] : [], []]
    if (sql.includes('FROM story_highlights sh')) {
      if (state.lookupError) throw state.lookupError
      if (sql.includes('GROUP BY sh.id')) {
        const visible = visibleItems()
        if (state.viewer !== 42 && visible.length === 0) return [[], []]
        const media = visible.map((s) => s.media_url).filter(Boolean).sort()
        const savedVisible = media.includes(state.highlight.cover_url) ? state.highlight.cover_url : null
        return [[{
          ...state.highlight,
          story_count: visible.length,
          // Model aggregate results; SQL shape/bindings are asserted separately below.
          cover_url: savedVisible || media[0] || null,
        }], []]
      }
      return [state.active ? [{ ...state.highlight, owner_role: state.ownerRole }] : [], []]
    }
    if (sql.includes('FROM story_highlight_items shi')) return [visibleItems(), []]
    throw new Error(`Unexpected mocked query: ${sql}`)
  },
}
replaceModule('../src/config/db', { pool })
replaceModule('../src/config/upload', {})
replaceModule('../src/realtime/socket', { getIO: () => null })
replaceModule('../src/services/push.service', {})
replaceModule('../src/services/mutualFriends.service', {})
replaceModule('../src/services/platformSettings.service', {})
replaceModule('../src/utils/logger', { debug() {}, warn() {} })
const controller = require('../src/controllers/core/story.controller')

function visibleItems() {
  return state.stories.filter((s) => s.user_id === 42 && (
    state.viewer === 42 || s.privacy === 'public' ||
    (s.privacy === 'friends' && state.friend) ||
    (s.privacy === 'close_friends' && state.closeFriend)
  ))
}
function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
}
async function list() {
  const res = response()
  await controller.getHighlights({ user: { id: state.viewer, role: 'user' }, query: { userId: 42 } }, res, (error) => { throw error })
  return res
}
async function detail() {
  const res = response()
  await controller.getHighlightById({ user: { id: state.viewer, role: 'user' }, params: { id: 'highlight-fixture' } }, res, (error) => { throw error })
  return res
}
async function assertCover(expected) {
  const listRes = await list()
  const detailRes = await detail()
  assert.equal(listRes.statusCode, 200)
  assert.equal(detailRes.statusCode, 200)
  assert.equal(listRes.body.data[0].cover_url, expected)
  assert.equal(detailRes.body.data.highlight.cover_url, expected)
  assert.equal(detailRes.body.data.storyGroup.avatar_url, expected || state.highlight.avatar_url)
  assert.deepEqual(detailRes.body.data.storyGroup.items.map((s) => s.id), visibleItems().map((s) => s.id))
  assert.equal(listRes.body.data[0].story_count, visibleItems().length)
  assert.equal(Object.hasOwn(listRes.body.data[0], 'visible_cover_url'), false)
}

beforeEach(() => {
  state = {
    viewer: 21, active: true, friend: false, closeFriend: false, blocked: false, ownerRole: 'user', calls: [],
    highlight: { id: 'highlight-fixture', user_id: 42, title: 'Fixture highlight', cover_url: '/fixtures/private.jpg', avatar_url: '/fixtures/avatar.jpg' },
    stories: [
      { id: 'visible', user_id: 42, privacy: 'public', media_url: '/fixtures/visible.jpg', expires_at: '2020-01-01' },
      { id: 'private', user_id: 42, privacy: 'only_me', media_url: '/fixtures/private.jpg', expires_at: '2020-01-01' },
    ],
  }
})

describe('P0 Highlight covers use only permitted current source items', () => {
  it('replaces an invisible private cover in both list and detail, including the story-group avatar', async () => {
    await assertCover('/fixtures/visible.jpg')
    const serialized = JSON.stringify((await detail()).body)
    assert.equal(serialized.includes('/fixtures/private.jpg'), false)
  })

  it('preserves a saved cover while its source is visible', async () => {
    state.highlight.cover_url = '/fixtures/visible.jpg'
    await assertCover('/fixtures/visible.jpg')
  })

  it('re-evaluates a cover after close-friend membership is removed', async () => {
    state.stories[1].privacy = 'close_friends'
    state.closeFriend = true
    await assertCover('/fixtures/private.jpg')
    state.closeFriend = false
    await assertCover('/fixtures/visible.jpg')
  })

  it('re-evaluates a cover after accepted friendship is removed', async () => {
    state.stories[1].privacy = 'friends'
    state.friend = true
    await assertCover('/fixtures/private.jpg')
    state.friend = false
    await assertCover('/fixtures/visible.jpg')
  })

  it('re-evaluates a saved cover after its source changes to only-me', async () => {
    state.stories[1].privacy = 'public'
    await assertCover('/fixtures/private.jpg')
    state.stories[1].privacy = 'only_me'
    await assertCover('/fixtures/visible.jpg')
  })

  it('does not use a cover from a removed source item', async () => {
    state.stories.pop()
    await assertCover('/fixtures/visible.jpg')
  })

  it('does not trust a URL unrelated to any highlight source', async () => {
    state.highlight.cover_url = '/fixtures/unrelated.jpg'
    await assertCover('/fixtures/visible.jpg')
  })

  it('returns null cover and profile avatar when visible stories have no media', async () => {
    state.stories[0].media_url = null
    await assertCover(null)
    state.stories[0].media_url = ''
    await assertCover(null)
  })

  it('preserves owner access to a private source cover, including archived stories', async () => {
    state.viewer = 42
    await assertCover('/fixtures/private.jpg')
  })

  it('does not return stale/unrelated covers even to the owner', async () => {
    state.viewer = 42
    state.stories = [state.stories[0]]
    await assertCover('/fixtures/visible.jpg')
  })

  it('rejects all-invisible highlights for non-owners without leaking saved cover', async () => {
    state.stories = [state.stories[1]]
    assert.deepEqual((await list()).body, { success: true, data: [] })
    const res = await detail()
    assert.equal(res.statusCode, 403)
    assert.equal(JSON.stringify(res.body).includes('/fixtures/private.jpg'), false)
  })

  it('returns an empty owner highlight without a stale cover', async () => {
    state.viewer = 42
    state.stories = []
    await assertCover(null)
  })

  it('preserves reciprocal block rejection before source lookup', async () => {
    state.blocked = true
    assert.deepEqual((await list()).body, { success: true, data: [] })
    assert.equal((await detail()).statusCode, 403)
    assert.equal(state.calls.filter(({ sql }) => sql.includes('FROM story_highlight_items shi')).length, 0)
    const blockQueries = state.calls.filter(({ sql }) => sql.includes("status = 'blocked'"))
    assert.equal(blockQueries.length, 2)
    for (const { params } of blockQueries) assert.deepEqual(params.map(String), ['21', '42', '42', '21'])
  })

  it('preserves inactive/deleted owner and privileged-account denial', async () => {
    state.active = false
    assert.equal((await list()).statusCode, 404)
    assert.equal((await detail()).statusCode, 404)
    state.active = true
    state.ownerRole = 'admin'
    assert.equal((await list()).statusCode, 403)
    assert.equal((await detail()).statusCode, 403)
  })

  it('propagates lookup failure instead of returning a saved cover', async () => {
    state.lookupError = new Error('Fixture highlight lookup failure')
    await assert.rejects(list(), state.lookupError)
    await assert.rejects(detail(), state.lookupError)
  })

  it('queries aggregate covers from the same permitted source set as story counts', async () => {
    await list()
    state.viewer = 42
    await list()
    const queries = state.calls.filter(({ sql }) => sql.includes('GROUP BY sh.id'))
    assert.equal(queries.length, 2)
    for (const { sql } of queries) {
      assert.match(sql, /MAX\(CASE WHEN s\.media_url = sh\.cover_url THEN s\.media_url END\)/)
      assert.match(sql, /MIN\(NULLIF\(s\.media_url, ''\)\)/)
      assert.match(sql, /AS cover_url/)
      assert.match(sql, /s\.user_id = sh\.user_id/)
    }
    assert.deepEqual(queries[0].params, ['42', 21, 21, 21])
    assert.deepEqual(queries[1].params, ['42'])
    for (const pattern of [/s\.privacy = 'public'/, /s\.privacy = 'close_friends'/, /s\.privacy = 'friends'/, /c\.status = 'accepted'/]) {
      assert.match(queries[0].sql, pattern)
    }
  })

  it('restricts detail sources to the highlight owner while retaining existing audience filters', async () => {
    await detail()
    const query = state.calls.find(({ sql }) => sql.includes('FROM story_highlight_items shi'))
    assert.match(query.sql, /AND s\.user_id = \?/)
    assert.deepEqual(query.params, [21, 'highlight-fixture', 42, 21, 21, 21, 21])
    assert.match(query.sql, /s\.user_id = \?\s+OR s\.privacy = 'public'/)
  })
})
