import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Laptop,
  ListFilter,
  Loader2,
  Lock,
  Mail,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react'
import {
  acknowledgeLoginActivity,
  confirmLoginActivity,
  fetchLoginActivity,
  fetchTrustedDevices,
  rejectLoginActivity,
  requestSecurityReauthOtp,
  revokeTrustedDevice,
  type LoginActivityEvent,
  type LoginActivityFilter,
  type LoginActivityReason,
  type LoginActivitySummary,
  type SecurityReauthMethod,
  type TrustedDevice,
} from '../../services/api/loginSecurityApi'
import { getRealtimeSocket } from '../../services/realtime/realtime'
import { getErrorMessage } from '../../utils/errorMessage'
import { Card, formatDateTime } from './SettingsPrimitives'

type LoginActivitySectionProps = {
  isHighlighted: boolean
  onJumpToSection?: (sectionId: string) => void
  onSessionRevoked?: () => void
  onOpenRecovery?: () => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
  lng?: string
  t: any
}

type PendingModalAction = {
  mode: 'confirm' | 'reject'
  event: LoginActivityEvent
}

const INITIAL_VISIBLE_EVENTS = 3
const MODAL_EXIT_MS = 190

const DEFAULT_SUMMARY: LoginActivitySummary = {
  pendingCount: 0,
  trustedDevicesCount: 0,
  twoFactorEnabled: false,
  hasPassword: true,
  emailVerified: false,
  verificationMethods: ['password'],
}

export function LoginActivitySection({
  isHighlighted,
  onJumpToSection,
  onSessionRevoked,
  onOpenRecovery,
  pushToast,
  lng,
  t,
}: LoginActivitySectionProps) {
  const [filter, setFilter] = useState<LoginActivityFilter>('anomalies')
  const [events, setEvents] = useState<LoginActivityEvent[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [summary, setSummary] = useState<LoginActivitySummary>(DEFAULT_SUMMARY)
  const [trustedDevices, setTrustedDevices] = useState<TrustedDevice[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [revokingDeviceId, setRevokingDeviceId] = useState<string | null>(null)
  const [busyAckId, setBusyAckId] = useState<string | null>(null)
  const [guidanceBanner, setGuidanceBanner] = useState<{
    tone: 'warning' | 'info'
    message: string
    shouldEnable2FA: boolean
    recoveryPath?: string
  } | null>(null)

  const [modalAction, setModalAction] = useState<PendingModalAction | null>(null)
  const [isModalClosing, setIsModalClosing] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const closeModalTimerRef = useRef<number | null>(null)
  const [selectedMethod, setSelectedMethod] = useState<SecurityReauthMethod>('password')
  const [verifyValue, setVerifyValue] = useState('')
  const [rememberDevice, setRememberDevice] = useState(true)
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const [isSubmittingModal, setIsSubmittingModal] = useState(false)
  const [isSendingOtp, setIsSendingOtp] = useState(false)
  const [otpCooldown, setOtpCooldown] = useState(0)
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null)

  const loadData = useCallback(async (activeFilter: LoginActivityFilter, offset = 0, append = false) => {
    if (append) setIsLoadingMore(true)
    else setIsLoading(true)
    try {
      const [activityRes, devicesRes] = await Promise.all([
        fetchLoginActivity({ limit: 15, offset, filter: activeFilter }),
        append ? Promise.resolve(null) : fetchTrustedDevices().catch(() => null),
      ])
      setEvents((prev) => {
        if (!append) return activityRes.events
        const seen = new Set(prev.map((item) => item.id))
        return [...prev, ...activityRes.events.filter((item) => !seen.has(item.id))]
      })
      if (append) {
        setIsExpanded(true)
      }
      setHasMore(Boolean(activityRes.hasMore))
      setSummary(activityRes.summary)
      if (devicesRes) {
        setTrustedDevices(devicesRes.devices)
      }
    } catch (error) {
      pushToast(getErrorMessage(error, t('loginActivity.loadError', { defaultValue: 'Không thể tải hoạt động đăng nhập' })), 'error')
    } finally {
      setIsLoading(false)
      setIsLoadingMore(false)
    }
  }, [pushToast, t])

  useEffect(() => {
    setIsExpanded(false)
    void loadData(filter, 0, false)
  }, [filter, loadData])

  useEffect(() => {
    const socket = getRealtimeSocket()
    if (!socket) return
    const handleChanged = () => {
      void loadData(filter, 0, false)
    }
    socket.on('security:login-activity-changed', handleChanged)
    return () => {
      socket.off('security:login-activity-changed', handleChanged)
    }
  }, [filter, loadData])

  useEffect(() => {
    if (otpCooldown <= 0) return
    const timer = window.setInterval(() => {
      setOtpCooldown((prev) => Math.max(0, prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [otpCooldown])

  const closeActionModal = useCallback(() => {
    if (closeModalTimerRef.current !== null || isSubmittingModal) return
    setIsModalClosing(true)
    closeModalTimerRef.current = window.setTimeout(() => {
      closeModalTimerRef.current = null
      setModalAction(null)
      setIsModalClosing(false)
    }, MODAL_EXIT_MS)
  }, [isSubmittingModal])

  useEffect(() => {
    return () => {
      if (closeModalTimerRef.current !== null) {
        window.clearTimeout(closeModalTimerRef.current)
        closeModalTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (!modalAction || isModalClosing) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmittingModal) {
        closeActionModal()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [modalAction, isModalClosing, isSubmittingModal, closeActionModal])

  function openActionModal(mode: 'confirm' | 'reject', event: LoginActivityEvent) {
    if (closeModalTimerRef.current !== null) {
      window.clearTimeout(closeModalTimerRef.current)
      closeModalTimerRef.current = null
    }
    const methods = summary.verificationMethods.length ? summary.verificationMethods : (['password'] as SecurityReauthMethod[])
    setSelectedMethod(methods[0])
    setVerifyValue('')
    setVerifyError(null)
    setShowPassword(false)
    setRememberDevice(true)
    setDevOtpHint(null)
    setIsModalClosing(false)
    setModalAction({ mode, event })
  }

  async function handleSendOtp() {
    if (isSendingOtp || otpCooldown > 0) return
    setIsSendingOtp(true)
    setVerifyError(null)
    try {
      const res = await requestSecurityReauthOtp()
      setOtpCooldown(res.resendCooldownSeconds || 60)
      if (res.devCode) setDevOtpHint(res.devCode)
      pushToast(res.message, 'info')
    } catch (error) {
      setVerifyError(getErrorMessage(error, t('loginActivity.otpSendError', { defaultValue: 'Không thể gửi mã xác minh' })))
    } finally {
      setIsSendingOtp(false)
    }
  }

  async function handleSubmitModal(e: React.FormEvent) {
    e.preventDefault()
    if (!modalAction || isSubmittingModal) return
    const trimmed = verifyValue.trim()
    if (!trimmed) {
      setVerifyError(t('loginActivity.verifyRequired', { defaultValue: 'Vui lòng nhập thông tin xác minh' }))
      return
    }

    setIsSubmittingModal(true)
    setVerifyError(null)
    try {
      if (modalAction.mode === 'confirm') {
        const res = await confirmLoginActivity(modalAction.event.id, {
          rememberDevice,
          verification: { method: selectedMethod, value: trimmed },
        })
        pushToast(res.message, 'info')
        setIsModalClosing(true)
        closeModalTimerRef.current = window.setTimeout(() => {
          closeModalTimerRef.current = null
          setModalAction(null)
          setIsModalClosing(false)
        }, MODAL_EXIT_MS)
        await loadData(filter, 0, false)
      } else {
        const res = await rejectLoginActivity(modalAction.event.id, {
          verification: { method: selectedMethod, value: trimmed },
        })
        pushToast(res.message, 'info')
        setIsModalClosing(true)
        closeModalTimerRef.current = window.setTimeout(() => {
          closeModalTimerRef.current = null
          setModalAction(null)
          setIsModalClosing(false)
        }, MODAL_EXIT_MS)
        setGuidanceBanner({
          tone: 'warning',
          message: res.message,
          shouldEnable2FA: Boolean(res.guidance?.shouldEnable2FA),
        })
        if (res.revokedCurrentSession && onSessionRevoked) {
          onSessionRevoked()
          return
        }
        await loadData(filter, 0, false)
      }
    } catch (error) {
      setVerifyError(getErrorMessage(error, t('loginActivity.actionError', { defaultValue: 'Xác minh không thành công. Vui lòng thử lại.' })))
    } finally {
      setIsSubmittingModal(false)
    }
  }

  async function handleAcknowledge(event: LoginActivityEvent) {
    if (busyAckId) return
    setBusyAckId(event.id)
    try {
      const res = await acknowledgeLoginActivity(event.id)
      pushToast(res.message, 'info')
      setGuidanceBanner({
        tone: 'info',
        message: res.message,
        shouldEnable2FA: Boolean(res.guidance?.shouldEnable2FA),
        recoveryPath: res.guidance?.recoveryPath,
      })
      await loadData(filter, 0, false)
    } catch (error) {
      pushToast(getErrorMessage(error, t('loginActivity.actionError', { defaultValue: 'Không thể xử lý sự kiện' })), 'error')
    } finally {
      setBusyAckId(null)
    }
  }

  async function handleRevokeTrustedDevice(deviceId: string) {
    if (revokingDeviceId) return
    setRevokingDeviceId(deviceId)
    try {
      const res = await revokeTrustedDevice(deviceId)
      pushToast(res.message, 'info')
      setTrustedDevices((prev) => prev.filter((item) => item.id !== deviceId))
      setSummary((prev) => ({ ...prev, trustedDevicesCount: Math.max(0, prev.trustedDevicesCount - 1) }))
    } catch (error) {
      pushToast(getErrorMessage(error, t('loginActivity.revokeDeviceError', { defaultValue: 'Không thể bỏ ghi nhớ thiết bị' })), 'error')
    } finally {
      setRevokingDeviceId(null)
    }
  }

  function handleOpenRecovery() {
    try {
      window.sessionStorage.setItem('post_logout_auth_screen', 'forgot-password')
    } catch {
      // ignore storage errors
    }
    if (onOpenRecovery) {
      onOpenRecovery()
    } else {
      window.history.pushState(null, '', '/forgot-password')
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
  }

  function renderReasonLabel(reason: LoginActivityReason) {
    const map: Record<LoginActivityReason, string> = {
      new_device: t('loginActivity.reasons.newDevice', { defaultValue: 'Thiết bị/trình duyệt mới' }),
      new_location: t('loginActivity.reasons.newLocation', { defaultValue: 'Vị trí mới' }),
      failed_threshold: t('loginActivity.reasons.failedThreshold', { defaultValue: 'Nhiều lần thử sai' }),
      two_factor_failed: t('loginActivity.reasons.twoFactorFailed', { defaultValue: 'Sai mã 2FA' }),
      success_after_failures: t('loginActivity.reasons.successAfterFailures', { defaultValue: 'Thành công sau nhiều lần sai' }),
      high_success_frequency: t('loginActivity.reasons.highSuccessFrequency', { defaultValue: 'Đăng nhập dày đặc' }),
    }
    return map[reason] || reason
  }

  function renderOutcomeLabel(outcome: LoginActivityEvent['outcome']) {
    if (outcome === 'success') return t('loginActivity.outcomes.success', { defaultValue: 'Thành công' })
    if (outcome === 'failed_password') return t('loginActivity.outcomes.failedPassword', { defaultValue: 'Sai mật khẩu' })
    if (outcome === 'failed_2fa') return t('loginActivity.outcomes.failed2fa', { defaultValue: 'Thất bại 2FA' })
    return t('loginActivity.outcomes.blocked', { defaultValue: 'Bị chặn' })
  }

  function renderStatusLabel(status: LoginActivityEvent['resolutionStatus']) {
    if (status === 'pending') return t('loginActivity.statuses.pending', { defaultValue: 'Chờ xác nhận' })
    if (status === 'confirmed') return t('loginActivity.statuses.confirmed', { defaultValue: 'Đã xác nhận (Đây là tôi)' })
    if (status === 'rejected') return t('loginActivity.statuses.rejected', { defaultValue: 'Đã thu hồi (Không phải tôi)' })
    if (status === 'acknowledged') return t('loginActivity.statuses.acknowledged', { defaultValue: 'Đã xem & ghi nhận' })
    return t('loginActivity.statuses.normal', { defaultValue: 'Bình thường' })
  }

  function renderSeverityLabel(severity: LoginActivityEvent['severity']) {
    if (severity === 'critical') return t('loginActivity.severity.critical', { defaultValue: 'Ưu tiên cao' })
    if (severity === 'high') return t('loginActivity.severity.high', { defaultValue: 'Cảnh báo cao' })
    if (severity === 'warning') return t('loginActivity.severity.warning', { defaultValue: 'Cảnh báo' })
    return t('loginActivity.severity.info', { defaultValue: 'Thông tin' })
  }

  const methods = summary.verificationMethods.length ? summary.verificationMethods : (['password'] as SecurityReauthMethod[])
  const visibleEvents = events.slice(0, INITIAL_VISIBLE_EVENTS)
  const extraEvents = events.slice(INITIAL_VISIBLE_EVENTS)
  const hiddenCount = extraEvents.length
  const hasCollapsibleEvents = hiddenCount > 0

  function renderEventItem(event: LoginActivityEvent) {
    const isMobile = /Android|iOS|iPhone|iPad/i.test(event.osName || event.deviceName || '')
    const DeviceIcon = isMobile ? Smartphone : Laptop
    const isFailedOnly = event.outcome === 'failed_password' || event.outcome === 'failed_2fa'
    const primaryReason = event.reasons[0] || null
    const extraReasons = event.reasons.slice(1)
    const headline = primaryReason
      ? renderReasonLabel(primaryReason)
      : renderOutcomeLabel(event.outcome)
    const devicePrimary = event.deviceName || [event.browserName, event.osName].filter(Boolean).join(' · ') || t('sessionUnknown', { defaultValue: 'Không xác định' })
    const deviceSecondary = [event.browserName, event.osName].filter(Boolean).join(' · ')
    const showDeviceSecondary = Boolean(
      deviceSecondary && deviceSecondary.toLowerCase() !== devicePrimary.toLowerCase(),
    )
    const locationDisplay = event.locationLabel
      ? `${event.locationLabel}${event.ipAddress ? ` · ${event.ipAddress}` : ''}`
      : event.ipAddress || t('loginActivity.locationUnknown', { defaultValue: 'Không xác định vị trí' })
    const showUrgentBadge = event.isAnomaly && (event.severity === 'critical' || event.severity === 'high')

    return (
      <article
        key={event.id}
        className={`sp-la-item is-${event.severity}${event.resolutionStatus === 'pending' ? ' is-pending' : ''}`}
      >
        <div className={`sp-la-icon is-${event.severity}`}>
          {event.outcome === 'success' ? (
            event.isAnomaly ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />
          ) : (
            <ShieldAlert size={16} />
          )}
        </div>

        <div className="sp-la-content">
          <div className="sp-la-head-row">
            <strong className="sp-la-title">{headline}</strong>
            {showUrgentBadge && (
              <span className={`sp-la-severity is-${event.severity}`}>
                {renderSeverityLabel(event.severity)}
              </span>
            )}
            {event.isCurrentSession ? (
              <span className="sp-badge sp-badge--current">{t('sessionCurrent', { defaultValue: 'Phiên này' })}</span>
            ) : event.sessionRevoked ? (
              <span className="sp-badge sp-badge--revoked">{t('sessionRevoked', { defaultValue: 'Đã thu hồi' })}</span>
            ) : event.resolutionStatus !== 'none' ? (
              <span className={`sp-la-status is-${event.resolutionStatus}`}>
                {renderStatusLabel(event.resolutionStatus)}
              </span>
            ) : null}
          </div>

          {extraReasons.length > 0 && (
            <div className="sp-la-reasons">
              {extraReasons.map((reason) => (
                <span key={reason} className="sp-la-reason-pill">
                  {renderReasonLabel(reason)}
                </span>
              ))}
            </div>
          )}

          <div className="sp-la-meta">
            <span>
              <DeviceIcon size={13} aria-hidden="true" />
              {devicePrimary}
            </span>
            {showDeviceSecondary && (
              <span>
                <Globe size={13} aria-hidden="true" />
                {deviceSecondary}
              </span>
            )}
            <span>
              <MapPin size={13} aria-hidden="true" />
              {locationDisplay}
            </span>
            <span>
              <Clock size={13} aria-hidden="true" />
              {formatDateTime(event.createdAt, t, lng)}
            </span>
            {event.attemptCount > 1 && (
              <span className="sp-la-attempts">
                <ShieldAlert size={12} aria-hidden="true" />
                {t('loginActivity.attemptsCount', { count: event.attemptCount, defaultValue: `${event.attemptCount} lần thử` })}
              </span>
            )}
          </div>
        </div>

        {event.isAnomaly && event.resolutionStatus === 'pending' && (
          <div className="sp-la-actions">
            {event.outcome === 'success' ? (
              <>
                <button
                  type="button"
                  className="sp-btn sp-btn--primary sp-btn--sm"
                  onClick={() => openActionModal('confirm', event)}
                >
                  <CheckCircle2 size={13} />
                  <span>{t('loginActivity.actions.itsMe', { defaultValue: 'Đây là tôi' })}</span>
                </button>
                <button
                  type="button"
                  className="sp-btn sp-btn--danger sp-btn--sm"
                  onClick={() => openActionModal('reject', event)}
                >
                  <ShieldX size={13} />
                  <span>{t('loginActivity.actions.notMe', { defaultValue: 'Không phải tôi' })}</span>
                </button>
              </>
            ) : isFailedOnly ? (
              <>
                <button
                  type="button"
                  className="sp-btn sp-btn--ghost sp-btn--sm"
                  disabled={busyAckId === event.id}
                  onClick={() => void handleAcknowledge(event)}
                >
                  <CheckCircle2 size={13} />
                  <span>{t('loginActivity.actions.acknowledge', { defaultValue: 'Đã xem' })}</span>
                </button>
                <button
                  type="button"
                  className="sp-btn sp-btn--ghost sp-btn--sm"
                  onClick={() => onJumpToSection?.('password')}
                >
                  <KeyRound size={13} />
                  <span>{t('loginActivity.actions.changePassword', { defaultValue: 'Đổi mật khẩu' })}</span>
                </button>
                <button type="button" className="sp-btn sp-btn--ghost sp-btn--sm" onClick={handleOpenRecovery}>
                  <Mail size={13} />
                  <span>{t('loginActivity.actions.recoverAccount', { defaultValue: 'Khôi phục' })}</span>
                </button>
              </>
            ) : null}
          </div>
        )}
      </article>
    )
  }

  return (
    <Card
      id="login-activity"
      isHighlighted={isHighlighted}
      icon={<ShieldAlert size={16} />}
      iconVariant={summary.pendingCount > 0 ? 'warning' : 'default'}
      warningBorder={summary.pendingCount > 0}
      title={t('loginActivity.title', { defaultValue: 'Hoạt động đăng nhập' })}
      description={t('loginActivity.description', {
        defaultValue: 'Theo dõi đăng nhập bất thường, thiết bị mới, vị trí mới và các lần thử sai trên tài khoản của bạn.',
      })}
    >
      <div className="sp-la-toolbar">
        <div className="sp-la-filters" role="tablist" aria-label={t('loginActivity.title', { defaultValue: 'Hoạt động đăng nhập' })}>
          {([
            { key: 'anomalies', icon: AlertTriangle, label: t('loginActivity.filters.anomalies', { defaultValue: 'Bất thường' }) },
            { key: 'pending', icon: Clock, label: t('loginActivity.filters.pending', { defaultValue: 'Chờ xác nhận' }) },
            { key: 'all', icon: ListFilter, label: t('loginActivity.filters.all', { defaultValue: 'Tất cả' }) },
          ] as { key: LoginActivityFilter; icon: typeof AlertTriangle; label: string }[]).map(({ key, icon: TabIcon, label }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={`sp-la-chip${filter === key ? ' is-active' : ''}`}
              onClick={() => setFilter(key)}
            >
              <TabIcon size={13} aria-hidden="true" />
              <span>{label}</span>
              {key === 'pending' && summary.pendingCount > 0 && (
                <span className="sp-la-chip-count">{summary.pendingCount}</span>
              )}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="sp-btn sp-btn--ghost sp-btn--sm"
          disabled={isLoading}
          onClick={() => void loadData(filter, 0, false)}
        >
          <RefreshCw size={13} className={isLoading ? 'spin' : ''} />
          <span>{t('refresh', { defaultValue: 'Làm mới' })}</span>
        </button>
      </div>

      {guidanceBanner && (
        <div className={`sp-la-guidance is-${guidanceBanner.tone}`} role="status">
          <div className="sp-la-guidance-body">
            <strong>{guidanceBanner.message}</strong>
            <div className="sp-la-guidance-links">
              <button type="button" className="sp-btn sp-btn--ghost sp-btn--sm" onClick={() => onJumpToSection?.('password')}>
                <KeyRound size={13} />
                <span>{t('loginActivity.actions.changePassword', { defaultValue: 'Đổi mật khẩu' })}</span>
              </button>
              <button type="button" className="sp-btn sp-btn--ghost sp-btn--sm" onClick={() => onJumpToSection?.('sessions')}>
                <Laptop size={13} />
                <span>{t('loginActivity.actions.reviewSessions', { defaultValue: 'Kiểm tra phiên khác' })}</span>
              </button>
              {guidanceBanner.shouldEnable2FA && (
                <button type="button" className="sp-btn sp-btn--ghost sp-btn--sm" onClick={() => onJumpToSection?.('two-factor')}>
                  <ShieldCheck size={13} />
                  <span>{t('loginActivity.actions.enable2FA', { defaultValue: 'Bật 2FA' })}</span>
                </button>
              )}
              {guidanceBanner.recoveryPath && (
                <button type="button" className="sp-btn sp-btn--ghost sp-btn--sm" onClick={handleOpenRecovery}>
                  <Mail size={13} />
                  <span>{t('loginActivity.actions.recoverAccount', { defaultValue: 'Khôi phục tài khoản' })}</span>
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            className="sp-la-guidance-close"
            aria-label={t('close', { defaultValue: 'Đóng' })}
            onClick={() => setGuidanceBanner(null)}
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div className="sp-la-list">
        {isLoading && events.length === 0 ? (
          <div className="sp-la-empty">
            <Loader2 size={18} className="spin" />
            <span>{t('loginActivity.loading', { defaultValue: 'Đang tải hoạt động đăng nhập' })}</span>
          </div>
        ) : events.length === 0 ? (
          <div className="sp-la-empty">
            <ShieldCheck size={20} />
            <span>{t('loginActivity.empty', { defaultValue: 'Chưa ghi nhận cảnh báo hay hoạt động phù hợp.' })}</span>
          </div>
        ) : (
          <>
            {visibleEvents.map(renderEventItem)}

            {hasCollapsibleEvents && (
              <div
                className={`sp-la-extra-wrap${isExpanded ? ' is-open' : ''}`}
                aria-hidden={!isExpanded}
              >
                <div className="sp-la-extra-inner">
                  <div className="sp-la-extra-list">
                    {extraEvents.map(renderEventItem)}
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {(hasCollapsibleEvents || hasMore) && (
          <div className="sp-la-more-wrap">
            {hasCollapsibleEvents && (
              <button
                type="button"
                className="sp-btn sp-btn--ghost sp-btn--sm sp-la-toggle-btn"
                aria-expanded={isExpanded}
                onClick={() => setIsExpanded((prev) => !prev)}
              >
                {isExpanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
                <span>
                  {isExpanded
                    ? t('loginActivity.collapse', { defaultValue: 'Thu gọn' })
                    : t('loginActivity.expandCount', {
                        count: hiddenCount,
                        defaultValue: `Xem thêm ${hiddenCount} hoạt động${hasMore ? '+' : ''}`,
                      })}
                </span>
              </button>
            )}
            {hasMore && (!hasCollapsibleEvents || isExpanded) && (
              <button
                type="button"
                className="sp-btn sp-btn--ghost sp-btn--sm"
                disabled={isLoadingMore}
                onClick={() => void loadData(filter, events.length, true)}
              >
                {isLoadingMore ? <Loader2 size={13} className="spin" /> : null}
                <span>{t('loginActivity.loadMore', { defaultValue: 'Tải thêm hoạt động' })}</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div className="sp-la-trusted">
        <div className="sp-la-trusted-head">
          <h3>
            <ShieldCheck size={14} />
            <span>{t('loginActivity.trustedDevicesTitle', { defaultValue: 'Thiết bị tin cậy đã xác nhận' })}</span>
            <span className="sp-la-chip-count">{trustedDevices.length}</span>
          </h3>
        </div>
        {trustedDevices.length === 0 ? (
          <p className="sp-la-trusted-empty">
            {t('loginActivity.trustedDevicesEmpty', { defaultValue: 'Chưa có thiết bị nào được đánh dấu tin cậy.' })}
          </p>
        ) : (
          <div className="sp-la-trusted-list">
            {trustedDevices.map((device) => {
              const isMobileDevice = /Android|iOS|iPhone|iPad/i.test(device.osName || device.deviceLabel || '')
              const TrustedIcon = isMobileDevice ? Smartphone : Laptop
              return (
                <div key={device.id} className="sp-la-trusted-item">
                  <div className="sp-la-trusted-icon" aria-hidden="true">
                    <TrustedIcon size={15} />
                  </div>
                  <div className="sp-la-trusted-copy">
                    <strong>{device.deviceLabel}</strong>
                    <span>
                      {[device.locationLabel, device.lastIpAddress, formatDateTime(device.lastSeenAt, t, lng)]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="sp-btn sp-btn--danger sp-btn--sm"
                    disabled={revokingDeviceId === device.id}
                    onClick={() => void handleRevokeTrustedDevice(device.id)}
                  >
                    <Trash2 size={13} />
                    <span>{t('loginActivity.actions.untrustDevice', { defaultValue: 'Bỏ tin cậy' })}</span>
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {modalAction && typeof document !== 'undefined'
        ? createPortal(
            (() => {
              const isConfirmMode = modalAction.mode === 'confirm'
              const evt = modalAction.event
              const isMobileEvt = /Android|iOS|iPhone|iPad/i.test(evt.osName || evt.deviceName || '')
              const EvtDeviceIcon = isMobileEvt ? Smartphone : Laptop
              const evtDeviceText =
                evt.deviceName ||
                [evt.browserName, evt.osName].filter(Boolean).join(' · ') ||
                t('sessionUnknown', { defaultValue: 'Không xác định' })
              const evtLocationText = evt.locationLabel
                ? `${evt.locationLabel}${evt.ipAddress ? ` · ${evt.ipAddress}` : ''}`
                : evt.ipAddress || t('loginActivity.locationUnknown', { defaultValue: 'Không xác định vị trí' })
              const VerifyIcon =
                selectedMethod === 'password'
                  ? Lock
                  : selectedMethod === 'totp'
                    ? ShieldCheck
                    : Mail

              return (
                <div
                  className={`sp-la-modal-backdrop${isModalClosing ? ' is-exiting' : ''}`}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="sp-la-modal-title"
                  onMouseDown={(e) => {
                    if (e.target === e.currentTarget && !isSubmittingModal) {
                      closeActionModal()
                    }
                  }}
                >
                  <form
                    className={`sp-la-modal${isConfirmMode ? ' is-confirm' : ' is-reject'}`}
                    onSubmit={handleSubmitModal}
                  >
                    <div className="sp-la-modal-head">
                      <div className="sp-la-modal-title-group">
                        <span
                          className={`sp-la-modal-icon${isConfirmMode ? ' is-confirm' : ' is-reject'}`}
                          aria-hidden="true"
                        >
                          {isConfirmMode ? <ShieldCheck size={20} /> : <ShieldX size={20} />}
                        </span>
                        <div>
                          <h3 id="sp-la-modal-title">
                            {isConfirmMode
                              ? t('loginActivity.modal.confirmTitle', { defaultValue: 'Xác minh để xác nhận "Đây là tôi"' })
                              : t('loginActivity.modal.rejectTitle', { defaultValue: 'Xác minh để thu hồi phiên lạ' })}
                          </h3>
                          <p className="sp-la-modal-desc">
                            {isConfirmMode
                              ? t('loginActivity.modal.confirmDesc', {
                                  defaultValue: 'Hệ thống sẽ xác nhận hoạt động, ghi nhận vùng đăng nhập và giữ nguyên cài đặt xác thực 2 bước (2FA).',
                                })
                              : t('loginActivity.modal.rejectDesc', {
                                  defaultValue: 'Hệ thống sẽ thu hồi đúng phiên lạ này, ngắt kết nối thời gian thực và bỏ ghi nhớ thiết bị.',
                                })}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="sp-la-modal-close"
                        data-modal-close="true"
                        disabled={isSubmittingModal}
                        aria-label={t('close', { defaultValue: 'Đóng' })}
                        onClick={closeActionModal}
                      >
                        <X size={17} />
                      </button>
                    </div>

                    <div className="sp-la-modal-summary">
                      <div className="sp-la-modal-summary-row">
                        <EvtDeviceIcon size={14} aria-hidden="true" />
                        <strong>{evtDeviceText}</strong>
                      </div>
                      <div className="sp-la-modal-summary-meta">
                        <span>
                          <MapPin size={13} aria-hidden="true" />
                          {evtLocationText}
                        </span>
                        <span>
                          <Clock size={13} aria-hidden="true" />
                          {formatDateTime(evt.createdAt, t, lng)}
                        </span>
                      </div>
                    </div>

                    {methods.length > 1 && (
                      <div className="sp-la-methods" role="tablist">
                        {methods.map((method) => {
                          const MethodIcon =
                            method === 'password'
                              ? KeyRound
                              : method === 'totp'
                                ? ShieldCheck
                                : Mail
                          return (
                            <button
                              key={method}
                              type="button"
                              role="tab"
                              aria-selected={selectedMethod === method}
                              className={`sp-la-chip${selectedMethod === method ? ' is-active' : ''}`}
                              onClick={() => {
                                setSelectedMethod(method)
                                setVerifyValue('')
                                setVerifyError(null)
                                setShowPassword(false)
                              }}
                            >
                              <MethodIcon size={13} aria-hidden="true" />
                              <span>
                                {method === 'password'
                                  ? t('loginActivity.modal.methodPassword', { defaultValue: 'Mật khẩu' })
                                  : method === 'totp'
                                    ? t('loginActivity.modal.methodTotp', { defaultValue: 'Mã 2FA' })
                                    : t('loginActivity.modal.methodEmailOtp', { defaultValue: 'Mã Email OTP' })}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    )}

                    {selectedMethod === 'email_otp' && (
                      <div className="sp-la-otp-row">
                        <button
                          type="button"
                          className="sp-btn sp-btn--ghost sp-btn--sm"
                          disabled={isSendingOtp || otpCooldown > 0}
                          onClick={() => void handleSendOtp()}
                        >
                          {isSendingOtp ? <Loader2 size={13} className="spin" /> : <Mail size={13} />}
                          <span>
                            {otpCooldown > 0
                              ? t('loginActivity.modal.otpCooldown', { seconds: otpCooldown, defaultValue: `Gửi lại sau ${otpCooldown}s` })
                              : t('loginActivity.modal.sendOtp', { defaultValue: 'Gửi mã xác minh về Email' })}
                          </span>
                        </button>
                        {devOtpHint && (
                          <span className="sp-la-dev-hint">DEV OTP: {devOtpHint}</span>
                        )}
                      </div>
                    )}

                    <div className="sp-la-modal-field">
                      <label htmlFor="sp-la-verify-input">
                        {selectedMethod === 'password'
                          ? t('currentPwd', { defaultValue: 'Mật khẩu hiện tại' })
                          : selectedMethod === 'totp'
                            ? t('loginActivity.modal.totpLabel', { defaultValue: 'Mã xác thực 2FA hoặc mã dự phòng' })
                            : t('loginActivity.modal.emailOtpLabel', { defaultValue: 'Mã OTP 6 số từ Email' })}
                      </label>
                      <div className={`sp-la-input-wrap${verifyError ? ' is-invalid' : ''}`}>
                        <span className="sp-la-input-icon" aria-hidden="true">
                          <VerifyIcon size={15} />
                        </span>
                        <input
                          id="sp-la-verify-input"
                          type={selectedMethod === 'password' && !showPassword ? 'password' : 'text'}
                          autoComplete={selectedMethod === 'password' ? 'current-password' : 'one-time-code'}
                          placeholder={
                            selectedMethod === 'password'
                              ? '••••••••'
                              : selectedMethod === 'totp'
                                ? '123456'
                                : '000000'
                          }
                          value={verifyValue}
                          aria-invalid={Boolean(verifyError)}
                          onChange={(e) => {
                            setVerifyValue(e.target.value)
                            if (verifyError) setVerifyError(null)
                          }}
                          disabled={isSubmittingModal}
                        />
                        {selectedMethod === 'password' && (
                          <button
                            type="button"
                            className="sp-la-input-eye"
                            tabIndex={-1}
                            aria-label={showPassword ? t('hidePassword', { defaultValue: 'Ẩn mật khẩu' }) : t('showPassword', { defaultValue: 'Hiện mật khẩu' })}
                            onClick={() => setShowPassword((prev) => !prev)}
                          >
                            {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                          </button>
                        )}
                      </div>
                      {verifyError && (
                        <span className="sp-la-field-error" role="alert">
                          <AlertTriangle size={12} aria-hidden="true" />
                          <span>{verifyError}</span>
                        </span>
                      )}
                    </div>

                    {isConfirmMode && (
                      <label className="sp-la-remember-card">
                        <span className="sp-la-remember-copy">
                          <EvtDeviceIcon size={15} aria-hidden="true" />
                          <span>
                            {t('loginActivity.modal.rememberDevice', {
                              defaultValue: 'Ghi nhớ thiết bị và trình duyệt này là đáng tin cậy (không tắt 2FA)',
                            })}
                          </span>
                        </span>
                        <div className="sp-toggle-switch">
                          <input
                            type="checkbox"
                            role="switch"
                            checked={rememberDevice}
                            disabled={isSubmittingModal}
                            onChange={(e) => setRememberDevice(e.target.checked)}
                          />
                          <div className="sp-toggle-track">
                            <div className="sp-toggle-thumb" />
                          </div>
                        </div>
                      </label>
                    )}

                    <div className="sp-la-modal-actions">
                      <button
                        type="button"
                        className="sp-btn sp-btn--danger sp-btn--sm sp-la-modal-cancel-btn"
                        disabled={isSubmittingModal}
                        onClick={closeActionModal}
                      >
                        <X size={14} aria-hidden="true" />
                        <span>{t('cancel', { defaultValue: 'Hủy' })}</span>
                      </button>
                      <button
                        type="submit"
                        className={`sp-btn ${isConfirmMode ? 'sp-btn--primary' : 'sp-btn--danger'} sp-btn--sm sp-la-modal-submit-btn`}
                        data-modal-confirm="true"
                        disabled={isSubmittingModal || !verifyValue.trim()}
                      >
                        {isSubmittingModal ? (
                          <Loader2 size={14} className="spin" aria-hidden="true" />
                        ) : isConfirmMode ? (
                          <CheckCircle2 size={14} aria-hidden="true" />
                        ) : (
                          <ShieldX size={14} aria-hidden="true" />
                        )}
                        <span>
                          {isConfirmMode
                            ? t('loginActivity.actions.itsMe', { defaultValue: 'Xác nhận đây là tôi' })
                            : t('loginActivity.actions.confirmRevoke', { defaultValue: 'Thu hồi phiên lạ' })}
                        </span>
                      </button>
                    </div>
                  </form>
                </div>
              )
            })(),
            document.body,
          )
        : null}
    </Card>
  )
}
