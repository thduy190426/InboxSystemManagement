const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { uploadKeys } = require('../src/controllers/core/e2ee.controller')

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

const VALID_32_B64 = Buffer.alloc(32, 1).toString('base64')
const VALID_64_B64 = Buffer.alloc(64, 2).toString('base64')

describe('e2ee key bundle validation', () => {
  it('rejects invalid deviceId or malformed key bytes with 400', async () => {
    const req = {
      user: { id: 1 },
      body: {
        deviceId: 0,
        registrationId: 123,
        identityKey: VALID_32_B64,
        signedPreKey: { keyId: 1, publicKey: VALID_32_B64, signature: VALID_64_B64 },
      },
    }
    const res = createMockRes()
    await uploadKeys(req, res, (err) => assert.fail(err))
    assert.equal(res.statusCode, 400)
    assert.equal(res.body.error, 'Invalid E2EE key bundle payload')

    const badBytesReq = {
      user: { id: 1 },
      body: {
        deviceId: 1,
        registrationId: 123,
        identityKey: 'YWJj', // 3 bytes, not 32/33
        signedPreKey: { keyId: 1, publicKey: VALID_32_B64, signature: VALID_64_B64 },
      },
    }
    const res2 = createMockRes()
    await uploadKeys(badBytesReq, res2, (err) => assert.fail(err))
    assert.equal(res2.statusCode, 400)
  })

  it('rejects over 200 one-time prekeys and invalid prekey entries', async () => {
    const tooMany = Array.from({ length: 201 }, (_, i) => ({
      keyId: i + 1,
      publicKey: VALID_32_B64,
    }))
    const res1 = createMockRes()
    await uploadKeys(
      {
        user: { id: 1 },
        body: {
          deviceId: 1,
          registrationId: 123,
          identityKey: VALID_32_B64,
          signedPreKey: { keyId: 1, publicKey: VALID_32_B64, signature: VALID_64_B64 },
          oneTimePreKeys: tooMany,
        },
      },
      res1,
      (err) => assert.fail(err),
    )
    assert.equal(res1.statusCode, 400)
    assert.match(res1.body.error, /max 200/i)

    const res2 = createMockRes()
    await uploadKeys(
      {
        user: { id: 1 },
        body: {
          deviceId: 1,
          registrationId: 123,
          identityKey: VALID_32_B64,
          signedPreKey: { keyId: 1, publicKey: VALID_32_B64, signature: VALID_64_B64 },
          oneTimePreKeys: [{ keyId: 1, publicKey: 'bad' }],
        },
      },
      res2,
      (err) => assert.fail(err),
    )
    assert.equal(res2.statusCode, 400)
    assert.equal(res2.body.error, 'Invalid preKey entry')
  })
})
