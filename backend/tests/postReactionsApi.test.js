const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { describe, it } = require('node:test')

const POST_ID = '706f7374-0000-4000-9000-000000000101'

function createRes() {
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

function loadTimelineController({
  postRow = { id: POST_ID, user_id: 2, privacy: 'public', deleted_at: null, author_role: 'user' },
  accessAllowed = true,
  isBlocked = false,
  summaryRows = [],
  reactionRows = [],
} = {}) {
  const capturedQueries = []
  const pool = {
    async query(sql, params) {
      capturedQueries.push({ sql: String(sql), params })
      const s = String(sql)
      if (s.startsWith('SELECT p.id, p.user_id, p.privacy')) {
        return [postRow ? [postRow] : []]
      }
      if (s.includes('GROUP BY')) {
        return [summaryRows]
      }
      if (s.includes('FROM profile_post_likes pl')) {
        return [reactionRows]
      }
      if (s.includes("status = 'blocked'")) {
        return [isBlocked ? [{}] : []]
      }
      return [[]]
    },
    async execute() {
      return [[]]
    },
  }

  const filePath = path.join(__dirname, '../src/controllers/core/timeline.controller.js')
  const source = fs.readFileSync(filePath, 'utf8')
  const noop = async () => {}
  const ctx = {
    exports: {},
    module: { exports: {} },
    console,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Set,
    Map,
    JSON,
    Promise,
    require(name) {
      if (name === '../../config/db') return { pool }
      if (name === '../../utils/adminAccessPolicy') {
        return {
          assertTargetUserAccess: async () =>
            accessAllowed ? { allowed: true } : { allowed: false, statusCode: 403, message: 'Forbidden' },
        }
      }
      if (name === '../../utils/userDto') {
        return { resolveVerifiedBadge: (flag, role) => Boolean(flag) || role === 'admin' || role === 'owner' }
      }
      if (name === '../../utils/userProfileColumns') return { ensureUserProfileColumns: noop }
      if (name === '../../services/schemaReadiness.service') return { assertSchemaReady: noop }
      if (name === '../../services/admin/adminFormatters.service') {
        return { ROLE_RANK: { user: 1, agent: 2, admin: 3, owner: 4 } }
      }
      if (name === '../../utils/timelineMediaAccess') {
        return { timelineMediaUrl: () => '', resolveTimelineStorage: () => null, createTimelineMediaHandler: () => noop }
      }
      if (name === '../../services/subscriptions/subscriptionPlans') {
        return { getEntitlements: () => ({}), getPlanDefinition: () => ({}), resolveEffectiveTier: () => 'free' }
      }
      if (name === '../../services/platformSettings.service') {
        return { applyTextModeration: async (t) => ({ text: t }), validateUploadFileAgainstModeration: async () => ({ allowed: true }) }
      }
      if (name === '../../services/push.service') return { sendWebPushToUsers: noop }
      if (name === './postMeta.controller') {
        return {
          createPostTagManagementHandlers: () => ({
            listMyTaggedPosts: noop,
            manageMyPostTag: noop,
            removeMyPostTag: noop,
          }),
          finalizeNewMediaTagBindings: (tags) => tags,
          hydratePostTagsForPosts: async () => ({ tagsByPost: new Map(), myTagByPost: new Map() }),
          parseTaggedUsersInput: () => ({ provided: false, tags: [] }),
          resolveAndValidatePostTags: async () => ({ resolved: [] }),
          syncPostTags: noop,
        }
      }
      if (name === 'crypto') return require('node:crypto')
      if (name.startsWith('../../')) return new Proxy({}, { get: () => noop })
      return require(name)
    },
  }
  ctx.exports = ctx.module.exports
  vm.runInNewContext(source, ctx)
  return { controller: ctx.module.exports, capturedQueries }
}

describe('timeline.controller listPostReactions', () => {
  it('returns 404 on invalid UUID or missing post, and 400 on invalid reaction filter', async () => {
    const { controller } = loadTimelineController()
    const badIdRes = createRes()
    await controller.listPostReactions({ user: { id: 1 }, params: { postId: 'not-a-uuid' }, query: {} }, badIdRes, (e) => { throw e })
    assert.equal(badIdRes.statusCode, 404)

    const badTypeRes = createRes()
    await controller.listPostReactions({ user: { id: 1 }, params: { postId: POST_ID }, query: { type: 'invalid' } }, badTypeRes, (e) => { throw e })
    assert.equal(badTypeRes.statusCode, 400)

    const { controller: missingCtrl } = loadTimelineController({ postRow: null })
    const missingRes = createRes()
    await missingCtrl.listPostReactions({ user: { id: 1 }, params: { postId: POST_ID }, query: {} }, missingRes, (e) => { throw e })
    assert.equal(missingRes.statusCode, 404)
  })

  it('enforces post visibility and privileged target access checks', async () => {
    const { controller: blockedCtrl } = loadTimelineController({
      postRow: { id: POST_ID, user_id: 2, privacy: 'only_me', deleted_at: null, author_role: 'user' },
    })
    const forbiddenRes = createRes()
    await blockedCtrl.listPostReactions({ user: { id: 1 }, params: { postId: POST_ID }, query: {} }, forbiddenRes, (e) => { throw e })
    assert.equal(forbiddenRes.statusCode, 403)

    const { controller: privCtrl } = loadTimelineController({ accessAllowed: false })
    const privRes = createRes()
    await privCtrl.listPostReactions({ user: { id: 1 }, params: { postId: POST_ID }, query: {} }, privRes, (e) => { throw e })
    assert.equal(privRes.statusCode, 403)
  })

  it('normalizes legacy care reactions into like, filters, excludes blocked users in SQL, and paginates', async () => {
    const { controller, capturedQueries } = loadTimelineController({
      summaryRows: [
        { reaction: 'like', total: 2 },
        { reaction: 'care', total: 1 },
        { reaction: 'love', total: 2 },
      ],
      reactionRows: [
        {
          reaction: 'like',
          created_at: '2026-12-30T10:00:00.000Z',
          user_public_id: 'u-1',
          full_name: 'Nguyen Van Mot',
          display_name: 'User One',
          avatar_url: null,
          handle: 'userone',
          user_role: 'user',
          user_verified_badge: 0,
        },
        {
          reaction: 'care',
          created_at: '2026-12-30T09:00:00.000Z',
          user_public_id: 'u-2',
          full_name: 'Admin Test',
          display_name: 'Admin Test',
          avatar_url: 'https://example.test/a.png',
          handle: 'admintest',
          user_role: 'admin',
          user_verified_badge: 1,
        },
      ],
    })

    const res = createRes()
    await controller.listPostReactions(
      { user: { id: 1 }, params: { postId: POST_ID }, query: { type: 'like', limit: '2', offset: '0' } },
      res,
      (e) => { throw e },
    )

    assert.equal(res.statusCode, 200)
    assert.equal(res.body.totalCount, 5)
    assert.equal(res.body.totalFiltered, 3)
    assert.deepEqual({ ...res.body.summary }, { like: 3, love: 2 })
    assert.equal(res.body.hasMore, true)
    assert.equal(res.body.reactions.length, 2)
    assert.equal(res.body.reactions[0].userHandle, 'userone')
    assert.equal(res.body.reactions[1].type, 'like')
    assert.equal(res.body.reactions[1].userVerifiedBadge, true)
    assert.ok(capturedQueries.some((q) => q.sql.includes("blk.status = 'blocked'")))
  })
})
