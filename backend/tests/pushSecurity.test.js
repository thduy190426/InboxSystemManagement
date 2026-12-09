const { describe, it, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const { isSafePushEndpoint, getVapidConfig } = require('../src/services/push.service')

describe('push service security and VAPID config', () => {
  const origEnv = { ...process.env }

  afterEach(() => {
    process.env = { ...origEnv }
  })

  it('rejects non-HTTPS, localhost, internal, private-IP, credentialed, or oversized endpoints', () => {
    const invalidEndpoints = [
      '',
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://localhost/push',
      'https://push.local/send',
      'https://internal.service.internal/send',
      'https://127.0.0.1/send',
      'https://10.0.0.5/send',
      'https://192.168.1.50/send',
      'https://[::1]/send',
      'https://user:secret@fcm.googleapis.com/send',
      `https://fcm.googleapis.com/fcm/send/${'a'.repeat(1024)}`,
    ]

    for (const endpoint of invalidEndpoints) {
      assert.equal(isSafePushEndpoint(endpoint), false, `Expected unsafe: ${endpoint}`)
    }
  })

  it('accepts legitimate HTTPS push service endpoints', () => {
    assert.equal(
      isSafePushEndpoint('https://fcm.googleapis.com/fcm/send/eXampleToken123'),
      true,
    )
    assert.equal(
      isSafePushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/sample'),
      true,
    )
  })

  it('returns null VAPID config when keys are missing and structured config when set', () => {
    delete process.env.VAPID_PUBLIC_KEY
    delete process.env.VAPID_PRIVATE_KEY
    assert.equal(getVapidConfig(), null)

    process.env.VAPID_PUBLIC_KEY = 'pub-key'
    process.env.VAPID_PRIVATE_KEY = 'priv-key'
    process.env.VAPID_SUBJECT = 'mailto:security@example.com'
    assert.deepEqual(getVapidConfig(), {
      publicKey: 'pub-key',
      privateKey: 'priv-key',
      subject: 'mailto:security@example.com',
    })
  })
})
