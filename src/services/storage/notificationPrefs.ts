import localforage from 'localforage'

export type NotificationPreferences = {
  webPushEnabled: boolean
  soundEnabled: boolean
  hidePreviewOnLockScreen: boolean
  doNotDisturb: boolean
  autoOpenChatHeads: boolean
}

const STORAGE_KEY = 'inbox_notification_prefs_v1'
const PREFS_EVENT = 'inbox:notification-prefs-changed'

const DEFAULT_PREFS: NotificationPreferences = {
  webPushEnabled: true,
  soundEnabled: true,
  hidePreviewOnLockScreen: true,
  doNotDisturb: false,
  autoOpenChatHeads: true,
}

export function getNotificationPrefs(): NotificationPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PREFS }
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>
    return {
      webPushEnabled:
        typeof parsed.webPushEnabled === 'boolean'
          ? parsed.webPushEnabled
          : DEFAULT_PREFS.webPushEnabled,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_PREFS.soundEnabled,
      hidePreviewOnLockScreen:
        typeof parsed.hidePreviewOnLockScreen === 'boolean'
          ? parsed.hidePreviewOnLockScreen
          : DEFAULT_PREFS.hidePreviewOnLockScreen,
      doNotDisturb:
        typeof parsed.doNotDisturb === 'boolean'
          ? parsed.doNotDisturb
          : DEFAULT_PREFS.doNotDisturb,
      autoOpenChatHeads:
        typeof parsed.autoOpenChatHeads === 'boolean'
          ? parsed.autoOpenChatHeads
          : DEFAULT_PREFS.autoOpenChatHeads,
    }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

// Only device policy is shared with the worker, never vault records or keys.
export async function persistWorkerNotificationPrefs(prefs: NotificationPreferences) {
  const store = localforage.createInstance({ name: 'inbox_offline_db', storeName: 'notification_prefs' })
  await store.setItem('device', {
    webPushEnabled: prefs.webPushEnabled,
    soundEnabled: prefs.soundEnabled,
    hidePreviewOnLockScreen: prefs.hidePreviewOnLockScreen,
    doNotDisturb: prefs.doNotDisturb,
  })
}

export function updateNotificationPrefs(
  patch: Partial<NotificationPreferences>,
): NotificationPreferences {
  const next: NotificationPreferences = {
    ...getNotificationPrefs(),
    ...patch,
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PREFS_EVENT, { detail: next }))
  }
  return next
}

export function subscribeNotificationPrefs(
  listener: (prefs: NotificationPreferences) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined
  const handleCustom = (event: Event) => {
    const detail = (event as CustomEvent<NotificationPreferences>).detail
    listener(detail || getNotificationPrefs())
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      listener(getNotificationPrefs())
    }
  }
  window.addEventListener(PREFS_EVENT, handleCustom)
  window.addEventListener('storage', handleStorage)
  return () => {
    window.removeEventListener(PREFS_EVENT, handleCustom)
    window.removeEventListener('storage', handleStorage)
  }
}
