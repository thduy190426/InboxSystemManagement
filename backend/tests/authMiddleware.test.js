const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { authenticate, requireAdmin } = require('../src/middleware/auth.middleware')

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
})
