import type { ChangeEvent, FormEvent } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  HelpCircle,
  Lock,
  PauseCircle,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AuthUser } from '../../services/api/authApi'
import {
  downloadMyDataExport,
  type DeactivateAccountPayload,
  type DeleteAccountPayload,
} from '../../services/api/userApi'
import { AdminSelect } from '../views/admin/AdminSelect'
import { Card } from './SettingsPrimitives'

type DangerAction = 'deactivate' | 'delete' | null

type DangerZoneSectionProps = {
  highlightedSection: string | null
  currentUser: AuthUser | null
  selectedAction: DangerAction
  onSelectAction: (action: DangerAction) => void
  onCancelAction: () => void
  deactivateForm: DeactivateAccountPayload
  deactivateErrors: Record<string, string | undefined>
  isDeactivatingAccount: boolean
  handleDeactivateFieldChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void
  handleDeactivateAccountSubmit: (event: FormEvent<HTMLFormElement>) => void
  deleteForm: DeleteAccountPayload
  deleteErrors: Record<string, string | undefined>
  isDeletingAccount: boolean
  handleDeleteFieldChange: (event: ChangeEvent<HTMLInputElement>) => void
  handleDeleteAccountSubmit: (event: FormEvent<HTMLFormElement>) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
  lng?: string
  t: any
}

function formatEstimatedDeadline(lng?: string) {
  const target = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
  const locale = lng?.startsWith('en') ? 'en-US' : 'vi-VN'
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(target)
}

export function DangerZoneSection({
  highlightedSection,
  currentUser,
  selectedAction,
  onSelectAction,
  onCancelAction,
  deactivateForm,
  deactivateErrors,
  isDeactivatingAccount,
  handleDeactivateFieldChange,
  handleDeactivateAccountSubmit,
  deleteForm,
  deleteErrors,
  isDeletingAccount,
  handleDeleteFieldChange,
  handleDeleteAccountSubmit,
  pushToast,
  lng,
  t,
}: DangerZoneSectionProps) {
  const displayName = currentUser?.displayName || currentUser?.fullName || currentUser?.email || ''
  const avatarInitial = (displayName.trim()[0] || 'U').toUpperCase()
  const hasPassword = currentUser?.hasPassword !== false
  const estimatedDeadline = formatEstimatedDeadline(lng)
  const isBusy = isDeactivatingAccount || isDeletingAccount
  const [isExporting, setIsExporting] = useState(false)
  const pendingScrollActionRef = useRef<'deactivate' | 'delete' | null>(null)
  const scrollRafRef = useRef<number | null>(null)
  const deactivatePanelRef = useRef<HTMLFormElement>(null)
  const deletePanelRef = useRef<HTMLFormElement>(null)
  const isHighlighted =
    highlightedSection === 'deactivate-account' || highlightedSection === 'delete-account'

  const scrollToActionPanel = useCallback((action: 'deactivate' | 'delete') => {
    if (scrollRafRef.current !== null) {
      window.cancelAnimationFrame(scrollRafRef.current)
      scrollRafRef.current = null
    }
    const outerRaf = window.requestAnimationFrame(() => {
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null
        const target = action === 'delete' ? deletePanelRef.current : deactivatePanelRef.current
        if (!target) return
        const prefersReducedMotion = Boolean(
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
        )
        const rect = target.getBoundingClientRect()
        const block: ScrollLogicalPosition =
          rect.height > window.innerHeight * 0.85 ? 'start' : 'nearest'
        target.scrollIntoView({
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
          block,
        })
      })
    })
    scrollRafRef.current = outerRaf
  }, [])

  useEffect(() => {
    const pending = pendingScrollActionRef.current
    if (pending && selectedAction === pending) {
      pendingScrollActionRef.current = null
      scrollToActionPanel(pending)
    }
  }, [selectedAction, scrollToActionPanel])

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current)
        scrollRafRef.current = null
      }
    }
  }, [])

  function handleOptionClick(action: 'deactivate' | 'delete') {
    if (selectedAction === action) {
      scrollToActionPanel(action)
      return
    }
    pendingScrollActionRef.current = action
    onSelectAction(action)
  }

  return (
    <Card
      id="account-lifecycle"
      isHighlighted={isHighlighted}
      icon={<ShieldAlert size={16} />}
      iconVariant={selectedAction === 'delete' ? 'danger' : 'warning'}
      title={t('lifecycleTitle', { defaultValue: 'Vô hiệu hóa hoặc xóa tài khoản' })}
      description={t('lifecycleDesc', {
        defaultValue:
          'Chọn thao tác phù hợp bên dưới. Không có lựa chọn nào được chọn sẵn và thay đổi chỉ được gửi khi bạn xác nhận bước cuối.',
      })}
      warningBorder={selectedAction === 'deactivate'}
      dangerBorder={selectedAction === 'delete'}
    >
      <div className="sp-lifecycle">
        <div className="sp-lifecycle-account" aria-label={t('lifecycleActingAccount', { defaultValue: 'Tài khoản đang thao tác' })}>
          {currentUser?.avatarUrl ? (
            <img src={currentUser.avatarUrl} alt="" className="sp-lifecycle-avatar" loading="lazy" decoding="async" />
          ) : (
            <div className="sp-lifecycle-avatar-fallback" aria-hidden="true">
              {avatarInitial}
            </div>
          )}
          <div className="sp-lifecycle-account-meta">
            <span className="sp-lifecycle-account-label">
              {t('lifecycleActingAccount', { defaultValue: 'Tài khoản đang thao tác' })}
            </span>
            <strong>{displayName}</strong>
            {currentUser?.email ? <small>{currentUser.email}</small> : null}
          </div>
          <button
            type="button"
            className="sp-btn sp-btn--secondary sp-lifecycle-export-btn"
            disabled={isExporting}
            onClick={async () => {
              setIsExporting(true)
              try {
                await downloadMyDataExport()
                pushToast?.(t('exportMyDataSuccess'), 'info')
              } catch (error) {
                pushToast?.(
                  error instanceof Error ? error.message : t('exportMyDataError'),
                  'error',
                )
              } finally {
                setIsExporting(false)
              }
            }}
          >
            <Download size={15} aria-hidden="true" />
            <span>{isExporting ? t('exportMyDataLoading') : t('exportMyDataBtn')}</span>
          </button>
        </div>

        <div
          className="sp-lifecycle-options"
          role="radiogroup"
          aria-label={t('lifecycleTitle', { defaultValue: 'Vô hiệu hóa hoặc xóa tài khoản' })}
        >
          <button
            id="deactivate-account"
            type="button"
            role="radio"
            aria-checked={selectedAction === 'deactivate'}
            disabled={isBusy}
            className={`sp-lifecycle-option sp-lifecycle-option--warning${
              selectedAction === 'deactivate' ? ' is-selected' : ''
            }`}
            onClick={() => handleOptionClick('deactivate')}
          >
            <span className="sp-lifecycle-option-icon">
              <PauseCircle size={18} />
            </span>
            <span className="sp-lifecycle-option-body">
              <strong>{t('deactivateAccount')}</strong>
              <small>
                {t('lifecycleDeactivateShort', {
                  defaultValue: 'Ẩn tài khoản tạm thời, giữ dữ liệu và không lên lịch xóa.',
                })}
              </small>
            </span>
            <span className="sp-lifecycle-radio-dot" aria-hidden="true" />
          </button>

          <button
            id="delete-account"
            type="button"
            role="radio"
            aria-checked={selectedAction === 'delete'}
            disabled={isBusy}
            className={`sp-lifecycle-option sp-lifecycle-option--danger${
              selectedAction === 'delete' ? ' is-selected' : ''
            }`}
            onClick={() => handleOptionClick('delete')}
          >
            <span className="sp-lifecycle-option-icon">
              <Trash2 size={18} />
            </span>
            <span className="sp-lifecycle-option-body">
              <strong>{t('deleteAccount')}</strong>
              <small>
                {t('lifecycleDeleteShort', {
                  defaultValue: 'Ẩn ngay lập tức và lên lịch xóa vĩnh viễn sau 30 ngày.',
                })}
              </small>
            </span>
            <span className="sp-lifecycle-radio-dot" aria-hidden="true" />
          </button>
        </div>

        {selectedAction === 'deactivate' ? (
          <form
            ref={deactivatePanelRef}
            id="deactivate-form"
            className="sp-lifecycle-panel sp-lifecycle-panel--warning"
            onSubmit={handleDeactivateAccountSubmit}
          >
            <div className="sp-lifecycle-impact">
              <h3>
                <PauseCircle size={15} />
                <span>{t('lifecycleImpactTitle', { defaultValue: 'Ảnh hưởng khi vô hiệu hóa tạm thời' })}</span>
              </h3>
              <ul>
                <li>{t('lifecycleDeactivateImpact1', { defaultValue: 'Đăng xuất mọi thiết bị và dừng toàn bộ thông báo hoạt động.' })}</li>
                <li>{t('lifecycleDeactivateImpact2', { defaultValue: 'Ẩn hồ sơ, bài viết, tin và ghi chú khỏi bảng tin, tìm kiếm và liên kết trực tiếp.' })}</li>
                <li>{t('lifecycleDeactivateImpact3', { defaultValue: 'Tin nhắn cũ vẫn được giữ lại, nhưng người khác không thể gửi tin nhắn mới cho bạn.' })}</li>
                <li>{t('lifecycleDeactivateImpact4', { defaultValue: 'Không lên lịch xóa; bạn có thể chủ động kích hoạt lại bất cứ lúc nào khi đăng nhập.' })}</li>
              </ul>
            </div>

            <div className="sp-field-group">
              <div className="sp-field">
                <span className="sp-field-label--warning">
                  <HelpCircle size={13} />
                  <span>{t('deactivateReason')}</span>
                </span>
                <AdminSelect
                  ariaLabel={t('deactivateReason')}
                  className="sp-admin-select-full"
                  disabled={isBusy}
                  value={deactivateForm.reason || ''}
                  onChange={(val) =>
                    handleDeactivateFieldChange({
                      target: { name: 'reason', value: val },
                    } as ChangeEvent<HTMLSelectElement>)
                  }
                  options={[
                    { value: '', label: t('deactivateReasonPlaceholder') },
                    { value: 'break', label: t('deactivateReasonBreak') },
                    { value: 'not_needed', label: t('deactivateReasonNotNeeded') },
                    { value: 'privacy', label: t('deactivateReasonPrivacy') },
                    { value: 'other', label: t('deactivateReasonOther') },
                  ]}
                />
              </div>

              {hasPassword ? (
                <div className="sp-field">
                  <label htmlFor="deactivate-password" className="sp-field-label--warning">
                    <Lock size={13} />
                    <span>{t('currentPwd')}</span>
                  </label>
                  <input
                    autoComplete="current-password"
                    id="deactivate-password"
                    name="password"
                    onChange={handleDeactivateFieldChange}
                    placeholder={t('pwdPlaceholder')}
                    type="password"
                    value={deactivateForm.password || ''}
                    disabled={isBusy}
                  />
                  {deactivateErrors.password && <span className="sp-field-error">{deactivateErrors.password}</span>}
                </div>
              ) : (
                <p className="sp-lifecycle-oauth-note">
                  <CheckCircle2 size={14} />
                  <span>
                    {t('lifecycleOauthNote', {
                      defaultValue:
                        'Tài khoản này đăng nhập bằng dịch vụ liên kết (Google/Facebook) nên không yêu cầu mật khẩu.',
                    })}
                  </span>
                </p>
              )}
            </div>

            <div className="sp-lifecycle-actions">
              <button
                className="sp-btn sp-btn--danger-outline"
                type="button"
                disabled={isBusy}
                onClick={onCancelAction}
              >
                <X size={14} />
                <span>{t('lifecycleCancel', { defaultValue: 'Hủy' })}</span>
              </button>
              <button
                className="sp-btn sp-btn--warning"
                disabled={isBusy || (hasPassword && !deactivateForm.password)}
                type="submit"
              >
                <PauseCircle size={14} />
                <span>{isDeactivatingAccount ? t('deactivatingBtn') : t('deactivateBtn')}</span>
              </button>
            </div>
          </form>
        ) : null}

        {selectedAction === 'delete' ? (
          <form
            ref={deletePanelRef}
            id="delete-form"
            className="sp-lifecycle-panel sp-lifecycle-panel--danger"
            onSubmit={handleDeleteAccountSubmit}
          >
            <div className="sp-lifecycle-impact">
              <h3>
                <AlertTriangle size={15} />
                <span>{t('lifecycleDeleteImpactTitle', { defaultValue: 'Ảnh hưởng khi lên lịch xóa tài khoản (30 ngày)' })}</span>
              </h3>
              <ul>
                <li>{t('lifecycleDeleteImpact1', { defaultValue: 'Ẩn tài khoản ngay lập tức, đăng xuất mọi thiết bị và dừng toàn bộ thông báo.' })}</li>
                <li>{t('lifecycleDeleteImpact2', { defaultValue: 'Giữ lại lịch sử tin nhắn cũ nhưng chặn gửi tin nhắn mới tới tài khoản này.' })}</li>
                <li>{t('lifecycleDeleteImpact3', { defaultValue: 'Bạn có thể đăng nhập lại trước hạn để hủy yêu cầu xóa và khôi phục tài khoản.' })}</li>
                <li>{t('lifecycleDeleteImpact4', { defaultValue: 'Sau thời hạn 30 ngày, dữ liệu cá nhân bị xóa vĩnh viễn và tin nhắn cũ hiển thị "Tài khoản đã xoá".' })}</li>
              </ul>
              <div className="sp-lifecycle-deadline">
                <CalendarClock size={14} />
                <span>
                  {t('lifecycleEstimatedDeadline', {
                    date: estimatedDeadline,
                    defaultValue: `Thời hạn khôi phục dự kiến (theo múi giờ thiết bị): ${estimatedDeadline}`,
                  })}
                </span>
              </div>
            </div>

            <div className="sp-field-group">
              {hasPassword ? (
                <div className="sp-field">
                  <label htmlFor="delete-password" className="sp-field-label--danger">
                    <Lock size={13} />
                    <span>{t('currentPwd')}</span>
                  </label>
                  <input
                    autoComplete="current-password"
                    id="delete-password"
                    name="password"
                    onChange={handleDeleteFieldChange}
                    placeholder={t('pwdPlaceholder')}
                    type="password"
                    value={deleteForm.password || ''}
                    disabled={isBusy}
                  />
                  {deleteErrors.password && <span className="sp-field-error">{deleteErrors.password}</span>}
                </div>
              ) : (
                <p className="sp-lifecycle-oauth-note">
                  <CheckCircle2 size={14} />
                  <span>
                    {t('lifecycleOauthNote', {
                      defaultValue:
                        'Tài khoản này đăng nhập bằng dịch vụ liên kết (Google/Facebook) nên không yêu cầu mật khẩu.',
                    })}
                  </span>
                </p>
              )}

              <div className="sp-field">
                <label htmlFor="delete-confirm" className="sp-field-label--danger">
                  <AlertTriangle size={13} />
                  <span>{t('deleteConfirmLabel')}</span>
                </label>
                <input
                  autoComplete="off"
                  id="delete-confirm"
                  name="confirmationText"
                  onChange={handleDeleteFieldChange}
                  placeholder={t('deleteConfirmPlaceholder')}
                  value={deleteForm.confirmationText}
                  disabled={isBusy}
                />
                {deleteErrors.confirmationText && (
                  <span className="sp-field-error">{deleteErrors.confirmationText}</span>
                )}
              </div>
            </div>

            <div className="sp-lifecycle-actions">
              <button
                className="sp-btn sp-btn--danger-outline"
                type="button"
                disabled={isBusy}
                onClick={onCancelAction}
              >
                <X size={14} />
                <span>{t('lifecycleCancel', { defaultValue: 'Hủy' })}</span>
              </button>
              <button
                className="sp-btn sp-btn--danger"
                disabled={
                  isBusy ||
                  (hasPassword ? !deleteForm.password || !deleteForm.confirmationText : !deleteForm.confirmationText)
                }
                type="submit"
              >
                <Trash2 size={14} />
                <span>{isDeletingAccount ? t('deletingBtn') : t('lifecycleDeleteConfirmBtn', { defaultValue: 'Lên lịch xóa tài khoản' })}</span>
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </Card>
  )
}
