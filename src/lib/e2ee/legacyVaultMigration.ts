import localforage from 'localforage'

export type LegacyTarget = { type: string; key: string; value: unknown }
export type LegacySource = {
  id: string
  label: 'signal' | 'plaintext' | 'draft' | 'pending' | 'cache' | 'query'
  accountId?: string
  keys(): Promise<string[]>
  read(key: string): Promise<unknown>
  remove(key: string): Promise<void>
  targets(key: string, value: unknown): LegacyTarget[]
  blocked?: boolean
}
export type LegacyMigrationVault = {
  getState(): { accountId: string | null; status: string }
  get<T>(type: string, key: string): Promise<T | undefined>
  set(type: string, key: string, value: unknown): Promise<void>
  snapshot?(): { accountId: string; epoch: number }
  assertSnapshot?(snapshot: { accountId: string; epoch: number }): void
}
export type LegacyConsent = {
  accountId: string
  confirmed: true
  ownedUnscopedSourceIds: string[]
}
export type LegacyScan = {
  sources: Array<{ id: string; label: LegacySource['label']; count: number; unowned: boolean; blocked: boolean }>
  total: number
}
type VerifiedRecord = {
  sourceId: string
  key: string
  digest: string
  targets: Array<{ type: string; key: string; digest: string }>
  cleaned: boolean
}
export type LegacyCheckpoint = {
  version: 1
  accountId: string
  status: 'copying' | 'verified' | 'blocked' | 'cleaned'
  verified: VerifiedRecord[]
  blockedCount: number
}
const CHECKPOINT_KEY = 'legacy-v1'
const activeMigrations = new WeakSet<object>()
async function exclusive<T>(vault: LegacyMigrationVault, operation: () => Promise<T>): Promise<T> {
  if (activeMigrations.has(vault)) throw new Error('LEGACY_OPERATION_BUSY')
  activeMigrations.add(vault)
  try { return await operation() } finally { activeMigrations.delete(vault) }
}
export async function migrateLegacyVaultSources(vault: LegacyMigrationVault, consent: LegacyConsent, sources = createLegacySources(consent.accountId)): Promise<LegacyCheckpoint> {
  return exclusive(vault, () => migrateLegacyVaultSourcesInner(vault, consent, sources))
}
export async function cleanupLegacyVaultSources(vault: LegacyMigrationVault, consent: LegacyConsent & { cleanupConfirmed: true }, sources = createLegacySources(consent.accountId)): Promise<LegacyCheckpoint> {
  return exclusive(vault, () => cleanupLegacyVaultSourcesInner(vault, consent, sources))
}

function assertAccount(accountId: string) {
  if (!accountId || accountId === 'default' || accountId === 'anon') throw new Error('LEGACY_ACCOUNT_REQUIRED')
}
function assertOpen(vault: LegacyMigrationVault, accountId: string) {
  const state = vault.getState()
  if (state.accountId !== accountId || state.status !== 'unlocked') throw new Error('LEGACY_VAULT_LOCKED')
}
function bindVault(vault: LegacyMigrationVault, accountId: string): LegacyMigrationVault {
  const snapshot = vault.snapshot?.()
  const check = () => {
    assertOpen(vault, accountId)
    if (snapshot && vault.assertSnapshot) vault.assertSnapshot(snapshot)
  }
  return {
    getState: () => vault.getState(),
    get: async <T>(type: string, key: string) => {
      check()
      const value = await vault.get<T>(type, key)
      check()
      return value
    },
    set: async (type, key, value) => {
      check()
      await vault.set(type, key, value)
      check()
    },
  }
}
function assertConsent(consent: LegacyConsent, sources: LegacySource[]) {
  assertAccount(consent.accountId)
  if (consent.confirmed !== true || !Array.isArray(consent.ownedUnscopedSourceIds)) throw new Error('LEGACY_CONSENT_REQUIRED')
  for (const source of sources) {
    if (source.accountId && source.accountId !== consent.accountId) throw new Error('LEGACY_ACCOUNT_MISMATCH')
  }
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// Deterministic comparison retains binary type information; it is not a replacement for the vault codec.
function canonical(value: unknown, seen = new Set<object>()): string {
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value)
  if (typeof value === 'number' && Number.isFinite(value)) return `number:${value}`
  if (typeof value !== 'object') throw new Error('LEGACY_UNSUPPORTED_VALUE')
  if (value instanceof ArrayBuffer) return `ArrayBuffer:${Array.from(new Uint8Array(value)).join(',')}`
  if (ArrayBuffer.isView(value)) {
    return `${value.constructor.name}:${Array.from(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)).join(',')}`
  }
  if (seen.has(value)) throw new Error('LEGACY_CYCLIC_VALUE')
  seen.add(value)
  let result: string
  if (Array.isArray(value)) result = `array:[${value.map((entry) => canonical(entry, seen)).join(',')}]`
  else {
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) throw new Error('LEGACY_UNSUPPORTED_VALUE')
    result = `object:{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key], seen)}`).join(',')}}`
  }
  seen.delete(value)
  return result
}
async function digest(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonical(value))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
function validateSignalValue(key: string, value: unknown) {
  const publicKey = (value: unknown) => value instanceof ArrayBuffer && (value.byteLength === 32 || (value.byteLength === 33 && new Uint8Array(value)[0] === 5))
  if (key === 'identityKey' || /^25519Key(preKey|signedKey)\d+$/.test(key)) {
    if (!object(value) || !publicKey(value.pubKey) || !(value.privKey instanceof ArrayBuffer) || value.privKey.byteLength !== 32) throw new Error('LEGACY_CORRUPT_SIGNAL_KEY')
  } else if (key.startsWith('identityKey')) {
    if (!publicKey(value)) throw new Error('LEGACY_CORRUPT_SIGNAL_KEY')
  } else if (key === 'registrationId') {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 16383) throw new Error('LEGACY_CORRUPT_SIGNAL_META')
  } else if (key === 'nextPreKeyId') {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('LEGACY_CORRUPT_SIGNAL_META')
  } else if (key === 'keysSyncedWithServer') {
    if (typeof value !== 'boolean') throw new Error('LEGACY_CORRUPT_SIGNAL_META')
  } else if (/^signedPreKeySignature_\d+$/.test(key)) {
    if (typeof value !== 'string' || atob(value).length !== 64) throw new Error('LEGACY_CORRUPT_SIGNAL_META')
  } else if (/^session.+\.\d+$/.test(key)) {
    if (typeof value !== 'string') throw new Error('LEGACY_CORRUPT_SIGNAL_SESSION')
    const parsed: unknown = JSON.parse(value)
    if (!object(parsed) || typeof parsed.version !== 'string' || !object(parsed.sessions)) throw new Error('LEGACY_CORRUPT_SIGNAL_SESSION')
  } else throw new Error('LEGACY_UNCLASSIFIED_RECORD')
}
function storeSource(id: string, label: LegacySource['label'], store: LocalForage, accountId?: string, blocked = false): LegacySource {
  return {
    id, label, accountId, blocked,
    keys: async () => {
      const keys = await store.keys()
      if (label === 'signal' && keys.length && (!keys.includes('identityKey') || !keys.includes('registrationId'))) throw new Error('LEGACY_INCOMPLETE_SIGNAL')
      return keys
    },
    read: (key) => store.getItem(key),
    remove: async (key) => { await store.removeItem(key) },
    targets: (key, value) => {
      if (value === null || value === undefined) throw new Error('LEGACY_SOURCE_CHANGED')
      if (label === 'plaintext' && typeof value !== 'string') throw new Error('LEGACY_CORRUPT_RECORD')
      if (label === 'signal') validateSignalValue(key, value)
      return [{ type: blocked ? (label === 'pending' ? 'legacy-pending' : 'legacy') : label, key: blocked ? `${id}:${key}` : key, value }]
    },
  }
}
function draftSource(accountId?: string): LegacySource {
  const storageKey = accountId ? `chat_drafts_by_conversation_${accountId}` : 'chat_drafts_by_conversation'
  const readAll = (): Record<string, unknown> => {
    const raw = localStorage.getItem(storageKey)
    if (raw === null) return {}
    const value: unknown = JSON.parse(raw)
    if (!object(value) || Object.values(value).some((entry) => typeof entry !== 'string')) throw new Error('LEGACY_CORRUPT_DRAFTS')
    return value
  }
  return {
    id: storageKey, label: 'draft', accountId, blocked: true,
    keys: async () => Object.keys(readAll()),
    read: async (key) => readAll()[key],
    remove: async (key) => {
      const all = readAll()
      delete all[key]
      if (Object.keys(all).length) localStorage.setItem(storageKey, JSON.stringify(all))
      else localStorage.removeItem(storageKey)
    },
    targets: (key, value) => {
      if (typeof value !== 'string') throw new Error('LEGACY_CORRUPT_DRAFT')
      return [{ type: 'draft', key, value }]
    },
  }
}

/** Creates adapters only. No source values are read until an explicit scan/import action. */
export function createLegacySources(accountId: string): LegacySource[] {
  assertAccount(accountId)
  const e2ee = (storeName: string) => localforage.createInstance({ name: 'InboxSystemE2EE', storeName })
  const offline = (storeName: string) => localforage.createInstance({ name: 'inbox_offline_db', storeName })
  const pendingStore = offline('pending_messages')
  const pending = storeSource('pending_messages', 'pending', pendingStore, undefined, true)
  // Do not claim another account's pending records, including prefix collisions (1 vs 10).
  pending.keys = async () => (await pendingStore.keys()).filter((key) => key === 'queue' || key.startsWith('anon:') || key.startsWith(`${accountId}:`))
  const baseTargets = pending.targets
  pending.targets = (key, value) => {
    const entries = key === 'queue' ? value : [value]
    if (!Array.isArray(entries)) throw new Error('LEGACY_CORRUPT_PENDING')
    for (const entry of entries) {
      if (!object(entry)) throw new Error('LEGACY_CORRUPT_PENDING')
      const owner = entry.userId
      if (owner !== undefined && owner !== null && String(owner) !== accountId && String(owner) !== 'anon') throw new Error('LEGACY_ACCOUNT_MISMATCH')
    }
    // Mixed queue arrays are preserved as quarantined snapshots, never replayed or cleaned.
    return baseTargets(key, value)
  }
  const query = storeSource('query-cache', 'query', localforage, undefined, true)
  query.keys = async () => (await localforage.keys()).filter((key) => key === 'INBOX_QUERY_OFFLINE_CACHE')
  return [
    storeSource(`signal_store_${accountId}`, 'signal', e2ee(`signal_store_${accountId}`), accountId),
    storeSource('signal_store', 'signal', e2ee('signal_store')),
    storeSource(`plaintexts_${accountId}`, 'plaintext', e2ee(`plaintexts_${accountId}`), accountId),
    storeSource('plaintexts_default', 'plaintext', e2ee('plaintexts_default')),
    draftSource(accountId), draftSource(), pending,
    storeSource('messages', 'cache', offline('messages'), undefined, true),
    storeSource('conversations', 'cache', offline('conversations'), undefined, true), query,
  ]
}

/** Identity initialization must fail closed on errors and on any legacy Signal record. */
export async function hasLegacySignalRecords(accountId: string): Promise<boolean> {
  assertAccount(accountId)
  for (const storeName of [`signal_store_${accountId}`, 'signal_store']) {
    const store = localforage.createInstance({ name: 'InboxSystemE2EE', storeName })
    if ((await store.keys()).length) return true
  }
  return false
}

/** Caller must obtain explicit permission to scan. Only counts, never contents, leave this API. */
export async function scanLegacyVaultSources(accountId: string, sources = createLegacySources(accountId)): Promise<LegacyScan> {
  assertAccount(accountId)
  const summaries: LegacyScan['sources'] = []
  for (const source of sources) {
    if (source.accountId && source.accountId !== accountId) throw new Error('LEGACY_ACCOUNT_MISMATCH')
    const count = (await source.keys()).length
    if (count) summaries.push({ id: source.id, label: source.label, count, unowned: !source.accountId, blocked: !!source.blocked })
  }
  return { sources: summaries, total: summaries.reduce((total, source) => total + source.count, 0) }
}

function validCheckpoint(value: LegacyCheckpoint | undefined, accountId: string): LegacyCheckpoint {
  if (value === undefined) return { version: 1, accountId, status: 'copying', verified: [], blockedCount: 0 }
  if (value.version !== 1 || value.accountId !== accountId || !Array.isArray(value.verified) || !['copying', 'verified', 'blocked', 'cleaned'].includes(value.status)) throw new Error('LEGACY_CORRUPT_CHECKPOINT')
  return value
}

/** Idempotent copy -> authenticated readback -> encrypted durable checkpoint; never deletes a source. */
async function migrateLegacyVaultSourcesInner(inputVault: LegacyMigrationVault, consent: LegacyConsent, sources: LegacySource[]): Promise<LegacyCheckpoint> {
  assertConsent(consent, sources)
  const vault = bindVault(inputVault, consent.accountId)
  assertOpen(vault, consent.accountId)
  const checkpoint = validCheckpoint(await vault.get<LegacyCheckpoint>('migration', CHECKPOINT_KEY), consent.accountId)
  checkpoint.status = 'copying'
  checkpoint.blockedCount = 0
  await vault.set('migration', CHECKPOINT_KEY, checkpoint)
  const snapshots = new Map<string, string[]>()
  try {
    for (const source of sources) {
      assertOpen(vault, consent.accountId)
      const keys = (await source.keys()).sort()
      snapshots.set(source.id, keys)
      if (!source.accountId && keys.length && !consent.ownedUnscopedSourceIds.includes(source.id)) {
        checkpoint.blockedCount += keys.length
        continue
      }
      for (const key of keys) {
        assertOpen(vault, consent.accountId)
        const value = await source.read(key)
        const sourceDigest = await digest(value)
        const targets = source.targets(key, value)
        if (!targets.length) throw new Error('LEGACY_UNCLASSIFIED_RECORD')
        const verifiedTargets: VerifiedRecord['targets'] = []
        for (const target of targets) {
          assertOpen(vault, consent.accountId)
          const expected = await digest(target.value)
          const previous = await vault.get(target.type, target.key)
          if (previous !== undefined && await digest(previous) !== expected) throw new Error('LEGACY_TARGET_CONFLICT')
          if (previous === undefined) await vault.set(target.type, target.key, target.value)
          if (await digest(await vault.get(target.type, target.key)) !== expected) throw new Error('LEGACY_VERIFY_FAILED')
          verifiedTargets.push({ type: target.type, key: target.key, digest: expected })
        }
        if (await digest(await source.read(key)) !== sourceDigest) throw new Error('LEGACY_SOURCE_CHANGED')
        const record: VerifiedRecord = { sourceId: source.id, key, digest: sourceDigest, targets: verifiedTargets, cleaned: false }
        const index = checkpoint.verified.findIndex((entry) => entry.sourceId === source.id && entry.key === key)
        if (index < 0) checkpoint.verified.push(record)
        else checkpoint.verified[index] = record
        if (source.blocked) checkpoint.blockedCount++
        assertOpen(vault, consent.accountId)
        await vault.set('migration', CHECKPOINT_KEY, checkpoint)
      }
    }
    for (const source of sources) {
      const keys = (await source.keys()).sort()
      if (canonical(keys) !== canonical(snapshots.get(source.id))) throw new Error('LEGACY_SOURCE_CHANGED')
      if (!source.accountId && !consent.ownedUnscopedSourceIds.includes(source.id)) continue
      for (const key of keys) {
        const record = checkpoint.verified.find((entry) => entry.sourceId === source.id && entry.key === key)
        if (!record || await digest(await source.read(key)) !== record.digest) throw new Error('LEGACY_SOURCE_CHANGED')
        for (const target of record.targets) {
          if (await digest(await vault.get(target.type, target.key)) !== target.digest) throw new Error('LEGACY_VERIFY_FAILED')
        }
      }
    }
    checkpoint.status = checkpoint.blockedCount ? 'blocked' : 'verified'
    assertOpen(vault, consent.accountId)
    await vault.set('migration', CHECKPOINT_KEY, checkpoint)
    return checkpoint
  } catch {
    checkpoint.status = 'blocked'
    checkpoint.blockedCount = Math.max(1, checkpoint.blockedCount)
    // If lock/quota also prevents checkpoint writes, the last durable checkpoint remains resumable.
    try { assertOpen(vault, consent.accountId); await vault.set('migration', CHECKPOINT_KEY, checkpoint) } catch { /* Preserve the earlier checkpoint and every legacy record. */ }
    throw new Error('LEGACY_MIGRATION_BLOCKED')
  }
}

/** Logical cleanup only: a separate explicit confirmation, exact source/target re-verification, no store.clear(). */
async function cleanupLegacyVaultSourcesInner(inputVault: LegacyMigrationVault, consent: LegacyConsent & { cleanupConfirmed: true }, sources: LegacySource[]): Promise<LegacyCheckpoint> {
  assertConsent(consent, sources)
  const vault = bindVault(inputVault, consent.accountId)
  assertOpen(vault, consent.accountId)
  if (consent.cleanupConfirmed !== true) throw new Error('LEGACY_CLEANUP_CONSENT_REQUIRED')
  const checkpoint = validCheckpoint(await vault.get<LegacyCheckpoint>('migration', CHECKPOINT_KEY), consent.accountId)
  if (checkpoint.status !== 'verified' || checkpoint.blockedCount) throw new Error('LEGACY_NOT_VERIFIED')
  for (const source of sources) {
    const keys = await source.keys()
    if (source.blocked && keys.length) throw new Error('LEGACY_UNCLASSIFIED_RECORD')
    for (const key of keys) {
      const record = checkpoint.verified.find((entry) => entry.sourceId === source.id && entry.key === key)
      if (!record || record.cleaned) throw new Error('LEGACY_SOURCE_CHANGED')
    }
  }
  for (const record of checkpoint.verified) {
    assertOpen(vault, consent.accountId)
    const source = sources.find((entry) => entry.id === record.sourceId)
    if (!source || source.blocked || (!source.accountId && !consent.ownedUnscopedSourceIds.includes(source.id))) throw new Error('LEGACY_OWNERSHIP_REQUIRED')
    const keys = await source.keys()
    // An interrupted removal can be resumed only after its encrypted target is re-verified.
    for (const target of record.targets) {
      if (await digest(await vault.get(target.type, target.key)) !== target.digest) throw new Error('LEGACY_VERIFY_FAILED')
    }
    if (keys.includes(record.key)) {
      if (await digest(await source.read(record.key)) !== record.digest) throw new Error('LEGACY_SOURCE_CHANGED')
      assertOpen(vault, consent.accountId)
      await source.remove(record.key)
    }
    record.cleaned = true
    await vault.set('migration', CHECKPOINT_KEY, checkpoint)
  }
  checkpoint.status = 'cleaned'
  await vault.set('migration', CHECKPOINT_KEY, checkpoint)
  return checkpoint
}
