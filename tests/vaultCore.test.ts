import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { EncryptedVault, acquireVaultOwnership, VaultError } from '../src/lib/e2ee/vault.ts'
import { decodeVaultValue, encodeVaultValue } from '../src/lib/e2ee/vaultCodec.ts'
import { createVaultKey, decryptVaultRecord, encryptVaultRecord, validateVaultHeader } from '../src/lib/e2ee/vaultCrypto.ts'
import type { VaultChange, VaultCommitGuard, VaultHeader, VaultRecord, VaultStorage } from '../src/lib/e2ee/vaultTypes.ts'

const crypto = webcrypto as unknown as Crypto
const passphrase = 'synthetic unlock phrase one'
const replacement = 'synthetic replacement phrase two'
const copy = <T>(value: T): T => structuredClone(value)
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

class MemoryStorage implements VaultStorage {
  headers = new Map<string, VaultHeader>()
  rows = new Map<string, VaultRecord>()
  commits = 0
  failWrite = false
  beforeCommit: (() => Promise<void>) | undefined
  private id(account: string, type: string, key: string) { return JSON.stringify([account, type, key]) }
  async header(account: string) { return copy(this.headers.get(account)) }
  async read(account: string, type: string, key: string) { return copy(this.rows.get(this.id(account, type, key))) }
  async records(account: string, type: string) { return copy([...this.rows.values()].filter(row => row.accountId === account && row.type === type)) }
  async commit(account: string, changes: VaultChange[], header: VaultHeader | undefined, guard: VaultCommitGuard, createOnly = false) {
    guard.assertCurrent()
    let aborted = false
    const unregister = guard.registerAbort(() => { aborted = true })
    try {
      await this.beforeCommit?.()
      guard.assertCurrent()
      if (aborted || this.failWrite) throw new VaultError('storage-write-failed')
      if (createOnly && this.headers.has(account)) throw new VaultError('already-created')
      const next = new Map(this.rows)
      for (const change of changes) {
        if (change.record) next.set(this.id(account, change.type, change.key), copy(change.record))
        else next.delete(this.id(account, change.type, change.key))
      }
      this.rows = next
      if (header) this.headers.set(account, copy(header))
      this.commits++
    } finally { unregister() }
  }
}
function ownership() {
  let owned = false
  return async () => {
    if (owned) throw new VaultError('owned-by-another-tab')
    owned = true
    let released = false
    return () => { if (!released) { released = true; owned = false } }
  }
}
function setup(storage = new MemoryStorage(), acquireOwnership = ownership(), now = () => Date.now()) {
  const vault = new EncryptedVault({ storage, crypto, acquireOwnership, now })
  vault.setAccount('synthetic-account-a')
  return { vault, storage }
}

// Synthetic in-memory records only. Production IndexedDB and legacy stores are never opened.
describe('vault binary codec', () => {
  it('preserves binary views, nested undefined, sparse arrays, and collision-shaped objects', () => {
    const input = {
      buffer: new Uint8Array([0, 255, 18]).buffer,
      views: [new Uint16Array([1, 65535]), new Int32Array([-10, 20]), new DataView(new Uint8Array([9, 8]).buffer)],
      missing: undefined, values: [undefined, null, NaN, Infinity, -Infinity, -0, 4n],
      collision: { tag: 'buffer', data: 'not metadata', ['__proto__']: 'safe' },
      sparse: new Array(3), nullPrototype: Object.assign(Object.create(null), { own: undefined }),
    }
    input.sparse[2] = 'kept'
    const encoded = encodeVaultValue(input)
    const actual = decodeVaultValue(encoded.buffer)
    assert.deepEqual(actual, input)
    assert.equal(Object.hasOwn((actual as typeof input).sparse, 0), false)
    assert.throws(() => encodeVaultValue({ fn() {} }), /unsupported-value/)
    const cycle: unknown[] = []; cycle.push(cycle)
    assert.throws(() => encodeVaultValue(cycle), /unsupported-value/)
    assert.throws(() => decodeVaultValue(new TextEncoder().encode('["wrong",1,[]]').buffer), /invalid-codec/)
  })
})

describe('vault real WebCrypto', () => {
  it('uses a nonextractable operational key and authenticates ciphertext, IV, location and account', async () => {
    const { key, header } = await createVaultKey(crypto, 'synthetic-account-a', passphrase)
    assert.equal(key.extractable, false)
    assert.equal(header.iterations, 600_000)
    await assert.rejects(crypto.subtle.exportKey('raw', key))
    const record = await encryptVaultRecord(crypto, key, header.accountId, 'signal', 'identity', { privateKey: new Uint8Array([1, 2, 3]).buffer })
    const second = await encryptVaultRecord(crypto, key, header.accountId, 'signal', 'identity', { privateKey: new Uint8Array([1, 2, 3]).buffer })
    assert.notDeepEqual(record.iv, second.iv)
    assert.deepEqual(await decryptVaultRecord(crypto, key, header.accountId, 'signal', 'identity', record), { privateKey: new Uint8Array([1, 2, 3]).buffer })
    for (const mutate of [
      (value: VaultRecord) => { new Uint8Array(value.ciphertext)[0] ^= 1 },
      (value: VaultRecord) => { value.iv[0] ^= 1 },
    ]) {
      const tampered = copy(record); mutate(tampered)
      await assert.rejects(decryptVaultRecord(crypto, key, header.accountId, 'signal', 'identity', tampered), /record-authentication-failed/)
    }
    await assert.rejects(decryptVaultRecord(crypto, key, 'synthetic-account-b', 'signal', 'identity', { ...record, accountId: 'synthetic-account-b' }), /record-authentication-failed/)
    await assert.rejects(decryptVaultRecord(crypto, key, header.accountId, 'cache', 'identity', { ...record, type: 'cache' }), /record-authentication-failed/)
    await assert.rejects(decryptVaultRecord(crypto, key, header.accountId, 'signal', 'another', { ...record, key: 'another' }), /record-authentication-failed/)
    assert.throws(() => validateVaultHeader({ ...header, iterations: 2_000_001 }, header.accountId), /invalid-header/)
    assert.throws(() => validateVaultHeader({ ...header, iterations: 599_999 }, header.accountId), /invalid-header/)
    assert.throws(() => validateVaultHeader({ ...header, version: 2 } as unknown as VaultHeader, header.accountId), /invalid-header/)
  })
})

describe('encrypted vault guarded lifecycle', () => {
  it('creates, reloads locked, rejects wrong passphrases, preserves data and changes only the wrap header', async () => {
    const { vault, storage } = setup()
    await vault.inspect(); assert.equal(vault.getState().status, 'missing')
    const stableState = vault.getState(); assert.equal(vault.getState(), stableState)
    await assert.rejects(vault.create('short'), /passphrase-length/)
    await vault.create(passphrase)
    await vault.set('plaintext', 'synthetic-message', 'synthetic sensitive message')
    const before = copy([...storage.rows.values()])
    assert.equal(JSON.stringify([...storage.rows.values()]).includes('synthetic sensitive message'), false)
    vault.lock()
    await assert.rejects(vault.get('plaintext', 'synthetic-message'), /locked/)
    await assert.rejects(vault.unlock('incorrect long passphrase'), /unlock-failed/)
    assert.equal(storage.rows.size, 1)
    await vault.unlock(passphrase)
    const oldHeader = copy(storage.headers.get('synthetic-account-a'))
    storage.failWrite = true
    await assert.rejects(vault.changePassphrase(passphrase, replacement), /storage-write-failed/)
    assert.deepEqual(storage.headers.get('synthetic-account-a'), oldHeader)
    storage.failWrite = false
    await vault.changePassphrase(passphrase, replacement)
    assert.deepEqual([...storage.rows.values()], before)
    vault.lock()
    const reloaded = setup(storage).vault
    await assert.rejects(reloaded.unlock(passphrase), /unlock-failed/)
    await reloaded.unlock(replacement)
    assert.equal(await reloaded.get('plaintext', 'synthetic-message'), 'synthetic sensitive message')
    reloaded.lock()
  })
  it('buffers get/list overlays and commits ratchet, cache and outbox once; rejects partial failure', async () => {
    const { vault, storage } = setup(); await vault.create(passphrase)
    await vault.set('signal', 'old', new Uint8Array([9]))
    const before = storage.commits
    await vault.transaction(async tx => {
      tx.remove('signal', 'old'); tx.set('signal', 'ratchet', { counter: 1, binary: new Uint8Array([1, 2]) })
      tx.set('outbox', 'stable-id', { ciphertext: 'synthetic transport ciphertext', clientMessageId: 'stable-id' })
      tx.set('plaintext', 'stable-id', undefined)
      assert.equal(await tx.get('signal', 'old'), undefined)
      assert.deepEqual(await tx.list('signal'), [{ key: 'ratchet', value: { counter: 1, binary: new Uint8Array([1, 2]) } }])
    })
    assert.equal(storage.commits, before + 1)
    const rows = copy(storage.rows)
    await assert.rejects(vault.transaction(tx => { tx.set('signal', 'ratchet', 2); throw new Error('synthetic operation failure') }), /synthetic operation failure/)
    assert.deepEqual(storage.rows, rows)
    storage.failWrite = true
    await assert.rejects(vault.transaction(tx => { tx.set('signal', 'ratchet', 2); tx.remove('outbox', 'stable-id') }), /storage-write-failed/)
    assert.deepEqual(storage.rows, rows)
    vault.lock()
  })
  it('serializes concurrent updates and rejects a transaction context after callback completion', async () => {
    const { vault } = setup(); await vault.create(passphrase)
    await vault.set('signal', 'counter', 0)
    let leaked: import('../src/lib/e2ee/vaultTypes.ts').VaultTransaction | undefined
    await Promise.all(Array.from({ length: 8 }, () => vault.transaction(async tx => {
      const count = await tx.get<number>('signal', 'counter')
      tx.set('signal', 'counter', count! + 1); leaked = tx
    })))
    assert.equal(await vault.get('signal', 'counter'), 8)
    assert.throws(() => leaked!.set('signal', 'counter', 100), /transaction-closed/)
    vault.lock()
  })
  it('aborts pending commit on synchronous account switch and does not deliver old plaintext', async () => {
    const { vault, storage } = setup(); await vault.create(passphrase)
    const started = deferred<void>(), resume = deferred<void>()
    storage.beforeCommit = async () => { started.resolve(); await resume.promise }
    const operation = vault.transaction(tx => { tx.set('plaintext', 'old', 'synthetic old account text'); return 'sensitive result' })
    await started.promise
    vault.setAccount('synthetic-account-b')
    resume.resolve()
    await assert.rejects(operation, /stale-context/)
    assert.equal(storage.rows.size, 0)
    assert.equal(vault.getState().accountId, 'synthetic-account-b')
    assert.equal(vault.isUnlocked(), false)
  })
  it('drops delayed crypto callback results after lock and checks session guard before commit', async () => {
    const { vault, storage } = setup(); await vault.create(passphrase)
    const started = deferred<void>(), resume = deferred<void>()
    const operation = vault.transaction(async tx => { tx.set('plaintext', 'old', 'synthetic old'); started.resolve(); await resume.promise; return 'sensitive result' })
    await started.promise; vault.lock(); resume.resolve()
    await assert.rejects(operation, /stale-context/)
    assert.equal(storage.rows.size, 0)
    await vault.unlock(passphrase)
    let authValid = true
    vault.setSessionGuard(() => { if (!authValid) throw new Error('synthetic changed session') })
    await assert.rejects(vault.transaction(tx => { tx.set('plaintext', 'old', 'synthetic old'); authValid = false }), /session-changed/)
    assert.equal(storage.rows.size, 0)
    assert.equal(vault.isUnlocked(), false)
  })
  it('does not commit when lock occurs during actual AES-GCM encryption', async () => {
    const started = deferred<void>(), resume = deferred<void>()
    let gateEncryption = false
    const subtle = new Proxy(crypto.subtle, {
      get(target, property) {
        const method = Reflect.get(target, property)
        if (property === 'encrypt') return async (...args: unknown[]) => {
          if (gateEncryption) { started.resolve(); await resume.promise }
          return method.apply(target, args)
        }
        return typeof method === 'function' ? method.bind(target) : method
      },
    })
    const gatedCrypto = { subtle, getRandomValues: crypto.getRandomValues.bind(crypto) } as Crypto
    const storage = new MemoryStorage()
    const vault = new EncryptedVault({ storage, crypto: gatedCrypto, acquireOwnership: ownership() })
    vault.setAccount('synthetic-account-a'); await vault.create(passphrase)
    gateEncryption = true
    const operation = vault.set('plaintext', 'sensitive-id', 'synthetic delayed encryption')
    await started.promise; vault.lock(); resume.resolve()
    await assert.rejects(operation, /stale-context/)
    assert.equal(storage.rows.size, 0)
  })
  it('keeps prior staged bytes when a later unsupported replacement is caught', async () => {
    const { vault } = setup(); await vault.create(passphrase)
    await vault.transaction(tx => {
      tx.set('signal', 'identity', new Uint8Array([1, 2, 3]))
      assert.throws(() => tx.set('signal', 'identity', () => {}), /unsupported-value/)
    })
    assert.deepEqual(await vault.get('signal', 'identity'), new Uint8Array([1, 2, 3]))
    vault.lock()
  })
  it('rejects malformed header before running its attacker-controlled KDF', async () => {
    const { vault, storage } = setup(); await vault.create(passphrase); vault.lock()
    const header = storage.headers.get('synthetic-account-a')!
    storage.headers.set('synthetic-account-a', { ...header, iterations: 99_999_999 })
    await assert.rejects(vault.inspect(), /invalid-header/)
    assert.equal(vault.getState().status, 'error')
    assert.equal(vault.getState().error, 'invalid-header')
    await assert.rejects(vault.unlock(passphrase), /invalid-header/)
    assert.equal(vault.isUnlocked(), false)
    assert.equal(storage.headers.get('synthetic-account-a')!.iterations, 99_999_999)
    await assert.rejects(vault.create(passphrase), /already-created/)
  })
  it('expires after five minutes before foreground input can extend ownership', async () => {
    let now = 10_000
    const { vault } = setup(new MemoryStorage(), ownership(), () => now)
    await vault.create(passphrase)
    now += 299_999; vault.activity()
    assert.equal(vault.isUnlocked(), true)
    now += 300_000; vault.activity()
    assert.equal(vault.isUnlocked(), false)
    await assert.rejects(vault.get('plaintext', 'anything'), /locked/)
  })
  it('fails closed without Web Locks and enforces one origin owner across accounts', async () => {
    if (!globalThis.navigator?.locks) await assert.rejects(acquireVaultOwnership(), /ownership-unsupported/)
    const acquire = ownership(), storage = new MemoryStorage()
    const first = setup(storage, acquire).vault, second = setup(storage, acquire).vault
    second.setAccount('synthetic-account-b')
    await first.create(passphrase)
    await assert.rejects(second.create(passphrase), /owned-by-another-tab/)
    first.lock()
    await second.create(passphrase)
    await second.set('plaintext', 'same-id', 'synthetic account b')
    second.lock()
    await first.unlock(passphrase)
    assert.equal(await first.get('plaintext', 'same-id'), undefined)
    first.lock()
  })
})
