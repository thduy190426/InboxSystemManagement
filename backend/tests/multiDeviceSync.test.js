const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { validateVaultBackupPayload } = require('../src/controllers/core/e2eeVaultBackup.controller')
const { sanitizeChatHeads, sanitizeRecentSearches } = require('../src/controllers/core/clientState.controller')

function makeValidBackup(accountId = 'user-42') {
  return {
    version: 1,
    header: {
      accountId,
      version: 1,
      kdf: 'PBKDF2-SHA256',
      iterations: 600_000,
      salt: Buffer.alloc(16, 1).toString('base64'),
      iv: Buffer.alloc(12, 2).toString('base64'),
      wrappedKey: Buffer.alloc(48, 3).toString('base64'),
    },
    records: [
      {
        type: 'plaintext',
        key: 'conv-1:msg-1',
        version: 1,
        iv: Buffer.alloc(12, 4).toString('base64'),
        ciphertext: Buffer.alloc(32, 5).toString('base64'),
      },
    ],
    deviceLabel: 'Chrome',
  }
}

describe('e2eeVaultBackup.validateVaultBackupPayload', () => {
  it('accepts valid zero-knowledge backup matching numeric or public_id accountId', () => {
    const res1 = validateVaultBackupPayload(makeValidBackup('42'), { id: 42, public_id: 'pub-42' })
    assert.equal(res1.error, undefined)
    assert.equal(res1.data.recordCount, 1)
    assert.equal(res1.data.deviceLabel, 'Chrome')

    const res2 = validateVaultBackupPayload(makeValidBackup('pub-42'), { id: 42, public_id: 'pub-42' })
    assert.equal(res2.error, undefined)
  })

  it('rejects mismatched accountId, weak KDF, reserved __vault type, and short ciphertext', () => {
    const wrongAcct = makeValidBackup('other-user')
    assert.ok(validateVaultBackupPayload(wrongAcct, { id: 42, public_id: 'pub-42' }).error)

    const weakKdf = makeValidBackup('42')
    weakKdf.header.iterations = 1000
    assert.ok(validateVaultBackupPayload(weakKdf, { id: 42 }).error)

    const reservedType = makeValidBackup('42')
    reservedType.records[0].type = '__vault_internal'
    assert.ok(validateVaultBackupPayload(reservedType, { id: 42 }).error)

    const badCipher = makeValidBackup('42')
    badCipher.records[0].ciphertext = Buffer.alloc(8, 1).toString('base64')
    assert.ok(validateVaultBackupPayload(badCipher, { id: 42 }).error)
  })
})

describe('clientState sanitizers', () => {
  it('dedupes recent searches accent-insensitively and caps at 5', () => {
    const res = sanitizeRecentSearches([
      '  Đà   Lạt  ',
      'da lat',
      'Minh An',
      'Hội An',
      'Hà Nội',
      'Sài Gòn',
      'Huế',
    ])
    assert.deepEqual(res, ['Đà Lạt', 'Minh An', 'Hội An', 'Hà Nội', 'Sài Gòn'])
  })

  it('sanitizes and clamps chat head IDs and dock position', () => {
    const res = sanitizeChatHeads({
      bubbleIds: ['1', '2', '2', '3', '4', '5', '6'],
      dock: { edge: 'left', top: 99999 },
    })
    assert.deepEqual(res, {
      bubbleIds: ['1', '2', '3', '4', '5'],
      dock: { edge: 'left', top: 5000 },
    })
  })
})
