import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import * as boundary from '../src/lib/e2ee/secretPersistence.ts'

function memoryStore() {
  const records = new Map<string, unknown>()
  return {
    records,
    async setItem(key: string, value: unknown) { records.set(key, structuredClone(value)); return value },
    async getItem(key: string) { return records.has(key) ? structuredClone(records.get(key)) : null },
    async removeItem(key: string) { records.delete(key) },
    async iterate(callback: (value: unknown, key: string) => void) {
      for (const [key, value] of records) callback(structuredClone(value), key)
    },
  }
}

// Compile the actual module, substituting only its storage/dependency boundaries.
// No IndexedDB, browser profile, or real account data is opened by these fixtures.
function loadModule(file: string, dependencies: Record<string, unknown>) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  } }).outputText
  const module = { exports: {} as any }
  new Function('require', 'exports', 'module', compiled)((name: string) => {
    if (!(name in dependencies)) throw new Error(`Unexpected fixture dependency: ${name}`)
    return dependencies[name]
  }, module.exports, module)
  return module.exports
}

function fixture() {
  const stores = new Map<string, ReturnType<typeof memoryStore>>()
  const defaultStore = memoryStore()
  const localforage = { ...defaultStore, createInstance({ storeName }: { storeName: string }) {
    if (!stores.has(storeName)) stores.set(storeName, memoryStore())
    return stores.get(storeName)!
  } }
  const db = loadModule('services/core/indexedDB.ts', {
    localforage, '../../lib/e2ee/secretPersistence': boundary,
  })
  return { db, stores, localforage }
}
const message = { id: 'm1', author: 'me', text: 'ordinary fixture', time: '10:00' }
const normal = { conversationId: 'c1', conversationType: 'direct', userId: 'u1', message }
const secret = { ...normal, conversationType: 'secret', message: { ...message, text: 'SECRET-FIXTURE', isE2ee: true } }

describe('vault persistence store fixtures', () => {
  it('reads only account-scoped classified caches and never falls back to legacy plaintext', async () => {
    const { db, stores } = fixture()
    const conversations = stores.get('conversations')!
    const messages = stores.get('messages')!
    conversations.records.set('all', [{ id: 'legacy', type: 'secret', lastMessage: 'SECRET-FIXTURE' }])
    messages.records.set('c1', [secret.message])
    assert.deepEqual(await db.getCachedConversations('u1'), [])
    assert.deepEqual(await db.getCachedMessages('c1', 'u1'), [])
    await db.cacheConversations([{ id: 'c1', type: 'direct', name: 'Fixture', messages: [message] },
      { id: 'c2', type: 'secret', name: 'Fixture', lastMessage: 'SECRET-FIXTURE', messages: [secret.message] }], 'u1')
    assert.equal((await db.getCachedConversations('u1')).length, 2)
    assert.deepEqual(await db.getCachedConversations('u2'), [])
    const safeKey = [...conversations.records.keys()].find((key) => key.startsWith('safe-v2:'))!
    const saved = conversations.records.get(safeKey)
    conversations.records.set(safeKey, { version: 2, userId: 'u2', data: [{ id: 'wrong-owner' }] })
    assert.deepEqual(await db.getCachedConversations('u1'), [])
    conversations.records.set(safeKey, saved)
    await db.cacheMessages('c1', [message], 'u1', 'direct')
    assert.deepEqual(await db.getCachedMessages('c1', 'u1'), [message])
    assert.deepEqual(await db.getCachedMessages('c1', 'u2'), [])
    await db.cacheMessages('c2', [secret.message], 'u1', 'secret')
    assert.deepEqual(await db.getCachedMessages('c2', 'u1'), [])
    assert.equal(JSON.stringify([...conversations.records].filter(([key]) => key !== 'all')).includes('SECRET-FIXTURE'), false)
    await db.clearOfflineUserCaches()
    assert.equal(conversations.records.has('all'), true)
    assert.equal(messages.records.has('c1'), true)
  })
  it('rejects secret queue writes and quarantines secret, envelope and unknown legacy rows', async () => {
    const { db, stores } = fixture()
    const pending = stores.get('pending_messages')!
    const unknown = { ...normal, conversationType: undefined }
    pending.records.set('queue', [normal, secret, unknown])
    pending.records.set('vault-envelope', { version: 1, ciphertext: 'opaque' })
    pending.records.set('u1:legacy-secret', secret)
    await assert.rejects(db.savePendingMessage(secret), /unlocked vault/)
    await assert.rejects(db.savePendingMessage(unknown), /unlocked vault/)
    assert.deepEqual(await db.getPendingMessages(), [normal])
    await db.savePendingMessage({ ...normal, message: { ...message, id: 'new' } })
    await db.clearPendingMessagesForUser('u1')
    assert.deepEqual(pending.records.get('queue'), [secret, unknown])
    assert.equal(pending.records.has('vault-envelope'), true)
    assert.equal(pending.records.has('u1:legacy-secret'), true)
    await db.removePendingMessage('m1', 'u1')
    await db.removePendingMessagesForConversation('c1', 'u1')
    assert.deepEqual(pending.records.get('queue'), [secret, unknown])
  })
  it('propagates critical normal queue persistence failures', async () => {
    const { db, stores } = fixture()
    stores.get('pending_messages')!.setItem = async () => { throw new Error('fixture quota') }
    await assert.rejects(db.savePendingMessage(normal), /fixture quota/)
  })
  it('sanitizes query save/restore and preserves the original legacy cache during reset', async () => {
    const { db, localforage } = fixture()
    const legacy = 'INBOX_QUERY_OFFLINE_CACHE'
    localforage.records.set(legacy, { plaintext: 'SECRET-FIXTURE' })
    let owner = 'u1'
    const query = loadModule('services/core/queryClient.ts', {
      '@tanstack/react-query': { QueryClient: class { clear() {} } }, localforage,
      '../api/apiClient': { ApiRequestError: class extends Error {} }, './indexedDB': db,
      '../../lib/e2ee/e2eePlaintextCache': { clearE2eeMemoryCache() {} },
      '../storage/authStorage': { getStoredAuthSession: () => ({ user: { id: owner } }) },
      '../../lib/e2ee/secretPersistence': boundary,
    })
    const previousWindow = globalThis.window
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {} })
    try {
      assert.equal(await query.queryClientPersister.restoreClient(), undefined)
      await query.queryClientPersister.persistClient({ timestamp: 1, buster: boundary.QUERY_CACHE_BUSTER,
        clientState: { mutations: [{ variables: 'SECRET-FIXTURE' }], queries: [
          { queryKey: ['conversations'], state: { data: [{ id: 's1', type: 'secret', name: 'Fixture',
            lastMessage: 'SECRET-FIXTURE', messages: [secret.message] }] } },
        ] } })
      const safeEntries = [...localforage.records].filter(([key]) => key !== legacy)
      assert.equal(safeEntries.length, 1)
      assert.equal(JSON.stringify(safeEntries).includes('SECRET-FIXTURE'), false)
      assert.ok(await query.queryClientPersister.restoreClient())
      const read = localforage.getItem
      let releaseRead: ((value: unknown) => void) | undefined
      localforage.getItem = () => new Promise((resolve) => { releaseRead = resolve })
      const lateRestore = query.queryClientPersister.restoreClient()
      owner = 'u2'
      releaseRead!(safeEntries[0][1])
      assert.equal(await lateRestore, undefined)
      localforage.getItem = read
      assert.equal(await query.queryClientPersister.restoreClient(), undefined)
      await query.clearAllUserCaches({ clearE2eeForUserId: 'u1', preservePendingQueue: true })
      assert.deepEqual(localforage.records.get(legacy), { plaintext: 'SECRET-FIXTURE' })
      assert.equal(localforage.records.size, 1)
    } finally {
      Object.defineProperty(globalThis, 'window', { configurable: true, value: previousWindow })
    }
  })
})
