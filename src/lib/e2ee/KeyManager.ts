import { KeyHelper } from '@privacyresearch/libsignal-protocol-typescript'
import { IndexedDBSignalProtocolStore, uint8ArrayToString } from './SignalProtocolStore'
import { requestJson } from '../../services/api/apiClient'

const INITIAL_PREKEY_COUNT = 50
const LOW_PREKEY_THRESHOLD = 15
const REPLENISH_PREKEY_BATCH = 40
const DEVICE_ID = 1

function bufferToBase64(buffer: ArrayBuffer): string {
  return window.btoa(uint8ArrayToString(new Uint8Array(buffer)))
}

export class E2EEKeyManager {
  private store: IndexedDBSignalProtocolStore
  private activeUserId: string = 'default'
  private initializedUserId: string | null = null
  private inFlightInit = new Map<string, Promise<void>>()

  constructor() {
    this.store = new IndexedDBSignalProtocolStore()
  }

  setActiveUser(userId?: string) {
    const nextUserId = userId ? String(userId) : 'default'
    if (this.activeUserId === nextUserId) {
      return
    }
    this.activeUserId = nextUserId
    this.store = new IndexedDBSignalProtocolStore(userId)
    this.initializedUserId = null
  }

  resetSession() {
    this.setActiveUser(undefined)
  }

  async getStore() {
    return this.store
  }

  async initializeKeysIfNeeded(userId?: string): Promise<void> {
    if (userId) {
      this.setActiveUser(userId)
    }
    const targetUserKey = this.activeUserId
    const existingTask = this.inFlightInit.get(targetUserKey)
    if (existingTask) {
      return existingTask
    }

    const task = this._initializeForCurrentUser(targetUserKey).finally(() => {
      if (this.inFlightInit.get(targetUserKey) === task) {
        this.inFlightInit.delete(targetUserKey)
      }
    })
    this.inFlightInit.set(targetUserKey, task)
    return task
  }

  private async _initializeForCurrentUser(targetUserKey: string): Promise<void> {
    const existingRegistrationId = await this.store.getLocalRegistrationId()
    const existingIdentity = await this.store.getIdentityKeyPair()
    const keysSynced = await this.store.getMeta<boolean>('keysSyncedWithServer')

    if (existingRegistrationId !== undefined && existingIdentity && keysSynced) {
      this.initializedUserId = targetUserKey
      await this.replenishPreKeysIfLow().catch(() => undefined)
      return
    }

    if (existingRegistrationId !== undefined && existingIdentity && !keysSynced) {
      // Retry upload using already-persisted local identity/prekeys so peers aren't churned
      const signedPreKey = await this.store.loadSignedPreKey(1)
      const existingPreKeyIds = await this.store.listPreKeyIds()
      if (signedPreKey) {
        const preKeysPayload: { keyId: number; publicKey: string }[] = []
        for (const id of existingPreKeyIds.slice(0, 100)) {
          const kp = await this.store.loadPreKey(id)
          if (kp) {
            preKeysPayload.push({ keyId: id, publicKey: bufferToBase64(kp.pubKey) })
          }
        }
        const savedSignature = await this.store.getMeta<string>('signedPreKeySignature_1')
        if (savedSignature) {
          await requestJson('/e2ee/keys', {
            method: 'POST',
            body: JSON.stringify({
              deviceId: DEVICE_ID,
              registrationId: existingRegistrationId,
              identityKey: bufferToBase64(existingIdentity.pubKey),
              signedPreKey: {
                keyId: 1,
                publicKey: bufferToBase64(signedPreKey.pubKey),
                signature: savedSignature,
              },
              oneTimePreKeys: preKeysPayload,
              replacePreKeys: true,
            }),
          })
          await this.store.setMeta('keysSyncedWithServer', true)
          this.initializedUserId = targetUserKey
          return
        }
      }
    }

    const registrationId = KeyHelper.generateRegistrationId()
    const identityKeyPair = await KeyHelper.generateIdentityKeyPair()
    const preKeyIdStart = 1
    const preKeys = await Promise.all(
      Array.from({ length: INITIAL_PREKEY_COUNT }, (_, i) =>
        KeyHelper.generatePreKey(preKeyIdStart + i),
      ),
    )
    const signedPreKeyId = 1
    const signedPreKey = await KeyHelper.generateSignedPreKey(identityKeyPair, signedPreKeyId)
    const signedPreKeySigB64 = bufferToBase64(signedPreKey.signature)

    await Promise.all([
      this.store.putLocalRegistrationId(registrationId),
      this.store.putIdentityKeyPair(identityKeyPair),
      ...preKeys.map((preKey) => this.store.storePreKey(preKey.keyId, preKey.keyPair)),
    ])
    await this.store.storeSignedPreKey(signedPreKeyId, signedPreKey.keyPair)
    await this.store.setMeta('signedPreKeySignature_1', signedPreKeySigB64)
    await this.store.setMeta('nextPreKeyId', preKeyIdStart + INITIAL_PREKEY_COUNT)
    await this.store.setMeta('keysSyncedWithServer', false)

    await requestJson('/e2ee/keys', {
      method: 'POST',
      body: JSON.stringify({
        deviceId: DEVICE_ID,
        registrationId,
        identityKey: bufferToBase64(identityKeyPair.pubKey),
        signedPreKey: {
          keyId: signedPreKey.keyId,
          publicKey: bufferToBase64(signedPreKey.keyPair.pubKey),
          signature: signedPreKeySigB64,
        },
        oneTimePreKeys: preKeys.map((pk) => ({
          keyId: pk.keyId,
          publicKey: bufferToBase64(pk.keyPair.pubKey),
        })),
        replacePreKeys: true,
      }),
    })

    await this.store.setMeta('keysSyncedWithServer', true)
    this.initializedUserId = targetUserKey
  }

  async replenishPreKeysIfLow(): Promise<void> {
    try {
      const res = await requestJson<{ count: number; deviceId: number }>(
        `/e2ee/keys/count?deviceId=${DEVICE_ID}`,
      )
      if (typeof res.count !== 'number' || res.count >= LOW_PREKEY_THRESHOLD) {
        return
      }
      const nextIdStart = (await this.store.getMeta<number>('nextPreKeyId')) || 1000
      const freshPreKeys = await Promise.all(
        Array.from({ length: REPLENISH_PREKEY_BATCH }, (_, i) =>
          KeyHelper.generatePreKey(nextIdStart + i),
        ),
      )
      await Promise.all(
        freshPreKeys.map((preKey) => this.store.storePreKey(preKey.keyId, preKey.keyPair)),
      )
      await this.store.setMeta('nextPreKeyId', nextIdStart + REPLENISH_PREKEY_BATCH)
      await requestJson('/e2ee/keys/prekeys', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: DEVICE_ID,
          oneTimePreKeys: freshPreKeys.map((pk) => ({
            keyId: pk.keyId,
            publicKey: bufferToBase64(pk.keyPair.pubKey),
          })),
        }),
      })
    } catch {
      // silent retry next session init
    }
  }

  isInitialized() {
    return this.initializedUserId === this.activeUserId
  }
}

export const keyManager = new E2EEKeyManager()
