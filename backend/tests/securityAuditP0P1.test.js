const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const {
  assertAccessTokenSecretConfigured,
  MIN_PROD_SECRET_LENGTH,
} = require('../src/services/auth/accessToken.service')
const { toSubscriptionDto } = require('../src/services/subscriptions/subscription.service')

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
    send(payload) {
      this.body = payload
      return this
    },
  }
}

test('C-2: assertAccessTokenSecretConfigured rejects missing or short secret in production', () => {
  assert.throws(
    () => assertAccessTokenSecretConfigured({ NODE_ENV: 'production' }),
    /ACCESS_TOKEN_SECRET|32/,
  )
  assert.throws(
    () => assertAccessTokenSecretConfigured({ NODE_ENV: 'production', ACCESS_TOKEN_SECRET: 'short' }),
    /32/,
  )
  assert.doesNotThrow(() =>
    assertAccessTokenSecretConfigured({
      NODE_ENV: 'production',
      ACCESS_TOKEN_SECRET: 'a'.repeat(MIN_PROD_SECRET_LENGTH),
    }),
  )
  assert.doesNotThrow(() => assertAccessTokenSecretConfigured({ NODE_ENV: 'development' }))
})

test('H-1: downloadTransactionInvoicePdf flattens customer fields into generateSubscriptionInvoicePdf', async () => {
  let capturedArgs = null
  const filePath = path.join(__dirname, '../src/controllers/system/subscription.controller.js')
  const source = fs.readFileSync(filePath, 'utf8')
  const mockModules = {
    '../../services/subscriptions/invoicePdf.service': {
      generateSubscriptionInvoicePdf: async (args) => {
        capturedArgs = args
        return { contentType: 'application/pdf', filename: 'inv.pdf', content: Buffer.from('%PDF') }
      },
    },
    '../../services/subscriptions/subscription.service': {
      getTransactionForInvoice: async () => ({
        customer: {
          email: 'buyer@example.test',
          fullName: 'Buyer One',
          phone: '0900000001',
          userPublicId: 'u-buyer-1',
        },
        transaction: { id: 'tx-1' },
        subscription: { id: 'sub-1' },
      }),
    },
    '../../utils/allowedOrigins': {
      getAllowedOrigins: () => ['http://localhost:5173'],
    },
  }
  const noop = () => {}
  const ctx = {
    module: { exports: {} },
    exports: {},
    console,
    process,
    Buffer,
    URL,
    Date,
    setTimeout,
    clearTimeout,
    require(name) {
      if (name in mockModules) return mockModules[name]
      if (name === 'crypto') return require('node:crypto')
      if (name.startsWith('../../')) return new Proxy({}, { get: () => noop })
      return require(name)
    },
  }
  ctx.exports = ctx.module.exports
  vm.runInNewContext(source, ctx)

  const res = createMockRes()
  await ctx.module.exports.downloadTransactionInvoicePdf(
    { params: { transactionId: 'tx-1' }, user: { id: 10, role: 'user' } },
    res,
    (err) => { throw err },
  )

  assert.equal(res.statusCode, 200)
  assert.equal(capturedArgs.email, 'buyer@example.test')
  assert.equal(capturedArgs.fullName, 'Buyer One')
  assert.equal(capturedArgs.phone, '0900000001')
  assert.equal(capturedArgs.userPublicId, 'u-buyer-1')
})

test('H-3: toSubscriptionDto prefers source_provider over enum fallback source', () => {
  const dto = toSubscriptionDto({
    public_id: 'sub-1',
    plan_tier: 'pro',
    billing_cycle: 'monthly',
    status: 'active',
    source: 'sandbox',
    source_provider: 'stripe',
  })
  assert.equal(dto.source, 'stripe')

  const fallbackDto = toSubscriptionDto({
    public_id: 'sub-2',
    plan_tier: 'plus',
    billing_cycle: 'yearly',
    status: 'active',
    source: 'sandbox',
    source_provider: null,
  })
  assert.equal(fallbackDto.source, 'sandbox')
})

test('H-4: setup2FA rejects with 409 TWO_FACTOR_ALREADY_ENABLED when 2FA is active', async () => {
  const filePath = path.join(__dirname, '../src/controllers/system/authTwoFactor.controller.js')
  const source = fs.readFileSync(filePath, 'utf8')
  const ctx = {
    module: { exports: {} },
    exports: {},
    console,
    process,
    Date,
    Buffer,
    require(name) {
      if (name === '../../config/db') {
        return {
          pool: {
            execute: async (sql) => {
              if (sql.includes('SELECT two_factor_enabled FROM users')) {
                return [[{ two_factor_enabled: 1 }]]
              }
              return [[]]
            },
          },
        }
      }
      if (name === '../../services/auth/twoFactor.service') {
        return {
          TWO_FACTOR_SETUP_TTL_MS: 300000,
          cleanupExpiredTwoFactorChallenges: async () => {},
          generateTotpSecret: () => 'SECRET',
          generateTotpQrCodeDataUrl: async () => 'data:image/png;base64,',
        }
      }
      if (name.startsWith('../../')) return new Proxy({}, { get: () => async () => {} })
      return require(name)
    },
  }
  ctx.exports = ctx.module.exports
  vm.runInNewContext(source, ctx)

  const res = createMockRes()
  await ctx.module.exports.setup2FA({ user: { id: 1, email: 'u@example.test' } }, res, (err) => {
    throw err
  })
  assert.equal(res.statusCode, 409)
  assert.equal(res.body.code, 'TWO_FACTOR_ALREADY_ENABLED')
})

test('H-5: accountExtras enforces production SMS gate and email change password step-up', async () => {
  const filePath = path.join(__dirname, '../src/controllers/core/accountExtras.controller.js')
  const source = fs.readFileSync(filePath, 'utf8')
  const prevNodeEnv = process.env.NODE_ENV
  const prevSms = process.env.SMS_PROVIDER_ENABLED
  const ctx = {
    module: { exports: {} },
    exports: {},
    console,
    process,
    Date,
    Buffer,
    require(name) {
      if (name === '../../config/db') {
        return {
          pool: {
            execute: async (sql) => {
              if (sql.includes('SELECT email, full_name, password_hash')) {
                return [[{
                  email: 'old@example.test',
                  full_name: 'Owner Test',
                  password_hash: '$2a$10$invalidhashplaceholderonly0000000000000000000000000',
                  two_factor_enabled: 0,
                  two_factor_secret: null,
                }]]
              }
              return [[]]
            },
          },
        }
      }
      if (name === 'bcryptjs') {
        return { compare: async () => false }
      }
      if (name === '../../utils/passwordHash') {
        return { verifyPassword: async () => false, hashPassword: async () => 'synthetic', needsPasswordRehash: () => false }
      }
      if (name.startsWith('../../')) return new Proxy({}, { get: () => async () => {} })
      return require(name)
    },
  }
  ctx.exports = ctx.module.exports
  vm.runInNewContext(source, ctx)

  try {
    process.env.NODE_ENV = 'production'
    delete process.env.SMS_PROVIDER_ENABLED

    const phoneRes = createMockRes()
    await ctx.module.exports.requestPhoneChange(
      { user: { id: 1 }, body: { phone: '+84901234567' } },
      phoneRes,
      (err) => { throw err },
    )
    assert.equal(phoneRes.statusCode, 501)
    assert.equal(phoneRes.body.code, 'SMS_PROVIDER_NOT_CONFIGURED')

    const emailRes = createMockRes()
    await ctx.module.exports.requestEmailChange(
      { user: { id: 1 }, body: { email: 'new@example.test' } },
      emailRes,
      (err) => { throw err },
    )
    assert.equal(emailRes.statusCode, 422)
    assert.equal(emailRes.body.code, 'STEP_UP_PASSWORD_REQUIRED')
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = prevNodeEnv
    if (prevSms === undefined) delete process.env.SMS_PROVIDER_ENABLED
    else process.env.SMS_PROVIDER_ENABLED = prevSms
  }
})

test('H-6: /uploads blocks encoded, normalized, Windows ADS, story-music, and malformed private paths in production', async () => {
  const prevNodeEnv = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  const app = require('../src/app')
  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()

  const blockedPaths = [
    '/uploads/%6dessages/secret.png',
    '/uploads/./stories/secret.jpg',
    '/uploads/story-music/clip.mp3',
    '/uploads/messages:stream/secret.png',
    '/uploads/MESSAGES./secret.png',
    '/uploads/%E0%A4%A/secret.png',
  ]

  try {
    for (const rawPath of blockedPaths) {
      const result = await new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: rawPath, method: 'GET' }, (res) => {
          res.resume()
          res.on('end', () => resolve({ statusCode: res.statusCode, cacheControl: res.headers['cache-control'] }))
        })
        req.on('error', reject)
        req.end()
      })
      if (rawPath.includes('%E0%A4%A')) {
        assert.ok(result.statusCode === 400 || result.statusCode === 403, `Expected 400/403 for ${rawPath}, got ${result.statusCode}`)
      } else {
        assert.equal(result.statusCode, 403, `Expected 403 for ${rawPath}, got ${result.statusCode}`)
        assert.match(String(result.cacheControl || ''), /no-store/)
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve))
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = prevNodeEnv
  }
})

test('H-10: owner-only billing routes mount requireOwner in admin.routes.js', () => {
  const routesText = fs.readFileSync(
    path.join(__dirname, '../src/routes/system/admin.routes.js'),
    'utf8',
  )
  const expectedOwnerRoutes = [
    "router.post('/subscriptions/promotions', requireOwner",
    "router.put('/subscriptions/promotions/:id', requireOwner",
    "router.patch('/subscriptions/promotions/:id/toggle', requireOwner",
    "router.delete('/subscriptions/promotions/:id', requireOwner",
    "router.post('/subscriptions/coupons', requireOwner",
    "router.put('/subscriptions/coupons/:id', requireOwner",
    "router.patch('/subscriptions/coupons/:id/toggle', requireOwner",
    "router.delete('/subscriptions/coupons/:id', requireOwner",
    "router.post('/subscriptions/transactions/:transactionId/refund', requireOwner",
    "router.patch('/users/:id/subscription', requireOwner",
  ]
  for (const snippet of expectedOwnerRoutes) {
    assert.ok(routesText.includes(snippet), `Missing owner guard: ${snippet}`)
  }
})
