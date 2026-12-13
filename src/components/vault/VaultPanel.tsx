import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent } from 'react'
import { ChevronDown, ChevronUp, EyeOff, Lock, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { vault } from '../../lib/e2ee/vault'
import {
  cleanupLegacyVaultSources,
  migrateLegacyVaultSources,
  scanLegacyVaultSources,
} from '../../lib/e2ee/legacyVaultMigration'
import type { LegacyCheckpoint, LegacyScan } from '../../lib/e2ee/legacyVaultMigration'
import './vault.css'

const subscribe = (listener: () => void) => vault.subscribe(listener)
const snapshot = () => vault.getState()

const copy = {
  en: {
    title: 'Local encrypted vault',
    description: 'Protect secret-chat keys and history saved in this browser profile. Signing in does not unlock this vault.',
    limits: 'This protects stored data, not an unlocked tab from malicious scripts, extensions or malware. History is local to this device; it is not synchronized between devices.',
    recovery: 'There is no server recovery. Your sign-in password or OTP cannot recover the vault if you forget its passphrase or clear browser storage.',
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
  },
  vi: {
    title: 'Kho mã hóa cục bộ',
    description: 'Bảo vệ khóa và lịch sử trò chuyện bí mật lưu trong hồ sơ trình duyệt này. Đăng nhập không tự mở kho.',
    limits: 'Kho bảo vệ dữ liệu khi lưu, không chống mã độc, tiện ích hoặc script độc hại khi tab đang mở khóa. Lịch sử chỉ có trên thiết bị này, không đồng bộ giữa thiết bị.',
    recovery: 'Không có khôi phục từ máy chủ. Mật khẩu đăng nhập hoặc OTP không khôi phục được kho nếu quên mật khẩu kho hoặc xóa dữ liệu trình duyệt.',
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
  },
}

export function VaultPanel({ userId }: { userId: string }) {
  const { i18n } = useTranslation()
  const text = copy[(i18n.resolvedLanguage || i18n.language).startsWith('en') ? 'en' : 'vi']
  const state = useSyncExternalStore(subscribe, snapshot, snapshot)
  const id = useId()
  const currentAccount = useRef(userId)
  currentAccount.current = userId
  const [passphrase, setPassphrase] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [acknowledged, setAcknowledged] = useState(false)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const [error, setError] = useState('')
  const [scan, setScan] = useState<LegacyScan | null>(null)
  const [checkpoint, setCheckpoint] = useState<LegacyCheckpoint | null>(null)
  const [claims, setClaims] = useState<string[]>([])
  const [migrationConsent, setMigrationConsent] = useState(false)
  const [cleanupConsent, setCleanupConsent] = useState(false)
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
      <div className="vault-launcher vault-launcher--minimized">
        <button
          type="button"
          className={`vault-mini-fab${unlocked ? ' is-unlocked' : ''}`}
          onClick={() => setHiddenPersisted(false)}
          title={`${text.showVault} (${statusText})`}
          aria-label={`${text.showVault}: ${statusText}`}
        >
          {unlocked ? <ShieldCheck size={16} /> : <Lock size={15} />}
          <span>{text.shortLabel}</span>
          <ChevronUp size={14} />
        </button>
      </div>
    )
  }

  return (
    <div className={`vault-launcher${isExpanded ? ' is-open' : ''}`}>
      {isExpanded && (
        <section className="vault-panel" aria-labelledby={`${id}-title`} aria-busy={working}>
          <header className="vault-panel__header">
            <h2 id={`${id}-title`}>{text.title}</h2>
            <div className="vault-panel__header-actions">
              <p className="vault-panel__status" role="status">{statusText}</p>
              <button
                type="button"
                className="vault-header-icon-btn"
                onClick={() => setIsExpanded(false)}
                title={text.collapseVault}
                aria-label={text.collapseVault}
              >
                <ChevronDown size={16} />
              </button>
            </div>
          </header>
          <p>{text.description}</p>
          <p className="vault-panel__notice">{text.recovery}</p>
          <p className="vault-panel__muted">{text.limits}</p>
          <p className="vault-panel__muted">{text.pending}</p>
          {error && <p id={`${id}-error`} className="vault-panel__error" role="alert">{error}</p>}
          {accountReady && (missing || state.status === 'locked') && (
            <form className="vault-panel__form" onSubmit={submit}>
              <label htmlFor={`${id}-passphrase`}>{text.passphrase}</label>
              <input id={`${id}-passphrase`} name="vault-passphrase" type="password" maxLength={1024} autoComplete={missing ? 'new-password' : 'current-password'} minLength={missing ? 12 : undefined} required value={passphrase} onChange={(event) => setPassphrase(event.target.value)} disabled={working} aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`} />
              <small id={`${id}-hint`}>{missing ? text.minimum : text.recovery}</small>
              {missing && <>
                <label htmlFor={`${id}-confirmation`}>{text.confirm}</label>
                <input id={`${id}-confirmation`} name="vault-passphrase-confirmation" type="password" maxLength={1024} autoComplete="new-password" minLength={12} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} disabled={working} />
                <label className="vault-panel__check"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} disabled={working} required /><span>{text.acknowledge}</span></label>
              </>}
              <button type="submit" className="vault-panel__primary" disabled={working || (missing && !acknowledged)}>{working ? text.busy : missing ? text.create : text.unlock}</button>
            </form>
          )}
          {accountReady && state.status === 'error' && <button type="button" disabled={working} onClick={() => void run(async () => { await vault.inspect() })}>{text.retry}</button>}
          {unlocked && <button type="button" onClick={() => { setPassphrase(''); setConfirmation(''); vault.lock() }}>{text.lock}</button>}
          {accountReady && <section className="vault-panel__migration" aria-labelledby={`${id}-migration-title`}>
            <h3 id={`${id}-migration-title`}>{text.migration}</h3>
            <p>{text.scanHelp}</p>
            <button type="button" disabled={working} onClick={() => void run(async () => {
              const result = await scanLegacyVaultSources(userId)
              if (currentAccount.current !== userId) return
              setScan(result); setClaims([]); setMigrationConsent(false); setCleanupConsent(false)
            })}>{text.scan}</button>
            {scan && (scan.total === 0 ? <p role="status">{text.noLegacy}</p> : <>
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
                })}>{text.migrate}</button>
              </>}
            </>)}
            {unlocked && checkpoint?.status === 'blocked' && <p className="vault-panel__notice" role="status">{text.migrationBlocked}</p>}
            {unlocked && checkpoint?.status === 'copying' && <p className="vault-panel__notice" role="status">{text.migrationBlocked}</p>}
            {unlocked && checkpoint?.status === 'verified' && <>
              <p role="status">{text.verified}</p>
              <label className="vault-panel__check"><input type="checkbox" checked={cleanupConsent} disabled={working} onChange={(event) => setCleanupConsent(event.target.checked)} /><span>{text.cleanupConsent}</span></label>
              <button type="button" disabled={working || !cleanupConsent} onClick={() => void run(async () => {
                const result = await cleanupLegacyVaultSources(vault, { ...consent, cleanupConfirmed: true })
                if (currentAccount.current === userId) { setCheckpoint(result); setScan(null); setCleanupConsent(false) }
              })}>{text.cleanup}</button>
            </>}
            {unlocked && checkpoint?.status === 'cleaned' && <p role="status">{text.cleaned}</p>}
          </section>}
        </section>
      )}

      <div className="vault-launcher__bar">
        <button
          type="button"
          className="vault-launcher__toggle"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          title={isExpanded ? text.collapseVault : text.expandVault}
        >
          {unlocked ? <ShieldCheck size={15} className="vault-status-icon is-unlocked" /> : <Lock size={15} className="vault-status-icon" />}
          <span className="vault-launcher__summary-text">{text.title}: {statusText}</span>
          {isExpanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>

        <button
          type="button"
          className="vault-launcher__hide-btn"
          onClick={() => setHiddenPersisted(true)}
          title={text.hideVault}
          aria-label={text.hideVault}
        >
          <EyeOff size={15} />
        </button>
      </div>
    </div>
  )
}
