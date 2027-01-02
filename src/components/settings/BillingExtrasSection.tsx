import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  Hash,
  Loader2,
  Mail,
  MapPin,
  RotateCcw,
  Send,
  X,
  XCircle,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type {
  SubscriptionTransaction,
  UserBillingProfile,
} from '../../services/api/subscriptionApi'
import { formatPlanPriceVnd } from '../../utils/subscriptionPlans'
import {
  validateVatBillingProfile,
  type VatBillingErrorCode,
} from '../../utils/vatBillingValidation'

type VatBillingProfileCardProps = {
  profile?: UserBillingProfile
  onSave: (payload: {
    companyName?: string
    taxId?: string
    billingAddress?: string
    billingEmail?: string
  }) => Promise<void>
}

export function VatBillingProfileCard({ profile, onSave }: VatBillingProfileCardProps) {
  const { t } = useTranslation('common')
  const [companyName, setCompanyName] = useState(profile?.companyName || '')
  const [taxId, setTaxId] = useState(profile?.taxId || '')
  const [billingAddress, setBillingAddress] = useState(profile?.billingAddress || '')
  const [billingEmail, setBillingEmail] = useState(profile?.billingEmail || '')
  const [touched, setTouched] = useState<Record<string, boolean>>({})
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    setCompanyName(profile?.companyName || '')
    setTaxId(profile?.taxId || '')
    setBillingAddress(profile?.billingAddress || '')
    setBillingEmail(profile?.billingEmail || '')
    setTouched({})
  }, [profile?.companyName, profile?.taxId, profile?.billingAddress, profile?.billingEmail])

  const validation = useMemo(
    () =>
      validateVatBillingProfile(
        { companyName, taxId, billingAddress, billingEmail },
        profile,
      ),
    [companyName, taxId, billingAddress, billingEmail, profile],
  )

  const getErrorText = (code?: VatBillingErrorCode) => {
    if (!code) return ''
    switch (code) {
      case 'companyRequired':
        return t('billingPage.vatErrors.companyRequired', {
          defaultValue: 'Vui lòng nhập tên công ty / tổ chức khi khai báo MST hoặc địa chỉ',
        })
      case 'companyTooShort':
        return t('billingPage.vatErrors.companyTooShort', {
          defaultValue: 'Tên công ty / tổ chức tối thiểu 2 ký tự',
        })
      case 'companyTooLong':
        return t('billingPage.vatErrors.companyTooLong', {
          defaultValue: 'Tên công ty / tổ chức tối đa 180 ký tự',
        })
      case 'taxIdInvalid':
        return t('billingPage.vatErrors.taxIdInvalid', {
          defaultValue: 'MST / VAT gồm 8–20 ký tự (chữ, số hoặc dấu gạch ngang, VD: 0101234567)',
        })
      case 'addressTooShort':
        return t('billingPage.vatErrors.addressTooShort', {
          defaultValue: 'Địa chỉ xuất hóa đơn tối thiểu 5 ký tự',
        })
      case 'addressTooLong':
        return t('billingPage.vatErrors.addressTooLong', {
          defaultValue: 'Địa chỉ xuất hóa đơn tối đa 320 ký tự',
        })
      case 'emailInvalid':
        return t('billingPage.vatErrors.emailInvalid', {
          defaultValue: 'Địa chỉ email nhận hóa đơn không hợp lệ',
        })
      case 'emailTooLong':
        return t('billingPage.vatErrors.emailTooLong', {
          defaultValue: 'Email nhận hóa đơn tối đa 190 ký tự',
        })
      default:
        return ''
    }
  }

  const showCompanyError = Boolean(
    validation.errors.companyName &&
      (touched.companyName ||
        (validation.errors.companyName === 'companyRequired' && (touched.taxId || touched.billingAddress || Boolean(taxId.trim() || billingAddress.trim())))),
  )
  const showTaxIdError = Boolean(validation.errors.taxId && (touched.taxId || taxId.trim().length > 0))
  const showAddressError = Boolean(validation.errors.billingAddress && (touched.billingAddress || billingAddress.trim().length > 0))
  const showEmailError = Boolean(validation.errors.billingEmail && (touched.billingEmail || billingEmail.trim().length > 0))

  const handleReset = () => {
    setCompanyName(profile?.companyName || '')
    setTaxId(profile?.taxId || '')
    setBillingAddress(profile?.billingAddress || '')
    setBillingEmail(profile?.billingEmail || '')
    setTouched({})
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setTouched({ companyName: true, taxId: true, billingAddress: true, billingEmail: true })
    if (isSaving || !validation.canSave) return
    setIsSaving(true)
    try {
      await onSave(validation.normalized)
    } finally {
      setIsSaving(false)
    }
  }

  const isCompanyRequired = Boolean(taxId.trim() || billingAddress.trim())

  return (
    <section
      className="billing-tx-card billing-vat-card"
      aria-label={t('billingPage.vatTitle', { defaultValue: 'Thông tin xuất hóa đơn VAT / Doanh nghiệp' })}
    >
      <div className="billing-vat-head">
        <span className="billing-vat-head__icon" aria-hidden="true">
          <Building2 size={18} />
        </span>
        <div>
          <h2>{t('billingPage.vatTitle', { defaultValue: 'Thông tin xuất hóa đơn VAT / Doanh nghiệp' })}</h2>
          <p>
            {t('billingPage.vatSubtitle', {
              defaultValue: 'Thông tin bên dưới sẽ tự động hiển thị trên tất cả biên lai PDF A4 bạn tải xuống.',
            })}
          </p>
        </div>
      </div>

      <form className="billing-vat-form" noValidate onSubmit={handleSubmit}>
        <div className="billing-vat-grid">
          <div className="billing-vat-field">
            <label className="billing-vat-label" htmlFor="vat-company-name">
              <span>{t('billingPage.vatCompanyLabel', { defaultValue: 'Tên công ty / Tổ chức' })}</span>
              {isCompanyRequired ? (
                <span className="billing-vat-required" aria-hidden="true">*</span>
              ) : null}
            </label>
            <div className={`billing-vat-input-wrap${showCompanyError ? ' is-invalid' : ''}`}>
              <Building2 size={16} className="billing-vat-input-icon" aria-hidden="true" />
              <input
                id="vat-company-name"
                maxLength={180}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, companyName: true }))}
                placeholder={t('billingPage.vatCompanyPlaceholder', { defaultValue: 'Công ty TNHH ABC' })}
                aria-invalid={showCompanyError}
              />
            </div>
            {showCompanyError ? (
              <span className="billing-vat-error" role="alert">
                <AlertCircle size={13} aria-hidden="true" />
                <span>{getErrorText(validation.errors.companyName)}</span>
              </span>
            ) : null}
          </div>

          <div className="billing-vat-field">
            <label className="billing-vat-label" htmlFor="vat-tax-id">
              <span>{t('billingPage.vatTaxIdLabel', { defaultValue: 'Mã số thuế (MST / VAT)' })}</span>
            </label>
            <div className={`billing-vat-input-wrap${showTaxIdError ? ' is-invalid' : ''}`}>
              <Hash size={16} className="billing-vat-input-icon" aria-hidden="true" />
              <input
                id="vat-tax-id"
                maxLength={20}
                value={taxId}
                onChange={(e) => setTaxId(e.target.value.replace(/[^A-Za-z0-9-]/g, '').toUpperCase())}
                onBlur={() => setTouched((prev) => ({ ...prev, taxId: true }))}
                placeholder="0101234567"
                aria-invalid={showTaxIdError}
              />
            </div>
            {showTaxIdError ? (
              <span className="billing-vat-error" role="alert">
                <AlertCircle size={13} aria-hidden="true" />
                <span>{getErrorText(validation.errors.taxId)}</span>
              </span>
            ) : null}
          </div>

          <div className="billing-vat-field">
            <label className="billing-vat-label" htmlFor="vat-address">
              <span>{t('billingPage.vatAddressLabel', { defaultValue: 'Địa chỉ xuất hóa đơn' })}</span>
            </label>
            <div className={`billing-vat-input-wrap${showAddressError ? ' is-invalid' : ''}`}>
              <MapPin size={16} className="billing-vat-input-icon" aria-hidden="true" />
              <input
                id="vat-address"
                maxLength={320}
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, billingAddress: true }))}
                placeholder={t('billingPage.vatAddressPlaceholder', { defaultValue: 'Quận 1, TP. Hồ Chí Minh' })}
                aria-invalid={showAddressError}
              />
            </div>
            {showAddressError ? (
              <span className="billing-vat-error" role="alert">
                <AlertCircle size={13} aria-hidden="true" />
                <span>{getErrorText(validation.errors.billingAddress)}</span>
              </span>
            ) : null}
          </div>

          <div className="billing-vat-field">
            <label className="billing-vat-label" htmlFor="vat-email">
              <span>{t('billingPage.vatEmailLabel', { defaultValue: 'Email nhận hóa đơn (tùy chọn)' })}</span>
            </label>
            <div className={`billing-vat-input-wrap${showEmailError ? ' is-invalid' : ''}`}>
              <Mail size={16} className="billing-vat-input-icon" aria-hidden="true" />
              <input
                id="vat-email"
                type="email"
                maxLength={190}
                value={billingEmail}
                onChange={(e) => setBillingEmail(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, billingEmail: true }))}
                placeholder="finance@company.com"
                aria-invalid={showEmailError}
              />
            </div>
            {showEmailError ? (
              <span className="billing-vat-error" role="alert">
                <AlertCircle size={13} aria-hidden="true" />
                <span>{getErrorText(validation.errors.billingEmail)}</span>
              </span>
            ) : null}
          </div>
        </div>

        <div className="billing-vat-footer">
          <div className="billing-vat-status" aria-live="polite">
            {validation.canSave ? (
              <span className="billing-vat-status__pill is-ready">
                <CheckCircle2 size={14} aria-hidden="true" />
                <span>{t('billingPage.vatStatusReady', { defaultValue: 'Thông tin hợp lệ, sẵn sàng lưu' })}</span>
              </span>
            ) : validation.isDirty && !validation.isValid ? (
              <span className="billing-vat-status__pill is-error">
                <AlertCircle size={14} aria-hidden="true" />
                <span>{t('billingPage.vatStatusInvalid', { defaultValue: 'Vui lòng kiểm tra lại thông tin chưa hợp lệ' })}</span>
              </span>
            ) : (
              <span className="billing-vat-status__pill is-idle">
                <span>{t('billingPage.vatStatusIdle', { defaultValue: 'Chưa có thay đổi nào để lưu' })}</span>
              </span>
            )}
          </div>

          <div className="billing-vat-actions">
            {validation.isDirty ? (
              <button
                type="button"
                className="feed-refresh-btn billing-vat-reset-btn"
                disabled={isSaving}
                onClick={handleReset}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>{t('billingPage.vatResetBtn', { defaultValue: 'Hoàn tác' })}</span>
              </button>
            ) : null}
            <button
              type="submit"
              className="profile-btn profile-btn--primary billing-vat-save-btn"
              disabled={!validation.canSave || isSaving}
            >
              {isSaving ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
              <span>
                {isSaving
                  ? t('saving', { defaultValue: 'Đang lưu' })
                  : t('billingPage.vatSaveBtn', { defaultValue: 'Lưu thông tin VAT' })}
              </span>
            </button>
          </div>
        </div>
      </form>
    </section>
  )
}

const CANCEL_REASONS = [
  { id: 'too_expensive', labelKey: 'billingPage.cancelReasons.tooExpensive', fallback: 'Chi phí hiện tại chưa phù hợp' },
  { id: 'missing_features', labelKey: 'billingPage.cancelReasons.missingFeatures', fallback: 'Thiếu tính năng tôi cần' },
  { id: 'temporary_pause', labelKey: 'billingPage.cancelReasons.temporaryPause', fallback: 'Tạm ngưng sử dụng một thời gian' },
  { id: 'switching_service', labelKey: 'billingPage.cancelReasons.switching', fallback: 'Chuyển sang nền tảng khác' },
  { id: 'bugs_or_quality', labelKey: 'billingPage.cancelReasons.quality', fallback: 'Gặp lỗi hoặc trải nghiệm chưa như kỳ vọng' },
  { id: 'other', labelKey: 'billingPage.cancelReasons.other', fallback: 'Lý do khác' },
]

type CancelSurveyModalProps = {
  isOpen: boolean
  periodEndLabel: string
  isSubmitting: boolean
  onClose: () => void
  onSwitchPlanInstead: () => void
  onConfirmCancel: (payload: { reason?: string; feedback?: string }) => Promise<void>
}

export function CancelSurveyModal({
  isOpen,
  periodEndLabel,
  isSubmitting,
  onClose,
  onSwitchPlanInstead,
  onConfirmCancel,
}: CancelSurveyModalProps) {
  const { t } = useTranslation('common')
  const [reason, setReason] = useState('too_expensive')
  const [feedback, setFeedback] = useState('')

  if (!isOpen || typeof document === 'undefined') return null

  return createPortal(
    <div
      className="profile-modal-backdrop"
      role="presentation"
      style={{ zIndex: 10040 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose()
      }}
    >
      <div
        className="profile-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('billingPage.cancelConfirmTitle', { defaultValue: 'Xác nhận hủy tự động gia hạn' })}
        style={{ maxWidth: 500, width: '94vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="profile-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <XCircle size={18} color="#ef4444" />
            <h3 className="profile-modal-title">
              {t('billingPage.cancelConfirmTitle', { defaultValue: 'Hủy tự động gia hạn gói' })}
            </h3>
          </div>
          <button type="button" className="profile-btn profile-btn--ghost" data-modal-close="true" style={{ padding: 6 }} disabled={isSubmitting} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="profile-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p style={{ margin: 0, fontSize: '0.88rem', opacity: 0.85 }}>
            {t('billingPage.cancelConfirmDesc', {
              date: periodEndLabel,
              defaultValue: `Gói hiện tại vẫn giữ đầy đủ quyền lợi đến hết ngày ${periodEndLabel}. Chia sẻ nhanh lý do để giúp chúng tôi cải thiện:`,
            })}
          </p>

          <div className="report-reasons-list" role="radiogroup">
            {CANCEL_REASONS.map((item) => (
              <label key={item.id} className={`report-reason-item${reason === item.id ? ' is-selected' : ''}`}>
                <input
                  type="radio"
                  name="cancelSurveyReason"
                  value={item.id}
                  checked={reason === item.id}
                  onChange={() => setReason(item.id)}
                />
                <span>{t(item.labelKey, { defaultValue: item.fallback })}</span>
              </label>
            ))}
          </div>

          <textarea
            className="composer-textarea"
            rows={3}
            maxLength={500}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder={t('billingPage.cancelFeedbackPlaceholder', { defaultValue: 'Góp ý thêm (không bắt buộc)' })}
            style={{ width: '100%' }}
          />
        </div>

        <div className="profile-modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className="profile-btn profile-btn--ghost"
            disabled={isSubmitting}
            onClick={() => {
              onClose()
              onSwitchPlanInstead()
            }}
          >
            {t('billingPage.switchInsteadBtn', { defaultValue: 'Đổi gói / chu kỳ khác' })}
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="profile-btn profile-btn--ghost" disabled={isSubmitting} onClick={onClose}>
              {t('cancel', { defaultValue: 'Giữ lại gói' })}
            </button>
            <button
              type="button"
              className="profile-btn profile-btn--danger"
              data-modal-confirm="true"
              disabled={isSubmitting}
              onClick={() => void onConfirmCancel({ reason, feedback: feedback.trim() || undefined })}
            >
              {isSubmitting ? <Loader2 size={14} className="animate-spin" /> : <XCircle size={14} />}
              <span>{t('billingPage.cancelConfirmBtn', { defaultValue: 'Xác nhận hủy gia hạn' })}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

type RefundRequestModalProps = {
  transaction: SubscriptionTransaction | null
  isSubmitting: boolean
  onClose: () => void
  onSubmit: (transactionId: string, reason: string) => Promise<void>
}

export function RefundRequestModal({
  transaction,
  isSubmitting,
  onClose,
  onSubmit,
}: RefundRequestModalProps) {
  const { t, i18n } = useTranslation('common')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    setReason('')
    setError('')
  }, [transaction?.id])

  if (!transaction || typeof document === 'undefined') return null

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = reason.trim()
    if (trimmed.length < 5) {
      setError(t('billingPage.refundReasonMinErr', { defaultValue: 'Vui lòng mô tả lý do tối thiểu 5 ký tự' }))
      return
    }
    setError('')
    await onSubmit(transaction.id, trimmed)
  }

  return createPortal(
    <div
      className="profile-modal-backdrop"
      role="presentation"
      style={{ zIndex: 10040 }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose()
      }}
    >
      <div
        className="profile-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('billingPage.refundRequestTitle', { defaultValue: 'Gửi yêu cầu hoàn tiền' })}
        style={{ maxWidth: 480, width: '94vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="profile-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <RotateCcw size={18} />
            <h3 className="profile-modal-title">
              {t('billingPage.refundRequestTitle', { defaultValue: 'Gửi yêu cầu hoàn tiền' })}
            </h3>
          </div>
          <button type="button" className="profile-btn profile-btn--ghost" data-modal-close="true" style={{ padding: 6 }} disabled={isSubmitting} onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="profile-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <p style={{ margin: 0, fontSize: '0.88rem', opacity: 0.85 }}>
              {t('billingPage.refundTxMeta', {
                plan: transaction.planTier.toUpperCase(),
                amount: formatPlanPriceVnd(transaction.amount, i18n.language),
                defaultValue: `Giao dịch gói ${transaction.planTier.toUpperCase()} (${formatPlanPriceVnd(transaction.amount, i18n.language)}). Yêu cầu sẽ được chuyển tới đội ngũ hỗ trợ & Chủ sở hữu xem xét.`,
              })}
            </p>
            <textarea
              className="composer-textarea"
              rows={4}
              maxLength={500}
              required
              value={reason}
              onChange={(e) => {
                setReason(e.target.value)
                if (error) setError('')
              }}
              placeholder={t('billingPage.refundReasonPlaceholder', {
                defaultValue: 'Mô tả lý do yêu cầu hoàn tiền (ví dụ: thanh toán trùng, chọn nhầm gói...)',
              })}
              style={{ width: '100%' }}
            />
            {error ? <span className="sp-field-error">{error}</span> : null}
          </div>
          <div className="profile-modal-footer">
            <button type="button" className="profile-btn profile-btn--ghost" disabled={isSubmitting} onClick={onClose}>
              {t('cancel', { defaultValue: 'Hủy' })}
            </button>
            <button type="submit" className="profile-btn profile-btn--primary" data-modal-confirm="true" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              <span>{t('billingPage.refundSubmitBtn', { defaultValue: 'Gửi yêu cầu' })}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
