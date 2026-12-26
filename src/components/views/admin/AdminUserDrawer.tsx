import { useCallback, useEffect, useRef, useState } from 'react'
import {
  X,
  Lock,
  Unlock,
  Trash2,
  Edit2,
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  MessageSquare,
  Users,
  Calendar,
  Clock,
  Laptop,
  Smartphone,
  Globe,
  Loader2,
  Activity,
  CheckCircle2,
  Phone,
  Flag,
  LogOut,
  MailCheck,
  MailWarning,
  ShieldOff,
  History,
} from 'lucide-react'
import {
  type AdminUser,
  type AdminUserDetail,
  fetchAdminUserDetails,
  resetAdminUserTwoFactor,
  revokeAdminUserSession,
  revokeAllAdminUserSessions,
  verifyAdminUserEmail,
} from '../../../services/api/adminApi'
import { AvatarFallback } from '../../ui/AvatarFallback'
import { PlanBadge } from '../../ui/PlanBadge'
import { VerifiedBadge } from '../../ui/VerifiedBadge'
import {
  formatAuditDetailsText,
  formatLastLogin,
  getErrorMessage,
  getGenderLabel,
  getRoleLabel,
  getStatusLabel,
} from './AdminUtils'
import { useTranslation } from 'react-i18next'

const ROLE_RANK: Record<string, number> = { user: 1, agent: 2, admin: 3, owner: 4 }

type AdminUserDrawerProps = {
  user: AdminUser | null
  isOpen: boolean
  currentUserId?: string
  currentUserRole?: string
  onClose: () => void
  onEditUser: (user: AdminUser) => void
  onLockUser: (user: AdminUser) => void
  onDeleteUser: (user: AdminUser) => void
  onSessionsRevoked?: () => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
  isLockBusy?: boolean
}

export function AdminUserDrawer({
  user,
  isOpen,
  currentUserId,
  currentUserRole,
  onClose,
  onEditUser,
  onLockUser,
  onDeleteUser,
  onSessionsRevoked,
  pushToast,
  isLockBusy,
}: AdminUserDrawerProps) {
  const { t } = useTranslation('admin')
  const [details, setDetails] = useState<AdminUserDetail | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<'overview' | 'security' | 'sessions'>('overview')
  const [busySessionId, setBusySessionId] = useState<number | 'all' | null>(null)
  const [busySecurityAction, setBusySecurityAction] = useState<'verify-email' | 'reset-2fa' | null>(null)
  const [confirmReset2FA, setConfirmReset2FA] = useState(false)
  const [renderedUser, setRenderedUser] = useState<AdminUser | null>(user)
  const [isClosing, setIsClosing] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

  const targetUserId = user?.id

  const loadUserDetails = useCallback(async (signal?: { cancelled: boolean }) => {
    if (!targetUserId) return
    setIsLoading(true)
    try {
      const data = await fetchAdminUserDetails(targetUserId)
      if (!signal?.cancelled) {
        setDetails(data)
      }
    } catch (err) {
      console.warn('Failed to load user detail drawer data, falling back to basic user info:', err)
      if (!signal?.cancelled && user) {
        setDetails({
          user,
          twoFactorEnabled: false,
          stats: { conversationsCount: 0, messagesCount: 0, reportsAgainstCount: 0, reportsSubmittedCount: 0 },
          sessions: [],
          recentAuditLogs: [],
        })
      }
    } finally {
      if (!signal?.cancelled) {
        setIsLoading(false)
      }
    }
  }, [targetUserId, user])

  useEffect(() => {
    setActiveTab('overview')
    setConfirmReset2FA(false)
  }, [targetUserId])

  useEffect(() => {
    if (isOpen && user) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
      setRenderedUser(user)
      setIsClosing(false)
      const signal = { cancelled: false }
      void loadUserDetails(signal)
      return () => {
        signal.cancelled = true
      }
    }

    if (renderedUser) {
      setIsClosing(true)
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const delayMs = prefersReducedMotion ? 100 : 250
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null
        setRenderedUser(null)
        setIsClosing(false)
        setDetails(null)
      }, delayMs)
    }

    return undefined
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, loadUserDetails, user])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && isOpen) {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!renderedUser) {
    return null
  }

  const currentUser = (details?.user?.id === renderedUser.id ? details.user : null) || renderedUser
  const isLocked = !currentUser.isActive
  const twoFactor = details?.twoFactorEnabled ?? false
  const isSelf = Boolean(currentUserId && currentUser.id === currentUserId)
  const actorRank = ROLE_RANK[currentUserRole || ''] || 0
  const targetRank = ROLE_RANK[currentUser.role] || 0
  const canMutateTarget = !isSelf && targetRank < actorRank
  const canEditTarget = isSelf || targetRank < actorRank
  const activeSessionsCount = details?.sessions?.filter((s) => s.isActive).length ?? 0

  const handleRevokeSession = async (sessionId: number) => {
    setBusySessionId(sessionId)
    try {
      await revokeAdminUserSession(currentUser.id, sessionId)
      pushToast?.(t('sessionRevokedSuccess', { defaultValue: 'Đã thu hồi phiên đăng nhập!' }), 'info')
      await loadUserDetails()
      onSessionsRevoked?.()
    } catch (error) {
      pushToast?.(getErrorMessage(error, t('actionErr')), 'error')
    } finally {
      setBusySessionId(null)
    }
  }

  const handleRevokeAllSessions = async () => {
    setBusySessionId('all')
    try {
      await revokeAllAdminUserSessions(currentUser.id)
      pushToast?.(t('allSessionsRevokedSuccess', { defaultValue: 'Đã đăng xuất toàn bộ thiết bị!' }), 'info')
      await loadUserDetails()
      onSessionsRevoked?.()
    } catch (error) {
      pushToast?.(getErrorMessage(error, t('actionErr')), 'error')
    } finally {
      setBusySessionId(null)
    }
  }

  const handleVerifyUserEmail = async () => {
    setBusySecurityAction('verify-email')
    try {
      await verifyAdminUserEmail(currentUser.id)
      pushToast?.(t('emailVerifiedSuccess', { defaultValue: 'Đã xác minh email cho tài khoản thành công!' }), 'info')
      await loadUserDetails()
      onSessionsRevoked?.()
    } catch (error) {
      pushToast?.(getErrorMessage(error, t('actionErr')), 'error')
    } finally {
      setBusySecurityAction(null)
    }
  }

  const handleResetTwoFactor = async () => {
    setBusySecurityAction('reset-2fa')
    try {
      await resetAdminUserTwoFactor(currentUser.id)
      setConfirmReset2FA(false)
      pushToast?.(t('twoFactorResetSuccess', { defaultValue: 'Đã gỡ xác thực 2 bước (2FA)!' }), 'info')
      await loadUserDetails()
      onSessionsRevoked?.()
    } catch (error) {
      pushToast?.(getErrorMessage(error, t('actionErr')), 'error')
    } finally {
      setBusySecurityAction(null)
    }
  }

  const getDeviceIcon = (deviceName: string = '', userAgent: string = '') => {
    const text = (deviceName + ' ' + userAgent).toLowerCase()
    if (text.includes('mobile') || text.includes('iphone') || text.includes('android')) {
      return <Smartphone size={16} />
    }
    if (text.includes('mac') || text.includes('windows') || text.includes('laptop')) {
      return <Laptop size={16} />
    }
    return <Globe size={16} />
  }

  return (
    <div
      className={`admin-drawer-backdrop${isClosing ? ' is-closing' : ''}`}
      aria-hidden={isClosing || undefined}
      onClick={isClosing ? undefined : onClose}
      role="presentation"
    >
      <aside
        aria-label={t('drawerTitle')}
        aria-modal="true"
        className="admin-drawer-panel"
        role="dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="admin-drawer-header">
          <div className="admin-drawer-header-title">
            <h3>{t('drawerTitle')}</h3>
            <span className="admin-drawer-user-id">ID: {currentUser.id}</span>
          </div>
          <button
            aria-label={t('closeBtnTitle')}
            className="admin-drawer-close-btn"
            title={t('closeBtnTitle')}
            type="button"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <div className="admin-drawer-hero">
          <div className="admin-drawer-avatar-wrap">
            <AvatarFallback
              className="admin-drawer-avatar"
              name={currentUser.fullName}
              src={currentUser.avatarUrl}
            />
            <span className={`admin-presence-indicator is-${currentUser.presence || 'offline'}`} />
          </div>
          <div className="admin-drawer-hero-info">
            <h4>
              <span title={currentUser.fullName}>{currentUser.fullName}</span>
              <VerifiedBadge verified={currentUser.isVerifiedBadge} role={currentUser.role} size="sm" />
            </h4>
            <p className="admin-drawer-hero-email">{currentUser.email}</p>
            {currentUser.displayName ? (
              <p className="admin-drawer-hero-display">@{currentUser.displayName}</p>
            ) : null}
            <div className="admin-drawer-pills">
              <span className={`role-badge role-${currentUser.role}`}>
                {getRoleLabel(currentUser.role, t)}
              </span>
              <PlanBadge tier={currentUser.effectivePlanTier || currentUser.planTier} showFree size="xs" />
              <span className={`status-badge status-${currentUser.status}`}>
                {isLocked ? <Lock size={12} /> : <CheckCircle2 size={12} />}
                {getStatusLabel(currentUser.status, t)}
              </span>
            </div>
          </div>
        </div>

        <div className="admin-drawer-tabs" role="tablist" aria-label={t('drawerTitle')}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'overview'}
            className={`admin-drawer-tab ${activeTab === 'overview' ? 'active' : ''}`}
            onClick={() => setActiveTab('overview')}
          >
            <Activity size={15} />
            <span>{t('sectionOverview')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'security'}
            className={`admin-drawer-tab ${activeTab === 'security' ? 'active' : ''}`}
            onClick={() => setActiveTab('security')}
          >
            <ShieldCheck size={15} />
            <span>{t('sectionSecurity')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'sessions'}
            className={`admin-drawer-tab ${activeTab === 'sessions' ? 'active' : ''}`}
            onClick={() => setActiveTab('sessions')}
          >
            <Laptop size={15} />
            <span>{t('sectionSessions')}</span>
            {details?.sessions?.length ? (
              <span className="admin-drawer-tab-count">{details.sessions.length}</span>
            ) : null}
          </button>
        </div>

        <div className="admin-drawer-body">
          {isLoading ? (
            <div className="admin-drawer-loading">
              <Loader2 className="animate-spin" size={28} />
              <p>{t('loadingTxt')}</p>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <div className="admin-drawer-section">
                  <div className="admin-drawer-metric-grid">
                    <div className="admin-drawer-metric-card">
                      <div className="admin-drawer-metric-icon conversations">
                        <Users size={18} />
                      </div>
                      <div className="admin-drawer-metric-content">
                        <span className="metric-label">{t('joinedConversations')}</span>
                        <strong className="metric-value">
                          {details?.stats?.conversationsCount ?? 0}
                        </strong>
                      </div>
                    </div>

                    <div className="admin-drawer-metric-card">
                      <div className="admin-drawer-metric-icon messages">
                        <MessageSquare size={18} />
                      </div>
                      <div className="admin-drawer-metric-content">
                        <span className="metric-label">{t('sentMessages')}</span>
                        <strong className="metric-value">
                          {details?.stats?.messagesCount ?? 0}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="admin-drawer-info-list">
                    <div className="admin-drawer-info-row">
                      <span className="info-key">
                        <Phone size={14} />
                        {t('phoneLabel', { defaultValue: 'Số điện thoại' })}
                      </span>
                      <span className="info-val">
                        {details?.phone || t('na')}
                      </span>
                    </div>

                    <div className="admin-drawer-info-row">
                      <span className="info-key">
                        <Flag size={14} />
                        {t('reportsAgainstLabel', { defaultValue: 'Bị báo cáo / Đã gửi' })}
                      </span>
                      <span className="info-val">
                        {details?.stats?.reportsAgainstCount ?? 0} / {details?.stats?.reportsSubmittedCount ?? 0}
                      </span>
                    </div>

                    <div className="admin-drawer-info-row">
                      <span className="info-key">
                        <Calendar size={14} />
                        {t('colCreatedAt')}
                      </span>
                      <span className="info-val">
                        {currentUser.createdAt ? formatLastLogin(currentUser.createdAt, t) : t('na')}
                      </span>
                    </div>

                    <div className="admin-drawer-info-row">
                      <span className="info-key">
                        <Clock size={14} />
                        {t('colLastLogin')}
                      </span>
                      <span className="info-val">
                        {formatLastLogin(currentUser.lastLogin, t)}
                      </span>
                    </div>

                    <div className="admin-drawer-info-row">
                      <span className="info-key">
                        {t('colGender')}
                      </span>
                      <span className="info-val">
                        {getGenderLabel(currentUser.gender, t)}
                      </span>
                    </div>

                    <div className="admin-drawer-info-row">
                      <span className="info-key">
                        {t('accountFilterLabel')}
                      </span>
                      <span className="info-val">
                        {isLocked ? t('filterLockedAccounts') : t('filterUnlockedAccounts')}
                      </span>
                    </div>

                    {details?.bio ? (
                      <div className="admin-drawer-info-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '6px' }}>
                        <span className="info-key">{t('bioLabel', { defaultValue: 'Giới thiệu' })}</span>
                        <span className="info-val" style={{ fontWeight: 400 }}>{details.bio}</span>
                      </div>
                    ) : null}
                  </div>
                </div>
              )}

              {activeTab === 'security' && (
                <div className="admin-drawer-section">
                  <div className="admin-drawer-security-card">
                    <div className="security-icon-wrap">
                      {details?.isEmailVerified ? (
                        <MailCheck size={28} className="text-success" />
                      ) : (
                        <MailWarning size={28} className="text-warning" />
                      )}
                    </div>
                    <div className="security-info">
                      <h5>{t('emailVerificationLabel', { defaultValue: 'Xác thực Email' })}</h5>
                      <span className={`security-pill ${details?.isEmailVerified ? 'active' : 'inactive'}`}>
                        {details?.isEmailVerified
                          ? t('emailVerifiedBadge', { defaultValue: 'Đã xác thực' })
                          : t('emailUnverifiedBadge', { defaultValue: 'Chưa xác thực' })}
                      </span>
                    </div>
                    {!details?.isEmailVerified && canEditTarget ? (
                      <div className="security-card-action">
                        <button
                          type="button"
                          className="btn-security-recovery verify"
                          disabled={busySecurityAction !== null}
                          onClick={() => void handleVerifyUserEmail()}
                        >
                          {busySecurityAction === 'verify-email' ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <MailCheck size={14} />
                          )}
                          <span>{t('verifyEmailNowBtn', { defaultValue: 'Xác minh Email' })}</span>
                        </button>
                      </div>
                    ) : null}
                  </div>

                  <div className="admin-drawer-security-card">
                    <div className="security-icon-wrap">
                      {twoFactor ? (
                        <ShieldCheck size={28} className="text-success" />
                      ) : (
                        <ShieldAlert size={28} className="text-warning" />
                      )}
                    </div>
                    <div className="security-info">
                      <h5>{t('twoFactorLabel')}</h5>
                      <span className={`security-pill ${twoFactor ? 'active' : 'inactive'}`}>
                        {twoFactor ? t('twoFactorActive') : t('twoFactorInactive')}
                      </span>
                    </div>
                    {twoFactor && canMutateTarget ? (
                      <div className="security-card-action">
                        {confirmReset2FA ? (
                          <div className="security-inline-confirm">
                            <button
                              type="button"
                              className="btn-security-recovery danger"
                              disabled={busySecurityAction !== null}
                              onClick={() => void handleResetTwoFactor()}
                            >
                              {busySecurityAction === 'reset-2fa' ? (
                                <Loader2 size={14} className="animate-spin" />
                              ) : (
                                <ShieldOff size={14} />
                              )}
                              <span>{t('confirmReset2FABtn', { defaultValue: 'Xác nhận gỡ' })}</span>
                            </button>
                            <button
                              type="button"
                              className="btn-security-recovery cancel"
                              disabled={busySecurityAction !== null}
                              onClick={() => setConfirmReset2FA(false)}
                            >
                              {t('cancelBtn')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="btn-security-recovery danger-outline"
                            disabled={busySecurityAction !== null}
                            onClick={() => setConfirmReset2FA(true)}
                          >
                            <ShieldOff size={14} />
                            <span>{t('reset2FABtn', { defaultValue: 'Gỡ 2FA khẩn cấp' })}</span>
                          </button>
                        )}
                      </div>
                    ) : null}
                  </div>

                  <div className="admin-drawer-security-card">
                    <div className="security-icon-wrap">
                      <KeyRound size={28} className="text-primary" />
                    </div>
                    <div className="security-info">
                      <h5>{t('passwordSecurity')}</h5>
                      <p className="security-desc">{t('passwordEncrypted')}</p>
                    </div>
                  </div>

                  {details?.recentAuditLogs && details.recentAuditLogs.length > 0 ? (
                    <div style={{ marginTop: '18px' }}>
                      <h5 style={{ display: 'flex', alignItems: 'center', gap: '6px', margin: '0 0 10px', fontSize: '13.5px', color: 'var(--text)' }}>
                        <History size={15} />
                        {t('recentAdminActionsLabel', { defaultValue: 'Lịch sử tác động gần đây' })}
                      </h5>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {details.recentAuditLogs.map((log) => (
                          <div key={log.id} className="admin-drawer-info-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '4px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', fontSize: '12px' }}>
                              <strong>{log.action}</strong>
                              <span style={{ color: 'var(--muted)' }}>{formatLastLogin(log.createdAt, t)}</span>
                            </div>
                            <span style={{ fontSize: '12px', color: 'var(--muted)', overflowWrap: 'anywhere' }}>
                              {log.adminName}: {formatAuditDetailsText(log.details, t)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              )}

              {activeTab === 'sessions' && (
                <div className="admin-drawer-section">
                  {activeSessionsCount > 0 && canMutateTarget ? (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '12px' }}>
                      <button
                        type="button"
                        className="btn-secondary is-danger"
                        disabled={busySessionId !== null}
                        onClick={() => void handleRevokeAllSessions()}
                        style={{ color: 'var(--rose)' }}
                      >
                        {busySessionId === 'all' ? <Loader2 size={14} className="animate-spin" /> : <LogOut size={14} />}
                        {t('revokeAllSessionsBtn', { defaultValue: 'Đăng xuất tất cả thiết bị' })}
                      </button>
                    </div>
                  ) : null}

                  <div className="admin-drawer-sessions-list">
                    {details?.sessions && details.sessions.length > 0 ? (
                      details.sessions.map((sess) => (
                        <div key={sess.id} className="admin-session-item">
                          <div className="session-icon">
                            {getDeviceIcon(sess.deviceName, sess.userAgent)}
                          </div>
                          <div className="session-details">
                            <div className="session-title-row">
                              <strong>{sess.deviceName || t('webBrowser', { defaultValue: 'Trình duyệt web' })}</strong>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span className={`session-badge ${sess.isActive ? 'active' : sess.revokedAt ? 'revoked' : 'expired'}`}>
                                  {sess.isActive ? t('sessionActive') : sess.revokedAt ? t('sessionRevoked') : t('sessionExpired')}
                                </span>
                                {sess.isActive && (canMutateTarget || isSelf) ? (
                                  <button
                                    type="button"
                                    className="btn-secondary"
                                    disabled={busySessionId !== null}
                                    onClick={() => void handleRevokeSession(sess.id)}
                                    style={{ padding: '2px 8px', fontSize: '11px' }}
                                  >
                                    {busySessionId === sess.id ? <Loader2 size={12} className="animate-spin" /> : t('revokeSessionBtn', { defaultValue: 'Thu hồi' })}
                                  </button>
                                ) : null}
                              </div>
                            </div>
                            <div className="session-meta">
                              <span>IP: {sess.ipAddress}</span>
                              <span>•</span>
                              <span>{sess.createdAt ? formatLastLogin(sess.createdAt, t) : ''}</span>
                            </div>
                            {sess.userAgent ? (
                              <p className="session-agent" title={sess.userAgent}>
                                {sess.userAgent}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="admin-empty-drawer">
                        <Laptop size={32} />
                        <p>{t('noSessionsFound')}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="admin-drawer-footer">
          <button
            type="button"
            className="btn-drawer-action btn-edit"
            disabled={!canEditTarget}
            onClick={() => {
              onEditUser(currentUser)
            }}
          >
            <Edit2 size={15} />
            <span>{t('editUserBtn')}</span>
          </button>
          <button
            type="button"
            className={`btn-drawer-action ${isLocked ? 'btn-unlock' : 'btn-lock'}`}
            disabled={isLockBusy || !canMutateTarget}
            onClick={() => {
              onLockUser(currentUser)
            }}
          >
            {isLockBusy ? <Loader2 size={15} className="animate-spin" /> : isLocked ? <Unlock size={15} /> : <Lock size={15} />}
            <span>{isLocked ? t('unlockUserBtn') : t('lockUserBtn')}</span>
          </button>
          <button
            type="button"
            className="btn-drawer-action btn-delete"
            disabled={!canMutateTarget}
            onClick={() => {
              onDeleteUser(currentUser)
            }}
          >
            <Trash2 size={15} />
            <span>{t('deleteUserBtn')}</span>
          </button>
        </div>
      </aside>
    </div>
  )
}
