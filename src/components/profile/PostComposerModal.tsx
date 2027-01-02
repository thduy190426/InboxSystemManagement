import '../../styles/core/post-composer-redesign.css'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  Film,
  Image as ImageIcon,
  Loader2,
  MapPin,
  PenSquare,
  Plus,
  Search,
  Send,
  SmilePlus,
  Trash2,
  UploadCloud,
  UserPlus,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AuthUser } from '../../services/api/authApi'
import type { PostLocation, PostPrivacy, PostTagDraft } from '../../types/timeline'
import type { ComposerFocusSection, PendingMediaItem } from '../../hooks/views/useTimelineTabController'
import { useSubscription } from '../providers/SubscriptionProvider'
import { PROFILE_LIMITS } from '../../utils/profileValidation'
import {
  extractClipboardMediaFiles,
  extractDroppedMediaFiles,
  formatMediaFileSize,
  getEffectivePostLength,
  POST_COMPOSER_FEELINGS,
  type PostFeelingId,
  type PostFeelingOption,
} from '../../utils/postComposer'
import { AvatarFallback } from '../ui/AvatarFallback'
import { PostPrivacySelect } from './PostPrivacySelect'
import { PostTagPickerPanel } from './PostTagPickerPanel'
import { PostLocationPickerPanel } from './PostLocationPickerPanel'

type PostComposerModalProps = {
  isOpen: boolean
  initialSection: ComposerFocusSection
  currentUser: AuthUser
  content: string
  setContent: (value: string) => void
  selectedMedia: PendingMediaItem[]
  privacy: PostPrivacy
  setPrivacy: (value: PostPrivacy) => void
  selectedFeelingId: PostFeelingId | null
  setSelectedFeelingId: (value: PostFeelingId | null) => void
  selectedFeelingOption: PostFeelingOption | null
  feelingSubmissionTag: string | null
  selectedTags?: PostTagDraft[]
  setSelectedTags?: (value: PostTagDraft[]) => void
  selectedLocation?: PostLocation | null
  setSelectedLocation?: (value: PostLocation | null) => void
  isSubmitting: boolean
  composerError: string | null
  setComposerError: (value: string | null) => void
  imageInputRef: RefObject<HTMLInputElement | null>
  onClose: () => void
  onMediaSelect: (event: ChangeEvent<HTMLInputElement>) => void
  onAddMediaFiles: (files: File[]) => boolean
  onRemoveMedia: (index: number) => void
  onClearAllMedia: () => void
  onClearDraft: () => void
  onSubmit: (event?: FormEvent) => Promise<boolean>
}

export function PostComposerModal({
  isOpen,
  initialSection,
  currentUser,
  content,
  setContent,
  selectedMedia,
  privacy,
  setPrivacy,
  selectedFeelingId,
  setSelectedFeelingId,
  selectedFeelingOption,
  feelingSubmissionTag,
  selectedTags = [],
  setSelectedTags,
  selectedLocation = null,
  setSelectedLocation,
  isSubmitting,
  composerError,
  setComposerError,
  imageInputRef,
  onClose,
  onMediaSelect,
  onAddMediaFiles,
  onRemoveMedia,
  onClearAllMedia,
  onClearDraft,
  onSubmit,
}: PostComposerModalProps) {
  const { t } = useTranslation('profile')
  const { t: tCommon } = useTranslation('common')
  const { entitlements, effectiveTier, openUpgradeModal } = useSubscription()
  const maxPostMedia = Math.min(PROFILE_LIMITS.POST_MAX_MEDIA, entitlements.maxPostMedia)
  const maxPostLength = Math.min(PROFILE_LIMITS.POST_CONTENT_MAX, entitlements.maxPostLength)

  const [shouldRender, setShouldRender] = useState(isOpen)
  const [isExiting, setIsExiting] = useState(false)
  const [isMediaDockOpen, setIsMediaDockOpen] = useState(false)
  const [isFeelingOpen, setIsFeelingOpen] = useState(false)
  const [isTagOpen, setIsTagOpen] = useState(false)
  const [isLocationOpen, setIsLocationOpen] = useState(false)
  const [feelingSearch, setFeelingSearch] = useState('')
  const [feelingCategory, setFeelingCategory] = useState<'all' | 'feeling' | 'activity'>('all')
  const [isDragOverDock, setIsDragOverDock] = useState(false)

  const dockDragDepthRef = useRef(0)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true)
      setIsExiting(false)
      setIsMediaDockOpen(initialSection === 'media' || selectedMedia.length > 0)
      setIsFeelingOpen(initialSection === 'feeling')
      setIsTagOpen(initialSection === 'tag')
      setIsLocationOpen(initialSection === 'location')
      const focusTimer = window.setTimeout(() => {
        textareaRef.current?.focus()
      }, 60)
      return () => window.clearTimeout(focusTimer)
    }

    if (shouldRender) {
      setIsExiting(true)
      const closeTimer = window.setTimeout(() => {
        setShouldRender(false)
        setIsExiting(false)
        setIsFeelingOpen(false)
        setIsTagOpen(false)
        setIsLocationOpen(false)
      }, 180)
      return () => window.clearTimeout(closeTimer)
    }
    return undefined
  }, [isOpen, initialSection])

  useEffect(() => {
    if (selectedMedia.length > 0 && !isMediaDockOpen) {
      setIsMediaDockOpen(true)
    }
  }, [selectedMedia.length, isMediaDockOpen])

  useEffect(() => {
    if (!shouldRender) return undefined
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [shouldRender, isSubmitting, onClose])

  useEffect(() => {
    const el = textareaRef.current
    if (!el || !shouldRender) return
    el.style.height = 'auto'
    const minH = isMediaDockOpen || isFeelingOpen || isTagOpen || isLocationOpen ? 104 : 140
    const nextHeight = Math.min(280, Math.max(minH, el.scrollHeight))
    el.style.height = `${nextHeight}px`
  }, [content, shouldRender, isMediaDockOpen, isFeelingOpen, isTagOpen, isLocationOpen])

  const filteredFeelings = useMemo(() => {
    const needle = feelingSearch.trim().toLowerCase()
    return POST_COMPOSER_FEELINGS.filter((item) => {
      if (feelingCategory !== 'all' && item.category !== feelingCategory) {
        return false
      }
      if (!needle) return true
      const label = t(item.i18nKey, { defaultValue: item.defaultVi }).toLowerCase()
      return label.includes(needle) || item.defaultEn.toLowerCase().includes(needle)
    })
  }, [feelingSearch, feelingCategory, t])

  if (!shouldRender || typeof document === 'undefined') {
    return null
  }

  const authorName = currentUser.displayName || currentUser.fullName
  const effectiveLength = getEffectivePostLength(content, feelingSubmissionTag)
  const isOverLimit = effectiveLength > maxPostLength
  const isNearLimit = !isOverLimit && effectiveLength >= maxPostLength - 150
  const hasDraft = Boolean(
    content.trim() ||
      selectedMedia.length > 0 ||
      selectedFeelingOption ||
      selectedTags.length > 0 ||
      selectedLocation,
  )
  const canSubmit =
    !isSubmitting &&
    !isOverLimit &&
    (Boolean(content.trim()) || selectedMedia.length > 0 || Boolean(selectedFeelingOption))

  const isHeroText =
    !isMediaDockOpen && selectedMedia.length === 0 && content.length <= 120 && !isFeelingOpen

  const mediaGridCountMode =
    selectedMedia.length === 1 ? '1' : selectedMedia.length === 2 ? '2' : 'many'

  function handleTextareaKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault()
      if (canSubmit) {
        void onSubmit()
      }
    }
  }

  function handleTextareaPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const pastedFiles = extractClipboardMediaFiles(event.clipboardData)
    if (pastedFiles.length === 0) return
    event.preventDefault()
    if (onAddMediaFiles(pastedFiles)) {
      setIsMediaDockOpen(true)
    }
  }

  function handleDockDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer?.types?.includes('Files')) return
    event.preventDefault()
    dockDragDepthRef.current += 1
    setIsDragOverDock(true)
  }

  function handleDockDragOver(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer?.types?.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  function handleDockDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer?.types?.includes('Files')) return
    event.preventDefault()
    dockDragDepthRef.current = Math.max(0, dockDragDepthRef.current - 1)
    if (dockDragDepthRef.current === 0) {
      setIsDragOverDock(false)
    }
  }

  function handleDockDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    dockDragDepthRef.current = 0
    setIsDragOverDock(false)
    const files = extractDroppedMediaFiles(event.dataTransfer)
    if (files.length === 0) return
    if (onAddMediaFiles(files)) {
      setIsMediaDockOpen(true)
    }
  }

  const feelingInlinePhrase = selectedFeelingOption
    ? selectedFeelingOption.category === 'feeling'
      ? t('composerFeelingInline', {
          emoji: selectedFeelingOption.emoji,
          label: t(selectedFeelingOption.i18nKey, { defaultValue: selectedFeelingOption.defaultVi }),
          defaultValue: `đang cảm thấy ${selectedFeelingOption.emoji} ${selectedFeelingOption.defaultVi}`,
        })
      : `${selectedFeelingOption.emoji} ${t(selectedFeelingOption.i18nKey, {
          defaultValue: selectedFeelingOption.defaultVi,
        })}`
    : null

  return createPortal(
    <div
      className={`forward-dialog-backdrop share-post-backdrop post-composer-backdrop${isExiting ? ' is-exiting' : ''}`}
      onClick={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          onClose()
        }
      }}
      role="presentation"
    >
      <section
        aria-labelledby="post-composer-modal-title"
        aria-modal="true"
        className="forward-dialog edit-post-dialog post-composer-dialog"
        role="dialog"
      >
        <header className="edit-post-dialog__header post-composer-dialog__header">
          <div className="edit-post-dialog__title-group post-composer-dialog__title-group">
            <span aria-hidden="true" className="edit-post-dialog__icon post-composer-dialog__icon">
              <PenSquare size={18} />
            </span>
            <div className="post-composer-dialog__heading-copy">
              <h2 className="post-composer-dialog__title" id="post-composer-modal-title">
                {t('createPostModalTitle', { defaultValue: 'Tạo bài viết' })}
              </h2>
              <span className="post-composer-dialog__subtitle">
                {t('createPostModalSubtitle', {
                  defaultValue: 'Chia sẻ suy nghĩ, cảm xúc và khoảnh khắc với mọi người',
                })}
              </span>
            </div>
          </div>
          <button
            aria-label={t('close', { defaultValue: 'Đóng' })}
            className="post-composer-dialog__close"
            disabled={isSubmitting}
            onClick={onClose}
            type="button"
          >
            <X size={18} />
          </button>
        </header>

        <form className="post-composer-dialog__form" onSubmit={(e) => void onSubmit(e)}>
          <div className="post-composer-dialog__body">
            <div className="post-composer-dialog__author-row">
              <AvatarFallback
                className="composer-avatar"
                name={authorName}
                src={currentUser.avatarUrl}
              />
              <div className="post-composer-dialog__author-meta">
                <div className="post-composer-dialog__author-line">
                  <strong className="post-composer-dialog__author-name">{authorName}</strong>
                  {feelingInlinePhrase && (
                    <span className="post-composer-feeling-badge">
                      <span>— {feelingInlinePhrase}</span>
                      <button
                        aria-label={t('composerRemoveFeeling', { defaultValue: 'Gỡ cảm xúc' })}
                        className="post-composer-feeling-badge__remove"
                        disabled={isSubmitting}
                        onClick={() => setSelectedFeelingId(null)}
                        type="button"
                      >
                        <X size={12} />
                      </button>
                    </span>
                  )}
                  {selectedTags.length > 0 && setSelectedTags && (
                    <span className="post-composer-feeling-badge is-tag">
                      <UserPlus size={12} />
                      <span>
                        {t('composerWithTagsCount', {
                          count: selectedTags.length,
                          defaultValue: `cùng với ${selectedTags.length} người`,
                        })}
                      </span>
                    </span>
                  )}
                  {selectedLocation && setSelectedLocation && (
                    <span className="post-composer-feeling-badge is-location">
                      <MapPin size={12} />
                      <span>{selectedLocation.name}</span>
                      <button
                        aria-label={t('locationRemove', { defaultValue: 'Gỡ địa điểm' })}
                        className="post-composer-feeling-badge__remove"
                        disabled={isSubmitting}
                        onClick={() => setSelectedLocation(null)}
                        type="button"
                      >
                        <X size={12} />
                      </button>
                    </span>
                  )}
                </div>

                <div className="post-composer-dialog__privacy-row">
                  <PostPrivacySelect
                    ariaLabel={t('privacyLabel', { defaultValue: 'Quyền riêng tư:' })}
                    disabled={isSubmitting}
                    onChange={setPrivacy}
                    value={privacy}
                  />
                </div>
              </div>
            </div>

            <div className="post-composer-dialog__editor">
              <textarea
                aria-label={t('composerPlaceholder', { defaultValue: 'Bạn đang nghĩ gì thế?' })}
                className={`post-composer-textarea${isHeroText ? ' is-hero-text' : ''}`}
                disabled={isSubmitting}
                onChange={(e) => {
                  setContent(e.target.value)
                  if (composerError) setComposerError(null)
                }}
                onKeyDown={handleTextareaKeyDown}
                onPaste={handleTextareaPaste}
                placeholder={t('composerPlaceholder', { defaultValue: 'Bạn đang nghĩ gì thế?' })}
                ref={textareaRef}
                value={content}
              />

              <div className="post-composer-dialog__writing-bar is-counter-only">
                <div className="post-composer-writing-meta">
                  <span
                    className={`post-composer-char-counter${isOverLimit ? ' is-over' : isNearLimit ? ' is-near' : ''}`}
                  >
                    {effectiveLength}/{maxPostLength}
                  </span>
                  {effectiveLength >= maxPostLength && effectiveTier !== 'pro' ? (
                    <button
                      type="button"
                      className="sub-composer-limit-btn"
                      onClick={() => openUpgradeModal({ feature: 'postLength', requiredTier: effectiveTier === 'plus' ? 'pro' : 'plus' })}
                    >
                      {tCommon('subscription.upgradeShort', { defaultValue: 'Nâng cấp' })}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            {isTagOpen && setSelectedTags && (
              <PostTagPickerPanel
                disabled={isSubmitting}
                newMediaItems={selectedMedia}
                onChange={(next) => {
                  setSelectedTags(next)
                  if (composerError) setComposerError(null)
                }}
                onClose={() => setIsTagOpen(false)}
                t={t}
                tags={selectedTags}
              />
            )}

            {isLocationOpen && setSelectedLocation && (
              <PostLocationPickerPanel
                disabled={isSubmitting}
                location={selectedLocation}
                onChange={(next) => {
                  setSelectedLocation(next)
                  if (composerError) setComposerError(null)
                }}
                onClose={() => setIsLocationOpen(false)}
                t={t}
              />
            )}

            {isFeelingOpen && (
              <div className="post-composer-subpanel post-composer-feeling-tray">
                <div className="post-composer-subpanel__header">
                  <span>{t('composerFeelingPanelTitle', { defaultValue: 'Bạn đang cảm thấy thế nào?' })}</span>
                  <button
                    aria-label={t('close', { defaultValue: 'Đóng' })}
                    className="post-composer-subpanel__close"
                    onClick={() => setIsFeelingOpen(false)}
                    type="button"
                  >
                    <X size={15} />
                  </button>
                </div>

                <div className="post-composer-feeling-controls">
                  <div className="post-composer-feeling-search">
                    <Search size={14} />
                    <input
                      aria-label={t('composerFeelingSearchPlaceholder', {
                        defaultValue: 'Tìm cảm xúc hoặc hoạt động',
                      })}
                      onChange={(e) => setFeelingSearch(e.target.value)}
                      placeholder={t('composerFeelingSearchPlaceholder', {
                        defaultValue: 'Tìm cảm xúc hoặc hoạt động',
                      })}
                      type="search"
                      value={feelingSearch}
                    />
                  </div>
                  <div className="post-composer-feeling-tabs" role="tablist">
                    {(
                      [
                        { id: 'all', label: t('composerFeelingTabAll', { defaultValue: 'Tất cả' }) },
                        { id: 'feeling', label: t('composerFeelingTabFeelings', { defaultValue: 'Cảm xúc' }) },
                        { id: 'activity', label: t('composerFeelingTabActivities', { defaultValue: 'Hoạt động' }) },
                      ] as const
                    ).map((tab) => (
                      <button
                        aria-selected={feelingCategory === tab.id}
                        className={`post-composer-feeling-tab${feelingCategory === tab.id ? ' is-active' : ''}`}
                        key={tab.id}
                        onClick={() => setFeelingCategory(tab.id)}
                        role="tab"
                        type="button"
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="post-composer-feeling-grid">
                  {filteredFeelings.map((item) => {
                    const isSelected = selectedFeelingId === item.id
                    return (
                      <button
                        aria-pressed={isSelected}
                        className={`post-composer-feeling-chip${isSelected ? ' is-selected' : ''}`}
                        key={item.id}
                        onClick={() => {
                          setSelectedFeelingId(isSelected ? null : item.id)
                          if (composerError) setComposerError(null)
                        }}
                        type="button"
                      >
                        <span className="post-composer-feeling-chip__emoji">{item.emoji}</span>
                        <span className="post-composer-feeling-chip__label">
                          {t(item.i18nKey, { defaultValue: item.defaultVi })}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <input
              accept="image/*,video/mp4,video/webm,video/quicktime"
              className="sr-only"
              multiple
              onChange={onMediaSelect}
              ref={imageInputRef}
              style={{ display: 'none' }}
              type="file"
            />

            {(isMediaDockOpen || selectedMedia.length > 0) && (
              <div
                className={`post-composer-media-dock${isDragOverDock ? ' is-drag-over' : ''}`}
                onDragEnter={handleDockDragEnter}
                onDragLeave={handleDockDragLeave}
                onDragOver={handleDockDragOver}
                onDrop={handleDockDrop}
              >
                {selectedMedia.length === 0 ? (
                  <div className="post-composer-dropzone">
                    <button
                      aria-label={t('close', { defaultValue: 'Đóng' })}
                      className="post-composer-dropzone__dismiss"
                      disabled={isSubmitting}
                      onClick={() => setIsMediaDockOpen(false)}
                      type="button"
                    >
                      <X size={15} />
                    </button>

                    <button
                      className="post-composer-dropzone__trigger"
                      disabled={isSubmitting}
                      onClick={() => imageInputRef.current?.click()}
                      type="button"
                    >
                      <span className="post-composer-dropzone__icon">
                        <UploadCloud size={22} />
                      </span>
                      <strong>
                        {t('composerDropzoneTitle', { defaultValue: 'Thêm ảnh hoặc video' })}
                      </strong>
                      <span className="post-composer-dropzone__sub">
                        {t('composerDropzoneSubtitle', {
                          defaultValue: 'Kéo thả vào đây, dán từ clipboard hoặc nhấn để chọn từ thiết bị',
                        })}
                      </span>
                      <span className="post-composer-dropzone__limits">
                        {t('composerDropzoneLimits', {
                          maxFiles: maxPostMedia,
                          defaultValue: `Tối đa ${maxPostMedia} tệp • Ảnh <= 5MB • Video <= 25MB`,
                        })}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="post-composer-media-populated">
                    <div className="post-composer-media-populated__bar">
                      <span className="post-composer-media-populated__count">
                        {t('composerMediaCountLabel', {
                          count: selectedMedia.length,
                          max: maxPostMedia,
                          defaultValue: `Đã chọn ${selectedMedia.length}/${maxPostMedia} tệp`,
                        })}
                        {selectedMedia.length >= maxPostMedia && effectiveTier !== 'pro' ? (
                          <button
                            type="button"
                            className="sub-composer-limit-btn"
                            onClick={() => openUpgradeModal({ feature: 'postMedia', requiredTier: effectiveTier === 'plus' ? 'pro' : 'plus' })}
                          >
                            {tCommon('subscription.upgradeShort', { defaultValue: 'Nâng cấp' })}
                          </button>
                        ) : null}
                      </span>

                      <div className="post-composer-media-populated__actions">
                        <button
                          className="post-composer-mini-btn"
                          disabled={
                            isSubmitting || selectedMedia.length >= maxPostMedia
                          }
                          onClick={() => imageInputRef.current?.click()}
                          type="button"
                        >
                          <Plus size={14} />
                          <span>{t('composerAddMoreMedia', { defaultValue: 'Thêm tệp' })}</span>
                        </button>
                        <button
                          className="post-composer-mini-btn is-danger"
                          disabled={isSubmitting}
                          onClick={onClearAllMedia}
                          type="button"
                        >
                          <Trash2 size={14} />
                          <span>{t('composerClearMedia', { defaultValue: 'Xóa tất cả' })}</span>
                        </button>
                      </div>
                    </div>

                    <div
                      className="post-composer-media-grid"
                      data-count={mediaGridCountMode}
                    >
                      {selectedMedia.map((item, idx) => (
                        <div className="post-composer-media-tile" key={item.previewUrl}>
                          {item.isVideo ? (
                            <video muted playsInline src={item.previewUrl} />
                          ) : (
                            <img alt={item.file.name || ''} decoding="async" src={item.previewUrl} />
                          )}
                          <span className="post-composer-media-tile__badge">
                            {item.isVideo ? (
                              <>
                                <Film size={11} />
                                <span>VIDEO</span>
                              </>
                            ) : (
                              formatMediaFileSize(item.file.size)
                            )}
                          </span>
                          <button
                            aria-label={t('close', { defaultValue: 'Xóa tệp' })}
                            className="post-composer-media-tile__remove"
                            disabled={isSubmitting}
                            onClick={() => onRemoveMedia(idx)}
                            type="button"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {composerError && (
              <div className="post-composer-dialog__error" role="alert">
                <AlertCircle size={15} />
                <span>{composerError}</span>
              </div>
            )}

            <div className="post-composer-addons-bar">
              <span className="post-composer-addons-bar__label">
                {t('composerAddToPost', { defaultValue: 'Thêm vào bài viết của bạn' })}
              </span>
              <div className="post-composer-addons-bar__actions">
                <button
                  aria-label={t('composerActionMedia', { defaultValue: 'Ảnh / Video' })}
                  aria-pressed={isMediaDockOpen || selectedMedia.length > 0}
                  className={`post-composer-addon-btn is-media${isMediaDockOpen || selectedMedia.length > 0 ? ' is-active' : ''}`}
                  disabled={isSubmitting}
                  onClick={() => setIsMediaDockOpen((prev) => !prev)}
                  title={t('composerActionMedia', { defaultValue: 'Ảnh / Video' })}
                  type="button"
                >
                  <ImageIcon size={18} />
                  {selectedMedia.length > 0 && (
                    <span className="post-composer-addon-badge">{selectedMedia.length}</span>
                  )}
                </button>

                {setSelectedTags && (
                  <button
                    aria-label={t('composerActionTag', { defaultValue: 'Gắn thẻ' })}
                    aria-pressed={isTagOpen || selectedTags.length > 0}
                    className={`post-composer-addon-btn is-tag${isTagOpen || selectedTags.length > 0 ? ' is-active' : ''}`}
                    disabled={isSubmitting}
                    onClick={() => {
                      setIsTagOpen((prev) => !prev)
                      setIsFeelingOpen(false)
                      setIsLocationOpen(false)
                    }}
                    title={t('composerActionTag', { defaultValue: 'Gắn thẻ' })}
                    type="button"
                  >
                    <UserPlus size={18} />
                    {selectedTags.length > 0 && (
                      <span className="post-composer-addon-badge is-tag">{selectedTags.length}</span>
                    )}
                  </button>
                )}

                {setSelectedLocation && (
                  <button
                    aria-label={t('composerActionLocation', { defaultValue: 'Check-in' })}
                    aria-pressed={isLocationOpen || Boolean(selectedLocation)}
                    className={`post-composer-addon-btn is-location${isLocationOpen || selectedLocation ? ' is-active' : ''}`}
                    disabled={isSubmitting}
                    onClick={() => {
                      setIsLocationOpen((prev) => !prev)
                      setIsFeelingOpen(false)
                      setIsTagOpen(false)
                    }}
                    title={t('composerActionLocation', { defaultValue: 'Check-in' })}
                    type="button"
                  >
                    <MapPin size={18} />
                  </button>
                )}

                <button
                  aria-label={t('composerActionFeeling', { defaultValue: 'Cảm xúc / Hoạt động' })}
                  aria-pressed={isFeelingOpen || Boolean(selectedFeelingOption)}
                  className={`post-composer-addon-btn is-feeling${isFeelingOpen || selectedFeelingOption ? ' is-active' : ''}`}
                  disabled={isSubmitting}
                  onClick={() => {
                    setIsFeelingOpen((prev) => !prev)
                    setIsTagOpen(false)
                    setIsLocationOpen(false)
                  }}
                  title={t('composerActionFeeling', { defaultValue: 'Cảm xúc / Hoạt động' })}
                  type="button"
                >
                  <SmilePlus size={18} />
                </button>

                {hasDraft && (
                  <button
                    aria-label={t('composerClearDraft', { defaultValue: 'Xóa bản nháp' })}
                    className="post-composer-addon-btn is-reset"
                    disabled={isSubmitting}
                    onClick={onClearDraft}
                    title={t('composerClearDraft', { defaultValue: 'Xóa bản nháp' })}
                    type="button"
                  >
                    <Trash2 size={17} />
                  </button>
                )}
              </div>
            </div>
          </div>

          <footer className="post-composer-dialog__footer">
            <span className="post-composer-dialog__shortcut-hint">
              {t('composerSubmitShortcut', { defaultValue: 'Nhấn Ctrl + Enter để đăng nhanh' })}
            </span>
            <button
              className="profile-btn profile-btn--primary post-composer-submit-btn"
              data-modal-confirm="true"
              disabled={!canSubmit}
              type="submit"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="spin" size={16} />
                  <span>{t('postingBtn', { defaultValue: 'Đang đăng' })}</span>
                </>
              ) : (
                <>
                  <Send size={15} />
                  <span>{t('postBtn', { defaultValue: 'Đăng bài' })}</span>
                </>
              )}
            </button>
          </footer>
        </form>
      </section>
    </div>,
    document.body,
  )
}
