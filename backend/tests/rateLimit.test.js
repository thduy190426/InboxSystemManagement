const { describe, it, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const {
  checkSocketRateLimit,
  createRateLimiter,
  cleanupExpiredBuckets,
  forgotPasswordTargetEmailRateLimit,
  globalRateLimit,
  isLoopbackIp,
  setRateLimitStore,
  _buckets,
} = require('../src/middleware/rateLimit.middleware')

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name] = value
    },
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

describe('rateLimit middleware', () => {
  const origEnv = { ...process.env }

  afterEach(() => {
    _buckets.clear()
    process.env = { ...origEnv }
  })

  it('permits requests up to the limit and blocks subsequent requests with 429', () => {
    const limiter = createRateLimiter({
      limit: 2,
      windowMs: 60_000,
      keyPrefix: 'test:unit',
      message: 'Rate limit exceeded',
    })

    const req = { ip: '198.51.100.10' }
    let nextCount = 0

    const res1 = createMockRes()
    limiter(req, res1, () => {
      nextCount += 1
    })
    assert.equal(nextCount, 1)
    assert.equal(res1.headers['X-RateLimit-Remaining'], '1')

    const res2 = createMockRes()
    limiter(req, res2, () => {
      nextCount += 1
    })
    assert.equal(nextCount, 2)
    assert.equal(res2.headers['X-RateLimit-Remaining'], '0')

    const res3 = createMockRes()
    limiter(req, res3, () => {
      nextCount += 1
    })
    assert.equal(nextCount, 2)
    assert.equal(res3.statusCode, 429)
    assert.equal(res3.headers['X-RateLimit-Remaining'], '0')
    assert.ok(Number(res3.headers['Retry-After']) >= 1)
    assert.ok(Number(res3.headers['X-RateLimit-Reset']) > 0)
    assert.equal(res3.body.message, 'Rate limit exceeded')
  })

  it('enforces target-email limit across rotating IPs and exposes socket/store hooks', () => {
    for (let i = 0; i < 10; i += 1) {
      const res = createMockRes()
      let ok = false
      forgotPasswordTargetEmailRateLimit(
        { ip: `198.51.100.${i + 1}`, body: { email: 'victim@example.com' } },
        res,
        () => {
          ok = true
        },
      )
      assert.equal(ok, true)
    }

    const blockedRes = createMockRes()
    let passed = false
    forgotPasswordTargetEmailRateLimit(
      { ip: '203.0.113.99', body: { email: 'VICTIM@example.com' } },
      blockedRes,
      () => {
        passed = true
      },
    )
    assert.equal(passed, false)
    assert.equal(blockedRes.statusCode, 429)

    assert.equal(checkSocketRateLimit('typing:42', 2, 10_000), true)
    assert.equal(checkSocketRateLimit('typing:42', 2, 10_000), true)
    assert.equal(checkSocketRateLimit('typing:42', 2, 10_000), false)

    assert.throws(() => setRateLimitStore({}), TypeError)
    setRateLimitStore(null)
  })

  it('evicts idle buckets in cleanupExpiredBuckets', () => {
    _buckets.set('stale:ip:1', [Date.now() - 20_000])
    _buckets.set('fresh:ip:2', [Date.now()])
    cleanupExpiredBuckets(10_000)
    assert.equal(_buckets.has('stale:ip:1'), false)
    assert.equal(_buckets.has('fresh:ip:2'), true)
  })

  it('skips loopback global rate limiting in non-production unless enforced, and enforces in production', () => {
    assert.equal(isLoopbackIp('127.0.0.1'), true)
    assert.equal(isLoopbackIp('::1'), true)
    assert.equal(isLoopbackIp('::ffff:127.0.0.1'), true)
    assert.equal(isLoopbackIp('203.0.113.42'), false)

    process.env.NODE_ENV = 'development'
    delete process.env.ENFORCE_LOCAL_GLOBAL_RATE_LIMIT
    const devRes = createMockRes()
    let passed = false
    globalRateLimit({ ip: '127.0.0.1' }, devRes, () => {
      passed = true
    })
    assert.equal(passed, true)
    assert.equal(devRes.headers['X-RateLimit-Limit'], undefined)

    process.env.NODE_ENV = 'production'
    const prodRes = createMockRes()
    let prodPassed = false
    globalRateLimit({ ip: '127.0.0.1' }, prodRes, () => {
      prodPassed = true
    })
    assert.equal(prodPassed, true)
    assert.ok(Number(prodRes.headers['X-RateLimit-Limit']) >= 1)
  })
})
