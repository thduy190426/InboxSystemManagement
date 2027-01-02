import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import QRCode from 'qrcode'
import {
  Ban,
  Clock,
  Copy,
  Download,
  Link2,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldOff,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react'
import {
  fetchGroupBannedUsers,
  fetchGroupInviteDetails,
  resetGroupInviteWithDetails,
  revokeGroupInvite,
  unbanGroupUser,
  type GroupBannedUser,
  type GroupInviteDetails,
} from '../../../services/api/chatApi'
import { toAppPath } from '../../../services/core/appRoutes'
import { useFocusTrap } from '../../../hooks/ui/useFocusTrap'
import { AvatarFallback } from '../../ui/AvatarFallback'

export type GroupInviteAndBansTab = 'invite' | 'bans'

type GroupInviteAndBansModalProps = {
  isOpen: boolean
  initialTab: GroupInviteAndBansTab
  conversationId: string
  groupTitle: string
  initialToken?: string
  onClose: () => void
  onTokenChange?: (nextToken: string) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
  t: any
}

const EXPIRY_PRESETS = [
  { value: '', labelKey: 'groupInviteNoExpiry', fallback: 'Không giới hạn thời gian' },
  { value: '1', labelKey: 'groupInviteExpiry1h', fallback: '1 giờ' },
  { value: '24', labelKey: 'groupInviteExpiry24h', fallback: '24 giờ' },
  { value: '168', labelKey: 'groupInviteExpiry7d', fallback: '7 ngày' },
  { value: '720', labelKey: 'groupInviteExpiry30d', fallback: '30 ngày' },
]

const MAX_USES_PRESETS = [
  { value: '', labelKey: 'groupInviteNoMaxUses', fallback: 'Không giới hạn lượt' },
  { value: '5', labelKey: 'groupInviteMax5', fallback: '5 lượt' },
  { value: '10', labelKey: 'groupInviteMax10', fallback: '10 lượt' },
  { value: '25', labelKey: 'groupInviteMax25', fallback: '25 lượt' },
  { value: '50', labelKey: 'groupInviteMax50', fallback: '50 lượt' },
  { value: '100', labelKey: 'groupInviteMax100', fallback: '100 lượt' },
]

function formatDateTime(value?: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function GroupInviteAndBansModal({
  isOpen,
  initialTab,
  conversationId,
  groupTitle,
  initialToken,
  onClose,
  onTokenChange,
  pushToast,
  t,
}: GroupInviteAndBansModalProps) {
  const modalRef = useRef<HTMLDivElement | null>(null)
  const [activeTab, setActiveTab] = useState<GroupInviteAndBansTab>(initialTab)

  const [inviteDetails, setInviteDetails] = useState<GroupInviteDetails | null>(
    initialToken
      ? { token: initialToken, expiresAt: null, maxUses: null, usesCount: 0 }
      : null,
  )
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [loadingInvite, setLoadingInvite] = useState(false)
  const [savingInvite, setSavingInvite] = useState(false)
  const [revokingInvite, setRevokingInvite] = useState(false)
  const [expiresInHours, setExpiresInHours] = useState('')
  const [maxUses, setMaxUses] = useState('')

  const [bannedUsers, setBannedUsers] = useState<GroupBannedUser[]>([])
  const [loadingBans, setLoadingBans] = useState(false)
  const [unbanningId, setUnbanningId] = useState<string | null>(null)

  useFocusTrap(modalRef, isOpen, { onEscape: onClose })

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab)
    }
  }, [isOpen, initialTab])

  const loadInvite = useCallback(async () => {
    setLoadingInvite(true)
    try {
      const details = await fetchGroupInviteDetails(conversationId)
      setInviteDetails(details)
      onTokenChange?.(details.token)
    } catch (err) {
      pushToast?.(
        err instanceof Error
          ? err.message
          : t('createLinkErr', { defaultValue: 'Không thể tải liên kết mời nhóm' }),
        'error',
      )
    } finally {
      setLoadingInvite(false)
    }
  }, [conversationId, onTokenChange, pushToast, t])

  const loadBans = useCallback(async () => {
    setLoadingBans(true)
    try {
      const list = await fetchGroupBannedUsers(conversationId)
      setBannedUsers(list)
    } catch (err) {
      pushToast?.(
        err instanceof Error
          ? err.message
          : t('groupBansLoadErr', { defaultValue: 'Không thể tải danh sách bị chặn của nhóm' }),
        'error',
      )
    } finally {
      setLoadingBans(false)
    }
  }, [conversationId, pushToast, t])

  useEffect(() => {
    if (!isOpen) return
    if (activeTab === 'invite') {
      void loadInvite()
    } else {
      void loadBans()
    }
  }, [isOpen, activeTab, loadInvite, loadBans])

  const inviteUrl = inviteDetails?.token
    ? `${window.location.origin}${toAppPath({ view: 'chat' })}?join=${encodeURIComponent(inviteDetails.token)}`
    : ''

  useEffect(() => {
    let active = true
    if (!inviteUrl) {
      setQrDataUrl('')
      return
    }
    QRCode.toDataURL(inviteUrl, {
      width: 220,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url)
      })
      .catch(() => {
        if (active) setQrDataUrl('')
      })
    return () => {
      active = false
    }
  }, [inviteUrl])

  if (!isOpen || typeof document === 'undefined') return null

  const handleCopy = async () => {
    if (!inviteUrl) return
    try {
      await navigator.clipboard.writeText(inviteUrl)
      pushToast?.(t('copiedNewLink', { defaultValue: 'Đã sao chép liên kết mời nhóm' }), 'info')
    } catch {
      pushToast?.(t('copyNewLinkErr', { defaultValue: 'Không thể sao chép liên kết mời' }), 'error')
    }
  }

  const handleDownloadQr = () => {
    if (!qrDataUrl) return
    const anchor = document.createElement('a')
    anchor.href = qrDataUrl
    anchor.download = `group-invite-${conversationId}.png`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  }

  const handleCreateConfiguredLink = async () => {
    setSavingInvite(true)
    try {
      const details = await resetGroupInviteWithDetails(conversationId, {
        expiresInHours: expiresInHours ? Number(expiresInHours) : null,
        maxUses: maxUses ? Number(maxUses) : null,
      })
      setInviteDetails(details)
      onTokenChange?.(details.token)
      pushToast?.(t('createLinkSuccess', { defaultValue: 'Đã tạo liên kết mời mới' }), 'info')
    } catch (err) {
      pushToast?.(
        err instanceof Error
          ? err.message
          : t('createLinkErr', { defaultValue: 'Không thể tạo liên kết mời mới' }),
        'error',
      )
    } finally {
      setSavingInvite(false)
    }
  }

  const handleRevokeInvite = async () => {
    setRevokingInvite(true)
    try {
      const res = await revokeGroupInvite(conversationId)
      setInviteDetails(null)
      setQrDataUrl('')
      onTokenChange?.('')
      pushToast?.(
        res.message || t('groupInviteRevoked', { defaultValue: 'Đã thu hồi liên kết mời nhóm' }),
        'info',
      )
    } catch (err) {
      pushToast?.(
        err instanceof Error
          ? err.message
          : t('groupInviteRevokeErr', { defaultValue: 'Không thể thu hồi liên kết mời' }),
        'error',
      )
    } finally {
      setRevokingInvite(false)
    }
  }

  const handleUnban = async (user: GroupBannedUser) => {
    setUnbanningId(user.id)
    try {
      await unbanGroupUser(conversationId, user.id)
      setBannedUsers((prev) => prev.filter((item) => item.id !== user.id))
      pushToast?.(
        t('groupUserUnbanned', {
          name: user.fullName,
          defaultValue: `Đã gỡ cấm ${user.fullName} khỏi nhóm`,
        }),
        'info',
      )
    } catch (err) {
      pushToast?.(
        err instanceof Error
          ? err.message
          : t('groupUserUnbanErr', { defaultValue: 'Không thể gỡ cấm thành viên' }),
        'error',
      )
    } finally {
      setUnbanningId(null)
    }
  }

  return createPortal(
    <div
      className="profile-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      style={{ zIndex: 10040 }}
    >
      <div
        ref={modalRef}
        className="profile-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('groupInviteAndBansTitle', { defaultValue: 'Quản lý link mời & danh sách cấm' })}
        style={{ maxWidth: 520, width: '94vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="profile-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {activeTab === 'invite' ? <QrCode size={18} /> : <Ban size={18} />}
            <h3 className="profile-modal-title">
              {activeTab === 'invite'
                ? t('groupInviteManagerTitle', { defaultValue: 'Liên kết mời & Mã QR nhóm' })
                : t('groupBansTitle', { defaultValue: 'Danh sách thành viên bị chặn' })}
            </h3>
          </div>
          <button
            type="button"
            className="profile-btn profile-btn--ghost"
            data-modal-close="true"
            style={{ padding: 6 }}
            onClick={onClose}
            aria-label={t('close', { defaultValue: 'Đóng' })}
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, padding: '12px 20px 0' }}>
          <button
            type="button"
            className={`profile-btn ${activeTab === 'invite' ? 'profile-btn--primary' : 'profile-btn--ghost'}`}
            style={{ flex: 1, justifyContent: 'center' }}
            onClick={() => setActiveTab('invite')}
          >
            <Link2 size={14} />
            <span>{t('groupInviteTab', { defaultValue: 'Link mời & QR' })}</span>
          </button>
          <button
            type="button"
            className={`profile-btn ${activeTab === 'bans' ? 'profile-btn--primary' : 'profile-btn--ghost'}`}
            style={{ flex: 1, justifyContent: 'center' }}
            onClick={() => setActiveTab('bans')}
          >
            <Ban size={14} />
            <span>
              {t('groupBansTab', { defaultValue: 'Bị chặn' })}
              {bannedUsers.length > 0 ? ` (${bannedUsers.length})` : ''}
            </span>
          </button>
        </div>

        <div className="profile-modal-body" style={{ maxHeight: '72dvh', overflowY: 'auto' }}>
          {activeTab === 'invite' ? (
            loadingInvite ? (
              <div style={{ display: 'flex', justifyContent: 'center', padding: 28 }}>
                <Loader2 size={22} className="animate-spin" />
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {inviteUrl ? (
                  <>
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 10,
                        padding: 16,
                        borderRadius: 14,
                        border: '1px solid var(--border-color, rgba(148,163,184,0.22))',
                        background: 'var(--bg-soft, rgba(148,163,184,0.06))',
                      }}
                    >
                      {qrDataUrl ? (
                        <img
                          src={qrDataUrl}
                          alt={groupTitle}
                          width={180}
                          height={180}
                          style={{ borderRadius: 12, background: '#fff', padding: 6 }}
                        />
                      ) : null}
                      <strong style={{ fontSize: '0.95rem', textAlign: 'center' }}>{groupTitle}</strong>
                      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center', fontSize: 12.5, opacity: 0.85 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Clock size={13} />
                          {inviteDetails?.expiresAt
                            ? t('groupInviteExpiresAt', {
                                date: formatDateTime(inviteDetails.expiresAt),
                                defaultValue: `Hết hạn: ${formatDateTime(inviteDetails.expiresAt)}`,
                              })
                            : t('groupInviteNoExpiry', { defaultValue: 'Không giới hạn thời gian' })}
                        </span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Users size={13} />
                          {inviteDetails?.maxUses
                            ? `${inviteDetails.usesCount} / ${inviteDetails.maxUses}`
                            : t('groupInviteUsesUnlimited', {
                                count: inviteDetails?.usesCount ?? 0,
                                defaultValue: `Đã dùng: ${inviteDetails?.usesCount ?? 0} (không giới hạn)`,
                              })}
                        </span>
                      </div>

                      <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                        <input
                          readOnly
                          value={inviteUrl}
                          aria-label={t('groupInviteLinkLabel', { defaultValue: 'Liên kết mời nhóm' })}
                          style={{
                            flex: 1,
                            minHeight: 36,
                            padding: '0 10px',
                            borderRadius: 10,
                            border: '1px solid var(--border-color, rgba(148,163,184,0.28))',
                            background: 'var(--bg-surface, transparent)',
                            color: 'inherit',
                            fontSize: 12.5,
                          }}
                        />
                        <button type="button" className="profile-btn profile-btn--primary" onClick={handleCopy}>
                          <Copy size={14} />
                        </button>
                        {qrDataUrl ? (
                          <button
                            type="button"
                            className="profile-btn profile-btn--ghost"
                            onClick={handleDownloadQr}
                            title={t('downloadQr', { defaultValue: 'Tải mã QR' })}
                            aria-label={t('downloadQr', { defaultValue: 'Tải mã QR' })}
                          >
                            <Download size={14} />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </>
                ) : (
                  <div
                    style={{
                      padding: 18,
                      borderRadius: 12,
                      textAlign: 'center',
                      border: '1px dashed var(--border-color, rgba(148,163,184,0.35))',
                      opacity: 0.85,
                    }}
                  >
                    <ShieldOff size={22} style={{ margin: '0 auto 6px', opacity: 0.7 }} />
                    <p style={{ margin: 0, fontSize: 13.5 }}>
                      {t('groupInviteNoneActive', {
                        defaultValue: 'Chưa có liên kết mời đang hoạt động. Tạo liên kết mới bên dưới.',
                      })}
                    </p>
                  </div>
                )}

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                    gap: 10,
                  }}
                >
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
                    <span>{t('groupInviteExpiryLabel', { defaultValue: 'Thời hạn link mới' })}</span>
                    <select
                      value={expiresInHours}
                      onChange={(e) => setExpiresInHours(e.target.value)}
                      style={{
                        minHeight: 36,
                        padding: '0 10px',
                        borderRadius: 10,
                        border: '1px solid var(--border-color, rgba(148,163,184,0.3))',
                        background: 'var(--bg-surface, var(--surface))',
                        color: 'inherit',
                      }}
                    >
                      {EXPIRY_PRESETS.map((opt) => (
                        <option key={opt.value || 'none'} value={opt.value}>
                          {t(opt.labelKey, { defaultValue: opt.fallback })}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>
                    <span>{t('groupInviteMaxUsesLabel', { defaultValue: 'Số lượt tham gia tối đa' })}</span>
                    <select
                      value={maxUses}
                      onChange={(e) => setMaxUses(e.target.value)}
                      style={{
                        minHeight: 36,
                        padding: '0 10px',
                        borderRadius: 10,
                        border: '1px solid var(--border-color, rgba(148,163,184,0.3))',
                        background: 'var(--bg-surface, var(--surface))',
                        color: 'inherit',
                      }}
                    >
                      {MAX_USES_PRESETS.map((opt) => (
                        <option key={opt.value || 'none'} value={opt.value}>
                          {t(opt.labelKey, { defaultValue: opt.fallback })}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
                  {inviteUrl ? (
                    <button
                      type="button"
                      className="profile-btn profile-btn--danger"
                      disabled={revokingInvite || savingInvite}
                      onClick={() => void handleRevokeInvite()}
                    >
                      {revokingInvite ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                      <span>{t('groupInviteRevokeBtn', { defaultValue: 'Thu hồi link' })}</span>
                    </button>
                  ) : <span />}

                  <button
                    type="button"
                    className="profile-btn profile-btn--primary"
                    data-modal-confirm="true"
                    disabled={savingInvite || revokingInvite}
                    onClick={() => void handleCreateConfiguredLink()}
                  >
                    {savingInvite ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                    <span>{t('groupInviteCreateConfiguredBtn', { defaultValue: 'Tạo link mới theo cấu hình' })}</span>
                  </button>
                </div>
              </div>
            )
          ) : loadingBans ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: 28 }}>
              <Loader2 size={22} className="animate-spin" />
            </div>
          ) : bannedUsers.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '24px 12px', opacity: 0.78 }}>
              <Ban size={24} style={{ margin: '0 auto 8px', opacity: 0.6 }} />
              <p style={{ margin: 0, fontSize: 13.5 }}>
                {t('groupBansEmpty', { defaultValue: 'Chưa có thành viên nào bị chặn khỏi nhóm này.' })}
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {bannedUsers.map((user) => (
                <div
                  key={user.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 12,
                    border: '1px solid var(--border-color, rgba(148,163,184,0.22))',
                    background: 'var(--bg-soft, rgba(148,163,184,0.06))',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <AvatarFallback name={user.fullName} src={user.avatarUrl} />
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ display: 'block', fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {user.fullName}
                      </strong>
                      <small style={{ display: 'block', opacity: 0.78, fontSize: 12 }}>
                        {user.reason ? `${user.reason} · ` : ''}
                        {formatDateTime(user.bannedAt)}
                      </small>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="profile-btn profile-btn--ghost"
                    disabled={unbanningId === user.id}
                    onClick={() => void handleUnban(user)}
                  >
                    {unbanningId === user.id ? <Loader2 size={14} className="animate-spin" /> : <UserCheck size={14} />}
                    <span>{t('groupUnbanBtn', { defaultValue: 'Gỡ cấm' })}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
