import { QueryClient } from '@tanstack/react-query'
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import localforage from 'localforage'
import { ApiRequestError } from '../api/apiClient'
import { clearOfflineUserCaches } from './indexedDB'
import {
  clearE2eeMemoryCache,
  clearE2eePlaintextsForUser,
} from '../../lib/e2ee/e2eePlaintextCache'

export const QUERY_CACHE_KEY = 'INBOX_QUERY_OFFLINE_CACHE'

const NON_RETRYABLE_HTTP_STATUSES = new Set([400, 401, 403, 404, 422, 429])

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

export const queryClientPersister = createAsyncStoragePersister({
  storage: localforage,
  key: QUERY_CACHE_KEY,
})

export async function clearAllUserCaches(options?: {
  clearE2eeForUserId?: string
  preservePendingQueue?: boolean
  clearPendingForUserId?: string
}) {
  queryClient.clear()
  clearE2eeMemoryCache()
  const cleanupTasks: Promise<unknown>[] = [
    localforage.removeItem(QUERY_CACHE_KEY),
    clearOfflineUserCaches({
      preservePendingQueue: options?.preservePendingQueue,
      clearPendingForUserId: options?.clearPendingForUserId,
    }),
  ]
  if (options?.clearE2eeForUserId) {
    const userSignalStore = localforage.createInstance({
      name: 'InboxSystemE2EE',
      storeName: `signal_store_${options.clearE2eeForUserId}`,
    })
    cleanupTasks.push(userSignalStore.clear())
    cleanupTasks.push(clearE2eePlaintextsForUser(options.clearE2eeForUserId))
  }
  await Promise.allSettled(cleanupTasks)
}
