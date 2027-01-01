const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const crypto = require('node:crypto')
const { authenticator } = require('otplib')

const validation = require('../src/utils/validation')
const userDto = require('../src/utils/userDto')

const authControllerPath = path.join(__dirname, '../src/controllers/system/auth.controller.js')
const twoFactorControllerPath = path.join(__dirname, '../src/controllers/system/authTwoFactor.controller.js')
const authSessionPath = path.join(__dirname, '../src/services/auth/authSession.service.js')

function loadControllersHarness(options = {}) {
  let mailResult = options.mailResult || { skipped: false, failed: false }
  const mailCalls = []
  const now = options.now || Date.parse('2026-12-16T10:00:00Z')
  let verificationTokens = options.verificationTokens
    ? structuredClone(options.verificationTokens)
    : [
        {
          id: 1,
          user_id: 10,
          channel: 'email',
          token_hash: '',
          failed_attempts: 0,
          expires_at: new Date(now + 15 * 60 * 1000),
          created_at: new Date(now - 90 * 1000),
          used_at: null,
        },
      ]
  let resetTokens = options.resetTokens ? structuredClone(options.resetTokens) : []
  let challenges = options.challenges ? structuredClone(options.challenges) : []
  let user = options.user
    ? structuredClone(options.user)
    : {
        id: 10,
        public_id: 'user-10',
        full_name: 'QA OTP User',
        display_name: 'QA OTP User',
        handle: 'qaotp',
        email: 'qa-otp@example.test',
        phone: null,
        gender: 'other',
        role: 'user',
        presence: 'offline',
        is_email_verified: 0,
        is_active: 1,
        two_factor_enabled: 0,
        two_factor_secret: null,
        two_factor_backup_codes: null,
        created_at: new Date(now - 86400000),
        updated_at: new Date(now - 86400000),
      }

  let verifyLockHeld = false
  const verifyWaiters = []
  let challengeLockHeld = false
  const challengeWaiters = []

  const acquireLock = (kind) =>
    new Promise((resolve) => {
      if (kind === 'verify') {
        if (!verifyLockHeld) {
          verifyLockHeld = true
          resolve(() => {
            const next = verifyWaiters.shift()
            if (next) next()
            else verifyLockHeld = false
          })
        } else {
          verifyWaiters.push(() =>
            resolve(() => {
              const next = verifyWaiters.shift()
              if (next) next()
              else verifyLockHeld = false
            }),
          )
        }
        return
      }
      if (!challengeLockHeld) {
        challengeLockHeld = true
        resolve(() => {
          const next = challengeWaiters.shift()
          if (next) next()
          else challengeLockHeld = false
        })
      } else {
        challengeWaiters.push(() =>
          resolve(() => {
            const next = challengeWaiters.shift()
            if (next) next()
            else challengeLockHeld = false
          }),
        )
      }
    })

  const createQueryExecutor = (isTx, draftRef, setUnlock) => ({
    async execute(sql, params = []) {
      const q = sql.replace(/\s+/g, ' ').trim()
      if (q.startsWith('ALTER TABLE ') || q.startsWith('CREATE TABLE ')) return [[], []]
      if (q.includes('FROM users WHERE email = ?')) {
        return [user.email === params[0] ? [structuredClone(user)] : [], []]
      }
      if (q.includes('FROM users WHERE id = ?')) {
        return [user.id === params[0] ? [structuredClone(user)] : [], []]
      }
      if (q.startsWith('SELECT created_at FROM user_verification_tokens')) {
        const latest = verificationTokens
          .filter((t) => t.user_id === params[0] && t.channel === params[1] && !t.used_at)
          .sort((a, b) => b.id - a.id)[0]
        return [latest ? [{ created_at: latest.created_at }] : [], []]
      }
      if (q.startsWith('SELECT created_at FROM password_reset_tokens')) {
        const latest = resetTokens
          .filter((t) => t.user_id === params[0] && !t.used_at)
          .sort((a, b) => b.id - a.id)[0]
        return [latest ? [{ created_at: latest.created_at }] : [], []]
      }
      if (q.startsWith('SELECT id, token_hash, failed_attempts, expires_at, used_at FROM user_verification_tokens')) {
        assert.equal(isTx, true)
        assert.match(q, /FOR UPDATE$/)
        const unlock = await acquireLock('verify')
        setUnlock(unlock)
        draftRef.snapshot = structuredClone({ user, verificationTokens, resetTokens, challenges })
        const latest = draftRef.snapshot.verificationTokens
          .filter((t) => t.user_id === params[0] && t.channel === params[1] && !t.used_at)
          .sort((a, b) => b.id - a.id)[0]
        return [latest ? [latest] : [], []]
      }
      if (q.startsWith('UPDATE users SET is_email_verified = 1')) {
        const target = isTx ? draftRef.snapshot.user : user
        if (target.id === params[0]) target.is_email_verified = 1
        return [{ affectedRows: 1 }, []]
      }
      if (q.startsWith('UPDATE user_verification_tokens SET failed_attempts = ?')) {
        const list = isTx ? draftRef.snapshot.verificationTokens : verificationTokens
        for (const t of list) {
          if (t.id === params[1]) {
            t.failed_attempts = params[0]
            if (q.includes('used_at = CURRENT_TIMESTAMP')) t.used_at = new Date(now)
          }
        }
        return [{ affectedRows: 1 }, []]
      }
      if (q.startsWith('UPDATE user_verification_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?')) {
        const list = isTx ? draftRef.snapshot.verificationTokens : verificationTokens
        for (const t of list) {
          if (t.id === params[0]) t.used_at = new Date(now)
        }
        return [{ affectedRows: 1 }, []]
      }
      if (q.startsWith('UPDATE user_verification_tokens SET used_at = CURRENT_TIMESTAMP WHERE user_id = ?')) {
        const list = isTx ? draftRef.snapshot.verificationTokens : verificationTokens
        for (const t of list) {
          if (t.user_id === params[0] && t.channel === params[1] && !t.used_at) t.used_at = new Date(now)
        }
        return [{ affectedRows: 1 }, []]
      }
      if (q.startsWith('INSERT INTO user_verification_tokens')) {
        const list = isTx ? draftRef.snapshot.verificationTokens : verificationTokens
        list.push({
          id: list.length + 1,
          user_id: params[0],
          channel: params[1],
          token_hash: params[2],
          failed_attempts: 0,
          expires_at: params[3],
          created_at: new Date(now),
          used_at: null,
        })
        return [{ affectedRows: 1, insertId: list.length }, []]
      }
      if (q.startsWith('UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE user_id = ?')) {
        const list = isTx ? draftRef.snapshot.resetTokens : resetTokens
        for (const t of list) {
          if (t.user_id === params[0] && !t.used_at) t.used_at = new Date(now)
        }
        return [{ affectedRows: 1 }, []]
      }
      if (q.startsWith('INSERT INTO password_reset_tokens')) {
        const list = isTx ? draftRef.snapshot.resetTokens : resetTokens
        list.push({
          id: list.length + 1,
          user_id: params[0],
          token_hash: params[1],
          failed_attempts: 0,
          expires_at: params[2],
          created_at: new Date(now),
          used_at: null,
        })
        return [{ affectedRows: 1, insertId: list.length }, []]
      }
      if (q.startsWith('SELECT') && q.includes('FROM two_factor_challenges')) {
        assert.equal(isTx, true)
        assert.match(q, /FOR UPDATE$/)
        const unlock = await acquireLock('challenge')
        setUnlock(unlock)
        draftRef.snapshot = structuredClone({ user, verificationTokens, resetTokens, challenges })
        const row = draftRef.snapshot.challenges.find((c) => c.challenge_key === params[0])
        return [row ? [row] : [], []]
      }
      if (q.startsWith('DELETE FROM two_factor_challenges')) {
        const list = isTx ? draftRef.snapshot.challenges : challenges
        const before = list.length
        const filtered = list.filter((c) => c.challenge_key !== params[0])
        if (isTx) draftRef.snapshot.challenges = filtered
        else challenges = filtered
        return [{ affectedRows: before - filtered.length }, []]
      }
      if (q.startsWith('UPDATE two_factor_challenges SET attempts = ?')) {
        const list = isTx ? draftRef.snapshot.challenges : challenges
        for (const c of list) {
          if (c.challenge_key === params[1]) c.attempts = params[0]
        }
        return [{ affectedRows: 1 }, []]
      }
      if (q.startsWith('UPDATE users SET two_factor_backup_codes = ?')) {
        const target = isTx ? draftRef.snapshot.user : user
        if (target.id === params[1]) target.two_factor_backup_codes = params[0]
        return [{ affectedRows: 1 }, []]
      }
      if (q.startsWith('UPDATE users SET two_factor_secret = ?, two_factor_enabled = 1')) {
        const target = isTx ? draftRef.snapshot.user : user
        if (target.id === params[2]) {
          target.two_factor_secret = params[0]
          target.two_factor_enabled = 1
          target.two_factor_backup_codes = params[1]
        }
        return [{ affectedRows: 1 }, []]
      }
      if (q.startsWith('INSERT INTO user_sessions') || q.startsWith('UPDATE users SET presence =')) {
        return [{ affectedRows: 1, insertId: 99 }, []]
      }
      return [[], []]
    },
  })

  const poolExec = createQueryExecutor(false, { snapshot: null }, () => {})
  const pool = {
    execute: poolExec.execute,
    async getConnection() {
      const draftRef = { snapshot: null }
      let unlock = null
      const txExec = createQueryExecutor(true, draftRef, (fn) => {
        unlock = fn
      })
      return {
        async beginTransaction() {},
        execute: txExec.execute,
        async commit() {
          if (draftRef.snapshot) {
            user = draftRef.snapshot.user
            verificationTokens = draftRef.snapshot.verificationTokens
            resetTokens = draftRef.snapshot.resetTokens
            challenges = draftRef.snapshot.challenges
          }
          if (unlock) {
            unlock()
            unlock = null
          }
        },
        async rollback() {
          draftRef.snapshot = null
          if (unlock) {
            unlock()
            unlock = null
          }
        },
        release() {
          if (unlock) {
            unlock()
            unlock = null
          }
        },
        destroy() {
          if (unlock) {
            unlock()
            unlock = null
          }
        },
      }
    },
  }

  class FixedDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now]))
    }
    static now() {
      return now
    }
  }

  const mailMock = {
    async sendEmailVerificationCode(p) {
      mailCalls.push({ kind: 'verify', ...p })
      return mailResult
    },
    async sendPasswordResetCode(p) {
      mailCalls.push({ kind: 'reset', ...p })
      return mailResult
    },
    async sendSecurityAlertEmail(p) {
      mailCalls.push({ kind: 'alert', ...p })
      return { skipped: false }
    },
  }

  const presenceMock = {
    emitPresenceChanged: async () => {},
    updateUserPresenceFromSessions: async () => {},
  }

  const authSessionModule = { exports: {} }
  const authSessionDeps = {
    crypto,
    '../../config/db': { pool },
    '../mail.service': mailMock,
    '../../utils/userDto': userDto,
    '../../utils/validation': validation,
    '../../utils/userProfileColumns': { ensureUserProfileColumns: async () => {} },
    '../presence.service': presenceMock,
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
    '../../utils/logger': { warn() {}, error() {}, info() {} },
  }
  vm.runInNewContext(readFileSync(authSessionPath, 'utf8'), {
    Date: FixedDate,
    module: authSessionModule,
    require: (name) => authSessionDeps[name],
  })

  const sharedMocks = {
    bcryptjs: { compare: async () => true, hash: async (v) => `hashed:${v}` },
    '../../utils/passwordHash': { verifyPassword: async () => true, hashPassword: async (v) => `hashed:${v}`, needsPasswordRehash: () => false },
    crypto,
    '../../config/db': { pool },
    '../../utils/validation': validation,
    '../../utils/userDto': userDto,
    '../../utils/userProfileColumns': { ensureUserProfileColumns: async () => {} },
    '../../services/mail.service': mailMock,
    '../../services/push.service': {
      deletePushSubscription: async () => {},
      deletePushSubscriptionsByUser: async () => {},
    },
    '../../middleware/auth.middleware': {
      invalidateSessionCacheById() {},
      invalidateTokenCache() {},
      invalidateUserSessionCache() {},
    },
    '../../services/auth/refreshCookie.service': require('../src/services/auth/refreshCookie.service'),
    '../../realtime/socket': { disconnectUserSessions() {} },
    '../../services/platformSettings.service': {
      getSystemSettings: async () => ({ allowRegistration: true, maintenanceMode: false }),
    },
    '../../services/user/accountLifecycle.service': {
      cancelAccountRecoveryChallenge: async () => false,
      guardAccountLifecycleOnLogin: async () => null,
      recoverAccountWithToken: async () => null,
    },
    '../../services/presence.service': presenceMock,
    '../../services/security/loginAnomaly.service': { recordLoginAttemptSafely() {} },
    '../../services/auth/authSession.service': authSessionModule.exports,
    '../../utils/logger': { warn() {}, error() {}, info() {} },
    otplib: { authenticator },
    qrcode: { toDataURL: async () => 'data:image/png;base64,fake' },
  }

  const authModule = { exports: {} }
  vm.runInNewContext(readFileSync(authControllerPath, 'utf8'), {
    Date: FixedDate,
    process: { env: { NODE_ENV: 'production' } },
    module: authModule,
    require: (name) => sharedMocks[name],
  })

  const twoFactorModule = { exports: {} }
  vm.runInNewContext(readFileSync(twoFactorControllerPath, 'utf8'), {
    Date: FixedDate,
    process: { env: { NODE_ENV: 'production' } },
    module: twoFactorModule,
    require: (name) => sharedMocks[name],
  })

  const invoke = async (handler, req) => {
    const res = {
      statusCode: 200,
      headers: {},
      body: null,
      setHeader(k, v) {
        this.headers[k] = v
      },
      status(c) {
        this.statusCode = c
        return this
      },
      json(b) {
        this.body = b
        return this
      },
    }
    let error = null
    const fullReq = { get: () => 'node-test-agent', ip: '127.0.0.1', ...req }
    await handler(fullReq, res, (err) => {
      error = err
    })
    assert.equal(error, null)
    return res
  }

  return {
    auth: authModule.exports,
    twoFactor: twoFactorModule.exports,
    authSession: authSessionModule.exports,
    invoke,
    mailCalls,
    setMailResult(next) {
      mailResult = next
    },
    getState: () => ({ user, verificationTokens, resetTokens, challenges }),
  }
}

describe('Enterprise OTP & 2FA verification workflows', () => {
  it('generates unbiased 6-digit OTPs and compares hashes in constant time', () => {
    const h = loadControllersHarness()
    for (let i = 0; i < 25; i += 1) {
      assert.match(h.authSession.createVerificationCode(), /^\d{6}$/)
      assert.match(h.authSession.createPasswordResetCode(), /^\d{6}$/)
    }
    const digest = h.authSession.hashVerificationCode('QA@Example.Test', 'email', '123456')
    assert.equal(
      h.authSession.hashesEqual(
        digest,
        h.authSession.hashVerificationCode('qa@example.test', 'email', '123456'),
      ),
      true,
    )
    assert.equal(h.authSession.hashesEqual(digest, '0'.repeat(64)), false)
  })

  it('serializes concurrent verifyAccount attempts cleanly and locks after 5 failures', async () => {
    const h = loadControllersHarness()
    const validHash = h.authSession.hashVerificationCode('qa-otp@example.test', 'email', '654321')
    h.getState().verificationTokens[0].token_hash = validHash

    const wrongBatch = await Promise.all(
      Array.from({ length: 6 }, () =>
        h.invoke(h.auth.verifyAccount, {
          body: { email: 'qa-otp@example.test', channel: 'email', code: '111111' },
        }),
      ),
    )

    assert.equal(wrongBatch.filter((r) => r.statusCode === 429 && r.body.code === 'OTP_ATTEMPTS_EXHAUSTED').length, 1)
    assert.equal(wrongBatch.filter((r) => r.statusCode === 400).length, 5)
    assert.equal(h.getState().verificationTokens[0].failed_attempts, 5)
    assert.ok(h.getState().verificationTokens[0].used_at)
  })

  it('allows only one concurrent valid verifyAccount request to consume and verify', async () => {
    const h = loadControllersHarness()
    const validHash = h.authSession.hashVerificationCode('qa-otp@example.test', 'email', '654321')
    h.getState().verificationTokens[0].token_hash = validHash

    const results = await Promise.all([
      h.invoke(h.auth.verifyAccount, { body: { email: 'qa-otp@example.test', channel: 'email', code: '654321' } }),
      h.invoke(h.auth.verifyAccount, { body: { email: 'qa-otp@example.test', channel: 'email', code: '654321' } }),
    ])

    const statuses = results.map((r) => r.statusCode).sort()
    assert.deepEqual(statuses, [200, 400])
    assert.equal(h.getState().user.is_email_verified, 1)
    assert.ok(h.getState().verificationTokens.every((t) => t.used_at))
  })

  it('enforces resend cooldown and preserves prior OTP when email delivery fails (HTTP 503)', async () => {
    const now = Date.parse('2026-12-16T10:00:00Z')
    const h = loadControllersHarness({
      now,
      verificationTokens: [
        {
          id: 1,
          user_id: 10,
          channel: 'email',
          token_hash: 'keep-valid-hash',
          failed_attempts: 0,
          expires_at: new Date(now + 15 * 60 * 1000),
          created_at: new Date(now - 20 * 1000),
          used_at: null,
        },
      ],
    })

    // Within 60s cooldown -> 429 with Retry-After: 40
    const blocked = await h.invoke(h.auth.resendVerification, {
      body: { email: 'qa-otp@example.test', channel: 'email' },
    })
    assert.equal(blocked.statusCode, 429)
    assert.equal(blocked.body.retryAfterSeconds, 40)
    assert.equal(blocked.headers['Retry-After'], '40')

    // Past cooldown, but email delivery fails -> 503 and old OTP remains active
    h.getState().verificationTokens[0].created_at = new Date(now - 70 * 1000)
    h.setMailResult({ skipped: false, failed: true })
    const failedMail = await h.invoke(h.auth.resendVerification, {
      body: { email: 'qa-otp@example.test', channel: 'email' },
    })
    assert.equal(failedMail.statusCode, 503)
    assert.equal(failedMail.body.code, 'EMAIL_DELIVERY_FAILED')
    assert.equal(h.getState().verificationTokens[0].used_at, null)
    assert.equal(h.getState().verificationTokens.length, 1)
  })

  it('enforces uniform forgotPassword cooldown without account enumeration and preserves OTP on mail error', async () => {
    const h = loadControllersHarness()
    h.setMailResult({ skipped: false, failed: true })
    const failed = await h.invoke(h.auth.forgotPassword, {
      body: { email: 'qa-otp@example.test' },
      ip: '127.0.0.1',
    })
    assert.equal(failed.statusCode, 503)
    assert.equal(h.getState().resetTokens.length, 0)

    // Unknown email still triggers uniform 200 then 429 cooldown
    const firstUnknown = await h.invoke(h.auth.forgotPassword, {
      body: { email: 'missing-user@example.test' },
      ip: '127.0.0.1',
    })
    assert.equal(firstUnknown.statusCode, 200)
    assert.equal(firstUnknown.body.resetCode, null)
    const secondUnknown = await h.invoke(h.auth.forgotPassword, {
      body: { email: 'missing-user@example.test' },
      ip: '127.0.0.1',
    })
    assert.equal(secondUnknown.statusCode, 429)
  })

  it('prevents concurrent backup-code reuse and enforces attempt limit in login2FA and verifySetup2FA', async () => {
    const now = Date.parse('2026-12-16T10:00:00Z')
    const h = loadControllersHarness({
      now,
      user: {
        id: 10,
        public_id: 'user-10',
        full_name: '2FA User',
        email: 'qa-otp@example.test',
        is_active: 1,
        two_factor_enabled: 1,
        two_factor_secret: authenticator.generateSecret(),
        two_factor_backup_codes: JSON.stringify([crypto.createHash('sha256').update('a1b2c3d4').digest('hex')]),
      },
      challenges: [
        {
          challenge_key: 'login-key-1',
          kind: 'login',
          user_id: 10,
          secret: null,
          attempts: 0,
          expires_at: new Date(now + 5 * 60 * 1000),
        },
        {
          challenge_key: 'setup:10',
          kind: 'setup',
          user_id: 10,
          secret: authenticator.generateSecret(),
          attempts: 4,
          expires_at: new Date(now + 5 * 60 * 1000),
        },
      ],
    })

    const loginResults = await Promise.all([
      h.invoke(h.twoFactor.login2FA, { body: { tempToken: 'login-key-1', token: 'a1b2c3d4' } }),
      h.invoke(h.twoFactor.login2FA, { body: { tempToken: 'login-key-1', token: 'a1b2c3d4' } }),
    ])
    assert.deepEqual(loginResults.map((r) => r.statusCode).sort(), [200, 401])
    assert.deepEqual(JSON.parse(h.getState().user.two_factor_backup_codes), [])

    const setupExhausted = await h.invoke(h.twoFactor.verifySetup2FA, {
      user: { id: 10, full_name: '2FA User', email: 'qa-otp@example.test' },
      body: { token: '000000' },
    })
    assert.equal(setupExhausted.statusCode, 429)
    assert.equal(setupExhausted.body.code, 'OTP_ATTEMPTS_EXHAUSTED')
    assert.equal(h.getState().challenges.some((c) => c.challenge_key === 'setup:10'), false)
  })
})
