const { describe, it, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const { getAllowedOrigins, normalizeOrigin } = require('../src/utils/allowedOrigins')

describe('allowedOrigins utilities', () => {
  const origEnv = { ...process.env }

  afterEach(() => {
    process.env = { ...origEnv }
  })

  it('strips trailing slashes and whitespace in normalizeOrigin', () => {
    assert.equal(normalizeOrigin(' https://example.com/// '), 'https://example.com')
    assert.equal(normalizeOrigin(''), '')
  })

  it('includes dev origins outside production and excludes them in production unless explicitly set', () => {
    process.env.NODE_ENV = 'development'
    delete process.env.CLIENT_ORIGIN
    delete process.env.CLIENT_ORIGINS
    const devOrigins = getAllowedOrigins()
    assert.ok(devOrigins.includes('http://localhost:5173'))
    assert.ok(devOrigins.includes('http://127.0.0.1:5173'))

    process.env.NODE_ENV = 'production'
    process.env.CLIENT_ORIGINS = 'https://app.custom.dev/, http://localhost:8080/'
    const prodOrigins = getAllowedOrigins()
    assert.ok(prodOrigins.includes('https://app.custom.dev'))
    assert.ok(prodOrigins.includes('http://localhost:8080'))
    assert.ok(!prodOrigins.includes('http://localhost:5173'))
  })
})
