import {
  FingerprintGenerator,
  SessionBuilder,
  SessionCipher,
  SignalProtocolAddress,
} from '@privacyresearch/libsignal-protocol-typescript'
import { keyManager } from './KeyManager'
import { IndexedDBSignalProtocolStore, stringToUint8Array, uint8ArrayToString } from './SignalProtocolStore'
import { requestJson } from '../../services/api/apiClient'

type BundleDeviceResponse = {
  deviceId?: number
  identityKey: string
  registrationId: number
  signedPreKey: { keyId: number; publicKey: string; signature: string }
  preKey?: { keyId: number; publicKey: string } | null
  oneTimePreKey?: { keyId: number; publicKey: string } | null
}

type FetchBundleApiResponse =
  | {
      devices?: BundleDeviceResponse[]
    }
  | BundleDeviceResponse

function binaryStringToBase64(binary: string): string {
  return window.btoa(binary)
}

function base64ToBinaryString(value: string): string {
  if (/^[A-Za-z0-9+/=]{8,}$/.test(value)) {
    try {
      return window.atob(value)
    } catch {
      return value
    }
  }
  return value
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = window.atob(b64)
  return stringToUint8Array(binary).buffer as ArrayBuffer
}

export class E2EEEngine {
  private static instance = new E2EEEngine()
  private sessionLocks = new Map<string, Promise<unknown>>()

  static getInstance() {
    return this.instance
  }

  private async withSessionLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.sessionLocks.get(key) || Promise.resolve()
    const current = previous.catch(() => undefined).then(fn)
    this.sessionLocks.set(key, current)
    try {
      return await current
    } finally {
      if (this.sessionLocks.get(key) === current) {
        this.sessionLocks.delete(key)
      }
    }
  }

  async encryptMessage(
    remoteUserId: string | number,
    plaintext: string,
    options?: string | { clientMessageId: string; conversationId?: string; outbox?: Record<string, unknown> },
    conversationId?: string,
  ) {
    const store = await keyManager.getStore()
    const remoteId = String(remoteUserId)
    const clientMessageId = typeof options === 'string' ? options : options?.clientMessageId || crypto.randomUUID()
    if (!clientMessageId || !remoteId) throw new Error('Missing E2EE operation identity')
    return this.withSessionLock(`${store.userId}:${remoteId}`, () => store.atomic(async (atomicStore, tx) => {
      const targetConversationId = typeof options === 'object' ? options.conversationId : conversationId
      const existing = await tx.get<{ recipientId: string; plaintext: string; ciphertext: string; type: number; conversationId?: string }>('outbox', clientMessageId)
      if (existing) {
        if (existing.recipientId !== remoteId || existing.plaintext !== plaintext || existing.conversationId !== targetConversationId || !existing.ciphertext || ![1, 3].includes(existing.type)) {
          throw new Error('E2EE outbox operation ID conflict')
        }
        return { body: existing.ciphertext, type: existing.type, clientMessageId }
      }
      const address = new SignalProtocolAddress(remoteId, 1)
      const cipher = new SessionCipher(atomicStore, address)
      if (!(await cipher.hasOpenSession())) await this.establishSession(atomicStore, address, remoteId)
      const encoded = new TextEncoder().encode(plaintext)
      const ciphertext = await cipher.encrypt(encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength))
      atomicStore.assertCurrent()
      const body = ciphertext.body ? binaryStringToBase64(ciphertext.body) : ''
      if (!body || ![1, 3].includes(ciphertext.type)) throw new Error('Invalid Signal ciphertext')
      tx.set('outbox', clientMessageId, {
        ...(typeof options === 'object' ? options.outbox : {}),
        recipientId: remoteId, plaintext, ciphertext: body, type: ciphertext.type, clientMessageId,
        userId: store.userId, conversationId: targetConversationId,
      })
      tx.set('plaintext', clientMessageId, plaintext)
      return { ...ciphertext, body, clientMessageId }
    }))
  }

  async decryptMessage(remoteUserId: string | number, type: number, ciphertextBody: string, messageId?: string) {
    const store = await keyManager.getStore()
    const remoteId = String(remoteUserId)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([remoteId, type, ciphertextBody])))
    store.assertCurrent()
    const receiptKey = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('')
    return this.withSessionLock(`${store.userId}:${remoteId}`, () => store.atomic(async (atomicStore, tx) => {
      const cached = await tx.get<string>('received', receiptKey)
      if (cached !== undefined) {
        if (typeof cached !== 'string') throw new Error('Invalid Signal receipt')
        if (messageId) tx.set('plaintext', messageId, cached)
        return cached
      }
      const cipher = new SessionCipher(atomicStore, new SignalProtocolAddress(remoteId, 1))
      const binaryPayload = base64ToBinaryString(ciphertextBody)
      let plaintextBuffer: ArrayBuffer
      if (type === 3) plaintextBuffer = await cipher.decryptPreKeyWhisperMessage(binaryPayload, 'binary')
      else if (type === 1) plaintextBuffer = await cipher.decryptWhisperMessage(binaryPayload, 'binary')
      else throw new Error('Unknown message type: ' + type)
      atomicStore.assertCurrent()
      const plaintext = new TextDecoder().decode(plaintextBuffer)
      tx.set('received', receiptKey, plaintext)
      tx.set('plaintext', messageId || `received:${receiptKey}`, plaintext)
      return plaintext
    }))
  }

  async resetPeerSession(remoteUserId: string | number): Promise<void> {
    const store = await keyManager.getStore()
    const remoteId = String(remoteUserId)
    const address = new SignalProtocolAddress(remoteId, 1)
    await this.withSessionLock(`${store.userId}:${remoteId}`, () => store.atomic(async (atomicStore) => {
      await atomicStore.clearPeerData(remoteId)
      await this.establishSession(atomicStore, address, remoteId)
    }))
  }

  async getSafetyNumber(
    localUserId: string | number,
    remoteUserId: string | number,
  ): Promise<{ fingerprint: string; formatted: string } | null> {
    const store = await keyManager.getStore()
    if (String(localUserId) !== store.userId) throw new Error('E2EE safety number account mismatch')
    const localIdentity = await store.getIdentityKeyPair()
    if (!localIdentity?.pubKey) return null

    let remoteIdentityKey = await store.loadIdentityKey(String(remoteUserId))
    if (!remoteIdentityKey) {
      try {
        const address = new SignalProtocolAddress(String(remoteUserId), 1)
        await this.withSessionLock(`${store.userId}:${remoteUserId}`, () => store.atomic(async (atomicStore) => {
          const probeCipher = new SessionCipher(atomicStore, address)
          if (!(await probeCipher.hasOpenSession())) {
            await this.establishSession(atomicStore, address, String(remoteUserId))
          }
        }))
        remoteIdentityKey = await store.loadIdentityKey(String(remoteUserId))
      } catch {
        store.assertCurrent()
        return null
      }
    }
    if (!remoteIdentityKey) return null

    const generator = new FingerprintGenerator(5200)
    const digits = await generator.createFor(
      String(localUserId),
      localIdentity.pubKey,
      String(remoteUserId),
      remoteIdentityKey,
    )
    store.assertCurrent()
    const formatted = digits.match(/.{1,5}/g)?.join(' ') || digits
    return { fingerprint: digits, formatted }
  }

  private async establishSession(store: IndexedDBSignalProtocolStore, address: SignalProtocolAddress, remoteUserId: string | number) {
    store.assertCurrent()
    const bundleResponse = await requestJson<FetchBundleApiResponse>(`/e2ee/keys/${remoteUserId}`)
    store.assertCurrent()
    const deviceBundle: BundleDeviceResponse | undefined =
      'devices' in bundleResponse && Array.isArray(bundleResponse.devices)
        ? bundleResponse.devices[0]
        : (bundleResponse as BundleDeviceResponse)

    if (!deviceBundle?.identityKey || !deviceBundle?.signedPreKey) {
      throw new Error(`Failed to fetch key bundle for user ${remoteUserId}`)
    }

    const preKeyBundle: any = {
      identityKey: base64ToArrayBuffer(deviceBundle.identityKey),
      registrationId: deviceBundle.registrationId,
      signedPreKey: {
        keyId: deviceBundle.signedPreKey.keyId,
        publicKey: base64ToArrayBuffer(deviceBundle.signedPreKey.publicKey),
        signature: base64ToArrayBuffer(deviceBundle.signedPreKey.signature),
      },
    }

    const oneTimeKey = deviceBundle.preKey || deviceBundle.oneTimePreKey
    if (oneTimeKey?.publicKey) {
      preKeyBundle.preKey = {
        keyId: oneTimeKey.keyId,
        publicKey: base64ToArrayBuffer(oneTimeKey.publicKey),
      }
    }

    const targetAddress = new SignalProtocolAddress(
      address.getName(),
      deviceBundle.deviceId || address.getDeviceId(),
    )
    const builder = new SessionBuilder(store, targetAddress)
    await builder.processPreKey(preKeyBundle)
    store.assertCurrent()
  }
}

export const e2eeEngine = E2EEEngine.getInstance()
export { uint8ArrayToString }
