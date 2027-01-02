import { useCallback, useId, useRef, useState } from 'react'
import {
  AlertTriangle,
  AlignLeft,
  Bold,
  ChevronRight,
  Code,
  Code2,
  Eye,
  FileCode2,
  FileText,
  Heading2,
  Info,
  Italic,
  Link2,
  List,
  Loader2,
  Lock,
  Megaphone,
  Minus,
  Quote,
  Radio,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Type,
  Users,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { sendAdminAnnouncement } from '../../../services/api/adminApi'
import { validateAdminAnnouncement } from '../../../utils/adminAuditSummary'
import {
  RICH_ANNOUNCEMENT_LIMITS,
  type AnnouncementContentFormat,
} from '../../../utils/richNotification'
import { AnnouncementContentRenderer } from '../../notifications/AnnouncementContentRenderer'
import { getErrorMessage } from './AdminUtils'
import { AdminSelect } from './AdminSelect'
import { isOutsideDialog, supportsTopLayerExit } from './AdminSystemConfigPanel'

type AdminBroadcastPanelProps = {
  isOwner?: boolean
  pushToast?: (message: string, type?: 'info' | 'error') => void
  onSent?: () => void
}

type ComposerMode = 'write' | 'preview'

const TITLE_MAX = 140

const HTML_TEMPLATE_CARD = `<style>
  .notice-card {
    border-radius: 14px;
    padding: 20px;
    background: linear-gradient(135deg, rgba(15,159,142,0.16), rgba(37,99,235,0.12));
    border: 1px solid rgba(15,159,142,0.35);
  }
  .notice-badge {
    display: inline-block;
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
    background: #0f9f8e;
    color: #fff;
    margin-bottom: 10px;
  }
  .notice-card h3 { margin: 0 0 8px; font-size: 18px; }
  .notice-card p { margin: 0 0 12px; opacity: 0.9; }
  .notice-card ul { margin: 0; padding-left: 18px; }
</style>
<div class="notice-card">
  <span class="notice-badge">UPDATE</span>
  <h3>New System Release</h3>
  <p>We have rolled out performance upgrades and improved reliability across chat and calls.</p>
  <ul>
    <li>Faster real-time message delivery</li>
    <li>Enhanced security and session controls</li>
  </ul>
</div>`

const HTML_TEMPLATE_MAINTENANCE = `<style>
  .maint-banner {
    border-radius: 12px;
    padding: 18px 20px;
    border-left: 4px solid #f59e0b;
    background: rgba(245,158,11,0.12);
  }
  .maint-banner h3 { margin: 0 0 6px; font-size: 16px; color: #f59e0b; }
  .maint-banner p { margin: 4px 0; }
</style>
<div class="maint-banner">
  <h3>Scheduled Maintenance Window</h3>
  <p><strong>Time:</strong> 23:00 – 23:30 (GMT+7)</p>
  <p>Services may be briefly unavailable while we apply updates. Thank you for your patience.</p>
</div>`

export function AdminBroadcastPanel({ isOwner = true, pushToast, onSent }: AdminBroadcastPanelProps) {
  const { t } = useTranslation('admin')
  const idPrefix = useId()

  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleInputRef = useRef<HTMLInputElement>(null)
  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null)
  const keepEditingBtnRef = useRef<HTMLButtonElement>(null)
  const isClosingRef = useRef(false)
  const pressedOutsideRef = useRef(false)

  const [isOpen, setIsOpen] = useState(false)
  const [audience, setAudience] = useState<'all' | 'online'>('all')
  const [format, setFormat] = useState<AnnouncementContentFormat>('markdown')
  const [composerMode, setComposerMode] = useState<ComposerMode>('write')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [titleDirty, setTitleDirty] = useState(false)
  const [bodyDirty, setBodyDirty] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [showUnsavedPrompt, setShowUnsavedPrompt] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const bodyMax = RICH_ANNOUNCEMENT_LIMITS[format]
  const validation = validateAdminAnnouncement(title, body, t, format)
  const showTitleError = titleDirty && Boolean(validation.titleError)
  const showBodyError = bodyDirty && Boolean(validation.bodyError)
  const hasDraft = title.length > 0 || body.length > 0
  const hasErrors = showTitleError || showBodyError
  const canSend = validation.isValid && !isSending

  const insertAtSelection = useCallback(
    (prefix: string, suffix = '', placeholder = '') => {
      const el = bodyTextareaRef.current
      if (!el) {
        setBody((prev) => `${prev}${prefix}${placeholder}${suffix}`)
        setBodyDirty(true)
        return
      }
      const start = el.selectionStart ?? body.length
      const end = el.selectionEnd ?? body.length
      const selected = body.slice(start, end) || placeholder
      const next = `${body.slice(0, start)}${prefix}${selected}${suffix}${body.slice(end)}`
      setBody(next)
      setBodyDirty(true)
      if (submitError) setSubmitError(null)
      if (showUnsavedPrompt) setShowUnsavedPrompt(false)
      const cursorStart = start + prefix.length
      const cursorEnd = cursorStart + selected.length
      window.requestAnimationFrame(() => {
        el.focus()
        el.setSelectionRange(cursorStart, cursorEnd)
      })
    },
    [body, showUnsavedPrompt, submitError],
  )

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
    setFormat('markdown')
    setComposerMode('write')
    setShowUnsavedPrompt(false)
    setSubmitError(null)
  }, [])

  const openModal = useCallback(() => {
    if (!isOwner) return
    setShowUnsavedPrompt(false)
    setSubmitError(null)
    setComposerMode('write')
    setIsOpen(true)

    const dialog = dialogRef.current
    if (dialog && !dialog.open) {
      dialog.removeAttribute('data-closing')
      dialog.showModal()
      window.requestAnimationFrame(() => {
        titleInputRef.current?.focus({ preventScroll: true })
      })
    }
  }, [isOwner])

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
          format,
          audience,
        })
        resetForm()
        pushToast?.(
          res.message ||
            t('broadcastSentSuccess', {
              count: res.recipientCount,
              defaultValue: `Đã gửi thông báo tới ${res.recipientCount} người dùng`,
            }),
          'info',
        )
        onSent?.()
        await closeDialogAnimated()
      } catch (err) {
        const msg = getErrorMessage(
          err,
          t('broadcastSentErr', { defaultValue: 'Không thể gửi thông báo hệ thống' }),
        )
        setSubmitError(msg)
        pushToast?.(msg, 'error')
      } finally {
        setIsSending(false)
      }
    },
    [audience, closeDialogAnimated, format, isSending, onSent, pushToast, resetForm, t, validation],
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
        title={
          !isOwner
            ? t('ownerOnlyActionTooltip', {
                defaultValue: 'Chỉ Chủ sở hữu (Owner) mới có quyền thực hiện thao tác này.',
              })
            : undefined
        }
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
            {!isOwner ? (
              <>
                <Lock size={13} aria-hidden="true" />
                <span>{t('ownerOnlyBadge', { defaultValue: 'Chỉ Owner' })}</span>
              </>
            ) : (
              <>
                <Send size={13} aria-hidden="true" />
                <span>{t('broadcastOpenBtn', { defaultValue: 'Soạn thông báo' })}</span>
                <ChevronRight size={15} aria-hidden="true" />
              </>
            )}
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
            <FileText size={12} aria-hidden="true" />
            <span>{t('broadcastFormatMarkdown', { defaultValue: 'Markdown' })}</span>
          </span>
          <span className="admin-config-chip">
            <Code2 size={12} aria-hidden="true" />
            <span>{t('broadcastFormatHtml', { defaultValue: 'HTML + CSS' })}</span>
          </span>
        </div>
      </button>

      <dialog
        ref={dialogRef}
        className="admin-config-dialog admin-config-dialog--broadcast admin-config-dialog--rich-broadcast"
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
                  {t('broadcastSubtitleRich', {
                    defaultValue:
                      'Hỗ trợ văn bản thuần, Markdown định dạng đẹp hoặc đoạn mã HTML/CSS tùy chỉnh an toàn.',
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

              <div className="ann-composer-top-grid">
                <div className="admin-config-field">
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

                <div className="admin-config-field">
                  <div className="admin-config-field__label">
                    <span className="admin-config-field__label-main">
                      <Sparkles size={13} aria-hidden="true" />
                      <span>
                        {t('broadcastFormatLabel', { defaultValue: 'Định dạng nội dung' })}
                      </span>
                    </span>
                  </div>
                  <div className="ann-format-tabs" role="tablist">
                    {(
                      [
                        {
                          id: 'plain' as const,
                          icon: <AlignLeft size={13} aria-hidden="true" />,
                          label: t('broadcastFormatPlain', { defaultValue: 'Văn bản' }),
                        },
                        {
                          id: 'markdown' as const,
                          icon: <FileText size={13} aria-hidden="true" />,
                          label: t('broadcastFormatMarkdown', { defaultValue: 'Markdown' }),
                        },
                        {
                          id: 'html' as const,
                          icon: <Code2 size={13} aria-hidden="true" />,
                          label: t('broadcastFormatHtml', { defaultValue: 'HTML + CSS' }),
                        },
                      ]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={format === opt.id}
                        className={`ann-format-tab${format === opt.id ? ' is-active' : ''}`}
                        disabled={isSending}
                        onClick={() => {
                          setFormat(opt.id)
                          if (submitError) setSubmitError(null)
                        }}
                      >
                        {opt.icon}
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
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
                      defaultValue: 'Tiêu đề thông báo (3–140 ký tự)',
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
                <div className="ann-editor-header">
                  <div className="ann-mode-tabs" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={composerMode === 'write'}
                      className={`ann-mode-tab${composerMode === 'write' ? ' is-active' : ''}`}
                      onClick={() => setComposerMode('write')}
                    >
                      <FileCode2 size={13} aria-hidden="true" />
                      <span>{t('broadcastModeWrite', { defaultValue: 'Soạn thảo' })}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={composerMode === 'preview'}
                      className={`ann-mode-tab${composerMode === 'preview' ? ' is-active' : ''}`}
                      onClick={() => setComposerMode('preview')}
                    >
                      <Eye size={13} aria-hidden="true" />
                      <span>{t('broadcastModePreview', { defaultValue: 'Xem trước' })}</span>
                    </button>
                  </div>

                  <small
                    className={`admin-config-field__hint${
                      showBodyError || bodyCount > bodyMax
                        ? ' is-danger'
                        : !validation.bodyError
                          ? ' is-valid'
                          : bodyCount >= bodyMax * 0.9
                            ? ' is-warn'
                            : ''
                    }`}
                  >
                    {bodyCount} / {bodyMax}
                  </small>
                </div>

                {composerMode === 'write' && format === 'markdown' ? (
                  <div className="ann-editor-toolbar" role="toolbar" aria-label={t('broadcastToolbarAria', { defaultValue: 'Thanh định dạng Markdown' })}>
                    <button type="button" onClick={() => insertAtSelection('**', '**', 'bold')} title={t('broadcastToolBold', { defaultValue: 'In đậm' })} aria-label={t('broadcastToolBold', { defaultValue: 'In đậm' })}><Bold size={14} /></button>
                    <button type="button" onClick={() => insertAtSelection('*', '*', 'italic')} title={t('broadcastToolItalic', { defaultValue: 'In nghiêng' })} aria-label={t('broadcastToolItalic', { defaultValue: 'In nghiêng' })}><Italic size={14} /></button>
                    <button type="button" onClick={() => insertAtSelection('## ', '', 'Heading')} title={t('broadcastToolHeading', { defaultValue: 'Tiêu đề' })} aria-label={t('broadcastToolHeading', { defaultValue: 'Tiêu đề' })}><Heading2 size={14} /></button>
                    <button type="button" onClick={() => insertAtSelection('\n- ', '', 'Item')} title={t('broadcastToolList', { defaultValue: 'Danh sách' })} aria-label={t('broadcastToolList', { defaultValue: 'Danh sách' })}><List size={14} /></button>
                    <button type="button" onClick={() => insertAtSelection('\n> ', '', 'Note')} title={t('broadcastToolQuote', { defaultValue: 'Trích dẫn' })} aria-label={t('broadcastToolQuote', { defaultValue: 'Trích dẫn' })}><Quote size={14} /></button>
                    <button type="button" onClick={() => insertAtSelection('`', '`', 'code')} title={t('broadcastToolCode', { defaultValue: 'Mã nội dòng' })} aria-label={t('broadcastToolCode', { defaultValue: 'Mã nội dòng' })}><Code size={14} /></button>
                    <button type="button" onClick={() => insertAtSelection('\n```\n', '\n```\n', 'code block')} title={t('broadcastToolCodeBlock', { defaultValue: 'Khối mã' })} aria-label={t('broadcastToolCodeBlock', { defaultValue: 'Khối mã' })}><Code2 size={14} /></button>
                    <button type="button" onClick={() => insertAtSelection('[', '](https://example.com)', 'link text')} title={t('broadcastToolLink', { defaultValue: 'Liên kết' })} aria-label={t('broadcastToolLink', { defaultValue: 'Liên kết' })}><Link2 size={14} /></button>
                    <button type="button" onClick={() => insertAtSelection('\n---\n', '', '')} title={t('broadcastToolDivider', { defaultValue: 'Đường kẻ ngang' })} aria-label={t('broadcastToolDivider', { defaultValue: 'Đường kẻ ngang' })}><Minus size={14} /></button>
                  </div>
                ) : null}

                {composerMode === 'write' && format === 'html' ? (
                  <div className="ann-editor-toolbar ann-editor-toolbar--templates">
                    <span className="ann-toolbar-label">
                      {t('broadcastTemplatesLabel', { defaultValue: 'Mẫu nhanh:' })}
                    </span>
                    <button
                      type="button"
                      className="ann-template-btn"
                      onClick={() => {
                        setBody(HTML_TEMPLATE_CARD)
                        setBodyDirty(true)
                        if (submitError) setSubmitError(null)
                      }}
                    >
                      {t('broadcastTemplateCard', { defaultValue: 'Thẻ cập nhật' })}
                    </button>
                    <button
                      type="button"
                      className="ann-template-btn"
                      onClick={() => {
                        setBody(HTML_TEMPLATE_MAINTENANCE)
                        setBodyDirty(true)
                        if (submitError) setSubmitError(null)
                      }}
                    >
                      {t('broadcastTemplateMaintenance', { defaultValue: 'Banner bảo trì' })}
                    </button>
                  </div>
                ) : null}

                {composerMode === 'write' ? (
                  <div className={`admin-config-textarea-wrap${showBodyError ? ' is-invalid' : ''}`}>
                    <textarea
                      ref={bodyTextareaRef}
                      id={bodyInputId}
                      className={format !== 'plain' ? 'ann-code-textarea' : undefined}
                      rows={format === 'plain' ? 5 : 10}
                      maxLength={bodyMax}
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
                      placeholder={
                        format === 'html'
                          ? t('broadcastBodyPlaceholderHtml', {
                              defaultValue: '<style>...</style>\n<div class="card">...</div>',
                            })
                          : format === 'markdown'
                            ? t('broadcastBodyPlaceholderMarkdown', {
                                defaultValue: '## Tiêu đề\n\nNội dung **in đậm**, danh sách:\n- Mục 1\n- Mục 2',
                              })
                            : t('broadcastBodyPlaceholder', {
                                defaultValue: 'Nội dung thông báo chi tiết',
                              })
                      }
                    />
                  </div>
                ) : (
                  <div className="ann-live-preview-box">
                    {body.trim() ? (
                      <>
                        {title.trim() ? <h3 className="ann-live-preview-title">{title.trim()}</h3> : null}
                        <AnnouncementContentRenderer
                          content={body}
                          format={format}
                          title={title || 'Preview'}
                          compact
                        />
                      </>
                    ) : (
                      <div className="ann-preview-empty">
                        {t('broadcastPreviewEmpty', {
                          defaultValue: 'Chưa có nội dung để xem trước. Hãy nhập nội dung ở tab Soạn thảo.',
                        })}
                      </div>
                    )}
                  </div>
                )}

                {showBodyError ? (
                  <small id={bodyErrId} className="admin-config-field__error" role="alert">
                    {validation.bodyError}
                  </small>
                ) : null}
              </div>

              {format === 'html' ? (
                <div className="admin-config-alert admin-config-alert--info">
                  <ShieldCheck size={15} aria-hidden="true" />
                  <span>
                    {t('broadcastHtmlSandboxHint', {
                      defaultValue:
                        'Nội dung HTML/CSS được lọc an toàn và hiển thị trong khung sandbox không cho phép chạy JavaScript, biểu mẫu hay CSS làm ảnh hưởng giao diện hệ thống.',
                    })}
                  </span>
                </div>
              ) : (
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
              )}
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
                data-modal-confirm="true"
                disabled={!canSend}
              >
                {isSending ? (
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Send size={14} aria-hidden="true" />
                )}
                <span>
                  {isSending
                    ? t('broadcastSendingBtn', { defaultValue: 'Đang gửi' })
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
