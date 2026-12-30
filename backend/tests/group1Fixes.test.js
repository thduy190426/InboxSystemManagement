const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const auditSource = fs.readFileSync(
  path.join(__dirname, '../src/services/admin/adminAudit.service.js'),
  'utf8',
)
const subscriptionControllerSource = fs.readFileSync(
  path.join(__dirname, '../src/controllers/system/subscription.controller.js'),
  'utf8',
)
const adminSupportSource = fs.readFileSync(
  path.join(__dirname, '../src/controllers/system/adminSupport.controller.js'),
  'utf8',
)
const timelineControllerSource = fs.readFileSync(
  path.join(__dirname, '../src/controllers/core/timeline.controller.js'),
  'utf8',
)

describe('logAdminAction subscription & promotion metadata', () => {
  it('persists allowed subscription/promotion keys and strips arbitrary PII keys', async () => {
    const inserted = []
    const mockConn = {
      async execute(sql, params) {
        inserted.push({ sql, params })
        return [{ affectedRows: 1 }]
      },
    }
    const mod = { exports: {} }
    vm.runInNewContext(auditSource, {
      module: mod,
      exports: mod.exports,
      require(name) {
        if (name === '../../config/db') return { pool: mockConn }
        if (name === '../../utils/logger') return { error() {} }
        throw new Error(`Unexpected require: ${name}`)
      },
    })

    await mod.exports.logAdminAction(
      mockConn,
      { id: 1, public_id: 'admin-pub-1' },
      'subscription_promotion_created',
      'subscription_promotion',
      'promo-1',
      {
        promotionName: 'Tết 2027',
        occasion: 'tet',
        discountType: 'percent',
        discountValue: 20,
        isActive: true,
        previousTier: 'free',
        nextTier: 'pro',
        email: 'leak@example.invalid',
        note: 'private note',
      },
    )

    assert.equal(inserted.length, 1)
    const params = inserted[0].params
    assert.equal(params[0], 'admin-pub-1')
    assert.equal(params[2], 'subscription_promotion_created')
    assert.equal(params[3], 'subscription_promotion')
    assert.equal(params[4], 'promo-1')
    const metadata = JSON.parse(params[5])
    assert.deepEqual(metadata, {
      previousTier: 'free',
      nextTier: 'pro',
      promotionName: 'Tết 2027',
      occasion: 'tet',
      discountType: 'percent',
      discountValue: 20,
      isActive: true,
    })
    assert.equal('email' in metadata, false)
    assert.equal('note' in metadata, false)
  })

  it('subscription.controller calls logAdminAction with pool & request.user', () => {
    assert.equal(/logAdminAction\(\s*request\s*,/.test(subscriptionControllerSource), false)
    const validCalls = subscriptionControllerSource.match(/logAdminAction\(\s*pool\s*,\s*request\.user\s*,/g) || []
    assert.equal(validCalls.length, 12)
  })
})

describe('adminSupport.updateAdminSupportTicket notifications', () => {
  function loadAdminSupport({ existingStatus = 'open', userId = 42, email = 'user@example.invalid' } = {}) {
    const notifications = []
    const emails = []
    const socketEvents = []
    const mockPool = {
      async execute(sql, params) {
        if (sql.includes('INSERT INTO notifications')) {
          notifications.push({ sql, params })
          return [{ insertId: 99 }]
        }
        if (sql.includes('FROM support_tickets AS st')) {
          return [[{
            id: 5,
            ticket_code: 'SUP-ABC123',
            user_id: userId,
            name: 'Synthetic User',
            email,
            category: '2fa_recovery',
            subject: 'Lost 2FA device',
            message: 'Need help',
            status: 'resolved',
            created_at: new Date().toISOString(),
          }]]
        }
        if (sql.includes('FROM users')) {
          return [[]]
        }
        throw new Error(`Unexpected pool query: ${sql}`)
      },
    }
    const mod = { exports: {} }
    vm.runInNewContext(adminSupportSource, {
      module: mod,
      exports: mod.exports,
      process: { env: { CLIENT_ORIGIN: 'https://app.example.invalid' } },
      require(name) {
        if (name === '../../config/db') return { pool: mockPool }
        if (name === '../../utils/logger') return { warn() {} }
        if (name === '../../realtime/socket') {
          return {
            emitToAdmins: (...args) => socketEvents.push(['admin', ...args]),
            emitToUsers: (...args) => socketEvents.push(['users', ...args]),
          }
        }
        if (name === '../../services/mail.service') {
          return {
            sendSupportTicketStatusEmail: async (payload) => {
              emails.push(payload)
              return { skipped: false }
            },
          }
        }
        if (name === '../../services/schemaReadiness.service') {
          return { assertSchemaReady: async () => {} }
        }
        if (name === './admin.controller') {
          return { invalidateAdminStatsCache: () => {} }
        }
        if (name === '../../utils/searchNormalization') {
          return require('../src/utils/searchNormalization')
        }
        if (name === '../../services/admin/adminFormatters.service') {
          return { MAX_PAGE_SIZE: 100, escapeLike: (s) => s, toPositiveInteger: (v, d) => Number(v) || d }
        }
        if (name === '../../services/admin/adminAudit.service') {
          return {
            logAdminAction: async () => {},
            runAdminTransaction: async (fn) => fn({
              async execute(sql) {
                if (sql.includes('SELECT id, ticket_code, status')) {
                  return [[{ id: 5, ticket_code: 'SUP-ABC123', status: existingStatus }]]
                }
                return [{ affectedRows: 1 }]
              },
            }),
          }
        }
        throw new Error(`Unexpected require: ${name}`)
      },
    })
    return { controller: mod.exports, notifications, emails, socketEvents }
  }

  function makeRes() {
    const out = { statusCode: 200, body: null }
    return {
      out,
      status(code) { out.statusCode = code; return this },
      json(body) { out.body = body; return this },
    }
  }

  it('sends in-app notification and email when status changes for an authenticated ticket', async () => {
    const { controller, notifications, emails, socketEvents } = loadAdminSupport({
      existingStatus: 'open',
      userId: 42,
      email: 'user@example.invalid',
    })
    const res = makeRes()
    await controller.updateAdminSupportTicket(
      { params: { ticketCode: 'SUP-ABC123' }, body: { status: 'resolved' }, user: { id: 1, role: 'admin' } },
      res,
      (err) => { throw err },
    )
    assert.equal(res.out.statusCode, 200)
    assert.equal(notifications.length, 1)
    assert.equal(notifications[0].params[0], 42)
    assert.equal(emails.length, 1)
    assert.equal(emails[0].ticketCode, 'SUP-ABC123')
    assert.equal(emails[0].status, 'resolved')
    assert.ok(socketEvents.some((e) => e[0] === 'users' && e[2] === 'notifications:changed'))
  })

  it('skips in-app notification for guest tickets (no user_id) and skips all when status unchanged', async () => {
    const guest = loadAdminSupport({ existingStatus: 'open', userId: null, email: 'guest@example.invalid' })
    const res1 = makeRes()
    await guest.controller.updateAdminSupportTicket(
      { params: { ticketCode: 'SUP-ABC123' }, body: { status: 'resolved' }, user: { id: 1, role: 'admin' } },
      res1,
      (err) => { throw err },
    )
    assert.equal(guest.notifications.length, 0)
    assert.equal(guest.emails.length, 1)

    const unchanged = loadAdminSupport({ existingStatus: 'resolved', userId: 42 })
    const res2 = makeRes()
    await unchanged.controller.updateAdminSupportTicket(
      { params: { ticketCode: 'SUP-ABC123' }, body: { status: 'resolved' }, user: { id: 1, role: 'admin' } },
      res2,
      (err) => { throw err },
    )
    assert.equal(unchanged.notifications.length, 0)
    assert.equal(unchanged.emails.length, 0)
  })
})

describe('timeline.controller getPostById access checks', () => {
  function loadTimeline({ postRow = null, blocked = false, friends = false } = {}) {
    const mod = { exports: {} }
    const mockPool = {
      async query(sql) {
        if (sql.includes("status = 'blocked'")) return [blocked ? [{ 1: 1 }] : []]
        if (sql.includes("status = 'accepted'")) return [friends ? [{ 1: 1 }] : []]
        if (sql.includes('FROM profile_posts p')) return [postRow ? [postRow] : []]
        if (sql.includes('FROM profile_post_media')) return [[]]
        if (sql.includes('FROM profile_post_likes')) return [[]]
        if (sql.includes('FROM profile_post_comments')) return [[]]
        if (sql.includes('FROM profile_post_saves')) return [[]]
        return [[]]
      },
      async execute(sql) {
        if (sql.includes("status = 'blocked'")) return [blocked ? [{ 1: 1 }] : []]
        if (sql.includes("status = 'accepted'")) return [friends ? [{ 1: 1 }] : []]
        return [[]]
      },
    }
    vm.runInNewContext(timelineControllerSource, {
      module: mod,
      exports: mod.exports,
      require(name) {
        if (name === '../../config/db') return { pool: mockPool }
        if (name === '../../config/upload') {
          return {
            uploadBufferToCloudinary: async () => null,
            deleteStoredMedia: async () => {},
            validateMediaMagicBytes: () => true,
            deliverTimelineMedia: async () => {},
          }
        }
        if (name === '../../realtime/socket') return { emitToUsers: () => {} }
        if (name === '../../services/push.service') return { sendWebPushToUsers: async () => {} }
        if (name === '../../utils/logger') return { warn() {}, error() {}, info() {}, debug() {} }
        if (name === '../../utils/adminAccessPolicy') {
          return {
            assertTargetUserAccess: async (_p, viewer, target) => {
              if (target.role === 'admin' && viewer.role !== 'admin' && !friends) {
                return { allowed: false, statusCode: 403, message: 'Forbidden' }
              }
              return { allowed: true }
            },
          }
        }
        if (name === '../../utils/userProfileColumns') return { ensureUserProfileColumns: async () => {} }
        if (name === '../../utils/userDto') return { resolveVerifiedBadge: () => false }
        if (name === '../../services/platformSettings.service') {
          return {
            applyTextModeration: async (t) => ({ blocked: false, text: t }),
            validateUploadFileAgainstModeration: async () => ({ valid: true }),
          }
        }
        if (name === '../../services/subscriptions/subscriptionPlans') {
          return {
            buildUpgradeRequiredPayload: () => ({}),
            getEntitlements: () => ({ maxPostMedia: 10, maxAttachmentSizeMB: 25 }),
            getPlanDefinition: () => ({}),
            resolveEffectiveTier: () => 'free',
          }
        }
        if (name === '../../utils/timelineMediaAccess') {
          return {
            timelineMediaUrl: () => '',
            resolveTimelineStorage: () => null,
            createTimelineMediaHandler: () => async () => {},
          }
        }
        if (name === '../../services/schemaReadiness.service') return { assertSchemaReady: async () => {} }
        if (name === '../../services/admin/adminFormatters.service') {
          return { ROLE_RANK: { user: 1, agent: 2, admin: 3, owner: 4 } }
        }
        if (name === '../../services/postPlaces.service') {
          return {
            normalizePostLocation: (v) => ({ provided: false, value: v }),
            serializePostLocation: () => null,
          }
        }
        if (name === './postMeta.controller') {
          return {
            createPostTagManagementHandlers: () => ({
              listMyTaggedPosts: async () => {},
              manageMyPostTag: async () => {},
              removeMyPostTag: async () => {},
            }),
            finalizeNewMediaTagBindings: (tags) => tags,
            hydratePostTagsForPosts: async () => ({ tagsByPost: new Map(), myTagByPost: new Map() }),
            parseTaggedUsersInput: () => ({ provided: false, tags: [] }),
            resolveAndValidatePostTags: async () => ({ resolved: [] }),
            syncPostTags: async () => {},
          }
        }
        if (name === 'crypto') return require('node:crypto')
        throw new Error(`Unexpected require: ${name}`)
      },
      console,
      Date,
      Set,
      Map,
      Array,
      Number,
      String,
      Boolean,
      JSON,
      Promise,
    })
    return mod.exports
  }

  it('returns 404 when missing, 403 when private/blocked, and 200 for authorized viewer', async () => {
    const basePost = {
      id: 'post-old-1',
      user_id: 2,
      author_public_id: 'user-2',
      author_full_name: 'Author Two',
      author_display_name: 'Author Two',
      author_avatar_url: null,
      author_handle: 'author2',
      author_role: 'user',
      author_verified_badge: 0,
      content: 'Older post',
      privacy: 'friends',
      deleted_at: null,
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    }
    const call = async (ctrl, viewer) => {
      const out = { statusCode: 200, body: null }
      await ctrl.getPostById(
        { params: { postId: 'post-old-1' }, user: viewer },
        { status(c) { out.statusCode = c; return this }, json(b) { out.body = b; return this } },
        (err) => { throw err },
      )
      return out
    }

    const rMissing = await call(loadTimeline({ postRow: null }), { id: 1, role: 'user' })
    assert.equal(rMissing.statusCode, 404)

    const rStranger = await call(loadTimeline({ postRow: basePost, friends: false }), { id: 1, role: 'user' })
    assert.equal(rStranger.statusCode, 403)

    const rBlocked = await call(loadTimeline({ postRow: { ...basePost, privacy: 'public' }, blocked: true }), { id: 1, role: 'user' })
    assert.equal(rBlocked.statusCode, 403)

    const rFriend = await call(loadTimeline({ postRow: basePost, friends: true }), { id: 1, role: 'user' })
    assert.equal(rFriend.statusCode, 200)
    assert.equal(rFriend.body.post.id, 'post-old-1')
    assert.equal(rFriend.body.post.userId, 'user-2')
  })
})
