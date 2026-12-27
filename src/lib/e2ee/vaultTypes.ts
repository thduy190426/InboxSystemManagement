export const VAULT_VERSION = 1
export const VAULT_KDF_ITERATIONS = 600_000
export const VAULT_MAX_KDF_ITERATIONS = 2_000_000
export const VAULT_AUTO_LOCK_MS = 5 * 60 * 1000

export class VaultError extends Error {
  readonly code: string
  constructor(code: string) {
    super(`Encrypted vault: ${code}`)
    this.name = 'VaultError'
    this.code = code
  }
}

export interface VaultSnapshot { accountId: string; epoch: number }
export interface VaultMigrationCheckpoint {
  source: string
  cursor: string | null
  verified: number
  complete: boolean
  cleaned: boolean
}
export interface VaultHeader {
  accountId: string
  version: 1
  kdf: 'PBKDF2-SHA256'
  iterations: number
  salt: Uint8Array<ArrayBuffer>
  iv: Uint8Array<ArrayBuffer>
  wrappedKey: ArrayBuffer
  migration?: VaultMigrationCheckpoint
}
export interface VaultRecord {
  accountId: string
  type: string
  key: string
  version: 1
  iv: Uint8Array<ArrayBuffer>
  ciphertext: ArrayBuffer
}
export type VaultChange = { type: string; key: string; record: VaultRecord | null }
export interface VaultCommitGuard {
  assertCurrent(): void
  registerAbort(abort: () => void): () => void
}
export interface VaultStorage {
  header(accountId: string): Promise<VaultHeader | undefined>
  read(accountId: string, type: string, key: string): Promise<VaultRecord | undefined>
  records(accountId: string, type: string): Promise<VaultRecord[]>
  allRecords?(accountId: string): Promise<VaultRecord[]>
  clearAccount?(accountId: string): Promise<void>
  commit(accountId: string, changes: VaultChange[], header: VaultHeader | undefined, guard: VaultCommitGuard, createOnly?: boolean): Promise<void>
}
export interface SerializedVaultHeader {
  accountId: string
  version: 1
  kdf: 'PBKDF2-SHA256'
  iterations: number
  salt: string
  iv: string
  wrappedKey: string
  migration?: VaultMigrationCheckpoint
}
export interface SerializedVaultRecord {
  type: string
  key: string
  version: 1
  iv: string
  ciphertext: string
}
export interface EncryptedVaultBackupEnvelope {
  version: 1
  header: SerializedVaultHeader
  records: SerializedVaultRecord[]
  recordCount?: number
  deviceLabel?: string | null
  updatedAt?: string | null
}
export interface VaultTransaction {
  list<T = unknown>(type: string): Promise<Array<{ key: string; value: T }>>
  get<T = unknown>(type: string, key: string): Promise<T | undefined>
  set(type: string, key: string, value: unknown): void
  remove(type: string, key: string): void
}
export interface VaultState {
  accountId: string | null
  status: 'locked' | 'missing' | 'creating' | 'unlocking' | 'unlocked' | 'error'
  error: string | null
  migration?: VaultMigrationCheckpoint
}
