import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { IndexedDbVaultStorage } from '../src/lib/e2ee/vaultStorage.ts'
import { VaultError } from '../src/lib/e2ee/vaultTypes.ts'
import type { VaultCommitGuard, VaultHeader, VaultRecord } from '../src/lib/e2ee/vaultTypes.ts'

// A transactional event mock; never opens browser/profile storage.
function databaseFixture() {
  const headers = new Map<string, VaultHeader>()
  const records = new Map<string, VaultRecord>()
  const transactions: Array<{ stores: string | string[]; mode: string }> = []
  let failKey: string | undefined
  const db = {
    onversionchange: null,
    close() {},
    transaction(stores: string | string[], mode: string) {
      transactions.push({ stores, mode })
      const nextHeaders = new Map(headers), nextRecords = new Map(records)
      let aborted = false
      const tx = {
        onabort: null as (() => void) | null,
        onerror: null as (() => void) | null,
        oncomplete: null as (() => void) | null,
        abort() { if (!aborted) { aborted = true; queueMicrotask(() => tx.onabort?.()) } },
        objectStore(name: string) {
          function read(result: unknown) {
            const request = { result: structuredClone(result), onsuccess: null as (() => void) | null, onerror: null }
            queueMicrotask(() => { if (!aborted) request.onsuccess?.() })
            return request
          }
          function put(value: VaultHeader | VaultRecord, createOnly = false) {
            if ('key' in value && value.key === failKey) throw new Error('synthetic quota failure')
            if (name === 'headers') {
              if (createOnly && nextHeaders.has(value.accountId)) { tx.abort(); return }
              nextHeaders.set(value.accountId, structuredClone(value as VaultHeader))
            } else {
              const record = value as VaultRecord
              nextRecords.set(JSON.stringify([record.accountId, record.type, record.key]), structuredClone(record))
            }
          }
          return {
            add: (value: VaultHeader | VaultRecord) => put(value, true),
            put,
            delete: (key: string[]) => { nextRecords.delete(JSON.stringify(key)) },
            get: (key: string | string[]) => read(name === 'headers' ? headers.get(key as string) : records.get(JSON.stringify(key))),
            index: () => ({ getAll: ([account, type]: string[]) => read([...records.values()].filter(record => record.accountId === account && record.type === type)) }),
          }
        },
      }
      // Requests fire before completion, as in IndexedDB. Writes publish only on completion.
      queueMicrotask(() => queueMicrotask(() => {
        if (aborted) return
        if (mode === 'readwrite') {
          headers.clear(); for (const [key, value] of nextHeaders) headers.set(key, value)
          records.clear(); for (const [key, value] of nextRecords) records.set(key, value)
        }
        tx.oncomplete?.()
      }))
      return tx
    },
  }
  const indexedDB = {
    open() {
      const request = { result: db, onupgradeneeded: null, onerror: null, onblocked: null, onsuccess: null as (() => void) | null }
      queueMicrotask(() => request.onsuccess?.())
      return request
    },
  }
  return { indexedDB, headers, records, transactions, failOnKey(key: string) { failKey = key } }
}
function record(key: string): VaultRecord {
  return { accountId: 'synthetic-account', type: 'signal', key, version: 1, iv: new Uint8Array(12), ciphertext: new ArrayBuffer(32) }
}
function guard(): VaultCommitGuard {
  return { assertCurrent() {}, registerAbort() { return () => {} } }
}
async function withFixture(callback: (fixture: ReturnType<typeof databaseFixture>, storage: IndexedDbVaultStorage) => Promise<void>) {
  const fixture = databaseFixture()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: fixture.indexedDB })
  try { await callback(fixture, new IndexedDbVaultStorage()) }
  finally {
    if (original) Object.defineProperty(globalThis, 'indexedDB', original)
    else Reflect.deleteProperty(globalThis, 'indexedDB')
  }
}

describe('vault IndexedDB adapter with transactional event mock', () => {
  it('commits a prepared record batch once, then reads account/type scoped records', async () => {
    await withFixture(async (fixture, storage) => {
      await storage.commit('synthetic-account', [
        { type: 'signal', key: 'a', record: record('a') },
        { type: 'signal', key: 'b', record: record('b') },
      ], undefined, guard())
      assert.equal(fixture.records.size, 2)
      assert.equal(fixture.transactions.filter(tx => tx.mode === 'readwrite').length, 1)
      assert.deepEqual(await storage.read('synthetic-account', 'signal', 'a'), record('a'))
      assert.equal(await storage.read('other-account', 'signal', 'a'), undefined)
      assert.deepEqual((await storage.records('synthetic-account', 'signal')).map(item => item.key), ['a', 'b'])
      await storage.commit('synthetic-account', [{ type: 'signal', key: 'a', record: null }], undefined, guard())
      assert.equal(await storage.read('synthetic-account', 'signal', 'a'), undefined)
    })
  })
  it('rolls back all staged writes when a later write fails', async () => {
    await withFixture(async (fixture, storage) => {
      fixture.failOnKey('b')
      await assert.rejects(storage.commit('synthetic-account', [
        { type: 'signal', key: 'a', record: record('a') },
        { type: 'signal', key: 'b', record: record('b') },
      ], undefined, guard()), /synthetic quota failure/)
      assert.equal(fixture.records.size, 0)
    })
  })
  it('registers a synchronous invalidation abort until the pending commit completes', async () => {
    await withFixture(async (fixture, storage) => {
      let current = true, unregisters = 0
      const epochGuard: VaultCommitGuard = {
        assertCurrent() { if (!current) throw new VaultError('stale-context') },
        registerAbort(abort) {
          queueMicrotask(() => { current = false; abort() })
          return () => { unregisters++ }
        },
      }
      await assert.rejects(storage.commit('synthetic-account', [{ type: 'signal', key: 'a', record: record('a') }], undefined, epochGuard), /storage-write-failed/)
      assert.equal(fixture.records.size, 0)
      assert.equal(unregisters, 1)
    })
  })
  it('rejects account/type/key mismatches without writing any batch records', async () => {
    await withFixture(async (fixture, storage) => {
      await assert.rejects(storage.commit('synthetic-account', [{ type: 'signal', key: 'different', record: record('a') }], undefined, guard()), /account-mismatch/)
      assert.equal(fixture.records.size, 0)
    })
  })
})
