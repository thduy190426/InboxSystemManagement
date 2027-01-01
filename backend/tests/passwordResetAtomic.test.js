const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createHash } = require('node:crypto')
const validation = require('../src/utils/validation')

const controllerPath = path.join(__dirname, '../src/controllers/system/auth.controller.js')
const controllerSource = readFileSync(controllerPath, 'utf8')
const now = Date.parse('2026-12-12T06:00:00Z')
const email = 'reset-fixture@example.test'
const code = '246810'
const payload = { email, token: code, password: 'Different!842', confirmPassword: 'Different!842' }
const tokenHash = createHash('sha256').update(`${email}:${code}`).digest('hex')
const copy = (value) => structuredClone(value)

// A deterministic transaction/row-lock model, not MySQL integration. The controller
// is evaluated with an allowlisted require so no DB/socket/mail module is imported.
function makeHarness(options = {}) {
  let state = {
    password: 'original-hash',
    user: { id: 42, full_name: 'Synthetic Fixture', email, is_active: 1 },
    tokens: [{ id: 10, user_id: 42, token_hash: tokenHash, failed_attempts: 0,
      expires_at: new Date(now + 1800000), used_at: null, ...options.token }],
    sessions: [{ user_id: 42, revoked_at: null }, { user_id: 43, revoked_at: null }],
  }
  if (options.olderToken) state.tokens.unshift({ ...state.tokens[0], id: 9 })
  if (options.noToken) state.tokens = []
  if (options.inactive) state.user.is_active = 0
  const original = copy(state)
  const events = []
  const connections = []
  const failure = new Error('Synthetic reset failure')
  let held = false
  const waiters = []
  let contention = 0

  function fail(stage) {
    if (options.failAt === stage) throw failure
  }
  async function acquireLock() {
    if (held) {
      contention += 1
      await new Promise((resolve) => waiters.push(resolve))
    } else held = true
    return () => {
      const next = waiters.shift()
      if (next) next()
      else held = false
    }
  }
  function afterCommit(name) {
    assert.ok(events.includes('commit'), `${name} must follow commit`)
    assert.ok(events.lastIndexOf('release') > events.lastIndexOf('commit'), `${name} must follow release`)
    events.push(name)
  }
  const pool = {
    async execute(sql) {
      const query = sql.replace(/\s+/g, ' ').trim()
      if (query.startsWith('ALTER TABLE ')) return [[], []]
      // Only the existing post-commit presence queries may use the pool.
      if (query.startsWith('SELECT COUNT(*) AS active_session_count')) {
        afterCommit('presence')
        fail('presence')
        return [[{ active_session_count: 0 }], []]
      }
      if (query.startsWith('UPDATE users SET presence =')) return [{ affectedRows: 1 }, []]
      if (query.startsWith('SELECT show_activity_status')) return [[{ show_activity_status: 1 }], []]
      if (query.startsWith('SELECT DISTINCT participant.user_id')) return [[], []]
      assert.fail('Reset lookup/writes must use a dedicated transaction, not pool.execute')
    },
    async getConnection() {
      fail('acquire')
      let active = false
      let draft = null
      let unlock = null
      const connection = {
        closed: false,
        async beginTransaction() {
          events.push('begin')
          fail('begin')
          active = true
        },
        async execute(sql, params) {
          assert.equal(active, true)
          const query = sql.replace(/\s+/g, ' ').trim()
          if (query.startsWith('SELECT')) {
            fail('select')
            assert.match(query, /FOR UPDATE$/)
            unlock = await acquireLock()
            draft = copy(state)
            events.push('lock')
            const token = draft.tokens.filter((item) => !item.used_at).sort((a, b) => b.id - a.id)[0]
            return [token && params[0] === draft.user.email
              ? [{ ...token, ...draft.user, id: token.id }]
              : [], []]
          }
          assert.ok(draft, 'Writes must follow locked lookup')
          if (query.startsWith('UPDATE users SET password_hash')) {
            fail('password')
            assert.equal(params[1], 42)
            draft.password = params[0]
            events.push('password')
          } else if (query.startsWith('UPDATE password_reset_tokens')) {
            fail('otp')
            const isAttempt = query.includes('failed_attempts = ?')
            const byUser = query.includes('WHERE user_id = ?')
            const id = params[isAttempt ? 1 : 0]
            for (const token of draft.tokens) {
              if ((byUser ? token.user_id : token.id) !== id || token.used_at) continue
              if (isAttempt) token.failed_attempts = params[0]
              if (query.includes('used_at = CURRENT_TIMESTAMP')) token.used_at = new Date(now)
            }
            events.push('otp')
          } else if (query.startsWith('UPDATE user_sessions SET revoked_at')) {
            fail('sessions')
            for (const session of draft.sessions) {
              if (session.user_id === params[0] && !session.revoked_at) session.revoked_at = new Date(now)
            }
            events.push('sessions')
          } else assert.fail(`Unexpected transaction SQL: ${query}`)
          return [{ affectedRows: 1 }, []]
        },
        async commit() {
          assert.equal(active, true)
          fail('commit')
          state = copy(draft || state)
          active = false
          events.push('commit')
          if (unlock) { unlock(); unlock = null }
        },
        async rollback() {
          events.push('rollback')
          fail('rollback')
          active = false
          draft = null
          if (unlock) { unlock(); unlock = null }
        },
        release() {
          assert.equal(active, false, 'Do not return an open transaction to the pool')
          assert.equal(this.closed, false)
          this.closed = true
          events.push('release')
        },
        destroy() {
          active = false
          this.closed = true
          if (unlock) { unlock(); unlock = null }
          events.push('destroy')
        },
      }
      connections.push(connection)
      return connection
    },
  }
  const presenceModule = { exports: {} }
  const presenceDeps = {
    '../config/db': { pool },
    '../config/redis': { recordPresenceHeartbeatRedis: async () => false },
    '../realtime/socket': { emitToUsers() {} },
    '../utils/logger': { error() {} },
  }
  vm.runInNewContext(
    readFileSync(path.join(__dirname, '../src/services/presence.service.js'), 'utf8'),
    {
      module: presenceModule,
      require(name) {
        assert.ok(Object.hasOwn(presenceDeps, name), `Unexpected presence dependency: ${name}`)
        return presenceDeps[name]
      },
    },
    { filename: path.join(__dirname, '../src/services/presence.service.js') },
  )
  const authSessionModule = { exports: {} }
  const authSessionDeps = {
    crypto: require('node:crypto'),
    '../../config/db': { pool },
    '../mail.service': { sendEmailVerificationCode: async () => {}, sendPasswordResetCode: async () => {} },
    '../../utils/userDto': {},
    '../../utils/validation': validation,
    '../../utils/userProfileColumns': { async ensureUserProfileColumns() {} },
    '../presence.service': presenceModule.exports,
    '../security/loginAnomaly.service': {
      recordLoginAttemptSafely() {},
      resolveSessionContext: async () => ({
        device: { deviceKeyHash: null, deviceName: null, browserName: null, osName: null, userAgent: null },
        geo: { ipAddress: null, country: null, region: null, city: null, source: 'unavailable' },
      }),
    },
    './accessToken.service': require('../src/services/auth/accessToken.service'),
    './refreshCookie.service': require('../src/services/auth/refreshCookie.service'),
    '../../middleware/auth.middleware': { invalidateSessionCacheById() {} },
    '../../utils/logger': { warn() {}, error() {} },
  }
  vm.runInNewContext(
    readFileSync(path.join(__dirname, '../src/services/auth/authSession.service.js'), 'utf8'),
    {
      module: authSessionModule,
      require(name) {
        assert.ok(Object.hasOwn(authSessionDeps, name), `Unexpected authSession dependency: ${name}`)
        return authSessionDeps[name]
      },
    },
    { filename: path.join(__dirname, '../src/services/auth/authSession.service.js') },
  )
  const mocks = {
    bcryptjs: { async hash(password) { fail('hash'); return `hashed:${password}` } },
    '../../utils/passwordHash': { async hashPassword(password) { fail('hash'); return `hashed:${password}` }, verifyPassword: async () => true, needsPasswordRehash: () => false },
    crypto: require('node:crypto'),
    '../../config/db': { pool },
    '../../utils/validation': validation,
    '../../utils/userDto': require('../src/utils/userDto'),
    '../../services/mail.service': { async sendSecurityAlertEmail() { afterCommit('email') } },
    '../../services/push.service': { async deletePushSubscriptionsByUser() { afterCommit('push') } },
    '../../middleware/auth.middleware': {
      invalidateSessionCacheById() {},
      invalidateTokenCache() {},
      invalidateUserSessionCache() { afterCommit('cache') },
    },
    '../../services/auth/refreshCookie.service': require('../src/services/auth/refreshCookie.service'),
    '../../realtime/socket': { disconnectUserSessions() {} },
    '../../services/platformSettings.service': {},
    '../../services/user/accountLifecycle.service': {
      cancelAccountRecoveryChallenge: async () => false,
      guardAccountLifecycleOnLogin: async () => null,
      recoverAccountWithToken: async () => null,
    },
    '../../services/presence.service': presenceModule.exports,
    '../../services/security/loginAnomaly.service': { recordLoginAttemptSafely() {} },
    '../../services/auth/authSession.service': authSessionModule.exports,
    '../../utils/logger': { warn() {}, error() {} },
  }
  const module = { exports: {} }
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])) }
    static now() { return now }
  }
  vm.runInNewContext(controllerSource, {
    module,
    require(name) {
      assert.ok(Object.hasOwn(mocks, name), `Unexpected dependency: ${name}`)
      return mocks[name]
    },
    process: { env: {} },
    Date: FixedDate,
  }, { filename: controllerPath })

  return {
    options, events, connections, failure, original,
    get state() { return state },
    get contention() { return contention },
    async reset(body = payload) {
      const response = {
        statusCode: 200, body: null,
        status(statusCode) { this.statusCode = statusCode; return this },
        json(value) { this.body = JSON.parse(JSON.stringify(value)); return this },
      }
      let error = null
      await module.exports.resetPassword({ body }, response, (value) => { error = value })
      return { ...response, error }
    },
  }
}

function assertUnchanged(harness) {
  assert.deepEqual(harness.state, harness.original)
  for (const effect of ['cache', 'push', 'presence', 'email']) {
    assert.equal(harness.events.includes(effect), false, `No ${effect} before commit`)
  }
  assert.ok(harness.connections.every((connection) => connection.closed))
}

describe('password reset atomicity', () => {
  it('commits password, all outstanding OTPs and sessions before external effects; rejects replay', async () => {
    const h = makeHarness({ olderToken: true })
    const result = await h.reset({ ...payload, email: ` ${email.toUpperCase()} ` })
    assert.equal(result.error, null)
    assert.equal(result.statusCode, 200)
    assert.deepEqual(result.body, { message: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.' })
    assert.equal(h.state.password, `hashed:${payload.password}`)
    assert.ok(h.state.tokens.every((token) => token.used_at))
    assert.ok(h.state.sessions[0].revoked_at)
    assert.equal(h.state.sessions[1].revoked_at, null)
    assert.ok(h.events.indexOf('sessions') < h.events.indexOf('commit'))
    assert.ok(h.events.indexOf('commit') < h.events.indexOf('cache'))
    const replay = await h.reset()
    assert.equal(replay.statusCode, 400)
    assert.equal(replay.error, null)
    assert.equal(h.events.filter((event) => event === 'commit').length, 1)
  })

  it('serializes concurrent valid submissions so exactly one consumes the OTP', async () => {
    const h = makeHarness({ olderToken: true })
    const results = await Promise.all([h.reset(), h.reset({ ...payload, password: 'Another!357', confirmPassword: 'Another!357' })])
    assert.deepEqual(results.map((result) => result.statusCode).sort(), [200, 400])
    assert.ok(results.every((result) => result.error === null))
    assert.ok(h.contention > 0, 'Both requests must overlap at the modeled row lock')
    assert.equal(h.events.filter((event) => event === 'password').length, 1)
    assert.ok(h.connections.every((connection) => connection.closed))
  })

  it('does not lose concurrent failed attempts and consumes the OTP at five', async () => {
    const h = makeHarness()
    const results = await Promise.all(Array.from({ length: 7 }, () => h.reset({ ...payload, token: '135790' })))
    assert.ok(results.every((result) => result.error === null))
    assert.equal(results.filter((result) => result.statusCode === 429).length, 1)
    assert.equal(results.filter((result) => result.statusCode === 400).length, 6)
    assert.equal(h.state.tokens[0].failed_attempts, 5)
    assert.ok(h.state.tokens[0].used_at)
    assert.equal(h.state.password, h.original.password)
    assert.deepEqual(h.state.sessions, h.original.sessions)
    assert.ok(h.contention > 0)
    assert.ok(h.connections.every((connection) => connection.closed))
    assert.equal((await h.reset()).statusCode, 400)
  })

  it('persists a wrong-code increment with the existing 400 response', async () => {
    const h = makeHarness()
    const result = await h.reset({ ...payload, token: '135790' })
    assert.equal(result.statusCode, 400)
    assert.deepEqual(result.body, { message: 'Mã đặt lại mật khẩu không đúng' })
    assert.equal(result.error, null)
    assert.equal(h.state.tokens[0].failed_attempts, 1)
    assert.equal(h.state.tokens[0].used_at, null)
    assert.equal(h.events.filter((event) => event === 'commit').length, 1)
  })

  it('consumes an already exhausted OTP and preserves the 429 response', async () => {
    const h = makeHarness({ token: { failed_attempts: 5 } })
    const result = await h.reset()
    assert.equal(result.statusCode, 429)
    assert.deepEqual(result.body, { message: 'Bạn đã nhập sai mã đặt lại mật khẩu quá nhiều lần. Vui lòng yêu cầu gửi lại mã mới.' })
    assert.equal(result.error, null)
    assert.ok(h.state.tokens[0].used_at)
    assert.equal(h.state.password, h.original.password)
  })

  for (const [name, options] of [
    ['missing', { noToken: true }],
    ['used', { token: { used_at: new Date(now) } }],
    ['expired at the boundary', { token: { expires_at: new Date(now) } }],
    ['inactive user', { inactive: true }],
  ]) {
    it(`rejects ${name} OTP state without changing anything`, async () => {
      const h = makeHarness(options)
      const result = await h.reset()
      assert.equal(result.statusCode, 400)
      assert.deepEqual(result.body, { message: 'Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn' })
      assert.equal(result.error, null)
      assertUnchanged(h)
    })
  }

  it('preserves field validation and 422 without consuming an attempt', async () => {
    const h = makeHarness()
    const result = await h.reset({ ...payload, password: 'weak', confirmPassword: 'weak' })
    assert.equal(result.statusCode, 422)
    assert.equal(result.error, null)
    assert.equal(result.body.message, 'Dữ liệu đặt lại mật khẩu không hợp lệ')
    assert.ok(result.body.errors.password)
    assertUnchanged(h)
  })

  for (const stage of ['acquire', 'begin', 'select', 'hash', 'password', 'otp', 'sessions', 'commit']) {
    it(`propagates ${stage} failure, leaves no partial state, and closes its connection`, async () => {
      const h = makeHarness({ failAt: stage })
      const result = await h.reset()
      assert.equal(result.error, h.failure)
      assert.equal(result.body, null)
      assertUnchanged(h)
      if (!['acquire', 'begin'].includes(stage)) assert.ok(h.events.includes('rollback'))
      h.options.failAt = null
      assert.equal((await h.reset()).statusCode, 200, 'OTP remains retryable after rollback')
    })
  }

  it('rolls back a failed attempt when its commit fails', async () => {
    const h = makeHarness({ failAt: 'commit', token: { failed_attempts: 4 } })
    const result = await h.reset({ ...payload, token: '135790' })
    assert.equal(result.error, h.failure)
    assert.equal(result.body, null)
    assertUnchanged(h)
  })

  it('does not return a connection with an unrolled-back transaction to the pool', async () => {
    const h = makeHarness({ failAt: 'rollback', token: { expires_at: new Date(now) } })
    const result = await h.reset()
    assert.equal(result.error, h.failure)
    assert.ok(h.events.includes('destroy'))
    assert.equal(h.events.includes('release'), false)
    assertUnchanged(h)
  })

  it('does not undo committed credentials when post-commit presence refresh fails', async () => {
    const h = makeHarness({ failAt: 'presence' })
    const result = await h.reset()
    assert.equal(result.error, h.failure)
    assert.equal(h.state.password, `hashed:${payload.password}`)
    assert.ok(h.state.tokens[0].used_at)
    assert.ok(h.state.sessions[0].revoked_at)
    assert.equal(h.events.includes('rollback'), false)
    assert.ok(h.events.includes('cache'))
    assert.ok(h.connections.every((connection) => connection.closed))
  })
})
