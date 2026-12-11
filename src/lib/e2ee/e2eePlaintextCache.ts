import localforage from 'localforage'

const MAX_MEMORY_ENTRIES = 500
const memoryCache = new Map<string, string>()
const storeInstances = new Map<string, LocalForage>()

function getUserPlaintextStore(userId: string) {
  const safeId = String(userId || 'default')
  let instance = storeInstances.get(safeId)
  if (!instance) {
    instance = localforage.createInstance({
      name: 'InboxSystemE2EE',
      storeName: `plaintexts_${safeId}`,
    })
    storeInstances.set(safeId, instance)
  }
  return instance
}

function makeMemoryKey(userId: string | undefined, messageId: string) {
  return `${userId ? String(userId) : 'default'}:${messageId}`
}

export function getCachedE2eePlaintextSync(
  userId: string | undefined,
  messageId: string,
): string | undefined {
  const memKey = makeMemoryKey(userId, messageId)
  const value = memoryCache.get(memKey)
  if (value !== undefined) {
    memoryCache.delete(memKey)
    memoryCache.set(memKey, value)
  }
  return value
}

export async function getCachedE2eePlaintext(
  userId: string | undefined,
  messageId: string,
): Promise<string | undefined> {
  const memKey = makeMemoryKey(userId, messageId)
  const memHit = getCachedE2eePlaintextSync(userId, messageId)
  if (memHit !== undefined) return memHit

  if (!userId || !messageId) return undefined
  try {
    const persisted = await getUserPlaintextStore(userId).getItem<string>(messageId)
    if (typeof persisted === 'string') {
      setMemoryPlaintext(memKey, persisted)
      return persisted
    }
  } catch {
    // ignore storage read error
  }
  return undefined
}

function setMemoryPlaintext(memKey: string, plaintext: string) {
  if (memoryCache.has(memKey)) {
    memoryCache.delete(memKey)
  } else if (memoryCache.size >= MAX_MEMORY_ENTRIES) {
    const oldest = memoryCache.keys().next().value
    if (oldest !== undefined) memoryCache.delete(oldest)
  }
  memoryCache.set(memKey, plaintext)
}

export async function saveE2eePlaintext(
  userId: string | undefined,
  messageId: string,
  plaintext: string,
): Promise<void> {
  if (!messageId) return
  const memKey = makeMemoryKey(userId, messageId)
  setMemoryPlaintext(memKey, plaintext)
  if (!userId) return
  try {
    await getUserPlaintextStore(userId).setItem(messageId, plaintext)
  } catch {
    // ignore storage quota errors
  }
}

export function clearE2eeMemoryCache() {
  memoryCache.clear()
}

export async function clearE2eePlaintextsForUser(userId: string) {
  const prefix = `${userId}:`
  for (const key of memoryCache.keys()) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key)
    }
  }
  try {
    await getUserPlaintextStore(userId).clear()
  } catch {
    // ignore storage clear error
  }
}
