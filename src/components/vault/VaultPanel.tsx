import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent } from 'react'
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Database,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  Lock,
  LockOpen,
  MonitorSmartphone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldPlus,
  Trash2,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { vault } from '../../lib/e2ee/vault'
import {
  deleteVaultBackup,
  fetchVaultBackup,
  fetchVaultBackupMeta,
  uploadVaultBackup,
  type VaultBackupMeta,
} from '../../services/api/e2eeVaultApi'
import { getRealtimeSocket } from '../../services/realtime/realtime'
import {
  cleanupLegacyVaultSources,
  migrateLegacyVaultSources,
  scanLegacyVaultSources,
} from '../../lib/e2ee/legacyVaultMigration'
import type { LegacyCheckpoint, LegacyScan } from '../../lib/e2ee/legacyVaultMigration'
import { ConfirmDialog, type ConfirmDialogState } from '../ui/ConfirmDialog'
import './vault.css'

const subscribe = (listener: () => void) => vault.subscribe(listener)
const snapshot = () => vault.getState()

const copy = {
  en: {
    title: 'Local encrypted vault',
    description: 'Protect secret-chat keys and history saved in this browser profile. Signing in does not unlock this vault.',
    limits: 'This protects stored data, not an unlocked tab from malicious scripts, extensions or malware. Encrypted cloud backup only stores ciphertext locked by your vault passphrase.',
    recovery: 'The server never receives your vault passphrase or plaintext keys. If you forget the passphrase, neither your sign-in password nor OTP can recover the vault or its cloud backup.',
    passphrase: 'Separate vault passphrase', confirm: 'Confirm vault passphrase', minimum: 'Use at least 12 characters. Do not reuse your sign-in password.',
    acknowledge: 'I understand that losing the passphrase or browser storage can permanently lose my local secret-chat history.',
    create: 'Create vault', unlock: 'Unlock vault', lock: 'Lock vault now', retry: 'Check vault again',
    locked: 'Locked', unlocked: 'Unlocked', missing: 'Not created', creating: 'Creating vault…', unlocking: 'Unlocking vault…', error: 'Vault unavailable',
    hideVault: 'Hide vault bar', showVault: 'Show local encrypted vault', collapseVault: 'Collapse', expandVault: 'Expand', shortLabel: 'Vault',
    pending: 'Secret messages waiting to send will resume only while this vault is unlocked in this tab. The vault locks after 5 minutes of inactivity. Other chats remain available while locked. Secret actions are unavailable in browsers without the required tab-lock support.',
    actionError: 'The operation could not finish. Check your passphrase and available browser storage, then retry. Existing vault data has not been reset.',
    mismatch: 'The passphrases do not match.', account: 'Vault actions are unavailable until the current account is ready.', busy: 'Working…',
    migration: 'Existing local data',
    scanHelp: 'Scanning reads local record counts and checks draft structure without displaying message content. Nothing is imported or deleted until you confirm separately.',
    scan: 'Scan existing local data', noLegacy: 'No records were found in the known legacy locations. Unrecognized storage is not covered by this scan.',
    found: 'Legacy records found', unowned: 'Account ownership is not recorded', accountBound: 'Bound to this account',
    blockedSource: 'Needs classification before cleanup or secret-chat use',
    claim: 'I confirm these unscoped records belong to my current account:',
    migrateConsent: 'I authorize copying only the confirmed records into this vault. Originals will remain until a separately confirmed, verified cleanup.',
    migrate: 'Copy and verify / resume',
    migrationBlocked: 'Migration is incomplete or blocked. Originals remain. Unknown, mixed, corrupt or conflicting records need classification; secret-chat use must stay blocked.',
    verified: 'Copied records were read back and verified. The original unencrypted records still exist until you confirm cleanup.',
    cleanupConsent: 'Remove only the exact legacy records verified against this vault. This is logical removal, not guaranteed physical erasure of disk pages or backups.',
    cleanup: 'Remove verified legacy copies', cleaned: 'Verified legacy copies were logically removed. Physical erasure and external backups are not guaranteed.',
    source: { signal: 'Signal keys and sessions', plaintext: 'Local decrypted history', draft: 'Drafts', pending: 'Pending messages', cache: 'Shared chat cache', query: 'Shared query cache' },
    cloudTitle: 'Multi-device encrypted backup',
    cloudHelp: 'Back up your encrypted vault to sync secret-chat keys and history across devices. Only encrypted ciphertext leaves this browser.',
    cloudNone: 'No encrypted cloud backup yet.',
    cloudMeta: '{{count}} encrypted records · updated {{date}}',
    cloudBackupNow: 'Back up encrypted vault',
    cloudRestoreNow: 'Restore from cloud backup',
    cloudDelete: 'Delete cloud backup',
    cloudBackedUp: 'Encrypted vault backed up to cloud.',
    cloudRestored: 'Vault restored from cloud backup and unlocked.',
    cloudDeleted: 'Cloud backup deleted.',
    cloudNeedPassphrase: 'Enter your vault passphrase above to restore from cloud backup.',
    cloudNoBackup: 'No cloud backup found for this account.',
    changePassTitle: 'Change vault passphrase',
    oldPassLabel: 'Current vault passphrase',
    newPassLabel: 'New vault passphrase (min 12 chars)',
    confirmNewPassLabel: 'Confirm new vault passphrase',
    changePassBtn: 'Update passphrase',
    changePassSuccess: 'Vault passphrase updated successfully.',
    changePassMin: 'New passphrase must be at least 12 characters.',
    resetVaultTitle: 'Reset local vault',
    resetVaultWarning: 'This permanently deletes the local vault and secret-chat keys in this browser. Cloud backups remain untouched unless deleted separately.',
    resetVaultBtn: 'Reset local vault',
    resetVaultSuccess: 'Local vault has been reset. You can create a new vault or restore from cloud backup.',
  },
  vi: {
    title: 'Kho mã hóa cục bộ',
    description: 'Bảo vệ khóa và lịch sử trò chuyện bí mật lưu trong hồ sơ trình duyệt này. Đăng nhập không tự mở kho.',
    limits: 'Kho bảo vệ dữ liệu khi lưu, không chống mã độc, tiện ích hoặc script độc hại khi tab đang mở khóa. Sao lưu đám mây chỉ lưu bản mã hóa được khóa bằng mật khẩu kho của bạn.',
    recovery: 'Máy chủ không bao giờ nhận mật khẩu kho hoặc khóa gốc. Nếu quên mật khẩu kho, mật khẩu đăng nhập hoặc OTP đều không thể khôi phục kho hay bản sao lưu đám mây.',
    passphrase: 'Mật khẩu riêng để mở kho', confirm: 'Nhập lại mật khẩu kho', minimum: 'Dùng ít nhất 12 ký tự. Không dùng lại mật khẩu đăng nhập.',
    acknowledge: 'Tôi hiểu rằng mất mật khẩu kho hoặc dữ liệu trình duyệt có thể làm mất vĩnh viễn lịch sử trò chuyện bí mật cục bộ.',
    create: 'Tạo kho', unlock: 'Mở khóa kho', lock: 'Khóa kho ngay', retry: 'Kiểm tra lại kho',
    locked: 'Đã khóa', unlocked: 'Đã mở khóa', missing: 'Chưa tạo', creating: 'Đang tạo kho…', unlocking: 'Đang mở khóa…', error: 'Kho chưa khả dụng',
    hideVault: 'Ẩn thanh kho mã hóa', showVault: 'Hiện kho mã hóa cục bộ', collapseVault: 'Thu gọn', expandVault: 'Mở rộng', shortLabel: 'Kho E2EE',
    pending: 'Tin bí mật đang chờ chỉ gửi tiếp khi kho được mở trong tab này. Kho tự khóa sau 5 phút không hoạt động. Trò chuyện thường vẫn dùng được khi kho khóa. Trình duyệt không hỗ trợ khóa tab cần thiết sẽ không dùng được thao tác bí mật.',
    actionError: 'Chưa thể hoàn tất thao tác. Kiểm tra mật khẩu và dung lượng trình duyệt rồi thử lại. Dữ liệu kho hiện có chưa bị đặt lại.',
    mismatch: 'Hai mật khẩu kho không trùng nhau.', account: 'Chưa thể thao tác kho cho đến khi tài khoản hiện tại sẵn sàng.', busy: 'Đang xử lý…',
    migration: 'Dữ liệu cục bộ hiện có',
    scanHelp: 'Quét đọc số lượng bản ghi cục bộ và kiểm tra cấu trúc bản nháp, không hiển thị nội dung tin nhắn. Chỉ nhập hoặc xóa sau từng xác nhận riêng.',
    scan: 'Quét dữ liệu cục bộ cũ', noLegacy: 'Không tìm thấy bản ghi trong các vị trí cũ đã biết. Quét không bao gồm dữ liệu ở vị trí chưa nhận diện.',
    found: 'Bản ghi cũ được tìm thấy', unowned: 'Chưa ghi nhận tài khoản sở hữu', accountBound: 'Thuộc đúng tài khoản này',
    blockedSource: 'Cần phân loại trước khi dọn hoặc dùng trò chuyện bí mật',
    claim: 'Tôi xác nhận các bản ghi chưa gắn tài khoản này thuộc tài khoản hiện tại:',
    migrateConsent: 'Tôi cho phép sao chép các bản ghi đã xác nhận vào kho. Bản gốc được giữ đến khi có xác nhận dọn riêng sau kiểm chứng.',
    migrate: 'Sao chép và kiểm chứng / tiếp tục',
    migrationBlocked: 'Chuyển đổi chưa hoàn tất hoặc bị chặn. Bản gốc được giữ. Dữ liệu chưa phân loại, trộn tài khoản, lỗi hoặc xung đột cần xử lý; trò chuyện bí mật phải tiếp tục bị chặn.',
    verified: 'Đã đọc lại và kiểm chứng các bản ghi được sao chép. Bản gốc chưa mã hóa vẫn còn cho đến khi bạn xác nhận dọn.',
    cleanupConsent: 'Chỉ xóa đúng bản cũ đã kiểm chứng với kho này. Đây là xóa logic, không bảo đảm xóa vật lý trên đĩa hoặc trong bản sao lưu.',
    cleanup: 'Dọn các bản cũ đã kiểm chứng', cleaned: 'Đã xóa logic các bản cũ đã kiểm chứng. Không bảo đảm xóa vật lý hoặc các bản sao lưu bên ngoài.',
    source: { signal: 'Khóa và phiên Signal', plaintext: 'Lịch sử đã giải mã cục bộ', draft: 'Bản nháp', pending: 'Tin chờ gửi', cache: 'Cache trò chuyện chung', query: 'Cache truy vấn chung' },
    cloudTitle: 'Sao lưu mã hóa đa thiết bị',
    cloudHelp: 'Sao lưu kho mã hóa để đồng bộ khóa và lịch sử trò chuyện bí mật sang thiết bị khác. Chỉ dữ liệu đã mã hóa được gửi khỏi trình duyệt.',
    cloudNone: 'Chưa có bản sao lưu mã hóa trên đám mây.',
    cloudMeta: '{{count}} bản ghi mã hóa · cập nhật {{date}}',
    cloudBackupNow: 'Sao lưu kho mã hóa',
    cloudRestoreNow: 'Khôi phục từ đám mây',
    cloudDelete: 'Xóa bản sao lưu đám mây',
    cloudBackedUp: 'Đã sao lưu kho mã hóa lên đám mây.',
    cloudRestored: 'Đã khôi phục kho mã hóa từ đám mây và mở khóa.',
    cloudDeleted: 'Đã xóa bản sao lưu đám mây.',
    cloudNeedPassphrase: 'Hãy nhập mật khẩu kho ở phía trên trước khi khôi phục từ đám mây.',
    cloudNoBackup: 'Chưa tìm thấy bản sao lưu nào cho tài khoản này.',
    changePassTitle: 'Đổi mật khẩu kho mã hóa',
    oldPassLabel: 'Mật khẩu kho hiện tại',
    newPassLabel: 'Mật khẩu kho mới (tối thiểu 12 ký tự)',
    confirmNewPassLabel: 'Nhập lại mật khẩu kho mới',
    changePassBtn: 'Cập nhật mật khẩu kho',
    changePassSuccess: 'Đã cập nhật mật khẩu kho mã hóa thành công.',
    changePassMin: 'Mật khẩu kho mới phải có ít nhất 12 ký tự.',
    resetVaultTitle: 'Đặt lại kho cục bộ',
    resetVaultWarning: 'Thao tác này xóa vĩnh viễn kho cục bộ và khóa trò chuyện bí mật trên trình duyệt này. Bản sao lưu đám mây (nếu có) vẫn được giữ nguyên.',
    resetVaultBtn: 'Đặt lại kho cục bộ',
    resetVaultSuccess: 'Đã đặt lại kho cục bộ. Bạn có thể tạo kho mới hoặc khôi phục từ đám mây.',
  },
}

export function VaultPanel({
  userId,
  placement = 'settings',
}: {
  userId: string
  placement?: 'settings' | 'chat'
}) {
  const { i18n } = useTranslation()
  const text = copy[(i18n.resolvedLanguage || i18n.language).startsWith('en') ? 'en' : 'vi']
  const state = useSyncExternalStore(subscribe, snapshot, snapshot)
  const id = useId()
  const currentAccount = useRef(userId)
  currentAccount.current = userId
  const [passphrase, setPassphrase] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [acknowledged, setAcknowledged] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)

  useEffect(() => {
    const handleOpenVault = () => {
      setHiddenPersisted(false)
      setIsExpanded(true)
    }
    window.addEventListener('vault:open', handleOpenVault)
    return () => window.removeEventListener('vault:open', handleOpenVault)
  }, [])
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const [error, setError] = useState('')
  const [scan, setScan] = useState<LegacyScan | null>(null)
  const [checkpoint, setCheckpoint] = useState<LegacyCheckpoint | null>(null)
  const [claims, setClaims] = useState<string[]>([])
  const [migrationConsent, setMigrationConsent] = useState(false)
  const [cleanupConsent, setCleanupConsent] = useState(false)
  const [cloudMeta, setCloudMeta] = useState<VaultBackupMeta | null>(null)
  const [cloudStatusMsg, setCloudStatusMsg] = useState('')
  const [oldVaultPass, setOldVaultPass] = useState('')
  const [newVaultPass, setNewVaultPass] = useState('')
  const [confirmNewVaultPass, setConfirmNewVaultPass] = useState('')
  const [changePassMsg, setChangePassMsg] = useState('')
  const [isExpanded, setIsExpanded] = useState(false)
  const [isHidden, setIsHidden] = useState(() => {
    try {
      return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(`vault-launcher-hidden:${userId}`) === '1'
    } catch {
      return false
    }
  })

  const setHiddenPersisted = (nextHidden: boolean) => {
    setIsHidden(nextHidden)
    if (nextHidden) {
      setIsExpanded(false)
    }
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (nextHidden) {
          sessionStorage.setItem(`vault-launcher-hidden:${userId}`, '1')
        } else {
          sessionStorage.removeItem(`vault-launcher-hidden:${userId}`)
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }
  const accountReady = state.accountId === userId && !!userId
  const unlocked = accountReady && state.status === 'unlocked'
  const missing = accountReady && state.status === 'missing'
  const working = busy || state.status === 'creating' || state.status === 'unlocking'
  const visualState: 'unlocked' | 'locked' | 'missing' | 'working' | 'error' = !accountReady
    ? 'locked'
    : working
      ? 'working'
      : state.status === 'unlocked'
        ? 'unlocked'
        : state.status === 'error'
          ? 'error'
          : state.status === 'missing'
            ? 'missing'
            : 'locked'

  useEffect(() => {
    if (!isExpanded || confirmDialog) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsExpanded(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isExpanded, confirmDialog])

  function renderStatusIcon(size = 15) {
    if (visualState === 'unlocked') return <ShieldCheck size={size} aria-hidden="true" />
    if (visualState === 'working') return <Loader2 size={size} className="vault-spin" aria-hidden="true" />
    if (visualState === 'error') return <AlertTriangle size={size} aria-hidden="true" />
    if (visualState === 'missing') return <ShieldAlert size={size} aria-hidden="true" />
    return <Lock size={size} aria-hidden="true" />
  }

  useEffect(() => {
    setPassphrase(''); setConfirmation(''); setAcknowledged(false); setBusy(false)
    setError(''); setScan(null); setCheckpoint(null); setClaims([])
    setMigrationConsent(false); setCleanupConsent(false)
    if (vault.getState().accountId === userId) void vault.inspect().catch(() => {
      if (currentAccount.current === userId) setError(text.actionError)
    })
  }, [userId])

  useEffect(() => {
    let active = true
    setPassphrase(''); setConfirmation('')
    if (!unlocked) { setCheckpoint(null); return }
    void vault.get<LegacyCheckpoint>('migration', 'legacy-v1').then((value) => {
      if (active && currentAccount.current === userId) setCheckpoint(value ?? null)
    }).catch(() => { if (active) setError(text.actionError) })
    return () => { active = false }
  }, [unlocked, userId])

  useEffect(() => {
    if (!userId) return
    let active = true
    void fetchVaultBackupMeta()
      .then((meta) => {
        if (active && currentAccount.current === userId) setCloudMeta(meta)
      })
      .catch(() => {})

    const socket = getRealtimeSocket()
    const handleBackupUpdated = (meta: VaultBackupMeta) => {
      if (active && currentAccount.current === userId && meta) setCloudMeta(meta)
    }
    socket?.on('e2ee:vault-backup-updated', handleBackupUpdated)
    return () => {
      active = false
      socket?.off('e2ee:vault-backup-updated', handleBackupUpdated)
    }
  }, [userId])

  function formatBackupDate(value?: string | null): string {
    if (!value) return '—'
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return '—'
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }

  function getDeviceLabel(): string {
    if (typeof navigator === 'undefined') return 'Browser'
    const ua = navigator.userAgent || ''
    if (/Edg\//.test(ua)) return 'Edge'
    if (/Chrome\//.test(ua)) return 'Chrome'
    if (/Firefox\//.test(ua)) return 'Firefox'
    if (/Safari\//.test(ua)) return 'Safari'
    return 'Browser'
  }

  async function run(operation: () => Promise<void>) {
    const account = userId
    if (vault.getState().accountId !== account || inFlight.current) return
    inFlight.current = true
    setBusy(true); setError('')
    try { await operation() } catch {
      if (currentAccount.current === account) setError(text.actionError)
    } finally {
      inFlight.current = false
      if (currentAccount.current === account) setBusy(false)
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    if (missing && passphrase !== confirmation) { setError(text.mismatch); return }
    if (missing && (!acknowledged || passphrase.length < 12)) return
    const secret = passphrase
    setPassphrase(''); setConfirmation('')
    void run(async () => { if (missing) await vault.create(secret); else await vault.unlock(secret) })
  }
  const consent = { accountId: userId, confirmed: true as const, ownedUnscopedSourceIds: claims }
  const statusText = accountReady ? text[state.status as keyof Pick<typeof text, 'missing' | 'locked' | 'creating' | 'unlocking' | 'unlocked' | 'error'>] : text.account

  if (isHidden) {
    return (
      <div
        className={`vault-launcher vault-launcher--minimized vault-launcher--${placement}`}
        data-vault-state={visualState}
      >
        <button
          type="button"
          className={`vault-mini-fab is-${visualState}`}
          onClick={() => setHiddenPersisted(false)}
          title={`${text.showVault} (${statusText})`}
          aria-label={`${text.showVault}: ${statusText}`}
        >
          <span className={`vault-status-badge-icon is-${visualState}`}>
            {renderStatusIcon(15)}
          </span>
          <span className="vault-mini-fab__label">{text.shortLabel}</span>
          <span className={`vault-status-dot is-${visualState}`} aria-hidden="true" />
          <ChevronLeft size={14} className="vault-mini-fab__chevron" aria-hidden="true" />
        </button>
      </div>
    )
  }

  return (
    <div
      className={`vault-launcher vault-launcher--${placement}${isExpanded ? ' is-open' : ''}`}
      data-vault-state={visualState}
    >
      {isExpanded && (
        <section className="vault-panel" aria-labelledby={`${id}-title`} aria-busy={working}>
          <header className="vault-panel__header">
            <div className="vault-panel__title-group">
              <span className={`vault-status-badge-icon vault-status-badge-icon--lg is-${visualState}`}>
                {renderStatusIcon(17)}
              </span>
              <h2 id={`${id}-title`}>{text.title}</h2>
            </div>
            <div className="vault-panel__header-actions">
              <span className={`vault-status-pill is-${visualState}`} role="status">
                <span className="vault-status-dot" aria-hidden="true" />
                <span>{statusText}</span>
              </span>
              <button
                type="button"
                className="vault-header-icon-btn"
                onClick={() => setIsExpanded(false)}
                title={text.collapseVault}
                aria-label={text.collapseVault}
              >
                <ChevronDown size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="vault-header-icon-btn"
                onClick={() => setHiddenPersisted(true)}
                title={text.hideVault}
                aria-label={text.hideVault}
              >
                <EyeOff size={15} aria-hidden="true" />
              </button>
            </div>
          </header>
          <p className="vault-panel__lead">{text.description}</p>
          <p className="vault-panel__notice">
            <AlertTriangle size={16} className="vault-inline-icon" aria-hidden="true" />
            <span>{text.recovery}</span>
          </p>
          <div className="vault-panel__meta-list">
            <p className="vault-panel__muted vault-panel__meta-row">
              <Info size={14} className="vault-inline-icon" aria-hidden="true" />
              <span>{text.limits}</span>
            </p>
            <p className="vault-panel__muted vault-panel__meta-row">
              <Clock size={14} className="vault-inline-icon" aria-hidden="true" />
              <span>{text.pending}</span>
            </p>
          </div>
          {error && (
            <p id={`${id}-error`} className="vault-panel__error" role="alert">
              <ShieldAlert size={16} className="vault-inline-icon" aria-hidden="true" />
              <span>{error}</span>
            </p>
          )}
          {accountReady && (missing || state.status === 'locked') && (
            <form className="vault-panel__form" onSubmit={submit}>
              <label htmlFor={`${id}-passphrase`} className="vault-panel__field-label">
                <KeyRound size={14} aria-hidden="true" />
                <span>{text.passphrase}</span>
              </label>
              <input id={`${id}-passphrase`} name="vault-passphrase" type="password" maxLength={1024} autoComplete={missing ? 'new-password' : 'current-password'} minLength={missing ? 12 : undefined} required value={passphrase} onChange={(event) => setPassphrase(event.target.value)} disabled={working} aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`} />
              <small id={`${id}-hint`}>{missing ? text.minimum : text.recovery}</small>
              {missing && <>
                <label htmlFor={`${id}-confirmation`} className="vault-panel__field-label">
                  <KeyRound size={14} aria-hidden="true" />
                  <span>{text.confirm}</span>
                </label>
                <input id={`${id}-confirmation`} name="vault-passphrase-confirmation" type="password" maxLength={1024} autoComplete="new-password" minLength={12} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} disabled={working} />
                <label className="vault-panel__check"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} disabled={working} required /><span>{text.acknowledge}</span></label>
              </>}
              <button type="submit" className="vault-panel__primary" disabled={working || (missing && !acknowledged)}>
                {working ? <Loader2 size={15} className="vault-spin" aria-hidden="true" /> : missing ? <ShieldPlus size={15} aria-hidden="true" /> : <LockOpen size={15} aria-hidden="true" />}
                <span>{working ? text.busy : missing ? text.create : text.unlock}</span>
              </button>
            </form>
          )}
          {accountReady && state.status === 'error' && (
            <button type="button" disabled={working} onClick={() => void run(async () => { await vault.inspect() })}>
              <RefreshCw size={15} aria-hidden="true" />
              <span>{text.retry}</span>
            </button>
          )}
          {unlocked && (
            <>
              <button type="button" onClick={() => { setPassphrase(''); setConfirmation(''); vault.lock() }}>
                <Lock size={15} aria-hidden="true" />
                <span>{text.lock}</span>
              </button>
              <section className="vault-panel__migration" aria-labelledby={`${id}-changepass-title`}>
                <h3 id={`${id}-changepass-title`} className="vault-panel__section-title">
                  <KeyRound size={16} aria-hidden="true" />
                  <span>{text.changePassTitle}</span>
                </h3>
                <form
                  className="vault-panel__form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    setChangePassMsg('')
                    if (newVaultPass.length < 12) {
                      setError(text.changePassMin)
                      return
                    }
                    if (newVaultPass !== confirmNewVaultPass) {
                      setError(text.mismatch)
                      return
                    }
                    const oldSecret = oldVaultPass
                    const newSecret = newVaultPass
                    setOldVaultPass('')
                    setNewVaultPass('')
                    setConfirmNewVaultPass('')
                    void run(async () => {
                      await vault.changePassphrase(oldSecret, newSecret)
                      if (currentAccount.current === userId) {
                        setChangePassMsg(text.changePassSuccess)
                      }
                    })
                  }}
                >
                  <label htmlFor={`${id}-old-pass`} className="vault-panel__field-label">
                    <span>{text.oldPassLabel}</span>
                  </label>
                  <input
                    id={`${id}-old-pass`}
                    type="password"
                    autoComplete="current-password"
                    required
                    value={oldVaultPass}
                    onChange={(event) => setOldVaultPass(event.target.value)}
                    disabled={working}
                  />
                  <label htmlFor={`${id}-new-pass`} className="vault-panel__field-label">
                    <span>{text.newPassLabel}</span>
                  </label>
                  <input
                    id={`${id}-new-pass`}
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    required
                    value={newVaultPass}
                    onChange={(event) => setNewVaultPass(event.target.value)}
                    disabled={working}
                  />
                  <label htmlFor={`${id}-confirm-new-pass`} className="vault-panel__field-label">
                    <span>{text.confirmNewPassLabel}</span>
                  </label>
                  <input
                    id={`${id}-confirm-new-pass`}
                    type="password"
                    autoComplete="new-password"
                    minLength={12}
                    required
                    value={confirmNewVaultPass}
                    onChange={(event) => setConfirmNewVaultPass(event.target.value)}
                    disabled={working}
                  />
                  {changePassMsg && (
                    <p className="vault-panel__notice" role="status">
                      <CheckCircle2 size={15} className="vault-inline-icon is-success" aria-hidden="true" />
                      <span>{changePassMsg}</span>
                    </p>
                  )}
                  <button type="submit" className="vault-panel__primary" disabled={working}>
                    <KeyRound size={15} aria-hidden="true" />
                    <span>{working ? text.busy : text.changePassBtn}</span>
                  </button>
                </form>
              </section>
            </>
          )}
          {accountReady && !missing && (
            <section className="vault-panel__migration" aria-labelledby={`${id}-reset-title`}>
              <h3 id={`${id}-reset-title`} className="vault-panel__section-title">
                <Trash2 size={16} aria-hidden="true" />
                <span>{text.resetVaultTitle}</span>
              </h3>
              <p className="vault-panel__muted">{text.resetVaultWarning}</p>
              <button
                type="button"
                className="vault-panel__danger-btn"
                disabled={working}
                onClick={() => {
                  setConfirmDialog({
                    title: text.resetVaultTitle,
                    description: text.resetVaultWarning,
                    confirmLabel: text.resetVaultBtn,
                    tone: 'danger',
                    onConfirm: async () => {
                      setConfirmDialog(null)
                      await run(async () => {
                        setCloudStatusMsg('')
                        setChangePassMsg('')
                        await vault.resetLocalVault()
                        if (currentAccount.current === userId) {
                          setCloudStatusMsg(text.resetVaultSuccess)
                        }
                      })
                    },
                  })
                }}
              >
                <Trash2 size={15} aria-hidden="true" />
                <span>{text.resetVaultBtn}</span>
              </button>
            </section>
          )}
          {accountReady && (
            <section className="vault-panel__migration vault-panel__cloud" aria-labelledby={`${id}-cloud-title`}>
              <h3 id={`${id}-cloud-title`} className="vault-panel__section-title">
                <Cloud size={16} aria-hidden="true" />
                <span>{text.cloudTitle}</span>
              </h3>
              <p className="vault-panel__muted">{text.cloudHelp}</p>
              <p className="vault-panel__status vault-panel__cloud-meta" role="status">
                {cloudMeta?.exists ? (
                  <>
                    <CheckCircle2 size={15} className="vault-inline-icon is-success" aria-hidden="true" />
                    <span>
                      {text.cloudMeta
                        .replace('{{count}}', String(cloudMeta.recordCount))
                        .replace('{{date}}', formatBackupDate(cloudMeta.updatedAt))}
                    </span>
                    {cloudMeta.deviceLabel && (
                      <span className="vault-device-chip">
                        <MonitorSmartphone size={12} aria-hidden="true" />
                        <span>{cloudMeta.deviceLabel}</span>
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <CloudOff size={15} className="vault-inline-icon" aria-hidden="true" />
                    <span>{text.cloudNone}</span>
                  </>
                )}
              </p>
              {cloudStatusMsg && (
                <p className="vault-panel__notice" role="status">
                  <CheckCircle2 size={15} className="vault-inline-icon" aria-hidden="true" />
                  <span>{cloudStatusMsg}</span>
                </p>
              )}
              <div className="vault-panel__cloud-actions">
                {unlocked && (
                  <button
                    type="button"
                    className="vault-panel__primary"
                    disabled={working}
                    onClick={() => void run(async () => {
                      setCloudStatusMsg('')
                      const envelope = await vault.exportEncryptedBackup(getDeviceLabel())
                      const meta = await uploadVaultBackup(envelope)
                      if (currentAccount.current === userId) {
                        setCloudMeta(meta)
                        setCloudStatusMsg(text.cloudBackedUp)
                      }
                    })}
                  >
                    <CloudUpload size={15} />
                    <span>{working ? text.busy : text.cloudBackupNow}</span>
                  </button>
                )}
                {!unlocked && cloudMeta?.exists && (
                  <button
                    type="button"
                    className="vault-panel__primary"
                    disabled={working}
                    onClick={() => {
                      if (!passphrase || passphrase.length < 12) {
                        setError(text.cloudNeedPassphrase)
                        return
                      }
                      const secret = passphrase
                      setConfirmDialog({
                        title: text.cloudRestoreNow,
                        description: text.cloudHelp,
                        confirmLabel: text.cloudRestoreNow,
                        tone: 'danger',
                        onConfirm: async () => {
                          setConfirmDialog(null)
                          setPassphrase(''); setConfirmation('')
                          await run(async () => {
                            setCloudStatusMsg('')
                            const res = await fetchVaultBackup()
                            if (!res.exists || !res.backup) {
                              setError(text.cloudNoBackup)
                              return
                            }
                            await vault.restoreEncryptedBackup(res.backup, secret)
                            if (currentAccount.current === userId) {
                              setCloudStatusMsg(text.cloudRestored)
                            }
                          })
                        },
                      })
                    }}
                  >
                    <CloudDownload size={15} />
                    <span>{working ? text.busy : text.cloudRestoreNow}</span>
                  </button>
                )}
                {unlocked && cloudMeta?.exists && (
                  <button
                    type="button"
                    className="vault-panel__danger-btn"
                    disabled={working}
                    onClick={() => {
                      setConfirmDialog({
                        title: text.cloudDelete,
                        description: text.recovery,
                        confirmLabel: text.cloudDelete,
                        tone: 'danger',
                        onConfirm: async () => {
                          setConfirmDialog(null)
                          await run(async () => {
                            setCloudStatusMsg('')
                            const res = await deleteVaultBackup()
                            if (currentAccount.current === userId) {
                              setCloudMeta({
                                exists: Boolean(res.exists),
                                version: null,
                                recordCount: 0,
                                deviceLabel: null,
                                updatedAt: null,
                              })
                              setCloudStatusMsg(text.cloudDeleted)
                            }
                          })
                        },
                      })
                    }}
                  >
                    <Trash2 size={15} />
                    <span>{text.cloudDelete}</span>
                  </button>
                )}
              </div>
            </section>
          )}
          {accountReady && <section className="vault-panel__migration" aria-labelledby={`${id}-migration-title`}>
            <h3 id={`${id}-migration-title`} className="vault-panel__section-title">
              <Database size={16} aria-hidden="true" />
              <span>{text.migration}</span>
            </h3>
            <p className="vault-panel__muted">{text.scanHelp}</p>
            <button type="button" disabled={working} onClick={() => void run(async () => {
              const result = await scanLegacyVaultSources(userId)
              if (currentAccount.current !== userId) return
              setScan(result); setClaims([]); setMigrationConsent(false); setCleanupConsent(false)
            })}>
              <Search size={15} aria-hidden="true" />
              <span>{text.scan}</span>
            </button>
            {scan && (scan.total === 0 ? <p role="status" className="vault-panel__muted">{text.noLegacy}</p> : <>
              <p>{text.found}: {scan.total}</p>
              <ul className="vault-panel__sources">{scan.sources.map((source) => <li key={source.id}>
                <strong>{text.source[source.label]}: {source.count}</strong>
                <span>{source.unowned ? text.unowned : text.accountBound}</span>
                {source.blocked && <span>{text.blockedSource}</span>}
                {source.unowned && <label className="vault-panel__check"><input type="checkbox" disabled={working || !unlocked} checked={claims.includes(source.id)} onChange={(event) => setClaims((previous) => event.target.checked ? [...previous, source.id] : previous.filter((entry) => entry !== source.id))} /><span>{text.claim} {text.source[source.label]}</span></label>}
              </li>)}</ul>
              {unlocked && <>
                <label className="vault-panel__check"><input type="checkbox" checked={migrationConsent} disabled={working} onChange={(event) => setMigrationConsent(event.target.checked)} /><span>{text.migrateConsent}</span></label>
                <button type="button" className="vault-panel__primary" disabled={working || !migrationConsent} onClick={() => void run(async () => {
                  const result = await migrateLegacyVaultSources(vault, consent)
                  if (currentAccount.current === userId) { setCheckpoint(result); setCleanupConsent(false) }
                })}>
                  <ArrowRightLeft size={15} aria-hidden="true" />
                  <span>{text.migrate}</span>
                </button>
              </>}
            </>)}
            {unlocked && checkpoint?.status === 'blocked' && (
              <p className="vault-panel__notice" role="status">
                <AlertTriangle size={15} className="vault-inline-icon" aria-hidden="true" />
                <span>{text.migrationBlocked}</span>
              </p>
            )}
            {unlocked && checkpoint?.status === 'copying' && (
              <p className="vault-panel__notice" role="status">
                <AlertTriangle size={15} className="vault-inline-icon" aria-hidden="true" />
                <span>{text.migrationBlocked}</span>
              </p>
            )}
            {unlocked && checkpoint?.status === 'verified' && <>
              <p role="status" className="vault-panel__meta-row">
                <CheckCircle2 size={15} className="vault-inline-icon is-success" aria-hidden="true" />
                <span>{text.verified}</span>
              </p>
              <label className="vault-panel__check"><input type="checkbox" checked={cleanupConsent} disabled={working} onChange={(event) => setCleanupConsent(event.target.checked)} /><span>{text.cleanupConsent}</span></label>
              <button type="button" className="vault-panel__danger-btn" disabled={working || !cleanupConsent} onClick={() => void run(async () => {
                const result = await cleanupLegacyVaultSources(vault, { ...consent, cleanupConfirmed: true })
                if (currentAccount.current === userId) { setCheckpoint(result); setScan(null); setCleanupConsent(false) }
              })}>
                <Trash2 size={15} aria-hidden="true" />
                <span>{text.cleanup}</span>
              </button>
            </>}
            {unlocked && checkpoint?.status === 'cleaned' && (
              <p role="status" className="vault-panel__meta-row">
                <CheckCircle2 size={15} className="vault-inline-icon is-success" aria-hidden="true" />
                <span>{text.cleaned}</span>
              </p>
            )}
          </section>}
        </section>
      )}

      <div className="vault-launcher__bar">
        <button
          type="button"
          className="vault-launcher__toggle"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          title={`${text.title}: ${statusText} — ${isExpanded ? text.collapseVault : text.expandVault}`}
        >
          <span className={`vault-status-badge-icon is-${visualState}`}>
            {renderStatusIcon(15)}
          </span>
          <span className="vault-launcher__label-wrap">
            <span className="vault-launcher__title-full">{text.title}</span>
            <span className="vault-launcher__title-short" aria-hidden="true">{text.shortLabel}</span>
          </span>
          <span className={`vault-status-pill vault-status-pill--compact is-${visualState}`}>
            <span className="vault-status-dot" aria-hidden="true" />
            <span>{statusText}</span>
          </span>
          {cloudMeta?.exists && (
            <span
              className="vault-cloud-indicator"
              title={text.cloudTitle}
              aria-label={text.cloudTitle}
            >
              <Cloud size={13} aria-hidden="true" />
            </span>
          )}
          <span className="vault-launcher__chevron" aria-hidden="true">
            {isExpanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </span>
        </button>

        <span className="vault-launcher__divider" aria-hidden="true" />

        <button
          type="button"
          className="vault-launcher__hide-btn"
          onClick={() => setHiddenPersisted(true)}
          title={text.hideVault}
          aria-label={text.hideVault}
        >
          <EyeOff size={15} aria-hidden="true" />
        </button>
      </div>
      <ConfirmDialog
        dialog={confirmDialog}
        isWorking={working}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={() => {
          void confirmDialog?.onConfirm()
        }}
      />
    </div>
  )
}
