import { describe, it, mock } from 'node:test'
import assert from 'node:assert/strict'
import localforage from 'localforage'
import {
  cleanupLegacyVaultSources,
  createLegacySources,
  hasLegacySignalRecords,
  migrateLegacyVaultSources,
  scanLegacyVaultSources,
} from '../src/lib/e2ee/legacyVaultMigration.ts'
import type { LegacyCheckpoint, LegacyMigrationVault, LegacySource } from '../src/lib/e2ee/legacyVaultMigration.ts'

const consent = { accountId: '1', confirmed: true as const, ownedUnscopedSourceIds: [] as string[] }
function fixture(entries: Array<[string, unknown]> = [['identityKey', { pubKey: new Uint8Array([5, 2]).buffer, privKey: new Uint8Array([3, 4]).buffer }]], accountId: string | undefined = '1') {
  const records = new Map(entries)
  const source: LegacySource = {
    id: 'test-source', label: 'signal', accountId,
    keys: async () => [...records.keys()],
    read: async (key) => records.get(key),
    remove: async (key) => { records.delete(key) },
    targets: (key, value) => [{ type: 'signal', key, value }],
  }
  const encrypted = new Map<string, unknown>()
  const state = { accountId: '1', status: 'unlocked' }
  const vault: LegacyMigrationVault = {
    getState: () => state,
    get: async <T>(type: string, key: string) => structuredClone(encrypted.get(`${type}:${key}`)) as T | undefined,
    set: async (type, key, value) => { encrypted.set(`${type}:${key}`, structuredClone(value)) },
  }
  return { records, source, encrypted, state, vault }
}

describe('explicit legacy vault migration (synthetic memory stores only)', () => {
  it('scans counts without returning or reading source contents', async () => {
    const f = fixture()
    f.source.read = async () => { throw new Error('must not read') }
    const scan = await scanLegacyVaultSources('1', [f.source])
    assert.deepEqual(scan, { total: 1, sources: [{ id: 'test-source', label: 'signal', count: 1, unowned: false, blocked: false }] })
    assert.equal(JSON.stringify(scan).includes('privKey'), false)
  })
  it('requires consent and rejects a different account without copying', async () => {
    const f = fixture()
    await assert.rejects(migrateLegacyVaultSources(f.vault, { ...consent, confirmed: false } as never, [f.source]), /CONSENT/)
    await assert.rejects(migrateLegacyVaultSources(f.vault, { ...consent, accountId: '10' }, [f.source]), /ACCOUNT_MISMATCH/)
    assert.equal(f.encrypted.size, 0)
  })
  it('does not read or claim unscoped data without explicit ownership', async () => {
    const f = fixture(undefined, undefined)
    f.source.accountId = undefined
    let reads = 0
    f.source.read = async () => { reads++; return 'private' }
    const result = await migrateLegacyVaultSources(f.vault, consent, [f.source])
    assert.equal(result.status, 'blocked')
    assert.equal(result.blockedCount, 1)
    assert.equal(reads, 0)
    assert.equal(f.encrypted.has('signal:identityKey'), false)
  })
  it('round trips binary identity, preserves originals, resumes and separately cleans exact records', async () => {
    const f = fixture()
    f.source.accountId = undefined
    const claimed = { ...consent, ownedUnscopedSourceIds: [f.source.id] }
    const result = await migrateLegacyVaultSources(f.vault, claimed, [f.source])
    assert.equal(result.status, 'verified')
    assert.equal(f.records.size, 1)
    const restored = f.encrypted.get('signal:identityKey') as { pubKey: ArrayBuffer; privKey: ArrayBuffer }
    assert.ok(restored.privKey instanceof ArrayBuffer)
    assert.deepEqual([...new Uint8Array(restored.privKey)], [3, 4])
    assert.equal((await migrateLegacyVaultSources(f.vault, claimed, [f.source])).verified.length, 1)
    await assert.rejects(cleanupLegacyVaultSources(f.vault, { ...claimed, cleanupConfirmed: false } as never, [f.source]), /CONSENT/)
    assert.equal(f.records.size, 1)
    const cleaned = await cleanupLegacyVaultSources(f.vault, { ...claimed, cleanupConfirmed: true }, [f.source])
    assert.equal(cleaned.status, 'cleaned')
    assert.equal(f.records.size, 0)
    assert.ok(f.encrypted.has('signal:identityKey'))
  })
  it('refuses to replace an existing different identity', async () => {
    const f = fixture()
    f.encrypted.set('signal:identityKey', { pubKey: 'different', privKey: 'different' })
    await assert.rejects(migrateLegacyVaultSources(f.vault, consent, [f.source]), /MIGRATION_BLOCKED/)
    assert.deepEqual(f.encrypted.get('signal:identityKey'), { pubKey: 'different', privKey: 'different' })
    assert.equal(f.records.size, 1)
    assert.equal((f.encrypted.get('migration:legacy-v1') as LegacyCheckpoint).status, 'blocked')
  })
  it('retains legacy data after quota/checkpoint failure and resumes from durable checkpoint', async () => {
    const f = fixture()
    const set = f.vault.set
    let checkpointWrites = 0
    f.vault.set = async (type, key, value) => {
      if (type === 'migration' && ++checkpointWrites > 1) throw new Error('quota')
      await set(type, key, value)
    }
    await assert.rejects(migrateLegacyVaultSources(f.vault, consent, [f.source]), /MIGRATION_BLOCKED/)
    assert.equal(f.records.size, 1)
    assert.equal((f.encrypted.get('migration:legacy-v1') as LegacyCheckpoint).status, 'copying')
    f.vault.set = set
    const resumed = await migrateLegacyVaultSources(f.vault, consent, [f.source])
    assert.equal(resumed.status, 'verified')
    assert.equal(resumed.verified.length, 1)
  })
  it('does not mark unknown or corrupt data successful or delete it', async () => {
    const f = fixture([['unknown', { content: 'synthetic secret' }]])
    f.source.blocked = true
    const result = await migrateLegacyVaultSources(f.vault, consent, [f.source])
    assert.equal(result.status, 'blocked')
    await assert.rejects(cleanupLegacyVaultSources(f.vault, { ...consent, cleanupConfirmed: true }, [f.source]), /NOT_VERIFIED/)
    assert.equal(f.records.size, 1)
    f.source.targets = () => { throw new Error('corrupt') }
    await assert.rejects(migrateLegacyVaultSources(f.vault, consent, [f.source]), /MIGRATION_BLOCKED/)
    assert.equal(f.records.size, 1)
  })
  it('refuses cleanup after the source or verified vault record changes', async () => {
    const f = fixture([['message', 'before']])
    await migrateLegacyVaultSources(f.vault, consent, [f.source])
    f.records.set('message', 'after')
    await assert.rejects(cleanupLegacyVaultSources(f.vault, { ...consent, cleanupConfirmed: true }, [f.source]), /SOURCE_CHANGED/)
    assert.equal(f.records.get('message'), 'after')
    f.records.set('message', 'before')
    f.encrypted.set('signal:message', 'tampered')
    await assert.rejects(cleanupLegacyVaultSources(f.vault, { ...consent, cleanupConfirmed: true }, [f.source]), /VERIFY_FAILED/)
    assert.equal(f.records.size, 1)
  })
  it('does not write into a new account when the account switches during a source read', async () => {
    const f = fixture([['message', 'old account secret']])
    f.source.read = async () => { f.state.accountId = '10'; return 'old account secret' }
    await assert.rejects(migrateLegacyVaultSources(f.vault, consent, [f.source]), /MIGRATION_BLOCKED/)
    assert.equal(f.encrypted.has('signal:message'), false)
    assert.equal(f.records.size, 1)
  })
  it('detects new source records appearing before final verification', async () => {
    const f = fixture([['message', 'first']])
    let reads = 0
    const read = f.source.read
    f.source.read = async (key) => {
      const value = await read(key)
      if (++reads === 2) f.records.set('later', 'second')
      return value
    }
    await assert.rejects(migrateLegacyVaultSources(f.vault, consent, [f.source]), /MIGRATION_BLOCKED/)
    assert.equal(f.records.size, 2)
  })
  it('checks only current-account and unscoped Signal store keys; errors fail closed', async () => {
    const seen: string[] = []
    const mocked = mock.method(localforage, 'createInstance', (config: { storeName: string }) => {
      seen.push(config.storeName)
      return { keys: async () => config.storeName === 'signal_store' ? ['identityKey'] : [] }
    })
    try {
      assert.equal(await hasLegacySignalRecords('1'), true)
      assert.deepEqual(seen, ['signal_store_1', 'signal_store'])
      mocked.mock.mockImplementation(() => ({ keys: async () => { throw new Error('storage unavailable') } }))
      await assert.rejects(hasLegacySignalRecords('1'), /storage unavailable/)
    } finally { mocked.mock.restore() }
  })
  it('filters pending keys with exact account prefix and refuses explicit foreign queue owners', async () => {
    const mocked = mock.method(localforage, 'createInstance', () => ({ keys: async () => ['1:a', '10:b', 'anon:c', 'queue'] }))
    try {
      const pending = createLegacySources('1').find((source) => source.label === 'pending')!
      assert.deepEqual(await pending.keys(), ['1:a', 'anon:c', 'queue'])
      assert.throws(() => pending.targets('queue', [{ userId: '10', message: { id: 'foreign' } }]), /ACCOUNT_MISMATCH/)
      assert.equal(pending.blocked, true)
    } finally { mocked.mock.restore() }
  })
})
