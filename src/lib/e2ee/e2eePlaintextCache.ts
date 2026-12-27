import { vault } from './vault'

const MAX_MEMORY_ENTRIES = 500
const memoryCache = new Map<string, string>()
vault.subscribe(() => memoryCache.clear())

function snapshotFor(userId: string | undefined) {
  const snapshot = vault.snapshot()
  if (!userId || String(userId) !== snapshot.accountId) throw new Error('E2EE account mismatch')
  return snapshot
}

function memoryKey(accountId: string, epoch: number, messageId: string) {
  return JSON.stringify([accountId, epoch, messageId])
}

export function getCachedE2eePlaintextSync(userId: string | undefined, messageId: string): string | undefined {
  if (!vault.isUnlocked()) return undefined
  const snapshot = snapshotFor(userId)
  const key = memoryKey(snapshot.accountId, snapshot.epoch, messageId)
  const value = memoryCache.get(key)
  if (value !== undefined) {
    memoryCache.delete(key)
    memoryCache.set(key, value)
  }
  return value
}

export async function getCachedE2eePlaintext(userId: string | undefined, messageId: string): Promise<string | undefined> {
  const snapshot = snapshotFor(userId)
  if (!messageId) return undefined
  const memHit = getCachedE2eePlaintextSync(userId, messageId)
  if (memHit !== undefined) return memHit
  const plaintext = await vault.get<string>('plaintext', messageId)
  vault.assertSnapshot(snapshot)
  if (plaintext !== undefined && typeof plaintext !== 'string') throw new Error('Invalid encrypted plaintext cache record')
  if (plaintext !== undefined) setMemoryPlaintext(memoryKey(snapshot.accountId, snapshot.epoch, messageId), plaintext)
  return plaintext
}

function setMemoryPlaintext(key: string, plaintext: string) {
  memoryCache.delete(key)
  if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    const oldest = memoryCache.keys().next().value
    if (oldest !== undefined) memoryCache.delete(oldest)
  }
  memoryCache.set(key, plaintext)
}

export async function saveE2eePlaintext(userId: string | undefined, messageId: string, plaintext: string): Promise<void> {
  const snapshot = snapshotFor(userId)
  if (!messageId) throw new Error('Missing E2EE message ID')
  await vault.set('plaintext', messageId, plaintext)
  vault.assertSnapshot(snapshot)
  setMemoryPlaintext(memoryKey(snapshot.accountId, snapshot.epoch, messageId), plaintext)
}

export async function removeE2eePlaintext(userId: string | undefined, messageId: string): Promise<void> {
  if (!messageId || !vault.isUnlocked()) return
  try {
    const snapshot = snapshotFor(userId)
    memoryCache.delete(memoryKey(snapshot.accountId, snapshot.epoch, messageId))
    await vault.transaction(async (tx) => {
      tx.remove('plaintext', messageId)
      vault.assertSnapshot(snapshot)
    })
  } catch {
    // Vault locked or account mismatch; ignore safely
  }
}

export function clearE2eeMemoryCache() {
  memoryCache.clear()
}

export async function clearE2eePlaintextsForUser(userId: string) {
  const snapshot = snapshotFor(userId)
  memoryCache.clear()
  await vault.transaction(async (tx) => {
    for (const { key } of await tx.list('plaintext')) tx.remove('plaintext', key)
    vault.assertSnapshot(snapshot)
  })
  vault.assertSnapshot(snapshot)
}
