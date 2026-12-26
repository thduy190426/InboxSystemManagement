const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { authenticate, requireAdmin, requireOwner } = require('../src/middleware/auth.middleware')
const { issueAccessToken, verifyAccessToken } = require('../src/services/auth/accessToken.service')
const {
  REFRESH_COOKIE_NAME,
  assertRefreshCsrfOrigin,
  getRefreshTokenFromCookie,
  parseCookies,
  setRefreshTokenCookie,
  clearRefreshTokenCookie,
} = require('../src/services/auth/refreshCookie.service')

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

describe('auth middleware guards', () => {
  it('rejects requests missing a Bearer token with 401', async () => {
    const req = {
      get: () => '',
    }
    const res = createMockRes()
    let calledNext = false
    await authenticate(req, res, () => {
      calledNext = true
    })
    assert.equal(calledNext, false)
    assert.equal(res.statusCode, 401)
  })

  it('rejects unauthenticated or non-admin users in requireAdmin and permits admin/owner', () => {
    const unauthRes = createMockRes()
    requireAdmin({}, unauthRes, () => {
      assert.fail('Should not call next without req.user')
    })
    assert.equal(unauthRes.statusCode, 401)

    const userRes = createMockRes()
    requireAdmin({ user: { id: 1, role: 'user' } }, userRes, () => {
      assert.fail('Should not call next for regular user')
    })
    assert.equal(userRes.statusCode, 403)

    let adminAllowed = false
    requireAdmin({ user: { id: 2, role: 'admin' } }, createMockRes(), () => {
      adminAllowed = true
    })
    assert.equal(adminAllowed, true)

    let ownerAllowed = false
    requireAdmin({ user: { id: 3, role: 'owner' } }, createMockRes(), () => {
      ownerAllowed = true
    })
    assert.equal(ownerAllowed, true)
  })

  it('permits only owner in requireOwner and rejects admin/user/unauthenticated', () => {
    const unauthRes = createMockRes()
    requireOwner({}, unauthRes, () => assert.fail('Should not call next without req.user'))
    assert.equal(unauthRes.statusCode, 401)

    const adminRes = createMockRes()
    requireOwner({ user: { id: 2, role: 'admin' } }, adminRes, () => {
      assert.fail('Should not call next for non-owner admin')
    })
    assert.equal(adminRes.statusCode, 403)

    let ownerAllowed = false
    requireOwner({ user: { id: 3, role: 'owner' } }, createMockRes(), () => {
      ownerAllowed = true
    })
    assert.equal(ownerAllowed, true)
  })

  it('issues and verifies short-lived HMAC access tokens and rejects tampered or expired ones', () => {
    const now = Date.now()
    const issued = issueAccessToken({ sessionId: 42, userId: 7, ttlSeconds: 300, nowMs: now })
    assert.ok(issued.accessToken.startsWith('v1.'))

    const decoded = verifyAccessToken(issued.accessToken, { nowMs: now + 60_000 })
    assert.equal(decoded.sessionId, 42)
    assert.equal(decoded.userId, 7)

    assert.equal(verifyAccessToken(issued.accessToken, { nowMs: now + 301_000 }), null)
    assert.equal(verifyAccessToken(`${issued.accessToken}tampered`, { nowMs: now }), null)
    assert.equal(verifyAccessToken('raw-legacy-refresh-token', { nowMs: now }), null)
  })

  it('sets, parses, clears HttpOnly refresh cookies and enforces CSRF origin check', () => {
    const headers = []
    const res = { append: (name, val) => headers.push([name, val]) }
    const req = { secure: true, get: () => '' }
    setRefreshTokenCookie(res, req, 'tok_abc_123', { expiresAt: new Date(Date.now() + 60_000), remember: true })
    assert.equal(headers.length, 1)
    assert.match(headers[0][1], /HttpOnly/)
    assert.match(headers[0][1], /Path=\/api\/auth/)
    assert.match(headers[0][1], /SameSite=Lax/)
    assert.match(headers[0][1], /Secure/)

    const parsed = parseCookies(`${REFRESH_COOKIE_NAME}=tok_abc_123; other=1`)
    assert.equal(parsed[REFRESH_COOKIE_NAME], 'tok_abc_123')
    assert.equal(getRefreshTokenFromCookie({ headers: { cookie: `${REFRESH_COOKIE_NAME}=tok_xyz` } }), 'tok_xyz')

    clearRefreshTokenCookie(res, req)
    assert.match(headers[1][1], /Max-Age=0/)

    assert.equal(assertRefreshCsrfOrigin({ get: (h) => (h === 'origin' ? 'https://evil.example' : '') }), false)
    assert.equal(assertRefreshCsrfOrigin({ get: (h) => (h === 'x-auth-refresh' ? '1' : '') }), true)
    assert.equal(assertRefreshCsrfOrigin({ get: () => '' }), false)
  })
})
