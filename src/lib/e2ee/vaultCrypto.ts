import { decodeVaultValue, encodeVaultValue } from './vaultCodec.ts'
import { VAULT_KDF_ITERATIONS, VAULT_MAX_KDF_ITERATIONS, VAULT_VERSION, VaultError } from './vaultTypes.ts'
import type { VaultHeader, VaultRecord } from './vaultTypes.ts'

const text = new TextEncoder()
const dataAlgorithm = { name: 'AES-GCM', length: 256 }
function random(crypto: Crypto, length: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(length))
}
function wrapAad(header: VaultHeader): Uint8Array<ArrayBuffer> {
  return text.encode(JSON.stringify(['ism-vault-wrap', header.version, header.accountId, header.kdf, header.iterations]))
}
function recordAad(accountId: string, type: string, key: string): Uint8Array<ArrayBuffer> {
  return text.encode(JSON.stringify(['ism-vault-record', VAULT_VERSION, accountId, type, key]))
}
function validatePassphrase(passphrase: string): void {
  if (typeof passphrase !== 'string' || passphrase.length < 12 || passphrase.length > 1024) throw new VaultError('passphrase-length')
}
export function validateVaultHeader(header: VaultHeader, accountId: string): void {
  if (!header || header.accountId !== accountId || header.version !== VAULT_VERSION || header.kdf !== 'PBKDF2-SHA256'
    || !Number.isSafeInteger(header.iterations) || header.iterations < VAULT_KDF_ITERATIONS || header.iterations > VAULT_MAX_KDF_ITERATIONS
    || !(header.salt instanceof Uint8Array) || header.salt.byteLength !== 16
    || !(header.iv instanceof Uint8Array) || header.iv.byteLength !== 12
    || !(header.wrappedKey instanceof ArrayBuffer) || header.wrappedKey.byteLength !== 48) throw new VaultError('invalid-header')
}
async function wrappingKey(crypto: Crypto, passphrase: string, header: VaultHeader): Promise<CryptoKey> {
  validatePassphrase(passphrase)
  validateVaultHeader(header, header.accountId)
  const encoded = text.encode(passphrase)
  try {
    const material = await crypto.subtle.importKey('raw', encoded, 'PBKDF2', false, ['deriveKey'])
    return await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: header.salt, iterations: header.iterations }, material, dataAlgorithm, false, ['wrapKey', 'unwrapKey'])
  } finally { encoded.fill(0) }
}
function newHeader(crypto: Crypto, accountId: string): VaultHeader {
  return { accountId, version: VAULT_VERSION, kdf: 'PBKDF2-SHA256', iterations: VAULT_KDF_ITERATIONS,
    salt: random(crypto, 16), iv: random(crypto, 12), wrappedKey: new ArrayBuffer(48) }
}
export async function createVaultKey(crypto: Crypto, accountId: string, passphrase: string): Promise<{ key: CryptoKey; header: VaultHeader }> {
  const header = newHeader(crypto, accountId)
  const wrapper = await wrappingKey(crypto, passphrase, header)
  const temporary = await crypto.subtle.generateKey(dataAlgorithm, true, ['encrypt', 'decrypt'])
  header.wrappedKey = await crypto.subtle.wrapKey('raw', temporary, wrapper, { name: 'AES-GCM', iv: header.iv, additionalData: wrapAad(header), tagLength: 128 })
  const key = await crypto.subtle.unwrapKey('raw', header.wrappedKey, wrapper, { name: 'AES-GCM', iv: header.iv, additionalData: wrapAad(header), tagLength: 128 }, dataAlgorithm, false, ['encrypt', 'decrypt'])
  return { key, header }
}
export async function unlockVaultKey(crypto: Crypto, header: VaultHeader, passphrase: string): Promise<CryptoKey> {
  const wrapper = await wrappingKey(crypto, passphrase, header)
  try {
    return await crypto.subtle.unwrapKey('raw', header.wrappedKey, wrapper, { name: 'AES-GCM', iv: header.iv, additionalData: wrapAad(header), tagLength: 128 }, dataAlgorithm, false, ['encrypt', 'decrypt'])
  } catch { throw new VaultError('unlock-failed') }
}
export async function rewrapVaultKey(crypto: Crypto, old: VaultHeader, oldPassphrase: string, newPassphrase: string): Promise<VaultHeader> {
  const oldWrapper = await wrappingKey(crypto, oldPassphrase, old)
  let temporary: CryptoKey
  try {
    temporary = await crypto.subtle.unwrapKey('raw', old.wrappedKey, oldWrapper, { name: 'AES-GCM', iv: old.iv, additionalData: wrapAad(old), tagLength: 128 }, dataAlgorithm, true, ['encrypt', 'decrypt'])
  } catch { throw new VaultError('unlock-failed') }
  const header = newHeader(crypto, old.accountId)
  header.migration = old.migration
  const wrapper = await wrappingKey(crypto, newPassphrase, header)
  header.wrappedKey = await crypto.subtle.wrapKey('raw', temporary, wrapper, { name: 'AES-GCM', iv: header.iv, additionalData: wrapAad(header), tagLength: 128 })
  // Verify the prospective header before the caller atomically replaces the old one.
  const candidate = await unlockVaultKey(crypto, header, newPassphrase)
  const iv = random(crypto, 12)
  const probe = random(crypto, 32)
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, temporary, probe)
  const recovered = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, candidate, ciphertext))
  if (!probe.every((byte, i) => byte === recovered[i])) throw new VaultError('rewrap-verification-failed')
  probe.fill(0); recovered.fill(0)
  return header
}
export async function encryptVaultRecord(crypto: Crypto, key: CryptoKey, accountId: string, type: string, recordKey: string, value: unknown): Promise<VaultRecord> {
  const iv = random(crypto, 12)
  const plaintext = encodeVaultValue(value)
  try {
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: recordAad(accountId, type, recordKey), tagLength: 128 }, key, plaintext)
    return { accountId, type, key: recordKey, version: VAULT_VERSION, iv, ciphertext }
  } finally { plaintext.fill(0) }
}
export async function decryptVaultRecord(crypto: Crypto, key: CryptoKey, accountId: string, type: string, recordKey: string, record: VaultRecord): Promise<unknown> {
  if (record.version !== VAULT_VERSION || record.accountId !== accountId || record.type !== type || record.key !== recordKey
    || !(record.iv instanceof Uint8Array) || record.iv.byteLength !== 12 || !(record.ciphertext instanceof ArrayBuffer) || record.ciphertext.byteLength < 16) throw new VaultError('invalid-record')
  let plaintext: ArrayBuffer
  try {
    plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv, additionalData: recordAad(accountId, type, recordKey), tagLength: 128 }, key, record.ciphertext)
  } catch { throw new VaultError('record-authentication-failed') }
  try { return decodeVaultValue(plaintext) } finally { new Uint8Array(plaintext).fill(0) }
}
