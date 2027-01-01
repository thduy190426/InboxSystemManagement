import { QueryClient } from '@tanstack/react-query'
import type { PersistedClient, Persister } from '@tanstack/react-query-persist-client'
import localforage from 'localforage'
import { ApiRequestError } from '../api/apiClient'
import { clearOfflineUserCaches } from './indexedDB'
import { clearE2eeMemoryCache } from '../../lib/e2ee/e2eePlaintextCache'
import { getStoredAuthSession } from '../storage/authStorage'
import {
  OFFLINE_CACHE_VERSION, QUERY_CACHE_BUSTER, isRecord, sanitizePersistedQueryClient,
} from '../../lib/e2ee/secretPersistence'

export const QUERY_CACHE_KEY = 'INBOX_QUERY_OFFLINE_CACHE'

const NON_RETRYABLE_HTTP_STATUSES = new Set([400, 401, 403, 404, 422, 429, 503])

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      retry: (failureCount, error) => {
        if (error instanceof ApiRequestError && NON_RETRYABLE_HTTP_STATUSES.has(error.status)) {
          return false
        }
        return failureCount < 1
      },
      staleTime: 5 * 60 * 1000,
      gcTime: 24 * 60 * 60 * 1000,
    },
  },
})

const SAFE_QUERY_CACHE_PREFIX = `${QUERY_CACHE_KEY}_SAFE_V2:`
let persistenceGeneration = 0

function currentPersistenceOwner(): string | null {
  if (typeof window === 'undefined') return null
  const id = getStoredAuthSession()?.user.id
  return id === undefined || id === null ? null : String(id)
}

function ownerCacheKey(owner: string) {
  return `${SAFE_QUERY_CACHE_PREFIX}${encodeURIComponent(owner)}`
}

// Do not hand throttled, already-dehydrated plaintext to a generic storage adapter.
// Capture ownership synchronously and sanitize both boundaries, including restore before App mounts.
export const queryClientPersister: Persister = {
  async persistClient(client) {
    const owner = currentPersistenceOwner()
    if (!owner) return
    const safe = sanitizePersistedQueryClient(client)
    if (!safe) return
    await localforage.setItem(ownerCacheKey(owner), {
      version: OFFLINE_CACHE_VERSION, userId: owner, client: safe,
    })
  },
  async restoreClient() {
    const owner = currentPersistenceOwner()
    const generation = persistenceGeneration
    if (!owner) return undefined
    const record = await localforage.getItem<unknown>(ownerCacheKey(owner))
    if (generation !== persistenceGeneration || currentPersistenceOwner() !== owner ||
      !isRecord(record) || record.version !== OFFLINE_CACHE_VERSION || record.userId !== owner) return undefined
    return (sanitizePersistedQueryClient(record.client) as unknown as PersistedClient | null) ?? undefined
  },
  async removeClient() {
    const owner = currentPersistenceOwner()
    if (owner) await localforage.removeItem(ownerCacheKey(owner))
  },
}

export const queryPersistenceOptions = {
  persister: queryClientPersister,
  buster: QUERY_CACHE_BUSTER,
  dehydrateOptions: {
    shouldDehydrateMutation: () => false,
    shouldDehydrateQuery: (query: { queryKey: readonly unknown[]; state: { status: string } }) =>
      query.state.status === 'success' && query.queryKey.length === 1 &&
      ['conversations', 'archivedConversations'].includes(String(query.queryKey[0])),
  },
}

export async function clearAllUserCaches(options?: {
  clearE2eeForUserId?: string
  preservePendingQueue?: boolean
  clearPendingForUserId?: string
}) {
  persistenceGeneration += 1
  queryClient.clear()
  clearE2eeMemoryCache()
  const clearSafeQueryCaches = async () => {
    const keys: string[] = []
    await localforage.iterate<unknown, void>((value, key) => {
      if (key.startsWith(SAFE_QUERY_CACHE_PREFIX) && isRecord(value) &&
        value.version === OFFLINE_CACHE_VERSION && typeof value.userId === 'string') keys.push(key)
    })
    await Promise.all(keys.map((key) => localforage.removeItem(key)))
  }
  const cleanupTasks: Promise<unknown>[] = [
    clearSafeQueryCaches(),
    clearOfflineUserCaches({
      preservePendingQueue: options?.preservePendingQueue,
      clearPendingForUserId: options?.clearPendingForUserId,
    }),
  ]
  // clearE2eeForUserId is retained for callers, not consent to delete identity/history.
  // Legacy secret plaintext and encrypted vault records need explicit verified migration cleanup.
  await Promise.allSettled(cleanupTasks)
}
