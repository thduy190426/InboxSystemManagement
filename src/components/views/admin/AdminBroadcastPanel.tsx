import { useCallback, useId, useRef, useState } from 'react'
import {
  AlertTriangle,
  AlignLeft,
  ChevronRight,
  Info,
  Loader2,
  Megaphone,
  Radio,
  RotateCcw,
  Send,
  Type,
  Users,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { sendAdminAnnouncement } from '../../../services/api/adminApi'
import { validateAdminAnnouncement } from '../../../utils/adminAuditSummary'
import { getErrorMessage } from './AdminUtils'
import { AdminSelect } from './AdminSelect'
import { isOutsideDialog, supportsTopLayerExit } from './AdminSystemConfigPanel'

type AdminBroadcastPanelProps = {
  isOwner?: boolean
  pushToast?: (message: string, type?: 'info' | 'error') => void
  onSent?: () => void
}

const TITLE_MAX = 140
const BODY_MAX = 1500

export function AdminBroadcastPanel({ isOwner = true, pushToast, onSent }: AdminBroadcastPanelProps) {
  const { t } = useTranslation('admin')
  const idPrefix = useId()

  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const keepEditingBtnRef = useRef<HTMLButtonElement>(null)
  const isClosingRef = useRef(false)
  const pressedOutsideRef = useRef(false)

  const [isOpen, setIsOpen] = useState(false)
  const [audience, setAudience] = useState<'all' | 'online'>('all')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [titleDirty, setTitleDirty] = useState(false)
  const [bodyDirty, setBodyDirty] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [showUnsavedPrompt, setShowUnsavedPrompt] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const validation = validateAdminAnnouncement(title, body, t)
  const showTitleError = titleDirty && Boolean(validation.titleError)
  const showBodyError = bodyDirty && Boolean(validation.bodyError)
  const hasDraft = title.length > 0 || body.length > 0
  const hasErrors = showTitleError || showBodyError
  const canSend = validation.isValid && !isSending

  const closeDialogAnimated = useCallback(async () => {
    const dialog = dialogRef.current
    if (!dialog || !dialog.open || isClosingRef.current) return
    isClosingRef.current = true

    if (!supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '')
      const animations =
        typeof dialog.getAnimations === 'function' ? dialog.getAnimations({ subtree: true }) : []
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((resolve) => window.setTimeout(resolve, 450)),
        ])
      }
      if (!dialog.hasAttribute('data-closing')) {
        isClosingRef.current = false
        return
      }
      dialog.removeAttribute('data-closing')
    }

    if (dialog.open) {
      dialog.close()
    }
    isClosingRef.current = false
  }, [])

  const resetForm = useCallback(() => {
    setTitle('')
    setBody('')
    setTitleDirty(false)
    setBodyDirty(false)
    setAudience('all')
    setShowUnsavedPrompt(false)
    setSubmitError(null)
  }, [])

  const openModal = useCallback(() => {
    setShowUnsavedPrompt(false)
    setSubmitError(null)
    setIsOpen(true)

    const dialog = dialogRef.current
    if (dialog && !dialog.open) {
      dialog.removeAttribute('data-closing')
      dialog.showModal()
      window.requestAnimationFrame(() => {
        titleInputRef.current?.focus({ preventScroll: true })
      })
    }
  }, [])

  const requestClose = useCallback(() => {
    if (isSending) return
    if (title.trim().length > 0 || body.trim().length > 0) {
      setShowUnsavedPrompt(true)
      window.requestAnimationFrame(() => {
        keepEditingBtnRef.current?.focus({ preventScroll: true })
      })
      return
    }
    setShowUnsavedPrompt(false)
    setSubmitError(null)
    setTitleDirty(false)
    setBodyDirty(false)
    void closeDialogAnimated()
  }, [body, closeDialogAnimated, isSending, title])

  const handleDiscardAndClose = useCallback(() => {
    resetForm()
    void closeDialogAnimated()
  }, [closeDialogAnimated, resetForm])

  const handleNativeClose = useCallback(() => {
    const dialog = dialogRef.current
    if (dialog) {
      dialog.returnValue = ''
      dialog.removeAttribute('data-closing')
    }
    setIsOpen(false)
    setShowUnsavedPrompt(false)
    setSubmitError(null)
  }, [])

  const handleNativeCancel = useCallback(
    (event: React.SyntheticEvent<HTMLDialogElement>) => {
      event.preventDefault()
      requestClose()
    },
    [requestClose],
  )

  const handleDialogPointerDown = useCallback((event: React.PointerEvent<HTMLDialogElement>) => {
    pressedOutsideRef.current = isOutsideDialog(event.nativeEvent, event.currentTarget)
  }, [])

  const handleDialogPointerUp = useCallback(
    (event: React.PointerEvent<HTMLDialogElement>) => {
      if (pressedOutsideRef.current && isOutsideDialog(event.nativeEvent, event.currentTarget)) {
        requestClose()
      }
      pressedOutsideRef.current = false
    },
    [requestClose],
  )

  const handleSubmit = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      setTitleDirty(true)
      setBodyDirty(true)
      if (!validation.isValid || isSending) return

      setSubmitError(null)
      setIsSending(true)
      try {
        const res = await sendAdminAnnouncement({
          title: validation.trimmedTitle,
          body: validation.trimmedBody,
          audience,
        })
        resetForm()
        pushToast?.(
          res.message ||
            t('broadcastSentSuccess', {
              count: res.recipientCount,
              defaultValue: `Đã gửi thông báo tới ${res.recipientCount} người dùng!`,
            }),
          'info',
        )
        onSent?.()
        await closeDialogAnimated()
      } catch (err) {
        const msg = getErrorMessage(
          err,
          t('broadcastSentErr', { defaultValue: 'Không thể gửi thông báo hệ thống!' }),
        )
        setSubmitError(msg)
        pushToast?.(msg, 'error')
      } finally {
        setIsSending(false)
      }
    },
    [audience, closeDialogAnimated, isSending, onSent, pushToast, resetForm, t, validation],
  )

  const titleId = `${idPrefix}-broadcast-title`
  const descId = `${idPrefix}-broadcast-desc`
  const titleInputId = `${idPrefix}-broadcast-input-title`
  const bodyInputId = `${idPrefix}-broadcast-input-body`
  const titleErrId = `${idPrefix}-broadcast-title-err`
  const bodyErrId = `${idPrefix}-broadcast-body-err`
  const unsavedId = `${idPrefix}-broadcast-unsaved`

  const titleCount = validation.trimmedTitle.length
  const bodyCount = validation.trimmedBody.length

  return (
    <div className="admin-broadcast-section">
      <button
        type="button"
        className="admin-config-launcher admin-config-launcher--broadcast"
        disabled={!isOwner}
        title={!isOwner ? t('ownerOnlyActionTooltip', { defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thực hiện thao tác này' }) : undefined}
        onClick={openModal}
      >
        <div className="admin-broadcast-launcher__row">
          <div className="admin-config-launcher__top">
            <span
              className="admin-config-launcher__icon admin-config-launcher__icon--broadcast"
              aria-hidden="true"
            >
              <Megaphone size={20} />
            </span>
            <div className="admin-config-launcher__meta">
              <h4>
                {t('broadcastTitle', { defaultValue: 'Gửi thông báo toàn hệ thống' })}
              </h4>
              <p>
                {t('broadcastSubtitle', {
                  defaultValue:
                    'Phát thông báo bảo trì, sự kiện hoặc cập nhật tới người dùng đang hoạt động.',
                })}
              </p>
            </div>
          </div>

          <span className="admin-config-launcher__cta admin-broadcast-launcher__cta">
            <Send size={13} aria-hidden="true" />
            <span>{t('broadcastOpenBtn', { defaultValue: 'Soạn thông báo' })}</span>
            <ChevronRight size={15} aria-hidden="true" />
          </span>
        </div>

        <div className="admin-config-launcher__chips">
          <span className="admin-config-chip is-accent">
            <Users size={12} aria-hidden="true" />
            <span>{t('broadcastAudienceAll', { defaultValue: 'Tất cả người dùng' })}</span>
          </span>
          <span className="admin-config-chip is-success">
            <Radio size={12} aria-hidden="true" />
            <span>{t('broadcastAudienceOnline', { defaultValue: 'Đang trực tuyến' })}</span>
          </span>
          <span className="admin-config-chip">
            <Type size={12} aria-hidden="true" />
            <span>
              {t('broadcastChipTitleLimit', { defaultValue: 'Tiêu đề: 3–140 ký tự' })}
            </span>
          </span>
          <span className="admin-config-chip">
            <AlignLeft size={12} aria-hidden="true" />
            <span>
              {t('broadcastChipBodyLimit', { defaultValue: 'Nội dung: 10–1500 ký tự' })}
            </span>
          </span>
        </div>
      </button>

      <dialog
        ref={dialogRef}
        className="admin-config-dialog admin-config-dialog--broadcast"
        aria-labelledby={titleId}
        aria-describedby={descId}
        onCancel={handleNativeCancel}
        onClose={handleNativeClose}
        onPointerDown={handleDialogPointerDown}
        onPointerUp={handleDialogPointerUp}
      >
        <form className="admin-config-dialog__shell" noValidate onSubmit={(e) => void handleSubmit(e)}>
          <header className="admin-config-dialog__header">
            <div className="admin-config-dialog__title-row">
              <span
                className="admin-config-launcher__icon admin-config-launcher__icon--broadcast"
                aria-hidden="true"
              >
                <Megaphone size={18} />
              </span>
              <div className="admin-config-dialog__heading">
                <div className="admin-config-dialog__heading-line">
                  <h2 id={titleId}>
                    {t('broadcastTitle', { defaultValue: 'Gửi thông báo toàn hệ thống' })}
                  </h2>
                  {isOpen && hasDraft ? (
                    <span
                      className={`admin-config-state-pill${hasErrors ? ' is-error' : ' is-dirty'}`}
                    >
                      {hasErrors
                        ? t('settingsInvalidBadge', { defaultValue: 'Kiểm tra lại' })
                        : t('settingsModifiedBadge', { defaultValue: 'Chưa lưu' })}
                    </span>
                  ) : null}
                </div>
                <p id={descId}>
                  {t('broadcastSubtitle', {
                    defaultValue:
                      'Phát thông báo bảo trì, sự kiện hoặc cập nhật tới người dùng đang hoạt động.',
                  })}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="admin-config-dialog__close"
              disabled={isSending}
              aria-label={t('broadcastCloseAria', { defaultValue: 'Đóng hộp thoại phát thông báo' })}
              onClick={requestClose}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <div className="admin-config-dialog__body-wrap">
            <div className="admin-config-dialog__body">
              {isOpen && submitError ? (
                <div className="admin-config-alert admin-config-alert--error" role="alert">
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>{submitError}</span>
                </div>
              ) : null}

              <div className="admin-config-field admin-config-field--full">
                <div className="admin-config-field__label">
                  <span className="admin-config-field__label-main">
                    {audience === 'online' ? (
                      <Radio size={13} aria-hidden="true" />
                    ) : (
                      <Users size={13} aria-hidden="true" />
                    )}
                    <span>
                      {t('broadcastAudienceLabel', { defaultValue: 'Đối tượng nhận thông báo' })}
                    </span>
                  </span>
                </div>
                <AdminSelect
                  value={audience}
                  ariaLabel={t('broadcastAudienceLabel', {
                    defaultValue: 'Đối tượng nhận thông báo',
                  })}
                  className="admin-modal-select-picker admin-broadcast-audience-select"
                  disabled={isSending}
                  onChange={(val) => setAudience(val === 'online' ? 'online' : 'all')}
                  options={[
                    {
                      value: 'all',
                      label: t('broadcastAudienceAll', { defaultValue: 'Tất cả người dùng' }),
                    },
                    {
                      value: 'online',
                      label: t('broadcastAudienceOnline', { defaultValue: 'Đang trực tuyến' }),
                    },
                  ]}
                />
              </div>

              <div className="admin-config-field admin-config-field--full">
                <div className="admin-config-field__label">
                  <label htmlFor={titleInputId} className="admin-config-field__label-main">
                    <Type size={13} aria-hidden="true" />
                    <span>{t('broadcastTitleLabel', { defaultValue: 'Tiêu đề thông báo' })}</span>
                  </label>
                  <small
                    className={`admin-config-field__hint${
                      showTitleError || titleCount > TITLE_MAX
                        ? ' is-danger'
                        : !validation.titleError
                          ? ' is-valid'
                          : titleCount >= 120
                            ? ' is-warn'
                            : ''
                    }`}
                  >
                    {titleCount} / {TITLE_MAX}
                  </small>
                </div>
                <div className={`admin-config-input-wrap${showTitleError ? ' is-invalid' : ''}`}>
                  <input
                    ref={titleInputRef}
                    id={titleInputId}
                    type="text"
                    maxLength={TITLE_MAX}
                    value={title}
                    disabled={isSending}
                    aria-invalid={showTitleError}
                    aria-describedby={showTitleError ? titleErrId : undefined}
                    onChange={(event) => {
                      const nextVal = event.target.value
                      setTitle(nextVal)
                      if (submitError) setSubmitError(null)
                      if (showUnsavedPrompt) setShowUnsavedPrompt(false)
                      if (nextVal.length > 0) {
                        setTitleDirty(true)
                      } else if (body.length === 0) {
                        setTitleDirty(false)
                        setBodyDirty(false)
                      }
                    }}
                    placeholder={t('broadcastTitlePlaceholder', {
                      defaultValue: 'Tiêu đề thông báo (3–140 ký tự)...',
                    })}
                  />
                </div>
                {showTitleError ? (
                  <small id={titleErrId} className="admin-config-field__error" role="alert">
                    {validation.titleError}
                  </small>
                ) : null}
              </div>

              <div className="admin-config-field admin-config-field--full">
                <div className="admin-config-field__label">
                  <label htmlFor={bodyInputId} className="admin-config-field__label-main">
                    <AlignLeft size={13} aria-hidden="true" />
                    <span>{t('broadcastBodyLabel', { defaultValue: 'Nội dung thông báo' })}</span>
                  </label>
                  <small
                    className={`admin-config-field__hint${
                      showBodyError || bodyCount > BODY_MAX
                        ? ' is-danger'
                        : !validation.bodyError
                          ? ' is-valid'
                          : bodyCount >= 1350
                            ? ' is-warn'
                            : ''
                    }`}
                  >
                    {bodyCount} / {BODY_MAX}
                  </small>
                </div>
                <div className={`admin-config-textarea-wrap${showBodyError ? ' is-invalid' : ''}`}>
                  <textarea
                    id={bodyInputId}
                    rows={5}
                    maxLength={BODY_MAX}
                    value={body}
                    disabled={isSending}
                    aria-invalid={showBodyError}
                    aria-describedby={showBodyError ? bodyErrId : undefined}
                    onChange={(event) => {
                      const nextVal = event.target.value
                      setBody(nextVal)
                      if (submitError) setSubmitError(null)
                      if (showUnsavedPrompt) setShowUnsavedPrompt(false)
                      if (nextVal.length > 0) {
                        setBodyDirty(true)
                      } else if (title.length === 0) {
                        setTitleDirty(false)
                        setBodyDirty(false)
                      }
                    }}
                    placeholder={t('broadcastBodyPlaceholder', {
                      defaultValue: 'Nội dung thông báo chi tiết (10–1500 ký tự)...',
                    })}
                  />
                </div>
                {showBodyError ? (
                  <small id={bodyErrId} className="admin-config-field__error" role="alert">
                    {validation.bodyError}
                  </small>
                ) : null}
              </div>

              <div className="admin-config-alert admin-config-alert--info">
                <Info size={15} aria-hidden="true" />
                <span>
                  {audience === 'online'
                    ? t('broadcastAudienceHintOnline', {
                        defaultValue:
                          'Thông báo sẽ chỉ gửi ngay tới những người dùng đang trực tuyến.',
                      })
                    : t('broadcastAudienceHintAll', {
                        defaultValue:
                          'Thông báo sẽ được gửi ngay tới tất cả tài khoản người dùng đang hoạt động.',
                      })}
                </span>
              </div>
            </div>

            <div
              className={`admin-config-unsaved-bar${isOpen && showUnsavedPrompt ? ' is-visible' : ''}`}
              aria-hidden={!(isOpen && showUnsavedPrompt)}
            >
              <div className="admin-config-unsaved-bar__msg" id={unsavedId}>
                <AlertTriangle size={14} aria-hidden="true" />
                <span>
                  {t('broadcastUnsavedTitle', {
                    defaultValue:
                      'Bạn đang soạn dở thông báo chưa gửi. Bạn có muốn hủy bản nháp trước khi đóng không?',
                  })}
                </span>
              </div>
              <div className="admin-config-unsaved-bar__actions">
                <button
                  type="button"
                  className="sub-btn sub-btn--danger"
                  tabIndex={isOpen && showUnsavedPrompt ? 0 : -1}
                  onClick={handleDiscardAndClose}
                >
                  {t('settingsDiscardAndCloseBtn', { defaultValue: 'Hủy & đóng' })}
                </button>
                <button
                  ref={keepEditingBtnRef}
                  type="button"
                  className="sub-btn sub-btn--ghost"
                  aria-describedby={unsavedId}
                  tabIndex={isOpen && showUnsavedPrompt ? 0 : -1}
                  onClick={() => setShowUnsavedPrompt(false)}
                >
                  {t('settingsKeepEditingBtn', { defaultValue: 'Tiếp tục sửa' })}
                </button>
              </div>
            </div>
          </div>

          <footer className="admin-config-dialog__footer">
            <button
              type="button"
              className="sub-btn sub-btn--ghost"
              disabled={isSending || !hasDraft}
              onClick={resetForm}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>{t('broadcastClearBtn', { defaultValue: 'Xóa nội dung' })}</span>
            </button>

            <div className="admin-config-dialog__footer-right">
              <button
                type="button"
                className="sub-btn sub-btn--cancel"
                disabled={isSending}
                onClick={requestClose}
              >
                <X size={14} aria-hidden="true" />
                <span>{t('cancel', { ns: 'common', defaultValue: 'Hủy' })}</span>
              </button>
              <button
                type="submit"
                className={`sub-btn sub-btn--primary sub-btn--save${canSend ? ' is-ready' : ''}`}
                disabled={!canSend}
              >
                {isSending ? (
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Send size={14} aria-hidden="true" />
                )}
                <span>
                  {isSending
                    ? t('broadcastSendingBtn', { defaultValue: 'Đang gửi...' })
                    : t('broadcastSendBtn', { defaultValue: 'Phát thông báo' })}
                </span>
              </button>
            </div>
          </footer>
        </form>
      </dialog>
    </div>
  )
}
