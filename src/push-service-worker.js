import { precacheAndRoute } from 'workbox-precaching'
import localforage from 'localforage'

precacheAndRoute(self.__WB_MANIFEST)

const API_BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

self.addEventListener('install', (event) => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('sync', (event) => {
  if (event.tag === 'sync-messages') {
    event.waitUntil(syncMessages())
  }
})

async function syncMessages() {
  const pendingMessagesStore = localforage.createInstance({
    name: 'inbox_offline_db',
    storeName: 'pending_messages'
  })
  
  const authStore = localforage.createInstance({
    name: 'inbox_offline_db',
    storeName: 'auth'
  })

  try {
    const queue = await pendingMessagesStore.getItem('queue') || []
    if (queue.length === 0) return

    const token = await authStore.getItem('refreshToken')
    if (!token) return

    const headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    }

    const successfullySent = []

    for (const item of queue) {
      if (item.conversationType === 'secret' || item.message?.isE2ee) {
        // Never send unencrypted or queued secret-chat messages outside page E2EE session context
        continue
      }
      const payload = {
        text: item.message.text,
        parentMessageId: item.parentMessageId,
        isE2ee: item.message.isE2ee,
        e2eeType: item.message.e2eeType
      }

      try {
        const response = await fetch(`${API_BASE_URL}/conversations/${item.conversationId}/messages`, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload)
        })

        if (response.ok) {
          successfullySent.push(item.message.id)
        }
      } catch (err) {
        console.error('Failed to sync message', item.message.id, err)
        break 
      }
    }

    if (successfullySent.length > 0) {
      const remainingQueue = queue.filter(item => !successfullySent.includes(item.message.id))
      await pendingMessagesStore.setItem('queue', remainingQueue)
      
      const clients = await self.clients.matchAll()
      clients.forEach(client => {
        client.postMessage({
          type: 'MESSAGES_SYNCED',
          syncedIds: successfullySent
        })
      })
    }
  } catch (err) {
    console.error('Error in syncMessages:', err)
  }
}

self.addEventListener('push', (event) => {
  let payload = {}
  if (event.data) {
    try {
      payload = event.data.json() || {}
    } catch {
      try {
        const textBody = event.data.text()
        payload = textBody ? { title: 'Inbox', body: textBody } : {}
      } catch {
        payload = {}
      }
    }
  }

  if (payload.type === 'dismiss' && payload.tag) {
    event.waitUntil(
      self.registration
        .getNotifications({ tag: String(payload.tag) })
        .then((notifications) => notifications.forEach((n) => n.close()))
        .catch(() => undefined),
    )
    return
  }

  const title = payload.title || 'Inbox'
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || '',
      icon: payload.icon || '/Favicon.png',
      badge: payload.badge || '/Favicon.png',
      tag: payload.tag || 'inbox-notification',
      renotify: typeof payload.renotify === 'boolean' ? payload.renotify : true,
      requireInteraction: Boolean(payload.requireInteraction),
      data: {
        url: payload.url || '/',
        conversationId: payload.conversationId || null,
        messageId: payload.messageId || null,
      },
    }),
  )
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
        const authStore = localforage.createInstance({
          name: 'inbox_offline_db',
          storeName: 'auth',
        })
        const token = await authStore.getItem('refreshToken')
        if (!token) return

        let applicationServerKey = event.oldSubscription?.options?.applicationServerKey || null
        if (!applicationServerKey) {
          const configRes = await fetch(`${API_BASE_URL}/push/config`, {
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

        await fetch(`${API_BASE_URL}/push/subscriptions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ subscription: nextSubscription.toJSON() }),
        })
      } catch (err) {
        console.error('pushsubscriptionchange failed:', err)
      }
    })(),
  )
})
