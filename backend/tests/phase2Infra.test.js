const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  validateRequest,
  supportTicketCreateSchema,
  adminAnnouncementSchema,
  subscriptionCheckoutSchema,
} = require('../src/middleware/validate.middleware')
const { magicBytesMessageMiddleware } = require('../src/utils/uploadMagicBytes')
const { parseSentryDsn } = require('../src/services/telemetry.service')
const { createRedisRateLimitStore } = require('../src/config/redis')

function createMockRes() {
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

describe('Phase 2 infrastructure: Zod, MagicBytes, Telemetry, Redis rate-limit store', () => {
  it('validates support ticket and announcement payloads via Zod middleware', () => {
    const mw = validateRequest(supportTicketCreateSchema)
    const badReq = { body: { name: 'A', email: 'not-an-email', subject: 'Hi', message: 'short' } }
    const badRes = createMockRes()
    let called = false
    mw(badReq, badRes, () => {
      called = true
    })
    assert.equal(called, false)
    assert.equal(badRes.statusCode, 422)
    assert.equal(badRes.body.code, 'VALIDATION_ERROR')

    const okReq = {
      body: {
        name: '  Nguyen Van A ',
        email: 'USER@Example.com',
        subject: 'Help recover 2FA',
        message: 'I lost access to my authenticator device.',
      },
    }
    const okRes = createMockRes()
    mw(okReq, okRes, () => {
      called = true
    })
    assert.equal(called, true)
    assert.equal(okReq.body.name, 'Nguyen Van A')
    assert.equal(okReq.body.email, 'user@example.com')
    assert.equal(okReq.body.category, 'other')

    const annMw = validateRequest(adminAnnouncementSchema)
    const annRes = createMockRes()
    annMw({ body: { title: 'Hi', body: 'too short', audience: 'invalid' } }, annRes, () => {
      assert.fail('Should reject invalid announcement')
    })
    assert.equal(annRes.statusCode, 422)

    const subMw = validateRequest(subscriptionCheckoutSchema)
    const subRes = createMockRes()
    subMw({ body: { planTier: 'enterprise', billingCycle: 'weekly' } }, subRes, () => {
      assert.fail('Should reject invalid subscription checkout')
    })
    assert.equal(subRes.statusCode, 422)
  })

  it('rejects spoofed ZIP/Office/RAR/7z/OLE2 files and accepts valid magic bytes', () => {
    const fakeDocxReq = {
      file: {
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: Buffer.from('<script>alert(1)</script>'),
      },
    }
    const fakeRes = createMockRes()
    let passed = false
    magicBytesMessageMiddleware(fakeDocxReq, fakeRes, () => {
      passed = true
    })
    assert.equal(passed, false)
    assert.equal(fakeRes.statusCode, 422)

    const realZipReq = {
      file: {
        mimetype: 'application/zip',
        buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]),
      },
    }
    magicBytesMessageMiddleware(realZipReq, createMockRes(), () => {
      passed = true
    })
    assert.equal(passed, true)

    let olePassed = false
    magicBytesMessageMiddleware(
      {
        file: {
          mimetype: 'application/msword',
          buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
        },
      },
      createMockRes(),
      () => {
        olePassed = true
      },
    )
    assert.equal(olePassed, true)
  })

  it('parses Sentry DSN cleanly and computes Redis rate-limit store responses', async () => {
    const parsed = parseSentryDsn('https://publicKey123@o1234.ingest.sentry.io/98765')
    assert.deepEqual(parsed, {
      endpoint: 'https://o1234.ingest.sentry.io/api/98765/store/',
      publicKey: 'publicKey123',
    })
    assert.equal(parseSentryDsn('invalid-url'), null)

    let count = 0
    const fakeRedis = {
      async eval(_script, _numKeys, _key, windowMs) {
        count += 1
        return [count, Number(windowMs)]
      },
    }
    const store = createRedisRateLimitStore(fakeRedis)
    const r1 = await store.consume('k1', 2, 60_000)
    assert.equal(r1.allowed, true)
    assert.equal(r1.remaining, 1)
    const r2 = await store.consume('k1', 2, 60_000)
    assert.equal(r2.allowed, true)
    assert.equal(r2.remaining, 0)
    const r3 = await store.consume('k1', 2, 60_000)
    assert.equal(r3.allowed, false)
    assert.equal(r3.remaining, 0)
  })
})
