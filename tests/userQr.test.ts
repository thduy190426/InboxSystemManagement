import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildUserQrValue, parseScannedUserQr } from '../src/utils/userQr.ts'

describe('user QR helpers (userQr.ts)', () => {
  it('generates distinct QR URLs for users with different handles or UUIDs', () => {
    const urlA = buildUserQrValue(
      { id: '11', publicId: '643564fd-f2ed-43e1-bb8a-7b7c1b2e9134', fullName: 'Trần Hoàng Duy' },
      'https://chat.example.com',
    )
    const urlB = buildUserQrValue(
      { id: '12', publicId: 'a91c02e4-f2ed-43e1-bb8a-7b7c1b2e9134', fullName: 'Trần Hoàng Duy' },
      'https://chat.example.com',
    )
    const urlHandle = buildUserQrValue(
      { id: '13', handle: 'duydev', fullName: 'Duy' },
      'https://chat.example.com',
    )

    assert.equal(urlA, 'https://chat.example.com/profile/tran-hoang-duy-643564fd')
    assert.equal(urlB, 'https://chat.example.com/profile/tran-hoang-duy-a91c02e4')
    assert.notEqual(urlA, urlB)
    assert.equal(urlHandle, 'https://chat.example.com/profile/duydev')
  })

  it('extracts user identifier cleanly from profile URLs, custom prefix, and handles while rejecting invalid links', () => {
    assert.equal(
      parseScannedUserQr('http://localhost:5173/profile/tran-hoang-duy-643564fd'),
      'tran-hoang-duy-643564fd',
    )
    assert.equal(parseScannedUserQr('https://app.test/u/@alice_99'), 'alice_99')
    assert.equal(parseScannedUserQr('/?profile=42'), '42')
    assert.equal(parseScannedUserQr('ism:user:bob_dev'), 'bob_dev')
    assert.equal(parseScannedUserQr('@charlie'), 'charlie')
    assert.equal(parseScannedUserQr('http://localhost:5173/chat/123'), null)
    assert.equal(parseScannedUserQr('https://evil.com/login'), null)
    assert.equal(parseScannedUserQr('   '), null)
  })
})
