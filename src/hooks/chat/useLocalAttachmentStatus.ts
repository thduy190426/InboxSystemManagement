import { useSyncExternalStore } from 'react'
import { getStoredAuthSession } from '../../services/storage/authStorage'
import {
  LOCAL_ATTACHMENT_CHANGE_EVENT,
  LOCAL_ATTACHMENT_STORAGE_PREFIX,
  getLocalAttachmentStatus,
  markAttachmentAvailableLocally,
  type LocalAttachmentDescriptor,
  type LocalAttachmentOrigin,
} from '../../utils/localAttachmentRegistry'

let listeners = new Set<() => void>()
let attached = false
let snapshotVersion = 0

function notify() {
  snapshotVersion += 1
  for (const listener of listeners) {
    listener()
  }
}

function ensureListeners() {
  if (attached || typeof window === 'undefined') return
  attached = true
  window.addEventListener('storage', (event) => {
    if (!event.key || event.key.startsWith(LOCAL_ATTACHMENT_STORAGE_PREFIX)) {
      notify()
    }
  })
  window.addEventListener(LOCAL_ATTACHMENT_CHANGE_EVENT, () => {
    notify()
  })
}

function subscribe(listener: () => void) {
  ensureListeners()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function resolveActiveDeviceUserId(explicitUserId?: string | number | null): string {
  if (explicitUserId !== undefined && explicitUserId !== null && String(explicitUserId).trim()) {
    return String(explicitUserId).trim()
  }
  try {
    const id = getStoredAuthSession()?.user?.id
    return id ? String(id).trim() : ''
  } catch {
    return ''
  }
}

export function recordAttachmentLocal(
  descriptor: LocalAttachmentDescriptor,
  origin: LocalAttachmentOrigin,
  explicitUserId?: string | number | null,
) {
  const userId = resolveActiveDeviceUserId(explicitUserId)
  if (!userId) return
  markAttachmentAvailableLocally(userId, descriptor, origin)
}

export function useLocalAttachmentVersion(): number {
  return useSyncExternalStore(
    subscribe,
    () => snapshotVersion,
    () => 0,
  )
}

export function useLocalAttachmentStatus(
  descriptor: LocalAttachmentDescriptor,
  explicitUserId?: string | number | null,
): LocalAttachmentOrigin | null {
  const userId = resolveActiveDeviceUserId(explicitUserId)
  const idKey = descriptor.id !== undefined && descriptor.id !== null ? String(descriptor.id) : ''
  const urlKey = descriptor.url || ''
  const nameKey = descriptor.name || ''
  const sizeKey = descriptor.sizeBytes ?? 0

  return useSyncExternalStore(
    subscribe,
    () =>
      getLocalAttachmentStatus(userId, {
        id: idKey || undefined,
        url: urlKey || undefined,
        name: nameKey || undefined,
        sizeBytes: sizeKey || undefined,
      })?.origin ?? null,
    () => null,
  )
}
