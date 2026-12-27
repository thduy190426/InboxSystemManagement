export type LocalAttachmentOrigin = 'sent' | 'downloaded'

export type LocalAttachmentDescriptor = {
  id?: string | number | null
  url?: string | null
  name?: string | null
  sizeBytes?: number | null
}

type LocalAttachmentEntry = {
  origin: LocalAttachmentOrigin
  savedAt: string
}

type LocalAttachmentMap = Record<string, LocalAttachmentEntry>

export const LOCAL_ATTACHMENT_STORAGE_PREFIX = 'tduyy_local_files_v1:'
export const LOCAL_ATTACHMENT_CHANGE_EVENT = 'chat:local-attachment-changed'
const MAX_STORED_ENTRIES = 600

function getStorageKey(userId: string | number): string {
  return `${LOCAL_ATTACHMENT_STORAGE_PREFIX}${String(userId).trim()}`
}

function normalizeUrlKey(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (!trimmed) return ''
  try {
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
    const parsed = new URL(trimmed, base)
    return `${parsed.pathname}`
  } catch {
    return trimmed.split('?')[0].split('#')[0]
  }
}

/**
 * Computes candidate keys for an attachment so a file sent from this device
 * matches both the upload response and later server hydration results.
 */
export function getAttachmentDeviceKeys(descriptor: LocalAttachmentDescriptor): string[] {
  const keys: string[] = []
  if (descriptor.url && String(descriptor.url).trim()) {
    const urlKey = normalizeUrlKey(String(descriptor.url))
    if (urlKey) keys.push(`url:${urlKey}`)
  }
  if (descriptor.id !== undefined && descriptor.id !== null && String(descriptor.id).trim()) {
    keys.push(`id:${String(descriptor.id).trim()}`)
  }
  if (descriptor.name && typeof descriptor.sizeBytes === 'number' && descriptor.sizeBytes > 0) {
    keys.push(`ns:${String(descriptor.name).trim().toLowerCase()}|${descriptor.sizeBytes}`)
  }
  return [...new Set(keys)]
}

function readMap(storage: Storage | null, userId: string | number | null | undefined): LocalAttachmentMap {
  if (!storage || !userId) return {}
  try {
    const raw = storage.getItem(getStorageKey(userId))
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as LocalAttachmentMap) : {}
  } catch {
    return {}
  }
}

function writeMap(
  storage: Storage | null,
  userId: string | number | null | undefined,
  map: LocalAttachmentMap,
): void {
  if (!storage || !userId) return
  try {
    const entries = Object.entries(map)
    if (entries.length > MAX_STORED_ENTRIES) {
      entries.sort((a, b) => (b[1]?.savedAt || '').localeCompare(a[1]?.savedAt || ''))
      const trimmed: LocalAttachmentMap = {}
      for (const [key, val] of entries.slice(0, MAX_STORED_ENTRIES)) {
        trimmed[key] = val
      }
      storage.setItem(getStorageKey(userId), JSON.stringify(trimmed))
    } else {
      storage.setItem(getStorageKey(userId), JSON.stringify(map))
    }
  } catch {
    // Ignore storage quota / privacy mode errors gracefully.
  }
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

/**
 * Records that an attachment is available locally on this device (either sent
 * from this device or downloaded via the app on this device).
 */
export function markAttachmentAvailableLocally(
  userId: string | number | null | undefined,
  descriptor: LocalAttachmentDescriptor,
  origin: LocalAttachmentOrigin,
  storage: Storage | null = getDefaultStorage(),
): void {
  const uid = userId ? String(userId).trim() : ''
  if (!uid || !storage) return
  const keys = getAttachmentDeviceKeys(descriptor)
  if (keys.length === 0) return

  const map = readMap(storage, uid)
  const savedAt = new Date().toISOString()
  for (const key of keys) {
    map[key] = { origin, savedAt }
  }
  writeMap(storage, uid, map)

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LOCAL_ATTACHMENT_CHANGE_EVENT))
  }
}

export function getLocalAttachmentStatus(
  userId: string | number | null | undefined,
  descriptor: LocalAttachmentDescriptor,
  storage: Storage | null = getDefaultStorage(),
): LocalAttachmentEntry | null {
  const uid = userId ? String(userId).trim() : ''
  if (!uid || !storage) return null
  const keys = getAttachmentDeviceKeys(descriptor)
  if (keys.length === 0) return null

  const map = readMap(storage, uid)
  for (const key of keys) {
    if (map[key]) return map[key]
  }
  return null
}

export function isAttachmentAvailableLocally(
  userId: string | number | null | undefined,
  descriptor: LocalAttachmentDescriptor,
  storage: Storage | null = getDefaultStorage(),
): boolean {
  return getLocalAttachmentStatus(userId, descriptor, storage) !== null
}
