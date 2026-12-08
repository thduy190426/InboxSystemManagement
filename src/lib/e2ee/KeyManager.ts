import {
  KeyHelper
} from '@privacyresearch/libsignal-protocol-typescript'
import { IndexedDBSignalProtocolStore } from './SignalProtocolStore'
import { requestJson } from '../../services/api/apiClient'

export class E2EEKeyManager {
  private store: IndexedDBSignalProtocolStore
  private activeUserId: string = 'default'
  private initializedUserId: string | null = null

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

  async getStore() {
    return this.store
  }

  async initializeKeysIfNeeded(userId?: string): Promise<void> {
    if (userId) {
      this.setActiveUser(userId)
    }
    const existingRegistrationId = await this.store.getLocalRegistrationId()
    if (existingRegistrationId !== undefined) {
      this.initializedUserId = this.activeUserId
      return
    }

    const registrationId = KeyHelper.generateRegistrationId()
    const identityKeyPair = await KeyHelper.generateIdentityKeyPair()

    await this.store.putLocalRegistrationId(registrationId)
    await this.store.putIdentityKeyPair(identityKeyPair)

    const preKeyIdStart = 1
    const preKeyCount = 100
    const preKeys = await Promise.all(
      Array.from({ length: preKeyCount }, (_, i) => 
        KeyHelper.generatePreKey(preKeyIdStart + i)
      )
    )

    for (const preKey of preKeys) {
      await this.store.storePreKey(preKey.keyId, preKey.keyPair)
    }

    const signedPreKeyId = 1
    const signedPreKey = await KeyHelper.generateSignedPreKey(
      identityKeyPair,
      signedPreKeyId
    )
    await this.store.storeSignedPreKey(signedPreKeyId, signedPreKey.keyPair)

    const deviceId = 1 
    
    const toBase64 = (buffer: ArrayBuffer) => {
      const bytes = new Uint8Array(buffer)
      let binary = ''
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i])
      }
      return window.btoa(binary)
    }

    const payload = {
      deviceId,
      registrationId,
      identityKey: toBase64(identityKeyPair.pubKey),
      signedPreKey: {
        keyId: signedPreKey.keyId,
        publicKey: toBase64(signedPreKey.keyPair.pubKey),
        signature: toBase64(signedPreKey.signature)
      },
      oneTimePreKeys: preKeys.map(pk => ({
        keyId: pk.keyId,
        publicKey: toBase64(pk.keyPair.pubKey)
      }))
    }

    await requestJson('/e2ee/keys', {
      method: 'POST',
      body: JSON.stringify(payload)
    })
    
    this.initializedUserId = this.activeUserId
  }

  isInitialized() {
    return this.initializedUserId === this.activeUserId
  }
}

export const keyManager = new E2EEKeyManager()
