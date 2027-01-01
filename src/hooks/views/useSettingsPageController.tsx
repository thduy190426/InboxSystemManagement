import type { ChangeEvent, FormEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import {
  changePassword,
  deactivateAccount,
  deleteAccount,
  updatePrivacy,
  type ChangePasswordPayload,
  type DeactivateAccountPayload,
  type DeleteAccountPayload,
} from '../../services/api/userApi'
import { type ConfirmDialogState } from '../../components/ui/ConfirmDialog'
import { useTranslation } from 'react-i18next'
import { ApiRequestError } from '../../services/api/apiClient'
import {
  initialDeactivateForm,
  initialDeleteForm,
  initialPasswordForm,
  SETTINGS_SECTION_IDS,
  validateDeactivateForm,
  validateDeleteForm,
  validatePasswordForm,
} from '../../utils/settingsValidation'
import { useSettingsNotifications } from './useSettingsNotifications'
import { useSettingsSessions } from './useSettingsSessions'

export { SETTINGS_SECTION_IDS }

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
  const [isDeactivatingAccount, setIsDeactivatingAccount] = useState(false)
  const [isDeletingAccount, setIsDeletingAccount] = useState(false)
  const [selectedDangerAction, setSelectedDangerAction] = useState<'deactivate' | 'delete' | null>(null)
  const selectedDangerActionRef = useRef<'deactivate' | 'delete' | null>(null)
  selectedDangerActionRef.current = selectedDangerAction
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [passwordForm, setPasswordForm] = useState<ChangePasswordPayload>(initialPasswordForm)
  const [deactivateForm, setDeactivateForm] = useState<DeactivateAccountPayload>(initialDeactivateForm)
  const [deleteForm, setDeleteForm] = useState<DeleteAccountPayload>(initialDeleteForm)
  const [passwordErrors, setPasswordErrors] = useState<Partial<Record<keyof ChangePasswordPayload, string>>>({})
  const [deactivateErrors, setDeactivateErrors] = useState<Partial<Record<keyof DeactivateAccountPayload, string>>>({})
  const [deleteErrors, setDeleteErrors] = useState<Partial<Record<keyof DeleteAccountPayload, string>>>({})

  const [showActivityStatus, setShowActivityStatus] = useState(currentUser?.showActivityStatus ?? true)
  const [showTypingIndicator, setShowTypingIndicator] = useState(currentUser?.showTypingIndicator ?? true)
  const [showReadReceipts, setShowReadReceipts] = useState(currentUser?.showReadReceipts ?? true)
  const [allowPostTagging, setAllowPostTagging] = useState(currentUser?.allowPostTagging ?? true)
  const [reviewTaggedPosts, setReviewTaggedPosts] = useState(currentUser?.reviewTaggedPosts ?? false)
  const [showPhone, setShowPhone] = useState(currentUser?.showPhone ?? false)
  const [showAddress, setShowAddress] = useState(currentUser?.showAddress ?? false)
  const [showGender, setShowGender] = useState(currentUser?.showGender ?? true)
  const [showBirthDate, setShowBirthDate] = useState(currentUser?.showBirthDate ?? false)
  const [showBio, setShowBio] = useState(currentUser?.showBio ?? true)
  const [showStatusMessage, setShowStatusMessage] = useState(currentUser?.showStatusMessage ?? true)

  const notificationSettings = useSettingsNotifications({ t, pushToast })
  const sessionSettings = useSettingsSessions({
    t,
    pushToast,
    setConfirmDialog,
    onSessionRevoked,
    onLogout,
  })

  const [activeSection, setActiveSection] = useState<string>('subscription')
  const [highlightedSection, setHighlightedSection] = useState<string | null>(null)
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({})
  const pageRef = useRef<HTMLElement | null>(null)

  function toggleSectionExpanded(id: string) {
    setExpandedSections((prev) => ({
      ...prev,
      [id]: !prev[id],
    }))
  }

  function expandSection(id: string) {
    setExpandedSections((prev) => (prev[id] ? prev : { ...prev, [id]: true }))
  }
  const navRef = useRef<HTMLElement | null>(null)
  const isProgrammaticScrollRef = useRef(false)
  const scrollReleaseTimerRef = useRef<number | null>(null)
  const highlightTimerRef = useRef<number | null>(null)

  function getStickyScrollOffset() {
    if (typeof window !== 'undefined' && window.innerWidth <= 1024 && navRef.current) {
      return navRef.current.offsetHeight + 28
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
        const preferredLifecycleId =
          selectedDangerActionRef.current === 'deactivate'
            ? 'deactivate-account'
            : selectedDangerActionRef.current === 'delete'
              ? 'delete-account'
              : null
        if (preferredLifecycleId && document.getElementById(preferredLifecycleId)) {
          setActiveSection(preferredLifecycleId)
          return
        }
        const lastExisting = [...SETTINGS_SECTION_IDS].reverse().find((id) => document.getElementById(id))
        if (lastExisting) {
          setActiveSection(lastExisting)
          return
        }
      }

      const stickyOffset = getStickyScrollOffset()
      const probeLine = scrollTop + stickyOffset + Math.min(120, container.clientHeight * 0.18)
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

      // Both lifecycle option cards sit side-by-side in the same section; keep the selected option active.
      if (
        (currentId === 'deactivate-account' || currentId === 'delete-account') &&
        selectedDangerActionRef.current
      ) {
        currentId =
          selectedDangerActionRef.current === 'deactivate' ? 'deactivate-account' : 'delete-account'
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

    let resizeObserver: ResizeObserver | null = null
    const mainContent = container.querySelector('.sp-main')
    if (typeof ResizeObserver !== 'undefined' && mainContent) {
      resizeObserver = new ResizeObserver(() => {
        if (!isProgrammaticScrollRef.current && rafId === null) {
          rafId = window.requestAnimationFrame(() => {
            rafId = null
            computeActiveSection()
          })
        }
      })
      resizeObserver.observe(mainContent)
    }

    computeActiveSection()

    return () => {
      container.removeEventListener('scroll', handleScroll)
      container.removeEventListener('wheel', handleUserInterrupt)
      container.removeEventListener('touchstart', handleUserInterrupt)
      container.removeEventListener('keydown', handleUserInterrupt)
      window.removeEventListener('resize', handleScroll)
      resizeObserver?.disconnect()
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

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth'

    if (navEl.scrollWidth > navEl.clientWidth + 4) {
      const targetLeft = activeBtn.offsetLeft - (navEl.clientWidth - activeBtn.offsetWidth) / 2
      navEl.scrollTo({
        left: Math.max(0, targetLeft),
        behavior,
      })
    }

    if (navEl.scrollHeight > navEl.clientHeight + 4) {
      const btnTop = activeBtn.offsetTop
      const btnBottom = btnTop + activeBtn.offsetHeight
      const viewTop = navEl.scrollTop + 12
      const viewBottom = navEl.scrollTop + navEl.clientHeight - 12
      if (btnTop < viewTop || btnBottom > viewBottom) {
        const targetTop = btnTop - (navEl.clientHeight - activeBtn.offsetHeight) / 2
        navEl.scrollTo({
          top: Math.max(0, targetTop),
          behavior,
        })
      }
    }
  }, [activeSection])

  function scrollToSection(id: string) {
    setActiveSection(id)
    expandSection(id)
    if (id === 'deactivate-account') {
      selectedDangerActionRef.current = 'deactivate'
      setSelectedDangerAction('deactivate')
      setDeactivateErrors({})
      setDeleteErrors({})
    } else if (id === 'delete-account') {
      selectedDangerActionRef.current = 'delete'
      setSelectedDangerAction('delete')
      setDeactivateErrors({})
      setDeleteErrors({})
    }
    setHighlightedSection(id)
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current)
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedSection((prev) => (prev === id ? null : prev))
    }, 1500)

    const target = document.getElementById(id)
    if (!target) return

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const scrollBehavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth'

    const container = pageRef.current
    isProgrammaticScrollRef.current = true
    if (scrollReleaseTimerRef.current) {
      window.clearTimeout(scrollReleaseTimerRef.current)
    }
    scrollReleaseTimerRef.current = window.setTimeout(() => {
      isProgrammaticScrollRef.current = false
      scrollReleaseTimerRef.current = null
    }, 950)

    const performScroll = () => {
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
          behavior: scrollBehavior,
        })
      } else {
        target.scrollIntoView({ behavior: scrollBehavior, block: 'start' })
      }
    }

    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(performScroll)
    } else {
      performScroll()
    }
  }

  useEffect(() => {
    const syncSectionFromUrl = () => {
      const targetSection = new URLSearchParams(window.location.search).get('section')?.trim()
      if (targetSection && (SETTINGS_SECTION_IDS as readonly string[]).includes(targetSection)) {
        window.requestAnimationFrame(() => scrollToSection(targetSection))
      }
    }
    const timer = window.setTimeout(syncSectionFromUrl, 120)
    window.addEventListener('popstate', syncSectionFromUrl)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('popstate', syncSectionFromUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    setShowActivityStatus(currentUser?.showActivityStatus ?? true)
    setShowTypingIndicator(currentUser?.showTypingIndicator ?? true)
    setShowReadReceipts(currentUser?.showReadReceipts ?? true)
    setAllowPostTagging(currentUser?.allowPostTagging ?? true)
    setReviewTaggedPosts(currentUser?.reviewTaggedPosts ?? false)
    setShowPhone(currentUser?.showPhone ?? false)
    setShowAddress(currentUser?.showAddress ?? false)
    setShowGender(currentUser?.showGender ?? true)
    setShowBirthDate(currentUser?.showBirthDate ?? false)
    setShowBio(currentUser?.showBio ?? true)
    setShowStatusMessage(currentUser?.showStatusMessage ?? true)
  }, [
    currentUser?.showActivityStatus, currentUser?.showTypingIndicator, currentUser?.showReadReceipts,
    currentUser?.allowPostTagging, currentUser?.reviewTaggedPosts,
    currentUser?.showPhone, currentUser?.showAddress, currentUser?.showGender,
    currentUser?.showBirthDate, currentUser?.showBio, currentUser?.showStatusMessage,
  ])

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
      pushToast(t('toastPwdChanged'), 'info')
    } catch (err) {
      if (err instanceof ApiRequestError && err.errors) {
        setPasswordErrors(err.errors as Partial<Record<keyof ChangePasswordPayload, string>>)
      }
      pushToast(err instanceof Error ? err.message : t('toastPwdErr'), 'error')
    } finally {
      setIsChangingPassword(false)
    }
  }

  async function handlePrivacyChange(
    key: 'showActivityStatus' | 'showTypingIndicator' | 'showReadReceipts' | 'allowPostTagging' | 'reviewTaggedPosts' |
         'showPhone' | 'showAddress' | 'showGender' | 'showBirthDate' | 'showBio' | 'showStatusMessage',
    value: boolean,
  ) {
    const setters: Record<typeof key, (v: boolean) => void> = {
      showActivityStatus: setShowActivityStatus,
      showTypingIndicator: setShowTypingIndicator,
      showReadReceipts: setShowReadReceipts,
      allowPostTagging: setAllowPostTagging,
      reviewTaggedPosts: setReviewTaggedPosts,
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
      pushToast(t('toastPrivacySaved'), 'info')
    } catch {
      pushToast(t('toastPrivacyErr'), 'error')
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
          t('toastDeactivateInvalid', { defaultValue: 'Vui lòng kiểm tra lại thông tin vô hiệu hóa tài khoản' }),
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
      title: t('lifecycleDeleteDialogTitle', { defaultValue: 'Xác nhận lên lịch xóa tài khoản' }),
      description: t('lifecycleDeleteDialogDesc', {
        defaultValue:
          'Tài khoản sẽ bị ẩn ngay lập tức, đăng xuất khỏi mọi thiết bị và lên lịch xóa vĩnh viễn sau 30 ngày. Bạn có thể đăng nhập lại trước hạn để hủy yêu cầu xóa.',
      }),
      confirmLabel: t('lifecycleDeleteConfirmBtn', { defaultValue: 'Lên lịch xóa tài khoản' }),
      tone: 'danger',
      onConfirm: deleteCurrentAccount,
    })
  }

  async function deleteCurrentAccount() {
    try {
      setIsDeletingAccount(true)
      setDeleteErrors({})
      const res = await deleteAccount(deleteForm)
      onAccountDeleted(res.deletionScheduledAt ?? null)
    } catch (err) {
      if (err instanceof ApiRequestError && err.errors) {
        setDeleteErrors(err.errors as Partial<Record<keyof DeleteAccountPayload, string>>)
      }
      pushToast(err instanceof Error ? err.message : t('toastDeleteErr'), 'error')
    } finally {
      setIsDeletingAccount(false)
    }
  }

  async function handleConfirmDialog() {
    if (!confirmDialog || isDeletingAccount || isDeactivatingAccount) return
    await confirmDialog.onConfirm()
    setConfirmDialog(null)
  }

  return {
    ...notificationSettings,
    ...sessionSettings,
    activeSection,
    confirmDialog,
    deactivateErrors,
    deactivateForm,
    deleteCurrentAccount,
    deleteErrors,
    deleteForm,
    expandSection,
    expandedSections,
    toggleSectionExpanded,
    handleConfirmDialog,
    handleDeactivateAccountSubmit,
    handleDeactivateFieldChange,
    handleDeleteAccountSubmit,
    handleDeleteFieldChange,
    handlePasswordFieldChange,
    handlePasswordSubmit,
    handlePrivacyChange,
    highlightedSection,
    i18n,
    isChangingPassword,
    isDeactivatingAccount,
    isDeletingAccount,
    isSavingPrivacy,
    navRef,
    pageRef,
    passwordErrors,
    passwordForm,
    scrollToSection,
    setActiveSection,
    setConfirmDialog,
    setDeactivateErrors,
    setDeactivateForm,
    setDeleteErrors,
    setDeleteForm,
    selectedDangerAction,
    setSelectedDangerAction,
    setIsChangingPassword,
    setIsDeletingAccount,
    setIsSavingPrivacy,
    setPasswordErrors,
    setPasswordForm,
    setShowActivityStatus,
    setShowAddress,
    setShowBio,
    setShowBirthDate,
    setShowGender,
    setShowPhone,
    setShowReadReceipts,
    setShowStatusMessage,
    setShowTypingIndicator,
    showActivityStatus,
    showAddress,
    showBio,
    showBirthDate,
    showGender,
    showPhone,
    showReadReceipts,
    allowPostTagging,
    reviewTaggedPosts,
    showStatusMessage,
    showTypingIndicator,
    t,
  }
}
