import { KeyHelper } from '@privacyresearch/libsignal-protocol-typescript'
import { IndexedDBSignalProtocolStore, uint8ArrayToString } from './SignalProtocolStore'
import { requestJson } from '../../services/api/apiClient'
import { vault } from './vault'
import { hasLegacySignalRecords } from './legacyVaultMigration'

const INITIAL_PREKEY_COUNT = 50
const LOW_PREKEY_THRESHOLD = 15
const REPLENISH_PREKEY_BATCH = 40
const DEVICE_ID = 1

function bufferToBase64(buffer: ArrayBuffer): string {
  return window.btoa(uint8ArrayToString(new Uint8Array(buffer)))
}

export class E2EEKeyManager {
  private activeUserId: string | null = null
  private initializedEpoch: number | null = null
  private inFlightInit = new Map<string, Promise<void>>()

  setActiveUser(userId?: string) {
    const nextUserId = userId ? String(userId) : null
    if (this.activeUserId === nextUserId) return
    this.activeUserId = nextUserId
    this.initializedEpoch = null
    vault.setAccount(nextUserId)
  }

  resetSession() {
    this.initializedEpoch = null
    this.activeUserId = null
    vault.setAccount(null)
  }

  async getStore() {
    const snapshot = vault.snapshot()
    if (snapshot.accountId !== this.activeUserId) throw new Error('E2EE account mismatch')
    return new IndexedDBSignalProtocolStore(snapshot.accountId, snapshot)
  }

  async initializeKeysIfNeeded(userId?: string): Promise<void> {
    if (userId) this.setActiveUser(userId)
    const snapshot = vault.snapshot()
    const store = await this.getStore()
    store.assertCurrent()
    const target = `${snapshot.accountId}:${snapshot.epoch}`
    const existing = this.inFlightInit.get(target)
    if (existing) return existing
    const task = this.initialize(store, snapshot.epoch).finally(() => {
      if (this.inFlightInit.get(target) === task) this.inFlightInit.delete(target)
    })
    this.inFlightInit.set(target, task)
    return task
  }

  private async initialize(store: IndexedDBSignalProtocolStore, epoch: number): Promise<void> {
    const registrationId = await store.getLocalRegistrationId()
    const identity = await store.getIdentityKeyPair()
    const synced = await store.getMeta<boolean>('keysSyncedWithServer')
    if ((registrationId === undefined) !== (identity === undefined)) throw new Error('Incomplete Signal identity; recovery or migration is required')
    if (identity && (!(identity.pubKey instanceof ArrayBuffer) || !(identity.privKey instanceof ArrayBuffer))) throw new Error('Invalid Signal identity')
    if (identity && registrationId !== undefined) {
      if (!synced) await this.uploadExisting(store, registrationId, identity)
      store.assertCurrent()
      this.initializedEpoch = epoch
      await this.replenishPreKeys(store).catch(() => { store.assertCurrent() })
      return
    }
    if (await hasLegacySignalRecords(store.userId)) throw new Error('Legacy Signal records require explicit ownership and migration consent')
    store.assertCurrent()
    const newRegistrationId = KeyHelper.generateRegistrationId()
    const newIdentity = await KeyHelper.generateIdentityKeyPair()
    const preKeys = await Promise.all(Array.from({ length: INITIAL_PREKEY_COUNT }, (_, i) => KeyHelper.generatePreKey(i + 1)))
    const signed = await KeyHelper.generateSignedPreKey(newIdentity, 1)
    await store.atomic(async (atomicStore) => {
      if (await atomicStore.getIdentityKeyPair()) throw new Error('Signal identity initialization conflict')
      await atomicStore.putLocalRegistrationId(newRegistrationId)
      await atomicStore.putIdentityKeyPair(newIdentity)
      for (const key of preKeys) await atomicStore.storePreKey(key.keyId, key.keyPair)
      await atomicStore.storeSignedPreKey(1, signed.keyPair)
      await atomicStore.setMeta('signedPreKeySignature_1', bufferToBase64(signed.signature))
      await atomicStore.setMeta('nextPreKeyId', INITIAL_PREKEY_COUNT + 1)
      await atomicStore.setMeta('keysSyncedWithServer', false)
    })
    await this.uploadExisting(store, newRegistrationId, newIdentity)
    store.assertCurrent()
    this.initializedEpoch = epoch
  }

  private async uploadExisting(store: IndexedDBSignalProtocolStore, registrationId: number, identity: { pubKey: ArrayBuffer }): Promise<void> {
    const signed = await store.loadSignedPreKey(1)
    const signature = await store.getMeta<string>('signedPreKeySignature_1')
    if (!signed || !signature) throw new Error('Incomplete Signal prekeys; recovery or migration is required')
    const preKeys: { keyId: number; publicKey: string }[] = []
    for (const keyId of (await store.listPreKeyIds()).slice(0, 100)) {
      const key = await store.loadPreKey(keyId)
      if (!key) throw new Error('Missing Signal prekey')
      preKeys.push({ keyId, publicKey: bufferToBase64(key.pubKey) })
    }
    store.assertCurrent()
    await requestJson('/e2ee/keys', {
      method: 'POST',
      body: JSON.stringify({
        deviceId: DEVICE_ID, registrationId, identityKey: bufferToBase64(identity.pubKey),
        signedPreKey: { keyId: 1, publicKey: bufferToBase64(signed.pubKey), signature },
        oneTimePreKeys: preKeys, replacePreKeys: true,
      }),
    })
    store.assertCurrent()
    await store.setMeta('keysSyncedWithServer', true)
  }

  async replenishPreKeysIfLow(): Promise<void> {
    return this.replenishPreKeys(await this.getStore())
  }

  private async replenishPreKeys(store: IndexedDBSignalProtocolStore): Promise<void> {
    store.assertCurrent()
    const res = await requestJson<{ count: number; deviceId: number }>(`/e2ee/keys/count?deviceId=${DEVICE_ID}`)
    store.assertCurrent()
    if (typeof res.count !== 'number' || res.count >= LOW_PREKEY_THRESHOLD) return
    const keys = await store.atomic(async (atomicStore) => {
      const nextId = (await atomicStore.getMeta<number>('nextPreKeyId')) || 1000
      const fresh = await Promise.all(Array.from({ length: REPLENISH_PREKEY_BATCH }, (_, i) => KeyHelper.generatePreKey(nextId + i)))
      for (const key of fresh) await atomicStore.storePreKey(key.keyId, key.keyPair)
      await atomicStore.setMeta('nextPreKeyId', nextId + REPLENISH_PREKEY_BATCH)
      return fresh
    })
    store.assertCurrent()
    await requestJson('/e2ee/keys/prekeys', {
      method: 'POST',
      body: JSON.stringify({ deviceId: DEVICE_ID, oneTimePreKeys: keys.map((key) => ({ keyId: key.keyId, publicKey: bufferToBase64(key.keyPair.pubKey) })) }),
    })
    store.assertCurrent()
  }

  isInitialized() {
    if (!vault.isUnlocked()) return false
    const snapshot = vault.snapshot()
    return snapshot.accountId === this.activeUserId && this.initializedEpoch === snapshot.epoch
  }
}

export const keyManager = new E2EEKeyManager()

vault.onSessionReset(() => {
  keyManager.resetSession()
})
