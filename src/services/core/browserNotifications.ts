import { requestJson } from '../api/apiClient'

type BrowserNotificationPayload = {
  body?: string
  tag?: string
  url?: string
  requireInteraction?: boolean
  silent?: boolean
}

type PushConfigResponse = {
  enabled: boolean
  publicKey: string
}

export type BrowserNotificationPermission = NotificationPermission | 'unsupported'

export function isIosNonStandaloneBrowser() {
  if (typeof navigator === 'undefined') return false
  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent)
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  return isIos && !isStandalone
}

export function getBrowserNotificationPermission(): BrowserNotificationPermission {
  if (!('Notification' in window)) {
    return 'unsupported'
  }

  return Notification.permission
}

export async function requestBrowserNotificationPermission() {
  if (!('Notification' in window)) {
    return 'unsupported' as const
  }

  return Notification.requestPermission()
}

export function shouldShowBrowserNotification() {
  return 'Notification' in window && Notification.permission === 'granted'
}

export function showBrowserNotification(title: string, payload: BrowserNotificationPayload = {}) {
  if (!shouldShowBrowserNotification()) {
    return
  }

  const notification = new Notification(title, {
    body: payload.body,
    icon: '/Favicon.png',
    badge: '/Favicon.png',
    tag: payload.tag,
    requireInteraction: payload.requireInteraction,
    silent: payload.silent,
  })

  notification.onclick = () => {
    window.focus()

    if (payload.url) {
      window.history.pushState(null, '', payload.url)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }

    notification.close()
  }
}

function urlBase64ToUint8Array(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const base64 = `${value}${padding}`.replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)

  for (let index = 0; index < rawData.length; index += 1) {
    outputArray[index] = rawData.charCodeAt(index)
  }

  return outputArray
}

function arrayBuffersEqual(a: ArrayBuffer | null | undefined, b: Uint8Array) {
  if (!a || a.byteLength !== b.byteLength) return false
  const viewA = new Uint8Array(a)
  for (let i = 0; i < viewA.length; i += 1) {
    if (viewA[i] !== b[i]) return false
  }
  return true
}

export async function registerWebPushSubscription() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return {
      enabled: false,
      reason: isIosNonStandaloneBrowser()
        ? ('ios-install-required' as const)
        : ('unsupported' as const),
    }
  }

  const config = await requestJson<PushConfigResponse>('/push/config')

  if (!config.enabled || !config.publicKey) {
    return {
      enabled: false,
      reason: 'missing-vapid' as const,
    }
  }

  const swUrl = import.meta.env.DEV ? '/dev-sw.js?dev-sw' : '/push-service-worker.js'
  const expectedKey = urlBase64ToUint8Array(config.publicKey)
  const registration = await navigator.serviceWorker.register(
    swUrl,
    import.meta.env.DEV ? { type: 'module' } : undefined,
  )
  let subscription = await registration.pushManager.getSubscription()

  if (subscription) {
    const currentKey = subscription.options?.applicationServerKey
    if (currentKey && !arrayBuffersEqual(currentKey, expectedKey)) {
      await subscription.unsubscribe().catch(() => false)
      subscription = null
    }
  }

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      applicationServerKey: expectedKey,
      userVisibleOnly: true,
    })
  }

  await requestJson('/push/subscriptions', {
    body: JSON.stringify({
      subscription: subscription.toJSON(),
    }),
    method: 'POST',
  })

  return {
    enabled: true,
    reason: 'registered' as const,
  }
}

export async function unregisterWebPushSubscription(options?: { unsubscribeBrowser?: boolean }) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return
  }

  try {
    const swUrl = import.meta.env.DEV ? '/dev-sw.js?dev-sw' : '/push-service-worker.js'
    const registration =
      (await navigator.serviceWorker.getRegistration(swUrl)) ||
      (await navigator.serviceWorker.getRegistration())
    const subscription = await registration?.pushManager.getSubscription()
    if (!subscription?.endpoint) {
      return
    }

    await requestJson('/push/subscriptions', {
      method: 'DELETE',
      body: JSON.stringify({
        endpoint: subscription.endpoint,
      }),
    }).catch(() => undefined)

    if (options?.unsubscribeBrowser !== false) {
      await subscription.unsubscribe().catch(() => false)
    }
  } catch {
    // Ignore cleanup errors during logout/session expiry
  }
}
