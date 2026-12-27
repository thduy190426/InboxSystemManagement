import { VaultError } from './vaultTypes.ts'
import type { VaultChange, VaultCommitGuard, VaultHeader, VaultRecord, VaultStorage } from './vaultTypes.ts'

const DATABASE_NAME = 'ism_encrypted_vault_v1'
const HEADERS = 'headers'
const RECORDS = 'records'

/** No WebCrypto work occurs within an IndexedDB transaction. */
export class IndexedDbVaultStorage implements VaultStorage {
  private opening: Promise<IDBDatabase> | undefined

  private database(): Promise<IDBDatabase> {
    if (!this.opening) {
      this.opening = new Promise<IDBDatabase>((resolve, reject) => {
        if (!globalThis.indexedDB) { reject(new VaultError('storage-unavailable')); return }
        const request = indexedDB.open(DATABASE_NAME, 1)
        let blocked = false
        request.onupgradeneeded = () => {
          const db = request.result
          if (!db.objectStoreNames.contains(HEADERS)) db.createObjectStore(HEADERS, { keyPath: 'accountId' })
          if (!db.objectStoreNames.contains(RECORDS)) {
            const records = db.createObjectStore(RECORDS, { keyPath: ['accountId', 'type', 'key'] })
            records.createIndex('accountType', ['accountId', 'type'])
          }
        }
        request.onerror = () => reject(new VaultError('storage-open-failed'))
        request.onblocked = () => { blocked = true; reject(new VaultError('storage-blocked')) }
        request.onsuccess = () => {
          const db = request.result
          if (blocked) { db.close(); return }
          db.onversionchange = () => { db.close(); this.opening = undefined }
          resolve(db)
        }
      }).catch((error) => { this.opening = undefined; throw error })
    }
    return this.opening
  }

  private async readRequest<T>(store: string, requestFor: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.database()
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, 'readonly')
      const request = requestFor(transaction.objectStore(store))
      let value: T
      request.onsuccess = () => { value = request.result }
      request.onerror = () => reject(new VaultError('storage-read-failed'))
      transaction.onabort = () => reject(new VaultError('storage-read-failed'))
      transaction.onerror = () => reject(new VaultError('storage-read-failed'))
      transaction.oncomplete = () => resolve(value)
    })
  }

  header(accountId: string): Promise<VaultHeader | undefined> {
    return this.readRequest(HEADERS, store => store.get(accountId))
  }
  read(accountId: string, type: string, key: string): Promise<VaultRecord | undefined> {
    return this.readRequest(RECORDS, store => store.get([accountId, type, key]))
  }
  records(accountId: string, type: string): Promise<VaultRecord[]> {
    return this.readRequest(RECORDS, store => store.index('accountType').getAll([accountId, type]))
  }
  allRecords(accountId: string): Promise<VaultRecord[]> {
    const range = IDBKeyRange.bound([accountId, '', ''], [accountId, '\uffff', '\uffff'])
    return this.readRequest(RECORDS, store => store.getAll(range))
  }

  async clearAccount(accountId: string): Promise<void> {
    const db = await this.database()
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([HEADERS, RECORDS], 'readwrite', { durability: 'strict' })
      transaction.onabort = () => reject(new VaultError('storage-write-failed'))
      transaction.onerror = () => reject(new VaultError('storage-write-failed'))
      transaction.oncomplete = () => resolve()
      transaction.objectStore(HEADERS).delete(accountId)
      const range = IDBKeyRange.bound([accountId, '', ''], [accountId, '\uffff', '\uffff'])
      transaction.objectStore(RECORDS).delete(range)
    })
  }

  async commit(accountId: string, changes: VaultChange[], header: VaultHeader | undefined, guard: VaultCommitGuard, createOnly = false): Promise<void> {
    const db = await this.database()
    guard.assertCurrent()
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([HEADERS, RECORDS], 'readwrite', { durability: 'strict' })
      let unregister = () => {}
      const fail = () => reject(new VaultError('storage-write-failed'))
      transaction.onabort = () => { unregister(); fail() }
      transaction.onerror = () => { unregister(); fail() }
      transaction.oncomplete = () => {
        unregister()
        try { guard.assertCurrent(); resolve() } catch (error) { reject(error) }
      }
      try {
        unregister = guard.registerAbort(() => { try { transaction.abort() } catch { /* Already complete. */ } })
        guard.assertCurrent()
        if (header) {
          if (header.accountId !== accountId) throw new VaultError('account-mismatch')
          if (createOnly) transaction.objectStore(HEADERS).add(header)
          else transaction.objectStore(HEADERS).put(header)
        }
        const store = transaction.objectStore(RECORDS)
        for (const change of changes) {
          if (change.record) {
            if (change.record.accountId !== accountId || change.record.type !== change.type || change.record.key !== change.key) throw new VaultError('account-mismatch')
            store.put(change.record)
          } else store.delete([accountId, change.type, change.key])
        }
        guard.assertCurrent()
      } catch (error) {
        try { transaction.abort() } catch { /* Already aborted. */ }
        unregister()
        reject(error)
      }
    })
  }
}
