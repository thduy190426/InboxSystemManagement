import { QueryClient } from '@tanstack/react-query'
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import localforage from 'localforage'
import { clearOfflineUserCaches } from './indexedDB'
import { clearE2eePlaintextCache } from '../../components/panels/MessageItem'

export const QUERY_CACHE_KEY = 'INBOX_QUERY_OFFLINE_CACHE'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 5 * 60 * 1000,
      gcTime: 24 * 60 * 60 * 1000,
    },
  },
})

export const queryClientPersister = createAsyncStoragePersister({
  storage: localforage,
  key: QUERY_CACHE_KEY,
})

const e2eeSignalStore = localforage.createInstance({
  name: 'InboxSystemE2EE',
  storeName: 'signal_store',
})

export async function clearAllUserCaches() {
  queryClient.clear()
  clearE2eePlaintextCache()
  await Promise.allSettled([
    localforage.removeItem(QUERY_CACHE_KEY),
    clearOfflineUserCaches(),
    e2eeSignalStore.clear(),
  ])
}
