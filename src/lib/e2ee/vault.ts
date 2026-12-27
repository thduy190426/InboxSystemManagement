import { decodeVaultValue, encodeVaultValue } from './vaultCodec.ts'
import { createVaultKey, decryptVaultRecord, encryptVaultRecord, rewrapVaultKey, unlockVaultKey, validateVaultHeader } from './vaultCrypto.ts'
import { IndexedDbVaultStorage } from './vaultStorage.ts'
import { VAULT_AUTO_LOCK_MS, VAULT_VERSION, VaultError } from './vaultTypes.ts'
import type {
  EncryptedVaultBackupEnvelope,
  VaultChange,
  VaultCommitGuard,
  VaultHeader,
  VaultRecord,
  VaultSnapshot,
  VaultState,
  VaultStorage,
  VaultTransaction,
} from './vaultTypes.ts'
export { VaultError } from './vaultTypes.ts'
export type { EncryptedVaultBackupEnvelope, VaultSnapshot, VaultState, VaultTransaction, VaultStorage } from './vaultTypes.ts'

function bytesToBase64(bytes: Uint8Array | ArrayBuffer): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < view.length; i += chunk) {
    binary += String.fromCharCode(...view.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function base64ToBytes(encoded: string): Uint8Array<ArrayBuffer> {
  if (typeof encoded !== 'string' || !encoded) throw new VaultError('invalid-backup')
  let binary: string
  try { binary = atob(encoded) } catch { throw new VaultError('invalid-backup') }
  const out = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i)
  return out
}

export const VAULT_LOCK_NAME = 'ism-e2ee-vault-owner-v1'
let operationQueue: Promise<unknown> = Promise.resolve()
function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = operationQueue.then(operation)
  operationQueue = result.catch(() => {})
  return result
}

export async function acquireVaultOwnership(): Promise<() => void> {
  if (!globalThis.navigator?.locks) throw new VaultError('ownership-unsupported')
  return new Promise((resolve, reject) => {
    void navigator.locks.request(VAULT_LOCK_NAME, { mode: 'exclusive', ifAvailable: true }, async lock => {
      if (!lock) { reject(new VaultError('owned-by-another-tab')); return }
      await new Promise<void>(release => resolve(release))
    }).catch(() => reject(new VaultError('ownership-failed')))
  })
}

export interface EncryptedVaultOptions {
  storage?: VaultStorage
  crypto?: Crypto
  acquireOwnership?: () => Promise<() => void>
  now?: () => number
}

/** Keys and decoded values never enter the database or a cross-tab channel. */
export class EncryptedVault {
  private readonly storage: VaultStorage
  private readonly crypto: Crypto
  private readonly acquireOwnership: () => Promise<() => void>
  private readonly now: () => number
  private state: VaultState = Object.freeze({ accountId: null, status: 'locked', error: null })
  private epoch = 0
  private key: CryptoKey | null = null
  private header: VaultHeader | undefined
  private ownerRelease: (() => void) | undefined
  private sessionGuard: () => void = () => {}
  private readonly listeners = new Set<() => void>()
  private readonly resetListeners = new Set<() => void>()
  private readonly activeAborts = new Set<() => void>()
  private lastActivity = 0
  private detachActivity: (() => void) | undefined

  constructor(options: EncryptedVaultOptions = {}) {
    this.storage = options.storage ?? new IndexedDbVaultStorage()
    this.crypto = options.crypto ?? globalThis.crypto
    this.acquireOwnership = options.acquireOwnership ?? acquireVaultOwnership
    this.now = options.now ?? Date.now
  }

  getState(): VaultState { return this.state }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  onSessionReset(listener: () => void): () => void {
    this.resetListeners.add(listener)
    return () => { this.resetListeners.delete(listener) }
  }
  notifySessionReset(): void {
    for (const listener of this.resetListeners) {
      try { listener() } catch { /* Subscriber cannot block security teardown. */ }
    }
  }
  setSessionGuard(guard: () => void): void { this.sessionGuard = guard }
  private publish(status: VaultState['status'], error: string | null = null): void {
    this.state = Object.freeze({ accountId: this.state.accountId, status, error, migration: this.header?.migration })
    for (const listener of this.listeners) { try { listener() } catch { /* Subscriber cannot alter vault control flow. */ } }
  }
  setAccount(accountId: string | null): void {
    if (accountId !== null && (typeof accountId !== 'string' || !accountId || accountId.length > 512)) throw new VaultError('invalid-account')
    if (accountId === this.state.accountId) return
    this.lock('account-changed')
    this.header = undefined
    this.state = Object.freeze({ accountId, status: 'locked', error: null })
    for (const listener of this.listeners) { try { listener() } catch { /* Isolate subscribers. */ } }
  }
  lock(_reason = 'manual'): void {
    this.epoch++
    this.key = null
    this.detachActivity?.(); this.detachActivity = undefined
    for (const abort of this.activeAborts) { try { abort() } catch { /* Already complete. */ } }
    this.activeAborts.clear()
    const release = this.ownerRelease
    this.ownerRelease = undefined
    release?.()
    this.publish('locked')
  }
  private context(): VaultSnapshot {
    if (!this.state.accountId) throw new VaultError('no-account')
    return Object.freeze({ accountId: this.state.accountId, epoch: this.epoch })
  }
  private check(snapshot: VaultSnapshot, unlocked: boolean): void {
    if (snapshot.accountId !== this.state.accountId || snapshot.epoch !== this.epoch) throw new VaultError('stale-context')
    try { this.sessionGuard() } catch {
      this.lock('session-changed')
      throw new VaultError('session-changed')
    }
    if (this.key && this.now() - this.lastActivity >= VAULT_AUTO_LOCK_MS) {
      this.lock('idle-timeout')
      throw new VaultError('locked')
    }
    if (unlocked && (!this.key || !this.ownerRelease || this.state.status !== 'unlocked')) throw new VaultError('locked')
  }
  snapshot(): VaultSnapshot {
    const snapshot = this.context()
    this.check(snapshot, true)
    return snapshot
  }
  assertSnapshot(snapshot: VaultSnapshot): void { this.check(snapshot, true) }
  isUnlocked(): boolean {
    if (!this.key || !this.state.accountId) return false
    try { this.check(this.context(), true); return true } catch { return false }
  }
  activity(): void {
    if (!this.key) return
    // A resumed tab must expire before an input can extend its old session.
    if (this.now() - this.lastActivity >= VAULT_AUTO_LOCK_MS) { this.lock('idle-timeout'); return }
    this.lastActivity = this.now()
  }
  private bindActivity(): void {
    this.lastActivity = this.now()
    if (typeof document === 'undefined') return
    const activity = () => this.activity()
    const visibility = () => { if (document.visibilityState === 'visible') this.isUnlocked() }
    const interval = globalThis.setInterval(() => this.isUnlocked(), 15_000)
    for (const event of ['pointerdown', 'keydown', 'touchstart']) document.addEventListener(event, activity, { passive: true })
    document.addEventListener('visibilitychange', visibility)
    this.detachActivity = () => {
      globalThis.clearInterval(interval)
      for (const event of ['pointerdown', 'keydown', 'touchstart']) document.removeEventListener(event, activity)
      document.removeEventListener('visibilitychange', visibility)
    }
  }
  private guard(snapshot: VaultSnapshot, unlocked: boolean): VaultCommitGuard {
    return {
      assertCurrent: () => this.check(snapshot, unlocked),
      registerAbort: abort => { this.check(snapshot, unlocked); this.activeAborts.add(abort); return () => { this.activeAborts.delete(abort) } },
    }
  }
  async inspect(): Promise<void> {
    const snapshot = this.context()
    await serialize(async () => {
      try {
        this.check(snapshot, false)
        const header = await this.storage.header(snapshot.accountId)
        this.check(snapshot, false)
        if (header) validateVaultHeader(header, snapshot.accountId)
        this.header = header
        if (!this.key) this.publish(header ? 'locked' : 'missing')
      } catch (error) {
        if (snapshot.accountId === this.state.accountId && snapshot.epoch === this.epoch) {
          // Corrupt or unavailable is never presented as an empty/new vault.
          if (this.key) this.lock('storage-error')
          this.publish('error', error instanceof VaultError ? error.code : 'storage-read-failed')
        }
        throw error
      }
    })
  }
  private async open(passphrase: string, create: boolean): Promise<void> {
    const snapshot = this.context()
    await serialize(async () => {
      this.check(snapshot, false)
      if (this.key || this.ownerRelease) throw new VaultError('already-unlocked')
      this.publish(create ? 'creating' : 'unlocking')
      let release: (() => void) | undefined
      try {
        if (!this.crypto?.subtle) throw new VaultError('crypto-unavailable')
        release = await this.acquireOwnership()
        this.check(snapshot, false)
        this.ownerRelease = release
        const existing = await this.storage.header(snapshot.accountId)
        this.check(snapshot, false)
        let key: CryptoKey
        let header: VaultHeader
        if (create) {
          if (existing) throw new VaultError('already-created')
          const generated = await createVaultKey(this.crypto, snapshot.accountId, passphrase)
          this.check(snapshot, false)
          await this.storage.commit(snapshot.accountId, [], generated.header, this.guard(snapshot, false), true)
          this.check(snapshot, false)
          key = generated.key; header = generated.header
        } else {
          if (!existing) throw new VaultError('not-created')
          validateVaultHeader(existing, snapshot.accountId)
          key = await unlockVaultKey(this.crypto, existing, passphrase)
          this.check(snapshot, false)
          header = existing
        }
        this.header = header
        this.key = key
        this.bindActivity()
        this.publish('unlocked')
      } catch (error) {
        release?.()
        if (snapshot.accountId === this.state.accountId && snapshot.epoch === this.epoch) {
          this.key = null; this.ownerRelease = undefined
          this.publish('error', error instanceof VaultError ? error.code : 'operation-failed')
        }
        throw error
      }
    })
  }
  create(passphrase: string): Promise<void> { return this.open(passphrase, true) }
  unlock(passphrase: string): Promise<void> { return this.open(passphrase, false) }
  async changePassphrase(oldPassphrase: string, newPassphrase: string): Promise<void> {
    const snapshot = this.snapshot()
    await serialize(async () => {
      this.check(snapshot, true)
      const header = await this.storage.header(snapshot.accountId)
      this.check(snapshot, true)
      if (!header) throw new VaultError('not-created')
      validateVaultHeader(header, snapshot.accountId)
      const replacement = await rewrapVaultKey(this.crypto, header, oldPassphrase, newPassphrase)
      this.check(snapshot, true)
      await this.storage.commit(snapshot.accountId, [], replacement, this.guard(snapshot, true))
      this.check(snapshot, true)
      this.header = replacement
      this.publish('unlocked')
    })
  }

  async resetLocalVault(): Promise<void> {
    const accountId = this.state.accountId
    if (!accountId) throw new VaultError('account-missing')
    await serialize(async () => {
      if (this.storage.clearAccount) {
        await this.storage.clearAccount(accountId)
      }
      this.ownerRelease?.()
      this.ownerRelease = undefined
      this.header = undefined
      this.key = null
      this.epoch += 1
      this.publish('missing')
    })
  }

  async exportEncryptedBackup(deviceLabel?: string | null): Promise<EncryptedVaultBackupEnvelope> {
    const snapshot = this.snapshot()
    return serialize(async () => {
      this.check(snapshot, true)
      if (!this.storage.allRecords) throw new VaultError('storage-unavailable')
      const header = await this.storage.header(snapshot.accountId)
      this.check(snapshot, true)
      if (!header) throw new VaultError('not-created')
      validateVaultHeader(header, snapshot.accountId)
      const records = await this.storage.allRecords(snapshot.accountId)
      this.check(snapshot, true)
      return {
        version: VAULT_VERSION,
        header: {
          accountId: header.accountId,
          version: VAULT_VERSION,
          kdf: header.kdf,
          iterations: header.iterations,
          salt: bytesToBase64(header.salt),
          iv: bytesToBase64(header.iv),
          wrappedKey: bytesToBase64(header.wrappedKey),
          ...(header.migration ? { migration: header.migration } : {}),
        },
        records: records.map((rec) => ({
          type: rec.type,
          key: rec.key,
          version: rec.version,
          iv: bytesToBase64(rec.iv),
          ciphertext: bytesToBase64(rec.ciphertext),
        })),
        recordCount: records.length,
        deviceLabel: deviceLabel ?? null,
      }
    })
  }

  async restoreEncryptedBackup(backup: EncryptedVaultBackupEnvelope, passphrase: string): Promise<void> {
    const snapshot = this.context()
    await serialize(async () => {
      this.check(snapshot, false)
      if (!this.crypto?.subtle) throw new VaultError('crypto-unavailable')
      if (!backup || backup.version !== VAULT_VERSION || !backup.header || !Array.isArray(backup.records)) {
        throw new VaultError('invalid-backup')
      }

      const rawHeader = backup.header
      const header: VaultHeader = {
        accountId: rawHeader.accountId,
        version: rawHeader.version,
        kdf: rawHeader.kdf,
        iterations: rawHeader.iterations,
        salt: base64ToBytes(rawHeader.salt),
        iv: base64ToBytes(rawHeader.iv),
        wrappedKey: base64ToBytes(rawHeader.wrappedKey).buffer,
        ...(rawHeader.migration ? { migration: rawHeader.migration } : {}),
      }
      validateVaultHeader(header, snapshot.accountId)

      // Decrypt & verify wrapped key locally before touching IndexedDB.
      const candidateKey = await unlockVaultKey(this.crypto, header, passphrase)
      this.check(snapshot, false)

      const decodedRecords: VaultRecord[] = backup.records.map((rec) => ({
        accountId: snapshot.accountId,
        type: rec.type,
        key: rec.key,
        version: rec.version,
        iv: base64ToBytes(rec.iv),
        ciphertext: base64ToBytes(rec.ciphertext).buffer,
      }))

      // Spot-check authenticity of up to 5 encrypted records before committing.
      const sampleCount = Math.min(decodedRecords.length, 5)
      for (let i = 0; i < sampleCount; i += 1) {
        const sample = decodedRecords[i]
        await decryptVaultRecord(this.crypto, candidateKey, snapshot.accountId, sample.type, sample.key, sample)
        this.check(snapshot, false)
      }

      let release = this.ownerRelease
      const acquiredHere = !release
      try {
        if (!release) {
          release = await this.acquireOwnership()
          this.check(snapshot, false)
          this.ownerRelease = release
        }
        const changes: VaultChange[] = decodedRecords.map((record) => ({
          type: record.type,
          key: record.key,
          record,
        }))
        await this.storage.commit(snapshot.accountId, changes, header, this.guard(snapshot, false), false)
        this.check(snapshot, false)
        this.header = header
        this.key = candidateKey
        this.bindActivity()
        this.publish('unlocked')
      } catch (error) {
        if (acquiredHere) {
          release?.()
          this.ownerRelease = undefined
        }
        if (snapshot.accountId === this.state.accountId && snapshot.epoch === this.epoch) {
          this.publish('error', error instanceof VaultError ? error.code : 'restore-failed')
        }
        throw error
      }
    })
  }

  private validateAddress(type: string, key?: string): void {
    if (typeof type !== 'string' || !type || type.length > 200 || type.startsWith('__vault')) throw new VaultError('invalid-record-type')
    if (key !== undefined && (typeof key !== 'string' || !key || key.length > 4096)) throw new VaultError('invalid-record-key')
  }
  async transaction<T>(callback: (transaction: VaultTransaction) => T | Promise<T>): Promise<T> {
    const snapshot = this.snapshot()
    return serialize(async () => {
      this.check(snapshot, true)
      const key = this.key!
      const staged = new Map<string, { type: string; key: string; bytes: Uint8Array<ArrayBuffer> | null }>()
      let active = true
      const check = () => { this.check(snapshot, true); if (!active) throw new VaultError('transaction-closed') }
      const id = (type: string, recordKey: string) => JSON.stringify([type, recordKey])
      const read = async <V>(type: string, recordKey: string): Promise<V | undefined> => {
        check(); this.validateAddress(type, recordKey)
        const pending = staged.get(id(type, recordKey))
        if (pending) return pending.bytes === null ? undefined : decodeVaultValue(pending.bytes.buffer) as V
        const stored = await this.storage.read(snapshot.accountId, type, recordKey)
        check()
        if (!stored) return undefined
        const value = await decryptVaultRecord(this.crypto, key, snapshot.accountId, type, recordKey, stored)
        check()
        return value as V
      }
      const tx: VaultTransaction = {
        get: read,
        set: (type, recordKey, value) => {
          check(); this.validateAddress(type, recordKey)
          const encoded = encodeVaultValue(value)
          const previous = staged.get(id(type, recordKey)); previous?.bytes?.fill(0)
          staged.set(id(type, recordKey), { type, key: recordKey, bytes: encoded })
        },
        remove: (type, recordKey) => {
          check(); this.validateAddress(type, recordKey)
          const previous = staged.get(id(type, recordKey)); previous?.bytes?.fill(0)
          staged.set(id(type, recordKey), { type, key: recordKey, bytes: null })
        },
        list: async <V>(type: string): Promise<Array<{ key: string; value: V }>> => {
          check(); this.validateAddress(type)
          const records = await this.storage.records(snapshot.accountId, type)
          check()
          const result = new Map<string, V>()
          for (const record of records) {
            if (staged.has(id(type, record.key))) continue
            const value = await decryptVaultRecord(this.crypto, key, snapshot.accountId, type, record.key, record)
            check(); result.set(record.key, value as V)
          }
          for (const pending of staged.values()) if (pending.type === type) {
            if (pending.bytes === null) result.delete(pending.key)
            else result.set(pending.key, decodeVaultValue(pending.bytes.buffer) as V)
          }
          return Array.from(result, ([recordKey, value]) => ({ key: recordKey, value }))
        },
      }
      try {
        const result = await callback(tx)
        check(); active = false
        const changes: VaultChange[] = []
        for (const pending of staged.values()) {
          const record = pending.bytes === null ? null : await encryptVaultRecord(this.crypto, key, snapshot.accountId, pending.type, pending.key, decodeVaultValue(pending.bytes.buffer))
          this.check(snapshot, true)
          changes.push({ type: pending.type, key: pending.key, record })
        }
        if (changes.length) await this.storage.commit(snapshot.accountId, changes, undefined, this.guard(snapshot, true))
        this.check(snapshot, true)
        return result
      } finally {
        active = false
        for (const pending of staged.values()) pending.bytes?.fill(0)
        staged.clear()
      }
    })
  }
  get<T = unknown>(type: string, key: string): Promise<T | undefined> { return this.transaction(tx => tx.get<T>(type, key)) }
  set(type: string, key: string, value: unknown): Promise<void> { return this.transaction(tx => { tx.set(type, key, value) }) }
  remove(type: string, key: string): Promise<void> { return this.transaction(tx => { tx.remove(type, key) }) }
  list<T = unknown>(type: string): Promise<Array<{ key: string; value: T }>> { return this.transaction(tx => tx.list<T>(type)) }
}

export const vault = new EncryptedVault()
