import { requestJson } from '../api/apiClient'
import { getStoredRefreshToken } from '../storage/authStorage'
import { getNotificationPrefs, persistWorkerNotificationPrefs, type NotificationPreferences } from '../storage/notificationPrefs'

function isEnglishUi(): boolean {
  try {
    if (typeof document !== 'undefined' && document.documentElement?.lang) {
      return document.documentElement.lang.toLowerCase().startsWith('en')
    }
    const ls =
      typeof window !== 'undefined'
        ? (window as unknown as { localStorage?: Storage }).localStorage
        : undefined
    const lng = ls?.getItem('i18nextLng')
    return Boolean(lng && lng.toLowerCase().startsWith('en'))
  } catch {
    return false
  }
}

function getSessionChangedErrorMessage(): string {
  return isEnglishUi()
    ? 'Your sign-in session changed. Please try again.'
    : 'Phiên đăng nhập đã thay đổi. Vui lòng thử lại.'
}

function getNewNotificationFallback(): string {
  return isEnglishUi() ? 'You have a new notification' : 'Bạn có thông báo mới'
}

type BrowserNotificationPayload = {
  body?: string
  hiddenBody?: string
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

  const prefs = getNotificationPrefs()
  if (prefs.doNotDisturb) return
  const notification = new Notification(prefs.hidePreviewOnLockScreen ? 'Inbox' : title, {
    body: prefs.hidePreviewOnLockScreen
      ? payload.hiddenBody || getNewNotificationFallback()
      : payload.body,
    icon: '/Favicon.png',
    badge: '/Favicon.png',
    tag: payload.tag,
    requireInteraction: payload.requireInteraction,
    silent: !prefs.soundEnabled || payload.silent,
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

// Keep rapid settings changes/registration/logout ordered within this tab.
let pushPolicyWrites: Promise<unknown> = Promise.resolve()
function enqueuePushPolicyWrite<T>(write: () => Promise<T>): Promise<T> {
  const next = pushPolicyWrites.catch(() => undefined).then(write)
  pushPolicyWrites = next
  return next
}

export function syncWebPushPreferences(preferences = getNotificationPrefs()) {
  const token = getStoredRefreshToken()
  return enqueuePushPolicyWrite(() => syncWebPushPreferencesForSession(preferences, token))
}

async function syncWebPushPreferencesForSession(preferences: NotificationPreferences, token: string | null) {
  if (getStoredRefreshToken() !== token) throw new Error(getSessionChangedErrorMessage())
  await persistWorkerNotificationPrefs(preferences)
  if (!token || !('serviceWorker' in navigator) || !('PushManager' in window)) return
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  if (getStoredRefreshToken() !== token) throw new Error(getSessionChangedErrorMessage())
  if (!subscription) return
  await requestJson('/push/subscriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ subscription: subscription.toJSON(), preferences }),
  })
}

export function registerWebPushSubscription(preferences: NotificationPreferences = getNotificationPrefs()) {
  const token = getStoredRefreshToken()
  return enqueuePushPolicyWrite(() => registerWebPushSubscriptionForSession(preferences, token))
}

async function registerWebPushSubscriptionForSession(preferences: NotificationPreferences, token: string | null) {
  if (getStoredRefreshToken() !== token) throw new Error(getSessionChangedErrorMessage())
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

  if (!token || getStoredRefreshToken() !== token) {
    throw new Error(getSessionChangedErrorMessage())
  }
  await persistWorkerNotificationPrefs(preferences)
  if (getStoredRefreshToken() !== token) throw new Error(getSessionChangedErrorMessage())
  await requestJson('/push/subscriptions', {
    body: JSON.stringify({
      subscription: subscription.toJSON(),
      preferences,
    }),
    headers: { Authorization: `Bearer ${token}` },
    method: 'POST',
  })

  return {
    enabled: true,
    reason: 'registered' as const,
  }
}

export function unregisterWebPushSubscription(options?: { unsubscribeBrowser?: boolean }) {
  const token = getStoredRefreshToken()
  return enqueuePushPolicyWrite(() => unregisterWebPushSubscriptionForSession(options, token))
}

async function unregisterWebPushSubscriptionForSession(options: { unsubscribeBrowser?: boolean } | undefined, token: string | null) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    return
  }

  try {
    const swUrl = import.meta.env.DEV ? '/dev-sw.js?dev-sw' : '/push-service-worker.js'
    const registration =
      (await navigator.serviceWorker.getRegistration(swUrl)) ||
      (await navigator.serviceWorker.getRegistration())
    const subscription = await registration?.pushManager.getSubscription()
    if (!subscription?.endpoint || !token || getStoredRefreshToken() !== token) {
      return
    }

    await requestJson('/push/subscriptions', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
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
