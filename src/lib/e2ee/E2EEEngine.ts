import {
  FingerprintGenerator,
  SessionBuilder,
  SessionCipher,
  SignalProtocolAddress,
} from '@privacyresearch/libsignal-protocol-typescript'
import { keyManager } from './KeyManager'
import { stringToUint8Array, uint8ArrayToString } from './SignalProtocolStore'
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

  async encryptMessage(remoteUserId: string | number, plaintext: string) {
    const store = await keyManager.getStore()
    const remoteId = String(remoteUserId)
    const address = new SignalProtocolAddress(remoteId, 1)

    return this.withSessionLock(remoteId, async () => {
      const cipher = new SessionCipher(store, address)
      const hasSession = await cipher.hasOpenSession()
      if (!hasSession) {
        await this.establishSession(address, remoteId)
      }

      const encoded = new TextEncoder().encode(plaintext)
      const exactBuffer = encoded.buffer.slice(
        encoded.byteOffset,
        encoded.byteOffset + encoded.byteLength,
      )
      const ciphertext = await cipher.encrypt(exactBuffer)

      return {
        ...ciphertext,
        body: ciphertext.body ? binaryStringToBase64(ciphertext.body) : '',
      }
    })
  }

  async decryptMessage(remoteUserId: string | number, type: number, ciphertextBody: string) {
    const store = await keyManager.getStore()
    const remoteId = String(remoteUserId)
    const address = new SignalProtocolAddress(remoteId, 1)

    return this.withSessionLock(remoteId, async () => {
      const cipher = new SessionCipher(store, address)
      const binaryPayload = base64ToBinaryString(ciphertextBody)

      let plaintextBuffer: ArrayBuffer
      if (type === 3) {
        plaintextBuffer = await cipher.decryptPreKeyWhisperMessage(binaryPayload, 'binary')
      } else if (type === 1) {
        plaintextBuffer = await cipher.decryptWhisperMessage(binaryPayload, 'binary')
      } else {
        throw new Error('Unknown message type: ' + type)
      }

      return new TextDecoder().decode(plaintextBuffer)
    })
  }

  async resetPeerSession(remoteUserId: string | number): Promise<void> {
    const store = await keyManager.getStore()
    const remoteId = String(remoteUserId)
    await store.clearPeerData(remoteId)
    const address = new SignalProtocolAddress(remoteId, 1)
    await this.withSessionLock(remoteId, async () => {
      await this.establishSession(address, remoteId)
    })
  }

  async getSafetyNumber(
    localUserId: string | number,
    remoteUserId: string | number,
  ): Promise<{ fingerprint: string; formatted: string } | null> {
    const store = await keyManager.getStore()
    const localIdentity = await store.getIdentityKeyPair()
    if (!localIdentity?.pubKey) return null

    let remoteIdentityKey = await store.loadIdentityKey(String(remoteUserId))
    if (!remoteIdentityKey) {
      try {
        const address = new SignalProtocolAddress(String(remoteUserId), 1)
        await this.withSessionLock(String(remoteUserId), async () => {
          const probeCipher = new SessionCipher(store, address)
          if (!(await probeCipher.hasOpenSession())) {
            await this.establishSession(address, String(remoteUserId))
          }
        })
        remoteIdentityKey = await store.loadIdentityKey(String(remoteUserId))
      } catch {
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
    const formatted = digits.match(/.{1,5}/g)?.join(' ') || digits
    return { fingerprint: digits, formatted }
  }

  private async establishSession(address: SignalProtocolAddress, remoteUserId: string | number) {
    const bundleResponse = await requestJson<FetchBundleApiResponse>(`/e2ee/keys/${remoteUserId}`)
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

    const store = await keyManager.getStore()
    const targetAddress = new SignalProtocolAddress(
      address.getName(),
      deviceBundle.deviceId || address.getDeviceId(),
    )
    const builder = new SessionBuilder(store, targetAddress)
    await builder.processPreKey(preKeyBundle)
  }
}

export const e2eeEngine = E2EEEngine.getInstance()
export { uint8ArrayToString }
