import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching'
import localforage from 'localforage'

cleanupOutdatedCaches()
const manifestEntries = self.__WB_MANIFEST || []
if (Array.isArray(manifestEntries) && manifestEntries.length > 0) {
  precacheAndRoute(manifestEntries)
}

const hasPrecachedIndex = manifestEntries.some((entry) =>
  typeof entry === 'string'
    ? entry === '/index.html' || entry === 'index.html'
    : entry?.url === '/index.html' || entry?.url === 'index.html',
)
const spaHandler = hasPrecachedIndex ? createHandlerBoundToURL('/index.html') : null

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/socket.io') || url.pathname.startsWith('/uploads')) return
  event.respondWith(
    fetch(event.request).catch(() => (spaHandler ? spaHandler({ event, request: event.request, url }) : Response.error())),
  )
})

const API_BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

async function refreshSwAccessToken() {
  try {
    const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Auth-Refresh': '1',
      },
    })
    if (!res.ok) return null
    const data = await res.json().catch(() => null)
    const nextToken = data?.session?.accessToken
    const nextUserId = data?.user?.id ? String(data.user.id) : null
    return nextToken ? { token: String(nextToken), userId: nextUserId } : null
  } catch {
    return null
  }
}

self.addEventListener('install', () => {
  // Only skipWaiting immediately on initial installation; updates wait for client consent via SKIP_WAITING.
  if (!self.registration?.active) {
    self.skipWaiting()
  }
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-messages') {
    event.waitUntil(syncMessagesWithLock())
  }
})

async function syncMessagesWithLock() {
  if (self.navigator?.locks?.request) {
    return self.navigator.locks.request(
      'inbox_offline_queue_sync',
      { ifAvailable: true },
      async (lock) => {
        if (!lock) return
        return syncMessages()
      },
    )
  }
  return syncMessages()
}

function isVersionedSecretEnvelope(value) {
  // Ordinary legacy queue entries have no version/ciphertext header. Unknown versions fail closed.
  return Boolean(value && typeof value === 'object' && (
    'version' in value || 'vaultVersion' in value || 'ciphertext' in value ||
    value.kind === 'secret-vault' || value.kind === 'secret-outbox'
  ))
}

async function readDeviceNotificationPrefs() {
  try {
    const store = localforage.createInstance({ name: 'inbox_offline_db', storeName: 'notification_prefs' })
    return await store.getItem('device')
  } catch {
    return null
  }
}

async function syncMessages() {
  const pendingMessagesStore = localforage.createInstance({
    name: 'inbox_offline_db',
    storeName: 'pending_messages',
  })

  const authStore = localforage.createInstance({
    name: 'inbox_offline_db',
    storeName: 'auth',
  })

  const session = await authStore.getItem('session')
  const refreshed = await refreshSwAccessToken()
  const token = refreshed?.token || null
  const sessionUserId = refreshed?.userId || (session?.userId ? String(session.userId) : null)
  if (!token) return

  const entries = []
  let legacyQueue = null
  await pendingMessagesStore.iterate((value, key) => {
    // Vault envelopes are opaque. Never interpret them as legacy plaintext queue entries.
    if (isVersionedSecretEnvelope(value)) return
    if (key === 'queue' && Array.isArray(value)) {
      legacyQueue = value
      for (const entry of value) {
        if (!isVersionedSecretEnvelope(entry) && entry?.message?.id) {
          entries.push({ key: 'queue', item: entry })
        }
      }
      return
    }
    if (value?.message?.id) {
      entries.push({ key, item: value })
    }
  })

  if (entries.length === 0) return

  entries.sort((a, b) => {
    const timeA = new Date(a.item.message?.createdAt || 0).getTime()
    const timeB = new Date(b.item.message?.createdAt || 0).getTime()
    if (timeA !== timeB) return timeA - timeB
    return String(a.item.message.id).localeCompare(String(b.item.message.id))
  })

  const userEntries = sessionUserId
    ? entries.filter(({ item }) => String(item.userId) === sessionUserId)
    : entries

  if (userEntries.length === 0) return

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  }

  const synced = []
  const failedIds = []
  const removedLegacyIds = new Set()
  let authExpired = false
  let shouldRetry = false

  for (const { key, item } of userEntries) {
    if (isVersionedSecretEnvelope(item) || item.conversationType === 'secret' || item.message?.isE2ee) {
      continue
    }

    const safeParentId =
      item.parentMessageId && !String(item.parentMessageId).startsWith('temp-')
        ? item.parentMessageId
        : undefined

    const payload = {
      text: item.message.text,
      parentMessageId: safeParentId,
      isE2ee: Boolean(item.message?.isE2ee),
      e2eeType: item.message?.e2eeType,
      clientMessageId: item.message.id,
    }

    try {
      const response = await fetch(`${API_BASE_URL}/conversations/${item.conversationId}/messages`, {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify(payload),
      })

      if (response.status === 401) {
        await Promise.allSettled([
          authStore.removeItem('session'),
          authStore.removeItem('refreshToken'),
        ])
        authExpired = true
        break
      }

      const contentType = response.headers.get('content-type') || ''
      if (response.ok && contentType.includes('application/json')) {
        const data = await response.json().catch(() => null)
        if (data?.message) {
          synced.push({
            tempId: item.message.id,
            conversationId: item.conversationId,
            message: data.message,
          })
          if (key === 'queue') {
            removedLegacyIds.add(item.message.id)
          } else {
            await pendingMessagesStore.removeItem(key)
          }
          continue
        }
        shouldRetry = true
        break
      }

      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        failedIds.push({ tempId: item.message.id, conversationId: item.conversationId })
        if (key === 'queue') {
          removedLegacyIds.add(item.message.id)
        } else {
          await pendingMessagesStore.removeItem(key)
        }
        continue
      }

      shouldRetry = true
      break
    } catch (err) {
      console.error('Failed to sync message', item.message.id, err)
      shouldRetry = true
      break
    }
  }

  if (legacyQueue && removedLegacyIds.size > 0) {
    const remainingLegacy = legacyQueue.filter(
      (entry) => !removedLegacyIds.has(entry?.message?.id),
    )
    if (remainingLegacy.length === 0) {
      await pendingMessagesStore.removeItem('queue')
    } else {
      await pendingMessagesStore.setItem('queue', remainingLegacy)
    }
  }

  if (synced.length > 0 || failedIds.length > 0 || authExpired) {
    const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })
    clients.forEach((client) => {
      client.postMessage({
        type: 'MESSAGES_SYNCED',
        userId: sessionUserId,
        synced,
        syncedIds: synced.map((s) => s.tempId),
        failedIds,
        authExpired,
      })
    })
  }

  if (shouldRetry) {
    throw new Error('Transient offline sync failure; scheduling SyncManager retry')
  }
}

self.addEventListener('push', (event) => {
  let payload = {}
  if (event.data) {
    try {
      payload = event.data.json() || {}
    } catch {
      // Legacy unstructured pushes are not permission to reveal arbitrary text.
      payload = {}
    }
  }

  if (isVersionedSecretEnvelope(payload)) return
  if (payload.type === 'dismiss' && payload.tag) {
    event.waitUntil(
      self.registration
        .getNotifications({ tag: String(payload.tag) })
        .then((notifications) => notifications.forEach((n) => n.close()))
        .catch(() => undefined),
    )
    return
  }

  event.waitUntil((async () => {
    const prefs = await readDeviceNotificationPrefs()
    if (prefs?.webPushEnabled === false || prefs?.doNotDisturb === true) return
    const hidePreview = payload.previewHidden === true || prefs?.hidePreviewOnLockScreen !== false
    await self.registration.showNotification(hidePreview ? 'Inbox' : payload.title || 'Inbox', {
      body: hidePreview ? 'Bạn có thông báo mới' : payload.body || '',
      icon: hidePreview ? '/Favicon.png' : payload.icon || '/Favicon.png',
      badge: hidePreview ? '/Favicon.png' : payload.badge || '/Favicon.png',
      tag: hidePreview ? 'inbox-notification' : payload.tag || 'inbox-notification',
      renotify: typeof payload.renotify === 'boolean' ? payload.renotify : true,
      requireInteraction: Boolean(payload.requireInteraction),
      silent: prefs?.soundEnabled !== true || payload.silent === true,
      data: {
        url: hidePreview ? '/' : payload.url || '/',
        conversationId: hidePreview ? null : payload.conversationId || null,
        messageId: hidePreview ? null : payload.messageId || null,
      },
    })
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  let targetUrl = new URL('/', self.location.origin)
  try {
    const candidate = new URL(event.notification.data?.url || '/', self.location.origin)
    if (candidate.origin === self.location.origin) {
      targetUrl = candidate
    }
  } catch {
    targetUrl = new URL('/', self.location.origin)
  }

  event.waitUntil(
    self.clients.matchAll({ includeUncontrolled: true, type: 'window' }).then(async (clients) => {
      const sameOriginClients = clients.filter((client) => {
        try {
          return new URL(client.url).origin === self.location.origin
        } catch {
          return false
        }
      })

      const exactClient = sameOriginClients.find((client) => client.url === targetUrl.href)
      if (exactClient) {
        return exactClient.focus()
      }

      const existingClient = sameOriginClients[0]
      if (existingClient) {
        await existingClient.focus()
        if ('navigate' in existingClient && typeof existingClient.navigate === 'function') {
          try {
            return await existingClient.navigate(targetUrl.href)
          } catch {
            // Fallback to postMessage if navigate fails
          }
        }
        existingClient.postMessage({
          type: 'NOTIFICATION_CLICK',
          url: `${targetUrl.pathname}${targetUrl.search}${targetUrl.hash}`,
          conversationId: event.notification.data?.conversationId || null,
          messageId: event.notification.data?.messageId || null,
        })
        return existingClient
      }

      return self.clients.openWindow(targetUrl.href)
    }),
  )
})

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const refreshed = await refreshSwAccessToken()
        const token = refreshed?.token || null
        if (!token) return

        let applicationServerKey = event.oldSubscription?.options?.applicationServerKey || null
        if (!applicationServerKey) {
          const configRes = await fetch(`${API_BASE_URL}/push/config`, {
            credentials: 'include',
            headers: { Authorization: `Bearer ${token}` },
          })
          if (!configRes.ok) return
          const cfg = await configRes.json()
          if (!cfg?.enabled || !cfg?.publicKey) return
          const padding = '='.repeat((4 - (cfg.publicKey.length % 4)) % 4)
          const base64 = `${cfg.publicKey}${padding}`.replace(/-/g, '+').replace(/_/g, '/')
          const raw = atob(base64)
          const bytes = new Uint8Array(raw.length)
          for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
          applicationServerKey = bytes
        }

        const nextSubscription =
          event.newSubscription ||
          (await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey,
          }))

        const preferences = await readDeviceNotificationPrefs()
        await fetch(`${API_BASE_URL}/push/subscriptions`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ subscription: nextSubscription.toJSON(), ...(preferences ? { preferences } : {}) }),
        })
      } catch (err) {
        console.error('pushsubscriptionchange failed:', err)
      }
    })(),
  )
})
