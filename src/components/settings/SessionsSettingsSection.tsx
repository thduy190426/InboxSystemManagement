import { useEffect, useState, type RefObject } from 'react'
import type { i18n as I18nInstance } from 'i18next'
import {
  ArrowLeftRight,
  ChevronDown,
  Compass,
  LogOut,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react'
import type { AuthUser } from '../../services/api/authApi'
import type { UserSession } from '../../services/api/userApi'
import {
  getSavedAccounts,
  isSavedAccountSessionActive,
  removeSavedAccount,
  type SavedAccount,
} from '../../services/storage/authStorage'
import { navigateToTour, stopActiveTour, useTutorialStore } from '../../features/tutorial'
import type { AppView } from '../../types'
import type { ConfirmDialogState } from '../ui/ConfirmDialog'
import { Card, SessionItem, type SessionViewModel } from './SettingsPrimitives'

type SessionsSettingsSectionProps = {
  highlightedSection: string | null
  sessions: UserSession[]
  sessionItems: SessionViewModel[]
  expandedSessionItems: SessionViewModel[]
  activeSessions: UserSession[]
  hiddenSessionCount: number
  isLoadingSessions: boolean
  isRevokingOtherSessions: boolean
  refreshCooldown: number
  showAllSessions: boolean
  renderExpandedSessions: boolean
  expandedSessionHeight: number
  expandedSessionsRef: RefObject<HTMLDivElement | null>
  revokingSessionId: string | null
  sessionSummaryParts: string[]
  loadSessions: (force?: boolean) => Promise<void>
  confirmRevokeOtherSessions: () => void
  confirmRevokeSession: (session: UserSession) => void
  handleToggleSessionHistory: () => void
  i18n: I18nInstance
  currentUser: AuthUser | null
  onSwitchAccount?: (account: SavedAccount) => Promise<boolean> | void
  onAddAccount?: () => void
  setConfirmDialog: (dialog: ConfirmDialogState | null) => void
  onChangeView?: (view: AppView) => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
  t: any
}

export function SessionsSettingsSection({
  highlightedSection,
  sessions,
  sessionItems,
  expandedSessionItems,
  activeSessions,
  hiddenSessionCount,
  isLoadingSessions,
  isRevokingOtherSessions,
  refreshCooldown,
  showAllSessions,
  renderExpandedSessions,
  expandedSessionHeight,
  expandedSessionsRef,
  revokingSessionId,
  sessionSummaryParts,
  loadSessions,
  confirmRevokeOtherSessions,
  confirmRevokeSession,
  handleToggleSessionHistory,
  i18n,
  currentUser,
  onSwitchAccount,
  onAddAccount,
  setConfirmDialog,
  onChangeView,
  pushToast,
  t,
}: SessionsSettingsSectionProps) {
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>(() => getSavedAccounts())
  const [switchingId, setSwitchingId] = useState<string | number | null>(null)

  useEffect(() => {
    setSavedAccounts(getSavedAccounts())
  }, [currentUser])

  return (
    <>
      <section id="sessions" data-tour="settings-sessions" className={`sp-card${highlightedSection === 'sessions' ? ' sp-card--flash' : ''}`} aria-labelledby="sessions-title">
        <div className="sp-card-header">
          <div className="sp-card-icon sp-card-icon--default">
            <ShieldCheck size={16} />
          </div>
          <div className="sp-card-header-text">
            <h2 id="sessions-title">{t('sessionsTitle')}</h2>
            <p>{t('sessionsDesc')}</p>
          </div>
        </div>
        <div className="sp-card-body">
          <div className="sp-session-toolbar">
            <button
              className="sp-btn sp-btn--ghost"
              disabled={isLoadingSessions || refreshCooldown > 0}
              onClick={() => void loadSessions(true)}
              type="button"
            >
              <RefreshCw size={13} className={isLoadingSessions ? 'spin' : ''} />
              {isLoadingSessions ? t('refreshing') : refreshCooldown > 0 ? t('refreshCooldown', { seconds: refreshCooldown }) : t('refresh')}
            </button>
            <button
              className="sp-btn sp-btn--danger"
              disabled={isRevokingOtherSessions || activeSessions.length === 0}
              onClick={confirmRevokeOtherSessions}
              type="button"
            >
              <LogOut size={13} />
              {isRevokingOtherSessions ? t('revoking') : t('revokeOther')}
            </button>
          </div>

          <div className="sp-session-summary">
            <span>{sessionSummaryParts.length ? sessionSummaryParts.join(' · ') : t('noSessions')}</span>
            {hiddenSessionCount > 0 && (
              <button
                aria-controls={renderExpandedSessions ? 'session-list-expanded' : undefined}
                aria-expanded={showAllSessions}
                className="sp-toggle-link"
                onClick={handleToggleSessionHistory}
                type="button"
              >
                <ChevronDown size={12} className={showAllSessions ? 'rotate-180' : ''} />
                {showAllSessions ? t('hideHistory') : t('viewMore', { count: hiddenSessionCount })}
              </button>
            )}
          </div>

          <div className="sp-session-list">
            {sessions.length === 0 && !isLoadingSessions && (
              <p className="sp-session-empty">{t('noSessions')}</p>
            )}
            {sessionItems.map((session) => (
              <SessionItem
                key={session.id}
                session={session}
                isRevoking={revokingSessionId === session.id}
                showAllSessions={showAllSessions}
                onRevoke={confirmRevokeSession}
                t={t}
                lng={i18n.language}
              />
            ))}

            {renderExpandedSessions && (
              <div
                aria-hidden={!showAllSessions}
                className={`sp-session-expansion${showAllSessions ? ' sp-session-expansion--open' : ''}`}
                id="session-list-expanded"
                style={{ maxHeight: showAllSessions ? expandedSessionHeight : 0 }}
              >
                <div className="sp-session-expansion-inner" ref={expandedSessionsRef}>
                  {expandedSessionItems.map((session) => (
                    <SessionItem
                      key={session.id}
                      session={session}
                      isRevoking={revokingSessionId === session.id}
                      showAllSessions={showAllSessions}
                      onRevoke={confirmRevokeSession}
                      t={t}
                      lng={i18n.language}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <section id="switch-accounts" className={`sp-card${highlightedSection === 'switch-accounts' ? ' sp-card--flash' : ''}`} aria-labelledby="switch-accounts-title">
        <div className="sp-card-header">
          <div className="sp-card-icon sp-card-icon--default">
            <Users size={16} />
          </div>
          <div className="sp-card-header-text">
            <h2 id="switch-accounts-title">{t('accountSwitcher.title', { defaultValue: 'Chuyển tài khoản' })}</h2>
            <p>{t('accountSwitcher.recentAccountsSub', { defaultValue: 'Chuyển đổi nhanh giữa các tài khoản đã đăng nhập trên thiết bị này.' })}</p>
          </div>
        </div>
        <div className="sp-card-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {savedAccounts.length === 0 && (
              <p style={{ color: 'var(--color-text-muted, #94a3b8)', fontSize: '13px', margin: '4px 0' }}>
                {t('accountSwitcher.noSavedAccounts', { defaultValue: 'Chưa có tài khoản nào được lưu trên thiết bị này.' })}
              </p>
            )}
            {savedAccounts.map((account: SavedAccount) => {
              const isCurrent = String(account.user.id) === String(currentUser?.id) || account.user.email === currentUser?.email
              const isSessionActive = isSavedAccountSessionActive(account)
              return (
                <div
                  key={account.user.id}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 14px',
                    borderRadius: '12px',
                    background: isCurrent ? 'rgba(20, 184, 166, 0.1)' : 'var(--surface-soft)',
                    border: isCurrent ? '1px solid rgba(20, 184, 166, 0.35)' : '1px solid var(--line)',
                    gap: '12px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                    {account.user.avatarUrl ? (
                      <img
                        src={account.user.avatarUrl}
                        alt=""
                        decoding="async"
                        loading="lazy"
                        style={{ width: '40px', height: '40px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                      />
                    ) : (
                      <div
                        style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '50%',
                          background: 'linear-gradient(135deg, #14b8a6, #2563eb)',
                          color: '#fff',
                          display: 'grid',
                          placeItems: 'center',
                          fontWeight: 700,
                          fontSize: '16px',
                          flexShrink: 0,
                        }}
                      >
                        {account.user.displayName?.[0] || account.user.fullName?.[0] || 'U'}
                      </div>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '14px', color: 'var(--text)' }}>
                          {account.user.displayName || account.user.fullName}
                        </strong>
                        {isCurrent ? (
                          <span className="sp-account-active-badge">
                            {t('accountSwitcher.activeNow', { defaultValue: 'Đang hoạt động' })}
                          </span>
                        ) : (
                          <span className={`recent-account-session-badge ${isSessionActive ? 'is-active' : 'is-expired'}`}>
                            {isSessionActive
                              ? t('accountSwitcher.sessionReady', { defaultValue: 'Phiên sẵn sàng' })
                              : t('accountSwitcher.sessionExpiredShort', { defaultValue: 'Hết phiên • Cần đăng nhập lại' })}
                          </span>
                        )}
                      </div>
                      <span style={{ fontSize: '12px', color: 'var(--muted)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {account.user.email}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    {!isCurrent && onSwitchAccount && (
                      <button
                        type="button"
                        className="sp-btn sp-btn--ghost"
                        disabled={Boolean(switchingId)}
                        onClick={async () => {
                          setSwitchingId(account.user.id)
                          try {
                            await onSwitchAccount?.(account)
                          } finally {
                            setSwitchingId(null)
                            setSavedAccounts(getSavedAccounts())
                          }
                        }}
                        style={{
                          fontSize: '12.5px',
                          padding: '6px 12px',
                          minWidth: '68px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                        }}
                      >
                        {switchingId === account.user.id ? (
                          <>
                            <RefreshCw size={14} className="animate-spin" />
                            <span>{t('accountSwitcher.switchAccount', { defaultValue: 'Chuyển' })}</span>
                          </>
                        ) : (
                          <>
                            <ArrowLeftRight size={14} />
                            <span>{t('accountSwitcher.switchAccount', { defaultValue: 'Chuyển' })}</span>
                          </>
                        )}
                      </button>
                    )}

                    {!isCurrent && (
                      <button
                        type="button"
                        className="sp-btn sp-btn--danger"
                        onClick={() => {
                          const accountName = account.user.displayName || account.user.fullName || account.user.email
                          setConfirmDialog({
                            title: t('accountSwitcher.removeAccount', { defaultValue: 'Xóa tài khoản khỏi thiết bị' }),
                            description: t('accountSwitcher.removeAccountConfirm', {
                              name: accountName,
                              defaultValue: `Bạn có chắc chắn muốn xóa tài khoản ${accountName} khỏi thiết bị này không?`,
                            }),
                            confirmLabel: t('delete', { defaultValue: 'Xóa' }),
                            tone: 'danger',
                            onConfirm: () => {
                              removeSavedAccount(account.user.id)
                              setSavedAccounts(getSavedAccounts())
                            },
                          })
                        }}
                        aria-label={t('accountSwitcher.removeAccount', { defaultValue: 'Xóa tài khoản khỏi thiết bị' })}
                        title={t('accountSwitcher.removeAccount', { defaultValue: 'Xóa tài khoản khỏi thiết bị' })}
                        style={{
                          fontSize: '12.5px',
                          padding: '6px 12px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                        }}
                      >
                        <Trash2 size={14} />
                        <span>{t('accountSwitcher.removeBtn', { defaultValue: 'Xóa' })}</span>
                      </button>
                    )}
                  </div>
                </div>
              )
            })}

            {onAddAccount && (
              <button
                type="button"
                className="sp-btn sp-btn--ghost"
                onClick={onAddAccount}
                style={{
                  justifyContent: 'center',
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: '1px dashed rgba(20, 184, 166, 0.4)',
                  marginTop: '4px',
                  fontWeight: 600,
                }}
              >
                <Plus size={15} />
                <span>{t('accountSwitcher.addAccount', { defaultValue: 'Đăng nhập bằng tài khoản khác' })}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      <Card
        id="tutorial-settings"
        isHighlighted={highlightedSection === 'tutorial-settings'}
        dataTour="settings-tutorial-replay"
        icon={<Compass size={16} />}
        title={t('tutorial.cardTitle')}
        description={t('tutorial.cardDesc')}
      >
        <div className="tutorial-replay-actions" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
            <button
              type="button"
              className="sp-btn sp-btn--ghost"
              style={{ justifyContent: 'flex-start', padding: '10px 14px', borderRadius: '10px' }}
              onClick={() => {
                pushToast?.(t('tutorial.launchingChat'), 'info')
                navigateToTour('chat', onChangeView)
              }}
            >
              <MessageSquare size={16} />
              <span>{t('tutorial.replayChat')}</span>
            </button>
            <button
              type="button"
              className="sp-btn sp-btn--ghost"
              style={{ justifyContent: 'flex-start', padding: '10px 14px', borderRadius: '10px' }}
              onClick={() => {
                pushToast?.(t('tutorial.launchingStory'), 'info')
                navigateToTour('story', onChangeView)
              }}
            >
              <Sparkles size={16} />
              <span>{t('tutorial.replayStory')}</span>
            </button>
            <button
              type="button"
              className="sp-btn sp-btn--ghost"
              style={{ justifyContent: 'flex-start', padding: '10px 14px', borderRadius: '10px' }}
              onClick={() => {
                pushToast?.(t('tutorial.launchingProfile'), 'info')
                navigateToTour('profile', onChangeView)
              }}
            >
              <UserRound size={16} />
              <span>{t('tutorial.replayProfile')}</span>
            </button>
            <button
              type="button"
              className="sp-btn sp-btn--ghost"
              style={{ justifyContent: 'flex-start', padding: '10px 14px', borderRadius: '10px' }}
              onClick={() => {
                pushToast?.(t('tutorial.launchingSettings'), 'info')
                navigateToTour('settings', onChangeView)
              }}
            >
              <Settings size={16} />
              <span>{t('tutorial.replaySettings')}</span>
            </button>
          </div>

          <div style={{ marginTop: '4px', paddingTop: '12px', borderTop: '1px solid var(--border-color, rgba(255,255,255,0.08))' }}>
            <button
              type="button"
              className="sp-btn sp-btn--danger"
              style={{ padding: '8px 14px', fontSize: '0.85rem' }}
              onClick={() => {
                stopActiveTour()
                useTutorialStore.getState().resetAllTours()
                pushToast?.(t('tutorial.resetSuccess'), 'info')
              }}
            >
              <RotateCcw size={14} />
              <span>{t('tutorial.resetAll')}</span>
            </button>
          </div>
        </div>
      </Card>
    </>
  )
}
