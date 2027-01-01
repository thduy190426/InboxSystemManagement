const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  buildFastSqlFoldedExpr,
  buildSqlFoldedExpr,
  compareRankedUsers,
  escapeLikePattern,
  foldVietnamese,
  normalizeSearchQuery,
  parsePaginationParams,
  parseSearchTab,
  rankUserMatch,
  scoreFoldedField,
} = require('../src/utils/searchNormalization')
const {
  queryRankedPeople,
  queryVisiblePosts,
  searchResults,
} = require('../src/controllers/core/search.controller')

describe('searchNormalization', () => {
  it('normalizes whitespace and caps query length', () => {
    assert.equal(normalizeSearchQuery('   NGUYEN    hoang   duy  '), 'NGUYEN hoang duy')
    assert.equal(normalizeSearchQuery('   \t\n  '), '')
    assert.equal(normalizeSearchQuery(null), '')
    assert.equal(normalizeSearchQuery('a'.repeat(150)).length, 100)
  })

  it('folds Vietnamese accents including đ/Đ and collapses spaces/case', () => {
    assert.equal(foldVietnamese('  NGUYEN   hoang duy  '), 'nguyen hoang duy')
    assert.equal(foldVietnamese('Nguyễn Hoàng Duy'), 'nguyen hoang duy')
    assert.equal(foldVietnamese('Cuối tuần ở Đà Lạt'), 'cuoi tuan o da lat')
    assert.equal(foldVietnamese('Đà Lạt'), 'da lat')
    assert.equal(foldVietnamese('điện thoại'), 'dien thoai')
    assert.equal(foldVietnamese('Đường Đi'), 'duong di')
  })

  it('escapes SQL LIKE wildcards literally', () => {
    assert.equal(escapeLikePattern('100%_test\\path'), '100\\%\\_test\\\\path')
  })

  it('builds SQL folded expression covering đ/Đ and whitespace collapsing', () => {
    const expr = buildSqlFoldedExpr('p.content')
    assert.match(expr, /REGEXP_REPLACE/)
    assert.match(expr, /'đ', 'd'/)
    assert.match(expr, /'Đ', 'd'/)
    assert.match(expr, /utf8mb4_unicode_ci/)

    const fastSingle = buildFastSqlFoldedExpr('p.content', 'duy')
    assert.doesNotMatch(fastSingle, /REGEXP_REPLACE/)
    assert.match(fastSingle, /'đ', 'd'/)
    assert.match(fastSingle, /'Đ', 'd'/)
    assert.match(fastSingle, /utf8mb4_unicode_ci/)

    const fastMulti = buildFastSqlFoldedExpr('p.content', 'da lat')
    assert.match(fastMulti, /REGEXP_REPLACE/)
  })

  it('validates search tabs and clamps pagination parameters', () => {
    assert.equal(parseSearchTab(undefined), 'all')
    assert.equal(parseSearchTab(''), 'all')
    assert.equal(parseSearchTab('people'), 'people')
    assert.equal(parseSearchTab('POSTS'), 'posts')
    assert.equal(parseSearchTab('groups'), null)
    assert.equal(parseSearchTab('marketplace'), null)

    assert.deepEqual(parsePaginationParams(undefined, undefined), { offset: 0, limit: 10 })
    assert.deepEqual(parsePaginationParams('20', '10'), { offset: 20, limit: 10 })
    assert.deepEqual(parsePaginationParams('-5', '999'), { offset: 0, limit: 20 })
    assert.deepEqual(parsePaginationParams('abc', '0'), { offset: 0, limit: 10 })
  })

  it('ranks exact -> prefix -> contains and orders An, An Nhiên, Minh An accurately', () => {
    assert.equal(scoreFoldedField('An', 'an'), 0)
    assert.equal(scoreFoldedField('An Nhiên', 'an'), 1)
    assert.equal(scoreFoldedField('Minh An', 'an'), 2)
    assert.equal(scoreFoldedField('Bình', 'an'), -1)

    const users = [
      { id: '3', fullName: 'Minh An', handle: 'minhan' },
      { id: '2', fullName: 'An Nhiên', handle: 'annhien' },
      { id: '1', fullName: 'An', handle: 'an' },
    ]
    const sorted = [...users].sort((a, b) => compareRankedUsers(a, b, 'An'))
    assert.deepEqual(
      sorted.map((u) => u.fullName),
      ['An', 'An Nhiên', 'Minh An'],
    )

    // Each user takes best tier across displayName, fullName, handle
    assert.equal(rankUserMatch({ fullName: 'Minh An', handle: 'an' }, '@an'), 0)
    assert.equal(rankUserMatch({ fullName: 'Nguyễn Hoàng Duy', handle: 'duy' }, 'NGUYEN   hoang duy'), 0)
  })
})

describe('search.controller privacy & query safety', () => {
  it('excludes email/phone and enforces block, active, and privileged-role filters before LIMIT/OFFSET', async () => {
    const captured = []
    const mockDb = {
      async query(sql, params) {
        captured.push({ sql, params })
        return [
          [
            {
              id: 10,
              public_id: 'u-10',
              full_name: 'An',
              display_name: null,
              handle: 'an',
              avatar_url: null,
              role: 'user',
              plan_tier: 'free',
              friendship_status: null,
              contact_id: null,
              request_direction: null,
            },
            {
              id: 11,
              public_id: 'u-11',
              full_name: 'An Nhiên',
              display_name: null,
              handle: 'annhien',
              avatar_url: null,
              role: 'user',
              plan_tier: 'free',
              friendship_status: null,
              contact_id: null,
              request_direction: null,
            },
          ],
        ]
      },
    }

    const res = await queryRankedPeople({
      db: mockDb,
      viewerId: 1,
      viewerRole: 'user',
      keyword: '100% An_',
      offset: 0,
      limit: 1,
      includeFriendship: true,
    })

    assert.equal(captured.length, 1)
    const { sql, params } = captured[0]
    assert.doesNotMatch(sql, /\busers\.email\b/i)
    assert.doesNotMatch(sql, /\busers\.phone\b/i)
    assert.match(sql, /users\.deleted_at IS NULL/)
    assert.match(sql, /users\.deactivated_at IS NULL/)
    assert.match(sql, /users\.is_active = 1/)
    assert.match(sql, /blk\.status = 'blocked'/)
    assert.match(sql, /LIMIT 2 OFFSET 0/)
    assert.ok(params.some((p) => typeof p === 'string' && p.includes('100\\% an\\_')))
    assert.equal(res.hasMore, true)
    assert.equal(res.items.length, 1)
    assert.equal('email' in res.items[0], false)
    assert.equal('phone' in res.items[0], false)
  })

  it('enforces post privacy (public/friends/only_me) and mutual blocks before LIMIT/OFFSET', async () => {
    let capturedSql = ''
    let capturedParams = []
    const mockDb = {
      async query(sql, params) {
        capturedSql = sql
        capturedParams = params
        return [
          [
            {
              id: 50,
              user_id: 2,
              content: 'Cuối tuần ở Đà Lạt',
              privacy: 'public',
            },
          ],
        ]
      },
    }

    const res = await queryVisiblePosts({
      db: mockDb,
      viewerId: 1,
      viewerRole: 'user',
      keyword: 'da lat',
      offset: 0,
      limit: 5,
      hydrate: async (rows) => rows.map((r) => ({ id: String(r.id), content: r.content })),
    })

    assert.match(capturedSql, /p\.deleted_at IS NULL/)
    assert.match(capturedSql, /MATCH\(p\.content_folded\) AGAINST \(\? IN BOOLEAN MODE\)/)
    assert.match(capturedSql, /p\.content_folded LIKE \?/)
    assert.match(capturedSql, /p\.privacy = 'public'/)
    assert.match(capturedSql, /p\.privacy = 'friends'/)
    assert.match(capturedSql, /p\.user_id = \?/)
    assert.match(capturedSql, /blk\.status = 'blocked'/)
    assert.match(capturedSql, /ORDER BY p\.created_at DESC, p\.id DESC/)
    assert.match(capturedSql, /LIMIT 6 OFFSET 0/)
    assert.equal(capturedParams[0], '+da +lat')
    assert.equal(capturedParams[1], '%da lat%')
    assert.equal(res.hasMore, false)
    assert.equal(res.items[0].content, 'Cuối tuần ở Đà Lạt')
  })

  it('rejects invalid tab with HTTP 400 and returns empty results for blank queries without querying DB', async () => {
    const createRes = () => {
      const state = { statusCode: 200, body: null }
      return {
        state,
        status(code) {
          state.statusCode = code
          return this
        },
        json(payload) {
          state.body = payload
          return this
        },
      }
    }

    const badRes = createRes()
    await searchResults(
      { query: { q: 'an', tab: 'marketplace' }, user: { id: 1, role: 'user' } },
      badRes,
      (err) => {
        throw err
      },
    )
    assert.equal(badRes.state.statusCode, 400)
    assert.equal(badRes.state.body.code, 'INVALID_SEARCH_TAB')

    const emptyRes = createRes()
    await searchResults(
      { query: { q: '   ', tab: 'all' }, user: { id: 1, role: 'user' } },
      emptyRes,
      (err) => {
        throw err
      },
    )
    assert.equal(emptyRes.state.statusCode, 200)
    assert.deepEqual(emptyRes.state.body.people.items, [])
    assert.deepEqual(emptyRes.state.body.posts.items, [])
  })
})
