import type { ChangeEvent, FormEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import {
  changePassword,
  deactivateAccount,
  deleteAccount,
  fetchSessions,
  revokeOtherSessions,
  revokeSession,
  updatePrivacy,
  type ChangePasswordPayload,
  type DeactivateAccountPayload,
  type DeleteAccountPayload,
  type UserSession,
} from '../../services/api/userApi'
import { type ConfirmDialogState } from '../../components/ui/ConfirmDialog'
import { useTranslation } from 'react-i18next'
import { ApiRequestError } from '../../services/api/apiClient'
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
  syncWebPushPreferences,
  requestBrowserNotificationPermission,
  unregisterWebPushSubscription,
} from '../../services/core/browserNotifications'


type SessionViewModel = UserSession & {
  viewGroup: 'current' | 'active' | 'history'
  isCollapsible?: boolean
}

const RECENT_SESSION_DISPLAY_LIMIT = 5
const REFRESH_COOLDOWN_SECONDS = 10

export const SETTINGS_SECTION_IDS = [
  'privacy-activity',
  'device-settings',
  'app-settings',
  'notification-settings',
  'privacy-profile',
  'password',
  'two-factor',
  'sessions',
  'switch-accounts',
  'tutorial-settings',
  'deactivate-account',
  'delete-account',
] as const

const initialPasswordForm: ChangePasswordPayload = {
  currentPassword: '',
  newPassword: '',
  confirmNewPassword: '',
}

const initialDeactivateForm: DeactivateAccountPayload = {
  password: '',
  reason: '',
}

const initialDeleteForm: DeleteAccountPayload = {
  password: '',
  confirmationText: '',
}

function validatePasswordForm(form: ChangePasswordPayload, t: any, requireCurrentPassword = true) {
  const errors: Partial<Record<keyof ChangePasswordPayload, string>> = {}
  const requirements = [
    form.newPassword.length >= 8 || t('reqMin8'),
    form.newPassword.length <= 72 || t('reqMax72'),
    !/\s/.test(form.newPassword) || t('reqNoSpace'),
    /[a-z]/.test(form.newPassword) || t('reqLower'),
    /[A-Z]/.test(form.newPassword) || t('reqUpper'),
    /[0-9]/.test(form.newPassword) || t('reqDigit'),
    /[^A-Za-z0-9]/.test(form.newPassword) || t('reqSpecial'),
  ].filter((r): r is string => typeof r === 'string')

  if (requireCurrentPassword && !form.currentPassword) errors.currentPassword = t('errCurrentPwd')
  if (!form.newPassword) {
    errors.newPassword = t('errNewPwd')
  } else if (requirements.length) {
    errors.newPassword = t('errNewPwdReq', { requirements: requirements.join(', ') })
  } else if (form.currentPassword && form.currentPassword === form.newPassword) {
    errors.newPassword = t('errPwdDiff')
  }
  if (!form.confirmNewPassword) {
    errors.confirmNewPassword = t('errConfirmPwd')
  } else if (form.newPassword && form.confirmNewPassword !== form.newPassword) {
    errors.confirmNewPassword = t('errConfirmMismatch')
  }
  return errors
}

function validateDeactivateForm(form: DeactivateAccountPayload, t: any, requirePassword = true) {
  const errors: Partial<Record<keyof DeactivateAccountPayload, string>> = {}
  if (requirePassword && !form.password) errors.password = t('errDeactivatePwd')
  return errors
}

function validateDeleteForm(form: DeleteAccountPayload, t: any, requirePassword = true) {
  const errors: Partial<Record<keyof DeleteAccountPayload, string>> = {}
  if (requirePassword && !form.password) errors.password = t('errDeletePwd')
  if (form.confirmationText.trim() !== t('deleteConfirmText'))
    errors.confirmationText = t('errDeleteConfirm')
  return errors
}

import type { SettingsPageProps } from '../../components/views/SettingsPage'

export function useSettingsPageController(props: SettingsPageProps) {
  const {
    currentUser,
    onAccountDeactivated,
    onAccountDeleted,
    onLogout,
    onSessionRevoked,
    onUserChange,
    pushToast,
  } = props

  const { t, i18n } = useTranslation('settings')
  const [isChangingPassword, setIsChangingPassword] = useState(false)
  const [isSavingPrivacy, setIsSavingPrivacy] = useState(false)
  const [isLoadingSessions, setIsLoadingSessions] = useState(false)
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null)
  const [isRevokingOtherSessions, setIsRevokingOtherSessions] = useState(false)
  const [isDeactivatingAccount, setIsDeactivatingAccount] = useState(false)
  const [isDeletingAccount, setIsDeletingAccount] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [sessions, setSessions] = useState<UserSession[]>([])
  const [passwordForm, setPasswordForm] = useState<ChangePasswordPayload>(initialPasswordForm)
  const [deactivateForm, setDeactivateForm] = useState<DeactivateAccountPayload>(initialDeactivateForm)
  const [deleteForm, setDeleteForm] = useState<DeleteAccountPayload>(initialDeleteForm)
  const [passwordErrors, setPasswordErrors] = useState<Partial<Record<keyof ChangePasswordPayload, string>>>({})
  const [deactivateErrors, setDeactivateErrors] = useState<Partial<Record<keyof DeactivateAccountPayload, string>>>({})
  const [deleteErrors, setDeleteErrors] = useState<Partial<Record<keyof DeleteAccountPayload, string>>>({})

  const [showActivityStatus, setShowActivityStatus] = useState(currentUser?.showActivityStatus ?? true)
  const [showTypingIndicator, setShowTypingIndicator] = useState(currentUser?.showTypingIndicator ?? true)
  const [showReadReceipts, setShowReadReceipts] = useState(currentUser?.showReadReceipts ?? true)
  const [showPhone, setShowPhone] = useState(currentUser?.showPhone ?? false)
  const [showAddress, setShowAddress] = useState(currentUser?.showAddress ?? false)
  const [showGender, setShowGender] = useState(currentUser?.showGender ?? true)
  const [showBirthDate, setShowBirthDate] = useState(currentUser?.showBirthDate ?? false)
  const [showBio, setShowBio] = useState(currentUser?.showBio ?? true)
  const [showStatusMessage, setShowStatusMessage] = useState(currentUser?.showStatusMessage ?? true)
  const [allowCamera, setAllowCamera] = useState(() => getDevicePermissions().allowCamera)
  const [allowMicrophone, setAllowMicrophone] = useState(() => getDevicePermissions().allowMicrophone)
  const [notificationPrefs, setNotificationPrefs] = useState(() => getNotificationPrefs())
  const [isUpdatingPushPref, setIsUpdatingPushPref] = useState(false)
  const [browserPushPermission, setBrowserPushPermission] = useState(() =>
    getBrowserNotificationPermission(),
  )

  useEffect(() => {
    const unsubscribe = subscribeNotificationPrefs(setNotificationPrefs)
    setBrowserPushPermission(getBrowserNotificationPermission())
    return unsubscribe
  }, [])

  const [showAllSessions, setShowAllSessions] = useState(false)
  const [renderExpandedSessions, setRenderExpandedSessions] = useState(false)
  const [expandedSessionHeight, setExpandedSessionHeight] = useState(0)
  const expandedSessionsRef = useRef<HTMLDivElement | null>(null)
  const cooldownIntervalRef = useRef<number | null>(null)
  const [refreshCooldown, setRefreshCooldown] = useState(0)

  const [activeSection, setActiveSection] = useState<string>('privacy-activity')
  const [highlightedSection, setHighlightedSection] = useState<string | null>(null)
  const pageRef = useRef<HTMLElement | null>(null)
  const navRef = useRef<HTMLElement | null>(null)
  const isProgrammaticScrollRef = useRef(false)
  const scrollReleaseTimerRef = useRef<number | null>(null)
  const highlightTimerRef = useRef<number | null>(null)

  function getStickyScrollOffset() {
    if (typeof window !== 'undefined' && window.innerWidth <= 1024 && navRef.current) {
      return navRef.current.offsetHeight + 20
    }
    return 28
  }

  useEffect(() => {
    const container = pageRef.current
    if (!container) return

    let rafId: number | null = null

    const releaseProgrammaticLock = () => {
      if (scrollReleaseTimerRef.current) {
        window.clearTimeout(scrollReleaseTimerRef.current)
        scrollReleaseTimerRef.current = null
      }
      isProgrammaticScrollRef.current = false
    }

    const computeActiveSection = () => {
      if (isProgrammaticScrollRef.current) return

      const containerRect = container.getBoundingClientRect()
      const scrollTop = container.scrollTop
      const maxScrollTop = Math.max(0, container.scrollHeight - container.clientHeight)

      if (scrollTop <= 16) {
        setActiveSection(SETTINGS_SECTION_IDS[0])
        return
      }

      if (maxScrollTop > 0 && scrollTop >= maxScrollTop - 20) {
        const lastExisting = [...SETTINGS_SECTION_IDS].reverse().find((id) => document.getElementById(id))
        if (lastExisting) {
          setActiveSection(lastExisting)
          return
        }
      }

      const stickyOffset = getStickyScrollOffset()
      const probeLine = scrollTop + stickyOffset + Math.min(110, container.clientHeight * 0.16)
      let currentId: string = SETTINGS_SECTION_IDS[0]

      for (const id of SETTINGS_SECTION_IDS) {
        const el = document.getElementById(id)
        if (!el) continue
        const topInContainer = el.getBoundingClientRect().top - containerRect.top + scrollTop
        if (topInContainer <= probeLine) {
          currentId = id
        } else {
          break
        }
      }

      setActiveSection(currentId)
    }

    const handleScroll = () => {
      if (isProgrammaticScrollRef.current) {
        if (scrollReleaseTimerRef.current) {
          window.clearTimeout(scrollReleaseTimerRef.current)
        }
        scrollReleaseTimerRef.current = window.setTimeout(() => {
          isProgrammaticScrollRef.current = false
          scrollReleaseTimerRef.current = null
        }, 160)
        return
      }

      if (rafId !== null) return
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        computeActiveSection()
      })
    }

    const handleUserInterrupt = () => {
      if (isProgrammaticScrollRef.current) {
        releaseProgrammaticLock()
      }
    }

    container.addEventListener('scroll', handleScroll, { passive: true })
    container.addEventListener('wheel', handleUserInterrupt, { passive: true })
    container.addEventListener('touchstart', handleUserInterrupt, { passive: true })
    container.addEventListener('keydown', handleUserInterrupt)
    window.addEventListener('resize', handleScroll, { passive: true })

    computeActiveSection()

    return () => {
      container.removeEventListener('scroll', handleScroll)
      container.removeEventListener('wheel', handleUserInterrupt)
      container.removeEventListener('touchstart', handleUserInterrupt)
      container.removeEventListener('keydown', handleUserInterrupt)
      window.removeEventListener('resize', handleScroll)
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      if (scrollReleaseTimerRef.current) window.clearTimeout(scrollReleaseTimerRef.current)
      if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current)
    }
  }, [])

  useEffect(() => {
    const navEl = navRef.current
    if (!navEl) return
    const activeBtn = navEl.querySelector<HTMLElement>(`[data-section-id="${activeSection}"]`)
    if (!activeBtn) return

    if (navEl.scrollWidth > navEl.clientWidth + 4) {
      const targetLeft = activeBtn.offsetLeft - (navEl.clientWidth - activeBtn.offsetWidth) / 2
      navEl.scrollTo({
        left: Math.max(0, targetLeft),
        behavior: 'smooth',
      })
    }
  }, [activeSection])

  function scrollToSection(id: string) {
    setActiveSection(id)
    setHighlightedSection(id)
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current)
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedSection((prev) => (prev === id ? null : prev))
    }, 950)

    const target = document.getElementById(id)
    if (!target) return

    const container = pageRef.current
    isProgrammaticScrollRef.current = true
    if (scrollReleaseTimerRef.current) {
      window.clearTimeout(scrollReleaseTimerRef.current)
    }
    scrollReleaseTimerRef.current = window.setTimeout(() => {
      isProgrammaticScrollRef.current = false
      scrollReleaseTimerRef.current = null
    }, 850)

    if (container && container.scrollHeight > container.clientHeight + 2) {
      const containerRect = container.getBoundingClientRect()
      const targetRect = target.getBoundingClientRect()
      const stickyOffset = getStickyScrollOffset()
      const destinationTop = Math.max(
        0,
        targetRect.top - containerRect.top + container.scrollTop - stickyOffset,
      )
      container.scrollTo({
        top: destinationTop,
        behavior: 'smooth',
      })
    } else {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  const sortedSessions = [...sessions].sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1
    if (Boolean(a.revokedAt) !== Boolean(b.revokedAt)) return a.revokedAt ? 1 : -1
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  })
  const currentSession = sortedSessions.find((s) => s.isCurrent)
  const activeSessions = sortedSessions.filter((s) => !s.isCurrent && !s.revokedAt)
  const historySessions = sortedSessions.filter((s) => !s.isCurrent && s.revokedAt)
  const historyPreviewCount = Math.max(0, RECENT_SESSION_DISPLAY_LIMIT - activeSessions.length)
  const otherRecentSessions = [
    ...activeSessions,
    ...historySessions.slice(0, Math.max(4, historyPreviewCount)),
  ]
  const hiddenSessionCount = otherRecentSessions.length
  const sessionSummaryParts = [
    t('activeSessionsSummary', { count: activeSessions.length + (currentSession ? 1 : 0) }),
    historySessions.length ? t('revokedSessionsSummary', { count: historySessions.length }) : '',
  ].filter(Boolean)
  const sessionItems: SessionViewModel[] = [
    ...(currentSession ? [{ ...currentSession, viewGroup: 'current' as const }] : []),
  ]
  const expandedSessionItems: SessionViewModel[] = otherRecentSessions.map((s) => ({
    ...s,
    viewGroup: s.revokedAt ? ('history' as const) : ('active' as const),
    isCollapsible: true,
  }))

  useEffect(() => {
    void loadSessions(false)
    return () => {
      if (cooldownIntervalRef.current) {
        window.clearInterval(cooldownIntervalRef.current)
        cooldownIntervalRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    setShowActivityStatus(currentUser?.showActivityStatus ?? true)
    setShowTypingIndicator(currentUser?.showTypingIndicator ?? true)
    setShowReadReceipts(currentUser?.showReadReceipts ?? true)
    setShowPhone(currentUser?.showPhone ?? false)
    setShowAddress(currentUser?.showAddress ?? false)
    setShowGender(currentUser?.showGender ?? true)
    setShowBirthDate(currentUser?.showBirthDate ?? false)
    setShowBio(currentUser?.showBio ?? true)
    setShowStatusMessage(currentUser?.showStatusMessage ?? true)
  }, [
    currentUser?.showActivityStatus, currentUser?.showTypingIndicator, currentUser?.showReadReceipts,
    currentUser?.showPhone, currentUser?.showAddress, currentUser?.showGender,
    currentUser?.showBirthDate, currentUser?.showBio, currentUser?.showStatusMessage,
  ])

  useEffect(() => {
    if (showAllSessions) { setRenderExpandedSessions(true); return undefined }
    const t = window.setTimeout(() => setRenderExpandedSessions(false), 340)
    return () => window.clearTimeout(t)
  }, [showAllSessions])

  useEffect(() => {
    if (!renderExpandedSessions) { setExpandedSessionHeight(0); return }
    const el = expandedSessionsRef.current
    if (!el) return
    const update = () => setExpandedSessionHeight(el.scrollHeight)
    update()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [renderExpandedSessions, sessions])

  async function loadSessions(startCooldownAfter = false) {
    let loadedOk = false
    try {
      setIsLoadingSessions(true)
      const res = await fetchSessions()
      setSessions(res.sessions)
      loadedOk = true
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('toastLoadSessionsErr'), 'error')
    } finally {
      setIsLoadingSessions(false)
      if (startCooldownAfter && loadedOk) {
        startRefreshCooldown()
      }
    }
  }

  function startRefreshCooldown() {
    if (cooldownIntervalRef.current) window.clearInterval(cooldownIntervalRef.current)
    setRefreshCooldown(REFRESH_COOLDOWN_SECONDS)
    cooldownIntervalRef.current = window.setInterval(() => {
      setRefreshCooldown((prev) => {
        if (prev <= 1) { window.clearInterval(cooldownIntervalRef.current!); cooldownIntervalRef.current = null; return 0 }
        return prev - 1
      })
    }, 1000)
  }

  function handleToggleSessionHistory() {
    if (showAllSessions) { setShowAllSessions(false); return }
    setRenderExpandedSessions(true)
    window.requestAnimationFrame(() => setShowAllSessions(true))
  }

  function handlePasswordFieldChange(e: ChangeEvent<HTMLInputElement>) {
    const { name, value } = e.target
    setPasswordForm((c) => ({ ...c, [name]: value }))
    setPasswordErrors((c) => ({ ...c, [name]: '' }))
  }

  function handleDeactivateFieldChange(e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
    const { name, value } = e.target
    setDeactivateForm((c) => ({ ...c, [name]: value }))
    setDeactivateErrors((c) => ({ ...c, [name]: '' }))
  }

  function handleDeleteFieldChange(e: ChangeEvent<HTMLInputElement>) {
    const { name, value } = e.target
    setDeleteForm((c) => ({ ...c, [name]: value }))
    setDeleteErrors((c) => ({ ...c, [name]: '' }))
  }

  async function handlePasswordSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const requireCurrentPassword = currentUser?.hasPassword !== false
    const errors = validatePasswordForm(passwordForm, t, requireCurrentPassword)
    if (Object.keys(errors).length > 0) {
      setPasswordErrors(errors)
      pushToast(t('toastPwdInvalid'), 'error')
      return
    }
    try {
      setIsChangingPassword(true)
      setPasswordErrors({})
      const res = await changePassword(passwordForm)
      setPasswordForm(initialPasswordForm)
      if (res.user) {
        onUserChange(res.user)
      }
      pushToast(res.message || t('toastPwdChanged'), 'info')
    } catch (err) {
      if (err instanceof ApiRequestError && err.errors) {
        setPasswordErrors(err.errors as Partial<Record<keyof ChangePasswordPayload, string>>)
      }
      pushToast(err instanceof Error ? err.message : t('toastPwdErr'), 'error')
    } finally {
      setIsChangingPassword(false)
    }
  }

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
    if (!await syncNotificationPreference({ soundEnabled: enabled })) return
    pushToast(
      enabled
        ? t('toastSoundOn', { defaultValue: 'Đã bật âm thanh thông báo.' })
        : t('toastSoundOff', { defaultValue: 'Đã tắt âm thanh thông báo.' }),
      'info',
    )
  }

  async function handleToggleHidePreview(enabled: boolean) {
    if (!await syncNotificationPreference({ hidePreviewOnLockScreen: enabled })) return
    pushToast(
      enabled
        ? t('toastHidePreviewOn', { defaultValue: 'Đã ẩn nội dung xem trước khi gửi thông báo.' })
        : t('toastHidePreviewOff', { defaultValue: 'Đã hiện nội dung xem trước trong thông báo.' }),
      'info',
    )
  }

  async function handleToggleDnd(enabled: boolean) {
    if (!await syncNotificationPreference({ doNotDisturb: enabled })) return
    pushToast(
      enabled
        ? t('toastDndOn', { defaultValue: 'Đã bật chế độ Không làm phiền.' })
        : t('toastDndOff', { defaultValue: 'Đã tắt chế độ Không làm phiền.' }),
      'info',
    )
  }

  async function handlePrivacyChange(
    key: 'showActivityStatus' | 'showTypingIndicator' | 'showReadReceipts' | 'showPhone' | 'showAddress' |
         'showGender' | 'showBirthDate' | 'showBio' | 'showStatusMessage',
    value: boolean,
  ) {
    const setters: Record<typeof key, (v: boolean) => void> = {
      showActivityStatus: setShowActivityStatus,
      showTypingIndicator: setShowTypingIndicator,
      showReadReceipts: setShowReadReceipts,
      showPhone: setShowPhone,
      showAddress: setShowAddress,
      showGender: setShowGender,
      showBirthDate: setShowBirthDate,
      showBio: setShowBio,
      showStatusMessage: setShowStatusMessage,
    }
    setters[key](value)

    const payload = {
      [key]: value,
    }

    try {
      setIsSavingPrivacy(true)
      const res = await updatePrivacy(payload)
      onUserChange(res.user)
      pushToast(res.message || t('toastPrivacySaved'), 'info')
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('toastPrivacyErr'), 'error')
      setters[key](!value)
    } finally {
      setIsSavingPrivacy(false)
    }
  }

  async function handleDeactivateAccountSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const errors = validateDeactivateForm(deactivateForm, t, currentUser?.hasPassword !== false)
    if (Object.keys(errors).length > 0) {
      setDeactivateErrors(errors)
      pushToast(
        errors.password ||
          t('toastDeactivateInvalid', { defaultValue: 'Vui lòng kiểm tra lại thông tin vô hiệu hóa tài khoản!' }),
        'error',
      )
      return
    }
    setConfirmDialog({
      title: t('deactivateDialogTitle'),
      description: t('deactivateDialogDesc'),
      confirmLabel: t('deactivateBtn'),
      tone: 'danger',
      onConfirm: deactivateCurrentAccount,
    })
  }

  async function deactivateCurrentAccount() {
    try {
      setIsDeactivatingAccount(true)
      setDeactivateErrors({})
      await deactivateAccount(deactivateForm)
      onAccountDeactivated?.()
    } catch (err) {
      if (err instanceof ApiRequestError && err.errors) {
        setDeactivateErrors(err.errors as Partial<Record<keyof DeactivateAccountPayload, string>>)
      }
      pushToast(err instanceof Error ? err.message : t('api.error'), 'error')
    } finally {
      setIsDeactivatingAccount(false)
    }
  }

  async function handleDeleteAccountSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const errors = validateDeleteForm(deleteForm, t, currentUser?.hasPassword !== false)
    if (Object.keys(errors).length > 0) {
      setDeleteErrors(errors)
      pushToast(t('toastDeleteInvalid'), 'error')
      return
    }
    setConfirmDialog({
      title: t('delDialogTitle'),
      description: t('delDialogDesc'),
      confirmLabel: t('deleteBtn'),
      tone: 'danger',
      onConfirm: deleteCurrentAccount,
    })
  }

  async function deleteCurrentAccount() {
    try {
      setIsDeletingAccount(true)
      setDeleteErrors({})
      await deleteAccount(deleteForm)
      onAccountDeleted()
    } catch (err) {
      if (err instanceof ApiRequestError && err.errors) {
        setDeleteErrors(err.errors as Partial<Record<keyof DeleteAccountPayload, string>>)
      }
      pushToast(err instanceof Error ? err.message : t('toastDeleteErr'), 'error')
    } finally {
      setIsDeletingAccount(false)
    }
  }

  function confirmRevokeSession(session: UserSession) {
    setConfirmDialog({
      title: session.isCurrent ? t('revokeCurrentTitle') : t('revokeOtherTitle'),
      description: session.isCurrent ? t('revokeCurrentDesc') : t('revokeOtherDesc'),
      confirmLabel: session.isCurrent ? t('revokeCurrentBtn') : t('revokeOtherBtn'),
      tone: 'danger',
      onConfirm: () => revokeOneSession(session.id),
    })
  }

  function confirmRevokeOtherSessions() {
    setConfirmDialog({
      title: t('revokeAllTitle'),
      description: t('revokeAllDesc'),
      confirmLabel: t('revokeAllBtn'),
      tone: 'danger',
      onConfirm: revokeAllOtherSessions,
    })
  }

  async function revokeOneSession(sessionId: string) {
    try {
      setRevokingSessionId(sessionId)
      const res = await revokeSession(sessionId)
      if (res.revokedCurrentSession) {
        pushToast(t('toastRevokeCurrent'), 'info')
        if (onSessionRevoked) {
          onSessionRevoked()
        } else {
          onLogout?.()
        }
        return
      }
      pushToast(res.message || t('toastRevokeSuccess'), 'info')
      await loadSessions()
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('toastRevokeErr'), 'error')
    } finally {
      setRevokingSessionId(null)
    }
  }

  async function revokeAllOtherSessions() {
    try {
      setIsRevokingOtherSessions(true)
      const res = await revokeOtherSessions()
      pushToast(res.message || t('toastRevokeAllSuccess'), 'info')
      await loadSessions()
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('toastRevokeAllErr'), 'error')
    } finally {
      setIsRevokingOtherSessions(false)
    }
  }

  async function handleConfirmDialog() {
    if (!confirmDialog || isDeletingAccount || isDeactivatingAccount) return
    await confirmDialog.onConfirm()
    setConfirmDialog(null)
  }

  return {
    activeSection,
    activeSessions,
    allowCamera,
    allowMicrophone,
    browserPushPermission,
    confirmDialog,
    confirmRevokeOtherSessions,
    confirmRevokeSession,
    cooldownIntervalRef,
    currentSession,
    deactivateErrors,
    deactivateForm,
    deleteCurrentAccount,
    deleteErrors,
    deleteForm,
    expandedSessionHeight,
    expandedSessionItems,
    expandedSessionsRef,
    handleAllowCameraChange,
    handleAllowMicrophoneChange,
    handleConfirmDialog,
    handleDeactivateAccountSubmit,
    handleDeactivateFieldChange,
    handleDeleteAccountSubmit,
    handleDeleteFieldChange,
    handlePasswordFieldChange,
    handlePasswordSubmit,
    handlePrivacyChange,
    handleToggleSessionHistory,
    handleToggleDnd,
    handleToggleHidePreview,
    handleToggleSound,
    handleToggleWebPush,
    hiddenSessionCount,
    highlightedSection,
    historySessions,
    i18n,
    isChangingPassword,
    isDeactivatingAccount,
    isDeletingAccount,
    isLoadingSessions,
    isRevokingOtherSessions,
    isSavingPrivacy,
    isUpdatingPushPref,
    loadSessions,
    navRef,
    notificationPrefs,
    otherRecentSessions,
    pageRef,
    passwordErrors,
    passwordForm,
    refreshCooldown,
    renderExpandedSessions,
    revokeAllOtherSessions,
    revokeOneSession,
    revokingSessionId,
    scrollToSection,
    sessionItems,
    sessionSummaryParts,
    sessions,
    setActiveSection,
    setAllowCamera,
    setAllowMicrophone,
    setConfirmDialog,
    setDeleteErrors,
    setDeleteForm,
    setExpandedSessionHeight,
    setIsChangingPassword,
    setIsDeletingAccount,
    setIsLoadingSessions,
    setIsRevokingOtherSessions,
    setIsSavingPrivacy,
    setPasswordErrors,
    setPasswordForm,
    setRefreshCooldown,
    setRenderExpandedSessions,
    setRevokingSessionId,
    setSessions,
    setShowActivityStatus,
    setShowAddress,
    setShowAllSessions,
    setShowBio,
    setShowBirthDate,
    setShowGender,
    setShowPhone,
    setShowReadReceipts,
    setShowStatusMessage,
    setShowTypingIndicator,
    showActivityStatus,
    showAddress,
    showAllSessions,
    showBio,
    showBirthDate,
    showGender,
    showPhone,
    showReadReceipts,
    showStatusMessage,
    showTypingIndicator,
    sortedSessions,
    startRefreshCooldown,
    t
  }
}
