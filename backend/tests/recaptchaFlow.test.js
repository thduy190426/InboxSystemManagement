const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { readFileSync } = require('node:fs')

const authControllerPath = path.join(__dirname, '../src/controllers/system/auth.controller.js')
const authController = require(authControllerPath)
const { isRecaptchaEnabled, verifyRecaptchaToken, getAuthConfig } = authController

describe('reCAPTCHA verification and auth config flow', () => {
  it('skips verification cleanly when RECAPTCHA_ENABLED is not true', async () => {
    assert.equal(isRecaptchaEnabled({ RECAPTCHA_ENABLED: 'false' }), false)
    assert.equal(isRecaptchaEnabled({}), false)
    const result = await verifyRecaptchaToken('', '127.0.0.1', {
      env: { RECAPTCHA_ENABLED: 'false' },
    })
    assert.deepEqual(result, { ok: true, skipped: true })
  })

  it('fails closed with 503 RECAPTCHA_MISCONFIGURED when enabled without secret', async () => {
    const result = await verifyRecaptchaToken('some-token', '127.0.0.1', {
      env: { RECAPTCHA_ENABLED: 'true', RECAPTCHA_SECRET_KEY: '   ' },
    })
    assert.equal(result.ok, false)
    assert.equal(result.statusCode, 503)
    assert.equal(result.code, 'RECAPTCHA_MISCONFIGURED')
  })

  it('returns 400 RECAPTCHA_REQUIRED when token is missing or whitespace', async () => {
    let fetchCalled = false
    const result = await verifyRecaptchaToken('   ', '127.0.0.1', {
      env: { RECAPTCHA_ENABLED: 'true', RECAPTCHA_SECRET_KEY: 'dummy-secret' },
      fetchImpl: async () => {
        fetchCalled = true
        throw new Error('must not call fetch')
      },
    })
    assert.equal(fetchCalled, false)
    assert.equal(result.ok, false)
    assert.equal(result.statusCode, 400)
    assert.equal(result.code, 'RECAPTCHA_REQUIRED')
  })

  it('returns 503 RECAPTCHA_UNAVAILABLE on HTTP error or network failure', async () => {
    const httpErr = await verifyRecaptchaToken('tok-1', '127.0.0.1', {
      env: { RECAPTCHA_ENABLED: 'true', RECAPTCHA_SECRET_KEY: 'dummy-secret' },
      fetchImpl: async () => ({ ok: false, status: 502 }),
    })
    assert.equal(httpErr.ok, false)
    assert.equal(httpErr.statusCode, 503)
    assert.equal(httpErr.code, 'RECAPTCHA_UNAVAILABLE')

    const netErr = await verifyRecaptchaToken('tok-2', '127.0.0.1', {
      env: { RECAPTCHA_ENABLED: 'true', RECAPTCHA_SECRET_KEY: 'dummy-secret' },
      fetchImpl: async () => {
        throw new Error('network timeout')
      },
    })
    assert.equal(netErr.ok, false)
    assert.equal(netErr.statusCode, 503)
    assert.equal(netErr.code, 'RECAPTCHA_UNAVAILABLE')
  })

  it('rejects invalid Google siteverify result and exposes non-secret error codes', async () => {
    const result = await verifyRecaptchaToken('expired-tok', '203.0.113.10', {
      env: { RECAPTCHA_ENABLED: 'true', RECAPTCHA_SECRET_KEY: 'dummy-secret' },
      fetchImpl: async (_url, opts) => {
        assert.match(String(opts.body), /response=expired-tok/)
        assert.match(String(opts.body), /remoteip=203\.0\.113\.10/)
        return {
          ok: true,
          json: async () => ({ success: false, 'error-codes': ['timeout-or-duplicate'] }),
        }
      },
    })
    assert.equal(result.ok, false)
    assert.equal(result.statusCode, 400)
    assert.equal(result.code, 'RECAPTCHA_INVALID')
    assert.deepEqual(result.errorCodes, ['timeout-or-duplicate'])
  })

  it('enforces RECAPTCHA_ALLOWED_HOSTNAMES when configured', async () => {
    const rejected = await verifyRecaptchaToken('valid-tok', '127.0.0.1', {
      env: {
        RECAPTCHA_ENABLED: 'true',
        RECAPTCHA_SECRET_KEY: 'dummy-secret',
        RECAPTCHA_ALLOWED_HOSTNAMES: 'app.example.com, localhost',
      },
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ success: true, hostname: 'evil.example.net' }),
      }),
    })
    assert.equal(rejected.ok, false)
    assert.equal(rejected.statusCode, 400)
    assert.equal(rejected.code, 'RECAPTCHA_INVALID')

    const accepted = await verifyRecaptchaToken('valid-tok', '127.0.0.1', {
      env: {
        RECAPTCHA_ENABLED: 'true',
        RECAPTCHA_SECRET_KEY: 'dummy-secret',
        RECAPTCHA_ALLOWED_HOSTNAMES: 'app.example.com, localhost',
      },
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ success: true, hostname: 'LOCALHOST' }),
      }),
    })
    assert.deepEqual(accepted, { ok: true, hostname: 'LOCALHOST' })
  })

  it('getAuthConfig exposes recaptchaEnabled and recaptchaMisconfigured truthfully', () => {
    const prevEnabled = process.env.RECAPTCHA_ENABLED
    const prevSecret = process.env.RECAPTCHA_SECRET_KEY
    const capture = () => {
      let body = null
      getAuthConfig({}, { json: (payload) => { body = payload } })
      return body
    }

    try {
      process.env.RECAPTCHA_ENABLED = 'true'
      process.env.RECAPTCHA_SECRET_KEY = ''
      assert.deepEqual(
        {
          recaptchaEnabled: capture().recaptchaEnabled,
          recaptchaMisconfigured: capture().recaptchaMisconfigured,
        },
        { recaptchaEnabled: false, recaptchaMisconfigured: true },
      )

      process.env.RECAPTCHA_SECRET_KEY = 'dummy-configured-secret'
      assert.deepEqual(
        {
          recaptchaEnabled: capture().recaptchaEnabled,
          recaptchaMisconfigured: capture().recaptchaMisconfigured,
        },
        { recaptchaEnabled: true, recaptchaMisconfigured: false },
      )

      process.env.RECAPTCHA_ENABLED = 'false'
      assert.deepEqual(
        {
          recaptchaEnabled: capture().recaptchaEnabled,
          recaptchaMisconfigured: capture().recaptchaMisconfigured,
        },
        { recaptchaEnabled: false, recaptchaMisconfigured: false },
      )
    } finally {
      if (prevEnabled === undefined) delete process.env.RECAPTCHA_ENABLED
      else process.env.RECAPTCHA_ENABLED = prevEnabled
      if (prevSecret === undefined) delete process.env.RECAPTCHA_SECRET_KEY
      else process.env.RECAPTCHA_SECRET_KEY = prevSecret
    }
  })

  it('validates payloads and tracked cooldown before burning single-use reCAPTCHA token', () => {
    const src = readFileSync(authControllerPath, 'utf8')

    const regSlice = src.slice(src.indexOf('async function register('), src.indexOf('async function login('))
    assert.ok(regSlice.indexOf('validateRegisterPayload(') < regSlice.indexOf('verifyRecaptchaToken('))
    assert.ok(regSlice.indexOf('verifyRecaptchaToken(') < regSlice.indexOf('findExistingUser('))

    const loginSlice = src.slice(src.indexOf('async function login('), src.indexOf('async function verifyAccount('))
    assert.ok(loginSlice.indexOf('validateLoginPayload(') < loginSlice.indexOf('verifyRecaptchaToken('))

    const forgotSlice = src.slice(src.indexOf('async function forgotPassword('), src.indexOf('async function resetPassword('))
    assert.ok(forgotSlice.indexOf('validateForgotPasswordPayload(') < forgotSlice.indexOf('verifyRecaptchaToken('))
    assert.ok(forgotSlice.indexOf('getTrackedForgotCooldownSeconds(') < forgotSlice.indexOf('verifyRecaptchaToken('))
    assert.ok(forgotSlice.indexOf('verifyRecaptchaToken(') < forgotSlice.indexOf('getUserByEmail('))
  })
})
