import { useEffect, useState } from 'react'
import type { TFunction } from 'i18next'
import {
  getDevicePermissions,
  setCameraAllowed,
  setMicrophoneAllowed,
} from '../../services/storage/devicePermissions'
import {
  getNotificationPrefs,
  subscribeNotificationPrefs,
  updateNotificationPrefs,
} from '../../services/storage/notificationPrefs'
import {
  getBrowserNotificationPermission,
  registerWebPushSubscription,
  requestBrowserNotificationPermission,
  syncWebPushPreferences,
  unregisterWebPushSubscription,
} from '../../services/core/browserNotifications'
import {
  fetchMilestonePreferences,
  updateMilestonePreferences,
} from '../../services/api/notificationApi'
import type { MilestonePreferences } from '../../types'

const DEFAULT_MILESTONE_PREFS: MilestonePreferences = {
  birthdayNotificationsEnabled: true,
  anniversaryNotificationsEnabled: true,
  notifyOnDay: true,
  daysBefore: 1,
  reminderHour: 9,
  timezone: 'Asia/Ho_Chi_Minh',
  shareBirthdayMilestone: true,
  shareFriendshipAnniversary: true,
}

interface UseSettingsNotificationsProps {
  t: TFunction<'settings'>
  pushToast: (message: string, tone?: 'info' | 'error') => void
}

export function useSettingsNotifications({ t, pushToast }: UseSettingsNotificationsProps) {
  const [allowCamera, setAllowCamera] = useState(() => getDevicePermissions().allowCamera)
  const [allowMicrophone, setAllowMicrophone] = useState(() => getDevicePermissions().allowMicrophone)
  const [notificationPrefs, setNotificationPrefs] = useState(() => getNotificationPrefs())
  const [isUpdatingPushPref, setIsUpdatingPushPref] = useState(false)
  const [milestonePrefs, setMilestonePrefs] = useState<MilestonePreferences>(DEFAULT_MILESTONE_PREFS)
  const [isLoadingMilestonePrefs, setIsLoadingMilestonePrefs] = useState(true)
  const [isSavingMilestonePrefs, setIsSavingMilestonePrefs] = useState(false)

  useEffect(() => {
    let mounted = true
    setIsLoadingMilestonePrefs(true)
    fetchMilestonePreferences()
      .then((prefs) => {
        if (mounted && prefs) setMilestonePrefs(prefs)
      })
      .catch(() => undefined)
      .finally(() => {
        if (mounted) setIsLoadingMilestonePrefs(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  async function handleUpdateMilestonePreferences(patch: Partial<MilestonePreferences>) {
    const previous = milestonePrefs
    const optimistic = { ...previous, ...patch }
    setMilestonePrefs(optimistic)
    setIsSavingMilestonePrefs(true)
    try {
      const result = await updateMilestonePreferences(patch)
      setMilestonePrefs(result.preferences)
      pushToast(
        t('toastMilestonePrefsSaved', { defaultValue: 'Đã lưu tùy chọn sự kiện & cột mốc.' }),
        'info',
      )
    } catch (err) {
      setMilestonePrefs(previous)
      pushToast(
        err instanceof Error
          ? err.message
          : t('toastMilestonePrefsErr', { defaultValue: 'Không thể lưu tùy chọn cột mốc.' }),
        'error',
      )
    } finally {
      setIsSavingMilestonePrefs(false)
    }
  }
  const [browserPushPermission, setBrowserPushPermission] = useState(() =>
    getBrowserNotificationPermission(),
  )

  useEffect(() => {
    const unsubscribe = subscribeNotificationPrefs(setNotificationPrefs)
    setBrowserPushPermission(getBrowserNotificationPermission())
    return unsubscribe
  }, [])

  function handleAllowCameraChange(value: boolean) {
    setAllowCamera(value)
    setCameraAllowed(value)
    pushToast(value ? t('toastCamOn') : t('toastCamOff'), 'info')
  }

  function handleAllowMicrophoneChange(value: boolean) {
    setAllowMicrophone(value)
    setMicrophoneAllowed(value)
    pushToast(value ? t('toastMicOn') : t('toastMicOff'), 'info')
  }

  async function handleToggleWebPush(enabled: boolean) {
    if (isUpdatingPushPref) return
    setIsUpdatingPushPref(true)
    try {
      if (enabled) {
        const permission = await requestBrowserNotificationPermission()
        setBrowserPushPermission(permission)
        if (permission !== 'granted') {
          updateNotificationPrefs({ webPushEnabled: false })
          pushToast(
            permission === 'denied'
              ? t('toastWebPushDenied', {
                  defaultValue: 'Trình duyệt đang chặn thông báo. Hãy cấp quyền trong cài đặt trang web.',
                })
              : t('toastWebPushCancelled', {
                  defaultValue: 'Chưa cấp quyền thông báo cho trình duyệt.',
                }),
            'error',
          )
          return
        }

        const result = await registerWebPushSubscription({ ...getNotificationPrefs(), webPushEnabled: true })
        if (result.enabled) {
          updateNotificationPrefs({ webPushEnabled: true })
          pushToast(
            t('toastWebPushOn', { defaultValue: 'Đã bật thông báo đẩy trên thiết bị này.' }),
            'info',
          )
        } else {
          updateNotificationPrefs({ webPushEnabled: false })
          const fallbackMsg =
            result.reason === 'ios-install-required'
              ? t('toastWebPushIosInstall', {
                  defaultValue: 'Trên iOS, hãy Thêm vào Màn hình chính để nhận thông báo đẩy.',
                })
              : result.reason === 'missing-vapid'
                ? t('toastWebPushMissingVapid', {
                    defaultValue: 'Máy chủ chưa cấu hình khóa Web Push.',
                  })
                : t('toastWebPushUnsupported', {
                    defaultValue: 'Trình duyệt hiện tại không hỗ trợ Web Push.',
                  })
          pushToast(fallbackMsg, 'error')
        }
      } else {
        updateNotificationPrefs({ webPushEnabled: false })
        await unregisterWebPushSubscription({ unsubscribeBrowser: true })
        pushToast(
          t('toastWebPushOff', { defaultValue: 'Đã tắt thông báo đẩy trên thiết bị này.' }),
          'info',
        )
      }
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : t('toastWebPushErr', { defaultValue: 'Không thể cập nhật cài đặt thông báo đẩy.' }),
        'error',
      )
    } finally {
      setIsUpdatingPushPref(false)
    }
  }

  async function syncNotificationPreference(patch: Partial<ReturnType<typeof getNotificationPrefs>>) {
    const next = updateNotificationPrefs(patch)
    try {
      await syncWebPushPreferences(next)
      return true
    } catch {
      pushToast(t('toastWebPushErr', { defaultValue: 'Không thể cập nhật cài đặt thông báo đẩy.' }), 'error')
      return false
    }
  }

  async function handleToggleSound(enabled: boolean) {
    if (!(await syncNotificationPreference({ soundEnabled: enabled }))) return
    pushToast(
      enabled
        ? t('toastSoundOn', { defaultValue: 'Đã bật âm thanh thông báo.' })
        : t('toastSoundOff', { defaultValue: 'Đã tắt âm thanh thông báo.' }),
      'info',
    )
  }

  async function handleToggleHidePreview(enabled: boolean) {
    if (!(await syncNotificationPreference({ hidePreviewOnLockScreen: enabled }))) return
    pushToast(
      enabled
        ? t('toastHidePreviewOn', { defaultValue: 'Đã ẩn nội dung xem trước khi gửi thông báo.' })
        : t('toastHidePreviewOff', { defaultValue: 'Đã hiện nội dung xem trước trong thông báo.' }),
      'info',
    )
  }

  async function handleToggleDnd(enabled: boolean) {
    if (!(await syncNotificationPreference({ doNotDisturb: enabled }))) return
    pushToast(
      enabled
        ? t('toastDndOn', { defaultValue: 'Đã bật chế độ Không làm phiền.' })
        : t('toastDndOff', { defaultValue: 'Đã tắt chế độ Không làm phiền.' }),
      'info',
    )
  }

  function handleToggleAutoChatHeads(enabled: boolean) {
    updateNotificationPrefs({ autoOpenChatHeads: enabled })
    pushToast(
      enabled
        ? t('toastAutoChatHeadsOn', { defaultValue: 'Đã bật tự động hiện bong bóng chat khi có tin mới.' })
        : t('toastAutoChatHeadsOff', { defaultValue: 'Đã tắt tự động mở bong bóng chat.' }),
      'info',
    )
  }

  return {
    allowCamera,
    allowMicrophone,
    browserPushPermission,
    handleAllowCameraChange,
    handleAllowMicrophoneChange,
    handleToggleAutoChatHeads,
    handleToggleDnd,
    handleToggleHidePreview,
    handleToggleSound,
    handleToggleWebPush,
    handleUpdateMilestonePreferences,
    isLoadingMilestonePrefs,
    isSavingMilestonePrefs,
    isUpdatingPushPref,
    milestonePrefs,
    notificationPrefs,
    setAllowCamera,
    setAllowMicrophone,
  }
}
