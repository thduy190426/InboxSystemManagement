import { vault } from './vault'
import type { VaultSnapshot, VaultTransaction } from './vault'
import type {
  StorageType,
  Direction,
  SessionRecordType,
  KeyPairType,
} from '@privacyresearch/libsignal-protocol-typescript'
import { SignalProtocolAddress } from '@privacyresearch/libsignal-protocol-typescript'

export class IndexedDBSignalProtocolStore implements StorageType {
  readonly userId: string
  private readonly snapshot: VaultSnapshot
  private readonly transaction?: VaultTransaction

  constructor(userId?: string, snapshot = vault.snapshot(), transaction?: VaultTransaction) {
    this.userId = userId ? String(userId) : snapshot.accountId
    this.snapshot = snapshot
    this.transaction = transaction
    this.assertCurrent()
  }

  assertCurrent(): void {
    vault.assertSnapshot(this.snapshot)
    if (this.userId !== this.snapshot.accountId) throw new Error('E2EE account mismatch')
  }

  async atomic<T>(operation: (store: IndexedDBSignalProtocolStore, tx: VaultTransaction) => Promise<T>): Promise<T> {
    this.assertCurrent()
    if (this.transaction) return operation(this, this.transaction)
    const result = await vault.transaction(async (tx) => {
      this.assertCurrent()
      await this.assertMigrationReady(tx)
      const pending = new Set<Promise<void>>()
      const failures: unknown[] = []
      const target = new IndexedDBSignalProtocolStore(this.userId, this.snapshot, tx)
      // The installed Signal SDK does not await every saveIdentity/trust call.
      // Keep its async adapter work inside this transaction, including errors.
      const tracked = new Proxy(target, {
        get(object, property, receiver) {
          const member = Reflect.get(object, property, receiver)
          if (typeof member !== 'function') return member
          return (...args: unknown[]) => {
            const result = Reflect.apply(member, receiver, args)
            if (
              result !== null &&
              (typeof result === 'object' || typeof result === 'function') &&
              'then' in result &&
              typeof (result as { then?: unknown }).then === 'function'
            ) {
              let settled: Promise<void>
              settled = Promise.resolve<unknown>(result).then((value) => {
                if (property === 'isTrustedIdentity' && value !== true) failures.push(new Error('Signal identity is not trusted'))
              }, (error) => { failures.push(error) }).then(() => { pending.delete(settled) })
              pending.add(settled)
            }
            return result
          }
        },
      })
      let result: T
      try {
        result = await operation(tracked, tx)
      } catch (error) {
        failures.push(error)
      }
      while (pending.size) await Promise.all([...pending])
      this.assertCurrent()
      if (failures.length) throw failures[0]
      return result!
    })
    this.assertCurrent()
    return result
  }

  private async assertMigrationReady(tx?: VaultTransaction): Promise<void> {
    const checkpoint = await (tx || vault).get<{ accountId: string; status: string }>('migration', 'legacy-v1')
    this.assertCurrent()
    if (checkpoint && (checkpoint.accountId !== this.userId || !['verified', 'cleaned'].includes(checkpoint.status))) {
      throw new Error('Legacy Signal migration must finish before secret operations')
    }
  }

  private async keys(): Promise<string[]> {
    this.assertCurrent()
    if (!this.transaction) await this.assertMigrationReady()
    const entries = await (this.transaction || vault).list('signal')
    this.assertCurrent()
    return entries.map(({ key }) => key)
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return this.get<T>(key)
  }

  async setMeta<T>(key: string, value: T): Promise<void> {
    return this.put(key, value)
  }

  private async get<T>(key: string): Promise<T | undefined> {
    this.assertCurrent()
    if (!this.transaction) await this.assertMigrationReady()
    const value = await (this.transaction || vault).get<T>('signal', key)
    this.assertCurrent()
    return value
  }

  private async put<T>(key: string, value: T): Promise<void> {
    this.assertCurrent()
    if (!this.transaction) await this.assertMigrationReady()
    await (this.transaction || vault).set('signal', key, value)
    this.assertCurrent()
  }

  private async remove(key: string): Promise<void> {
    this.assertCurrent()
    if (!this.transaction) await this.assertMigrationReady()
    await (this.transaction || vault).remove('signal', key)
    this.assertCurrent()
  }

  async getIdentityKeyPair(): Promise<any> {
    return this.get('identityKey')
  }

  async getLocalRegistrationId(): Promise<number | undefined> {
    return this.get<number>('registrationId')
  }

  async putIdentityKeyPair(keyPair: any): Promise<void> {
    await this.put('identityKey', keyPair)
  }

  async putLocalRegistrationId(id: number): Promise<void> {
    await this.put('registrationId', id)
  }

  async isTrustedIdentity(
    identifier: string,
    identityKey: ArrayBuffer,
    _direction: Direction,
  ): Promise<boolean> {
    if (identifier === null || identifier === undefined) {
      throw new Error('tried to check identity key for undefined/null key')
    }
    const addressName = identifier.includes('.')
      ? SignalProtocolAddress.fromString(identifier).getName()
      : identifier
    const trusted = await this.get<ArrayBuffer>('identityKey' + addressName)
    if (trusted === undefined) {
      return true
    }
    return this.arrayBufferToString(identityKey) === this.arrayBufferToString(trusted)
  }

  async loadIdentityKey(identifier: string): Promise<ArrayBuffer | undefined> {
    if (identifier === null || identifier === undefined) {
      throw new Error('Tried to get identity key for undefined/null key')
    }
    const addressName = identifier.includes('.')
      ? SignalProtocolAddress.fromString(identifier).getName()
      : identifier
    return this.get<ArrayBuffer>('identityKey' + addressName)
  }

  async saveIdentity(identifier: string, identityKey: ArrayBuffer): Promise<boolean> {
    if (identifier === null || identifier === undefined) {
      throw new Error('Tried to put identity key for undefined/null key')
    }

    const address = SignalProtocolAddress.fromString(identifier)
    const existing = await this.get<ArrayBuffer>('identityKey' + address.getName())
    await this.put('identityKey' + address.getName(), identityKey)

    if (existing && this.arrayBufferToString(identityKey) !== this.arrayBufferToString(existing)) {
      return true
    }
    return false
  }

  async clearPeerData(remoteUserId: string | number): Promise<void> {
    const idStr = String(remoteUserId)
    await this.remove('identityKey' + idStr)
    await this.removeAllSessions(idStr)
  }

  async loadPreKey(keyId: string | number): Promise<KeyPairType | undefined> {
    let res = await this.get<KeyPairType>('25519KeypreKey' + keyId)
    if (res !== undefined) {
      res = { pubKey: res.pubKey, privKey: res.privKey }
    }
    return res
  }

  async storePreKey(keyId: string | number, keyPair: KeyPairType): Promise<void> {
    return this.put('25519KeypreKey' + keyId, keyPair)
  }

  async removePreKey(keyId: string | number): Promise<void> {
    return this.remove('25519KeypreKey' + keyId)
  }

  async listPreKeyIds(): Promise<number[]> {
    const keys = await this.keys()
    return keys
      .filter((k) => k.startsWith('25519KeypreKey'))
      .map((k) => Number(k.slice('25519KeypreKey'.length)))
      .filter((n) => Number.isInteger(n))
  }

  async loadSignedPreKey(keyId: string | number): Promise<KeyPairType | undefined> {
    let res = await this.get<KeyPairType>('25519KeysignedKey' + keyId)
    if (res !== undefined) {
      res = { pubKey: res.pubKey, privKey: res.privKey }
    }
    return res
  }

  async storeSignedPreKey(keyId: string | number, keyPair: KeyPairType): Promise<void> {
    return this.put('25519KeysignedKey' + keyId, keyPair)
  }

  async removeSignedPreKey(keyId: string | number): Promise<void> {
    return this.remove('25519KeysignedKey' + keyId)
  }

  async loadSession(identifier: string): Promise<SessionRecordType | undefined> {
    return this.get<SessionRecordType>('session' + identifier)
  }

  async storeSession(identifier: string, record: SessionRecordType): Promise<void> {
    return this.put('session' + identifier, record)
  }

  async removeSession(identifier: string): Promise<void> {
    return this.remove('session' + identifier)
  }

  async removeAllSessions(identifier: string): Promise<void> {
    const keys = await this.keys()
    const prefix = 'session' + identifier + '.'
    await Promise.all(
      keys
        .filter((key) => key.startsWith(prefix))
        .map((key) => this.remove(key)),
    )
  }

  private arrayBufferToString(b: ArrayBuffer): string {
    return uint8ArrayToString(new Uint8Array(b))
  }
}

export function uint8ArrayToString(arr: Uint8Array): string {
  let end = arr.length
  let begin = 0
  if (begin === end) return ''
  let chars: number[] = []
  const parts: string[] = []
  while (begin < end) {
    chars.push(arr[begin++])
    if (chars.length >= 1024) {
      parts.push(String.fromCharCode.apply(null, chars))
      chars = []
    }
  }
  return parts.join('') + String.fromCharCode.apply(null, chars)
}

export function stringToUint8Array(str: string): Uint8Array {
  const b = new Uint8Array(str.length)
  for (let i = 0; i < str.length; i++) {
    b[i] = str.charCodeAt(i)
  }
  return b
}
