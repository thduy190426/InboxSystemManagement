const { describe, it, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const {
  createRateLimiter,
  cleanupExpiredBuckets,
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
  afterEach(() => {
    _buckets.clear()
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
    assert.equal(res3.body.message, 'Rate limit exceeded')
  })

  it('evicts idle buckets in cleanupExpiredBuckets', () => {
    _buckets.set('stale:ip:1', [Date.now() - 20_000])
    _buckets.set('fresh:ip:2', [Date.now()])
    cleanupExpiredBuckets(10_000)
    assert.equal(_buckets.has('stale:ip:1'), false)
    assert.equal(_buckets.has('fresh:ip:2'), true)
  })
})
