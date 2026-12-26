import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { EncryptedVault, VaultError } from '../src/lib/e2ee/vault.ts'
import type { VaultChange, VaultCommitGuard, VaultHeader, VaultRecord, VaultStorage } from '../src/lib/e2ee/vaultTypes.ts'

const crypto = webcrypto as unknown as Crypto
const copy = <T>(value: T): T => structuredClone(value)

class MemoryBackupStorage implements VaultStorage {
  headers = new Map<string, VaultHeader>()
  rows = new Map<string, VaultRecord>()
  commits = 0
  private id(account: string, type: string, key: string) { return JSON.stringify([account, type, key]) }
  async header(account: string) { return copy(this.headers.get(account)) }
  async read(account: string, type: string, key: string) { return copy(this.rows.get(this.id(account, type, key))) }
  async records(account: string, type: string) {
    return copy([...this.rows.values()].filter((row) => row.accountId === account && row.type === type))
  }
  async allRecords(account: string) {
    return copy([...this.rows.values()].filter((row) => row.accountId === account))
  }
  async commit(account: string, changes: VaultChange[], header: VaultHeader | undefined, guard: VaultCommitGuard, createOnly = false) {
    guard.assertCurrent()
    if (createOnly && this.headers.has(account)) throw new VaultError('already-created')
    const next = new Map(this.rows)
    for (const change of changes) {
      if (change.record) next.set(this.id(account, change.type, change.key), copy(change.record))
      else next.delete(this.id(account, change.type, change.key))
    }
    this.rows = next
    if (header) this.headers.set(account, copy(header))
    this.commits++
  }
}

function makeOwnership() {
  let owned = false
  return async () => {
    if (owned) throw new VaultError('owned-by-another-tab')
    owned = true
    let released = false
    return () => { if (!released) { released = true; owned = false } }
  }
}

describe('EncryptedVault multi-device zero-knowledge backup & restore', () => {
  it('exports ciphertext-only backup, rejects wrong passphrase without writing, and restores identically on a second device', async () => {
    const accountId = 'sync-user-1'
    const pass = 'strong vault backup phrase 123'
    const storageA = new MemoryBackupStorage()
    const vaultA = new EncryptedVault({ storage: storageA, crypto, acquireOwnership: makeOwnership() })
    vaultA.setAccount(accountId)

    await vaultA.create(pass)
    await vaultA.set('plaintext', 'conv-99:msg-1', { text: 'Top secret message' })

    const envelope = await vaultA.exportEncryptedBackup('Chrome')
    assert.equal(envelope.version, 1)
    assert.equal(envelope.records.length, 1)
    assert.equal(JSON.stringify(envelope).includes('Top secret message'), false)
    assert.equal(JSON.stringify(envelope).includes(pass), false)

    // Fresh second device with empty IndexedDB storage
    const storageB = new MemoryBackupStorage()
    const vaultB = new EncryptedVault({ storage: storageB, crypto, acquireOwnership: makeOwnership() })
    vaultB.setAccount(accountId)

    await assert.rejects(
      () => vaultB.restoreEncryptedBackup(envelope, 'wrong passphrase attempt!!'),
      (err: unknown) => err instanceof VaultError && err.code === 'unlock-failed',
    )
    assert.equal(storageB.commits, 0)

    await vaultB.restoreEncryptedBackup(envelope, pass)
    assert.equal(vaultB.getState().status, 'unlocked')
    const restored = await vaultB.get<{ text: string }>('plaintext', 'conv-99:msg-1')
    assert.deepEqual(restored, { text: 'Top secret message' })
    vaultA.lock()
    vaultB.lock()
  })
})
