const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

// Reject unknown imports so these tests cannot construct a real DB pool or provider.
function loadModule(relativePath, dependencies) {
  const filename = path.resolve(__dirname, relativePath)
  const module = { exports: {} }
  const requireMock = (name) => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name]
    throw new Error(`Unmocked import: ${name}`)
  }
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    require: requireMock, module, exports: module.exports, Buffer, URL,
    process: { env: { VAPID_PUBLIC_KEY: 'test-public', VAPID_PRIVATE_KEY: 'test-private' } },
  }, { filename })
  return module.exports
}

const visible = { webPushEnabled: true, soundEnabled: true, hidePreviewOnLockScreen: false, doNotDisturb: false }
const rawPayload = {
  type: 'message', title: 'PRIVATE_SENDER', body: 'PRIVATE_BODY',
  icon: '/PRIVATE_ICON', badge: '/PRIVATE_BADGE', tag: 'PRIVATE_TAG',
  url: '/chat/9?PRIVATE_URL', conversationId: '9', messageId: 'PRIVATE_MESSAGE',
}
const subscription = (id, preferences = null) => ({
  user_id: 1, session_id: id, endpoint_hash: `hash-${id}`,
  endpoint: `https://fcm.googleapis.com/fcm/send/device-${id}`,
  p256dh_key: 'test-p256dh', auth_key: 'test-auth', notification_preferences: preferences,
})

function harness(devices = [subscription(1)], options = {}) {
  const calls = [], sends = []
  const pool = {
    query: async (sql) => { calls.push({ sql }); return [[], []] },
    execute: async (sql, params) => {
      calls.push({ sql, params })
      if (sql.includes('p.notification_preferences')) {
        assertActiveQuery(sql)
        assert.match(sql, /p\.endpoint_hash IN \(/)
        const matched = options.inactiveAtSend
          ? []
          : devices.filter((d) => params.includes(d.endpoint_hash))
        return [matched, []]
      }
      if (sql.includes('SELECT p.endpoint,')) {
        assertActiveQuery(sql)
        return [devices, []]
      }
      if (sql.includes('SELECT type FROM conversations')) return [[{ type: options.secret ? 'secret' : 'direct' }], []]
      return [{ affectedRows: options.insertRejected ? 0 : 1 }, []]
    },
  }
  const service = loadModule('../src/services/push.service.js', {
    crypto: require('node:crypto'), '../config/db': { pool },
    '../utils/logger': { debug() {}, warn() {} },
    '../utils/networkSafety': require('../src/utils/networkSafety'),
    'web-push': { setVapidDetails() {}, sendNotification: async (target, payload, opts) => {
      sends.push({ target, payload: JSON.parse(payload), serialized: payload, opts })
      if (options.sendError) throw { statusCode: options.sendError }
    } },
  })
  return { service, calls, sends }
}

function assertActiveQuery(sql) {
  assert.match(sql, /s\.id = p\.session_id AND s\.user_id = p\.user_id/)
  assert.match(sql, /s\.revoked_at IS NULL/)
  assert.match(sql, /s\.expires_at > CURRENT_TIMESTAMP/)
  assert.match(sql, /u\.is_active = 1 AND u\.deleted_at IS NULL AND u\.deactivated_at IS NULL/)
}

for (const [name, policy] of [['unknown', null], ['malformed', '{invalid'], ['partial', { hidePreviewOnLockScreen: false }], ['hidden', { ...visible, hidePreviewOnLockScreen: true }]]) {
  test(`${name} device policy transmits no raw preview fields`, async () => {
    const { service, sends } = harness([subscription(1, policy)])
    await service.sendWebPushToUsers([1], rawPayload)
    assert.equal(sends.length, 1)
    assert.equal(sends[0].payload.title, 'Inbox')
    assert.equal(sends[0].payload.previewHidden, true)
    assert.equal(sends[0].payload.url, '/')
    assert.doesNotMatch(sends[0].serialized, /PRIVATE_/)
    if (policy === null) assert.equal(sends[0].payload.silent, true)
  })
}

test('two devices independently apply preview, silent, DND and disabled policy in one batched recheck', async () => {
  const { service, sends, calls } = harness([
    subscription(1, visible), subscription(2, { ...visible, soundEnabled: false }),
    subscription(3, { ...visible, doNotDisturb: true }), subscription(4, { ...visible, webPushEnabled: false }),
  ])
  await service.sendWebPushToUsers([1, 1], rawPayload)
  assert.equal(sends.length, 2)
  assert.equal(sends[0].payload.body, rawPayload.body)
  assert.equal(sends[0].payload.silent, false)
  assert.equal(sends[1].payload.body, rawPayload.body)
  assert.equal(sends[1].payload.silent, true)
  assert.equal(calls.filter((c) => c.sql.includes('p.notification_preferences')).length, 1)
  const updates = calls.filter((c) => c.sql.includes('UPDATE push_subscriptions'))
  assert.equal(updates.length, 1)
  assert.deepEqual(Array.from(updates[0].params), ['hash-1', 'hash-2'])
})

test('secret conversation stays generic even with explicit visible previews', async () => {
  const { service, sends } = harness([subscription(1, visible)], { secret: true })
  await service.sendWebPushToUsers([1], rawPayload)
  assert.equal(sends.length, 1)
  assert.doesNotMatch(sends[0].serialized, /PRIVATE_/)
})

test('session revoked or expired between selection and send receives nothing', async () => {
  const { service, sends, calls } = harness([subscription(1, visible)], { inactiveAtSend: true })
  await service.sendWebPushToUsers([1], rawPayload)
  assert.equal(sends.length, 0)
  assert.equal(calls.filter((c) => c.sql.includes('p.notification_preferences')).length, 1)
})

test('no eligible subscriptions results in no sends', async () => {
  const { service, sends } = harness([])
  await service.sendWebPushToUsers([1], rawPayload)
  assert.equal(sends.length, 0)
})

test('registration cannot bind missing, revoked, expired or foreign sessions', async () => {
  const { service, calls } = harness([], { insertRejected: true })
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/device', keys: { p256dh: 'test', auth: 'test' } }
  assert.equal(await service.savePushSubscription(1, sub, '', null), false)
  assert.equal(calls.length, 0)
  assert.equal(await service.savePushSubscription(1, sub, '', 7), false)
  const insert = calls.find((c) => c.sql.includes('INSERT INTO push_subscriptions'))
  assert.match(insert.sql, /WHERE s\.id = \? AND s\.user_id = \? AND s\.revoked_at IS NULL/)
  assert.match(insert.sql, /s\.expires_at > CURRENT_TIMESTAMP/)
  assert.deepEqual(Array.from(insert.params.slice(-2)), [7, 1])
  assert.equal(JSON.parse(insert.params[7]).hidePreviewOnLockScreen, true)
})

test('subscription cleanup targets only revoked, expired or unbound sessions for that user', async () => {
  const { service, calls } = harness()
  await service.deleteInactivePushSubscriptionsByUser(1)
  const cleanup = calls.find((c) => c.sql.startsWith('DELETE p'))
  assert.match(cleanup.sql, /p\.user_id = \?/)
  assert.match(cleanup.sql, /s\.id IS NULL OR s\.revoked_at IS NOT NULL OR s\.expires_at <= CURRENT_TIMESTAMP/)
  assert.deepEqual(Array.from(cleanup.params), [1])
})

test('dismiss control remains available under DND without transmitting the original content', async () => {
  const { service, sends } = harness([subscription(1, { ...visible, doNotDisturb: true })])
  await service.sendWebPushToUsers([1], { ...rawPayload, type: 'dismiss', tag: 'call:test' })
  assert.equal(sends[0].payload.type, 'dismiss')
  assert.equal(sends[0].payload.tag, 'call:test')
  assert.doesNotMatch(sends[0].serialized, /PRIVATE_/)
})

test('expired provider subscription is deleted and capped payload preserves silent policy', async () => {
  const { service, sends, calls } = harness([subscription(1, { ...visible, soundEnabled: false })], { sendError: 410 })
  await service.sendWebPushToUsers([1], { ...rawPayload, icon: 'x'.repeat(4000), body: 'y'.repeat(4000) })
  assert.equal(sends[0].payload.silent, true)
  assert.ok(Buffer.byteLength(sends[0].serialized) <= 3600)
  assert.ok(calls.some((c) => c.sql.includes('WHERE endpoint_hash = ?') && c.sql.includes('DELETE FROM')))
})

test('controller rejects malformed policy and missing active session; legacy registration remains additive', async () => {
  const saved = []
  const controller = loadModule('../src/controllers/communications/push.controller.js', {
    '../../services/push.service': { isSafePushEndpoint: () => true, savePushSubscription: async (...args) => {
      saved.push(args); return Boolean(args[3])
    } },
  })
  const sub = { endpoint: 'https://push.example.com/device', keys: { p256dh: 'a'.repeat(40), auth: 'b'.repeat(20) } }
  const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this }, json() { return this }, send() {} })
  const request = (body, session_id = 1) => ({ body, user: { id: 1, session_id }, get: () => '' })
  const invalid = response()
  await controller.registerPushSubscription(request({ subscription: sub, preferences: { doNotDisturb: 'yes' } }), invalid, (e) => { throw e })
  assert.equal(invalid.statusCode, 422)
  assert.equal(saved.length, 0)
  const missing = response()
  await controller.registerPushSubscription(request({ subscription: sub }, null), missing, (e) => { throw e })
  assert.equal(missing.statusCode, 401)
  const legacy = response()
  await controller.registerPushSubscription(request({ subscription: sub }), legacy, (e) => { throw e })
  assert.equal(legacy.statusCode, 204)
  assert.equal(saved.at(-1)[4], undefined)
})

function userControllerHarness(alreadyRevoked = false) {
  const cleanup = [], queries = []
  const pool = { execute: async (sql, params) => {
    queries.push({ sql, params })
    if (sql.includes('FROM user_sessions') && sql.includes('WHERE id = ?')) return [[{ id: 7, revoked_at: alreadyRevoked ? new Date() : null }], []]
    if (sql.includes('COUNT(*) AS active_count')) return [[{ active_count: 1 }], []]
    return [{ affectedRows: 1 }, []]
  } }
  const noop = () => undefined
  const presenceService = loadModule('../src/services/presence.service.js', {
    '../config/db': { pool }, '../config/redis': { recordPresenceHeartbeatRedis: async () => false }, '../realtime/socket': { emitToUsers: noop }, '../utils/logger': { error: noop },
  })
  const controller = loadModule('../src/controllers/core/session.controller.js', {
    crypto: require('node:crypto'), '../../config/db': { pool },
    '../../realtime/socket': { disconnectUserSessions: noop },
    '../../middleware/auth.middleware': { invalidateUserSessionCache: noop },
    '../../services/push.service': {
      deletePushSubscriptionsByUser: async (...args) => cleanup.push(['session', ...args]),
      deleteInactivePushSubscriptionsByUser: async (...args) => cleanup.push(['inactive', ...args]),
    },
    '../../services/presence.service': presenceService,
  })
  return { controller, cleanup, queries }
}

for (const revoked of [false, true]) {
  test(`revoke session cleans only its subscriptions, including repeated revocation (${revoked})`, async () => {
    const { controller, cleanup } = userControllerHarness(revoked)
    await controller.revokeSession({ params: { sessionId: '7' }, user: { id: 1 }, get: () => '' }, { json() {} }, (e) => { throw e })
    assert.deepEqual(cleanup, [['session', 1, 7]])
  })
}

test('revoke other sessions cleans invalid subscriptions without removing the current device', async () => {
  const { controller, cleanup, queries } = userControllerHarness()
  await controller.revokeOtherSessions({ user: { id: 1, session_id: 8 }, get: () => 'Bearer test-token' }, { json() {} }, (e) => { throw e })
  assert.deepEqual(cleanup, [['inactive', 1]])
  assert.match(queries[0].sql, /id <> \?/)
  assert.deepEqual([...queries[0].params], [1, 8])
})
