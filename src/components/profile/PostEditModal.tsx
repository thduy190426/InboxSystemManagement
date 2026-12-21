import '../../styles/core/post-composer-redesign.css'
import {
  lazy,
  Suspense,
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
import type { TFunction } from 'i18next'
import {
  AlertCircle,
  Edit3,
  Film,
  Image as ImageIcon,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Smile,
  SmilePlus,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react'
import { EmojiStyle, Theme } from 'emoji-picker-react'
import { useTranslation } from 'react-i18next'
import type { PostPrivacy, TimelinePost } from '../../types/timeline'
import type { PendingMediaItem } from '../../hooks/views/useTimelineTabController'
import { useTheme } from '../providers/ThemeProvider'
import { useSubscription } from '../providers/SubscriptionProvider'
import { PROFILE_LIMITS } from '../../utils/profileValidation'
import {
  buildPostSubmissionContent,
  extractClipboardMediaFiles,
  extractDroppedMediaFiles,
  formatMediaFileSize,
  getComposerMaxBodyLength,
  getEffectivePostLength,
  haveSameMediaUrls,
  insertTextAtCursor,
  POST_COMPOSER_FEELINGS,
  QUICK_POST_EMOJIS,
  type PostFeelingId,
  type PostFeelingOption,
} from '../../utils/postComposer'
import { isTimelineVideo } from '../../services/api/timelineMediaClient'
import { AvatarFallback } from '../ui/AvatarFallback'
import { TimelineProtectedMedia } from './TimelineProtectedMedia'
import { PostPrivacySelect } from './PostPrivacySelect'

const EmojiPicker = lazy(() => import('emoji-picker-react'))

type PostEditModalProps = {
  editingPost: TimelinePost
  editContent: string
  setEditContent: (value: string) => void
  editFeelingId: PostFeelingId | null
  setEditFeelingId: (value: PostFeelingId | null) => void
  editFeelingOption: PostFeelingOption | null
  editFeelingSubmissionTag: string | null
  editPrivacy: PostPrivacy
  setEditPrivacy: (value: PostPrivacy) => void
  editMediaUrls: string[]
  editNewMedia: PendingMediaItem[]
  editImageInputRef: RefObject<HTMLInputElement | null>
  isUpdatingPost: boolean
  editError: string | null
  setEditError: (value: string | null) => void
  cancelEditingPost: () => void
  handleResetEdit: () => void
  handleAddEditMediaFiles: (files: File[]) => boolean
  handleRestoreEditMedia: (url: string) => void
  handleEditMediaSelect: (event: ChangeEvent<HTMLInputElement>) => void
  handleRemoveEditMedia: (index: number) => void
  handleRemoveEditNewMedia: (index: number) => void
  handleSaveEdit: (postId: string) => Promise<void>
  t: TFunction<'profile'>
}

export function PostEditModal({
  editingPost,
  editContent,
  setEditContent,
  editFeelingId,
  setEditFeelingId,
  editFeelingOption,
  editFeelingSubmissionTag,
  editPrivacy,
  setEditPrivacy,
  editMediaUrls,
  editNewMedia,
  editImageInputRef,
  isUpdatingPost,
  editError,
  setEditError,
  cancelEditingPost,
  handleResetEdit,
  handleAddEditMediaFiles,
  handleRestoreEditMedia,
  handleEditMediaSelect,
  handleRemoveEditMedia,
  handleRemoveEditNewMedia,
  handleSaveEdit,
  t,
}: PostEditModalProps) {
  const { t: tCommon } = useTranslation('common')
  const { theme: appTheme } = useTheme()
  const { entitlements, effectiveTier, openUpgradeModal } = useSubscription()
  const maxPostMedia = Math.min(PROFILE_LIMITS.POST_MAX_MEDIA, entitlements.maxPostMedia)
  const maxPostLength = Math.min(PROFILE_LIMITS.POST_CONTENT_MAX, entitlements.maxPostLength)

  const [isExiting, setIsExiting] = useState(false)
  const [isMediaDockOpen, setIsMediaDockOpen] = useState(
    () => editingPost.mediaUrls.length > 0,
  )
  const [isFeelingOpen, setIsFeelingOpen] = useState(false)
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false)
  const [feelingSearch, setFeelingSearch] = useState('')
  const [feelingCategory, setFeelingCategory] = useState<'all' | 'feeling' | 'activity'>('all')
  const [isDragOverDock, setIsDragOverDock] = useState(false)
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false)

  const dockDragDepthRef = useRef(0)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const exitTimerRef = useRef<number | null>(null)

  const totalMediaCount = editMediaUrls.length + editNewMedia.length
  const effectiveLength = getEffectivePostLength(editContent, editFeelingSubmissionTag)
  const maxBodyLength = getComposerMaxBodyLength(editFeelingSubmissionTag)
  const isOverLimit = effectiveLength > maxPostLength
  const isNearLimit = !isOverLimit && effectiveLength >= maxPostLength - 150
  const isMediaOverLimit = totalMediaCount > maxPostMedia

  const removedExistingUrls = useMemo(() => {
    const kept = new Set(editMediaUrls)
    return editingPost.mediaUrls.filter((url) => !kept.has(url))
  }, [editingPost.mediaUrls, editMediaUrls])

  const finalAssembledContent = buildPostSubmissionContent(editContent, editFeelingSubmissionTag)
  const isDirty =
    finalAssembledContent !== (editingPost.content || '').trim() ||
    editPrivacy !== editingPost.privacy ||
    !haveSameMediaUrls(editMediaUrls, editingPost.mediaUrls) ||
    editNewMedia.length > 0

  const hasContentOrMedia =
    Boolean(editContent.trim()) || totalMediaCount > 0 || Boolean(editFeelingOption)
  const canSave = !isUpdatingPost && !isOverLimit && !isMediaOverLimit && hasContentOrMedia && isDirty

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

  useEffect(() => {
    const timer = window.setTimeout(() => {
      textareaRef.current?.focus()
      if (textareaRef.current) {
        const len = textareaRef.current.value.length
        textareaRef.current.setSelectionRange(len, len)
      }
    }, 60)
    return () => {
      window.clearTimeout(timer)
      if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (totalMediaCount > 0 && !isMediaDockOpen) {
      setIsMediaDockOpen(true)
    }
  }, [totalMediaCount, isMediaDockOpen])

  useEffect(() => {
    if (!isDirty && confirmDiscardOpen) {
      setConfirmDiscardOpen(false)
    }
  }, [isDirty, confirmDiscardOpen])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    const minH = isMediaDockOpen || isFeelingOpen || isEmojiPickerOpen ? 104 : 140
    const nextHeight = Math.min(280, Math.max(minH, el.scrollHeight))
    el.style.height = `${nextHeight}px`
  }, [editContent, isMediaDockOpen, isFeelingOpen, isEmojiPickerOpen])

  function performAnimatedClose() {
    if (isUpdatingPost || isExiting) return
    setIsExiting(true)
    exitTimerRef.current = window.setTimeout(() => {
      cancelEditingPost()
    }, 170)
  }

  function requestClose() {
    if (isUpdatingPost) return
    if (isDirty) {
      setConfirmDiscardOpen(true)
      return
    }
    performAnimatedClose()
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isUpdatingPost) {
        event.preventDefault()
        if (confirmDiscardOpen) {
          setConfirmDiscardOpen(false)
        } else {
          requestClose()
        }
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  })

  function handleInsertEmoji(emoji: string) {
    const el = textareaRef.current
    const start = el?.selectionStart ?? editContent.length
    const end = el?.selectionEnd ?? editContent.length
    const { nextValue, nextCursor } = insertTextAtCursor(
      editContent,
      emoji,
      start,
      end,
      maxBodyLength,
    )
    setEditContent(nextValue)
    if (editError) setEditError(null)
    window.requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus()
        textareaRef.current.setSelectionRange(nextCursor, nextCursor)
      }
    })
  }

  function handleFormSubmit(event?: FormEvent) {
    if (event) event.preventDefault()
    if (!canSave) return
    void handleSaveEdit(editingPost.id)
  }

  function handleTextareaKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault()
      handleFormSubmit()
    }
  }

  function handleTextareaPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const pastedFiles = extractClipboardMediaFiles(event.clipboardData)
    if (pastedFiles.length === 0) return
    event.preventDefault()
    if (handleAddEditMediaFiles(pastedFiles)) {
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
    if (handleAddEditMediaFiles(files)) {
      setIsMediaDockOpen(true)
    }
  }

  const feelingInlinePhrase = editFeelingOption
    ? editFeelingOption.category === 'feeling'
      ? t('composerFeelingInline', {
          emoji: editFeelingOption.emoji,
          label: t(editFeelingOption.i18nKey, { defaultValue: editFeelingOption.defaultVi }),
          defaultValue: `đang cảm thấy ${editFeelingOption.emoji} ${editFeelingOption.defaultVi}`,
        })
      : `${editFeelingOption.emoji} ${t(editFeelingOption.i18nKey, {
          defaultValue: editFeelingOption.defaultVi,
        })}`
    : null

  const isHeroText =
    !isMediaDockOpen && totalMediaCount === 0 && editContent.length <= 120 && !isFeelingOpen
  const mediaGridCountMode =
    totalMediaCount === 1 ? '1' : totalMediaCount === 2 ? '2' : 'many'

  if (typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <div
      className={`forward-dialog-backdrop share-post-backdrop post-composer-backdrop${isExiting ? ' is-exiting' : ''}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          requestClose()
        }
      }}
      role="presentation"
    >
      <section
        aria-labelledby="edit-post-modal-title"
        aria-modal="true"
        className="forward-dialog edit-post-dialog post-composer-dialog"
        role="dialog"
      >
        <header className="edit-post-dialog__header post-composer-dialog__header">
          <div className="edit-post-dialog__title-group post-composer-dialog__title-group">
            <span aria-hidden="true" className="edit-post-dialog__icon post-composer-dialog__icon">
              <Edit3 size={18} />
            </span>
            <div className="post-composer-dialog__heading-copy">
              <h2 className="post-composer-dialog__title" id="edit-post-modal-title">
                {t('editPostModalTitle', { defaultValue: 'Chỉnh sửa bài viết' })}
              </h2>
              <span className="post-composer-dialog__subtitle">
                {t('editPostModalSubtitle', {
                  defaultValue: 'Cập nhật nội dung, quyền riêng tư và ảnh/video đính kèm',
                })}
              </span>
            </div>
          </div>
          <button
            aria-label={t('close', { defaultValue: 'Đóng' })}
            className="post-composer-dialog__close"
            disabled={isUpdatingPost}
            onClick={requestClose}
            type="button"
          >
            <X size={18} />
          </button>
        </header>

        <form className="post-composer-dialog__form" onSubmit={handleFormSubmit}>
          <div className="post-composer-dialog__body">
            <div className="post-composer-dialog__author-row">
              <AvatarFallback
                className="composer-avatar"
                name={editingPost.authorName}
                src={editingPost.authorAvatar}
              />
              <div className="post-composer-dialog__author-meta">
                <div className="post-composer-dialog__author-line">
                  <strong className="post-composer-dialog__author-name">
                    {editingPost.authorName}
                  </strong>
                  {feelingInlinePhrase && (
                    <span className="post-composer-feeling-badge">
                      <span>— {feelingInlinePhrase}</span>
                      <button
                        aria-label={t('composerRemoveFeeling', { defaultValue: 'Gỡ cảm xúc' })}
                        className="post-composer-feeling-badge__remove"
                        disabled={isUpdatingPost}
                        onClick={() => setEditFeelingId(null)}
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
                    disabled={isUpdatingPost}
                    onChange={setEditPrivacy}
                    value={editPrivacy}
                  />
                </div>
              </div>
            </div>

            <div className="post-composer-dialog__editor">
              <textarea
                aria-label={t('composerPlaceholder', { defaultValue: 'Bạn đang nghĩ gì thế?' })}
                className={`post-composer-textarea${isHeroText ? ' is-hero-text' : ''}`}
                disabled={isUpdatingPost}
                onChange={(e) => {
                  setEditContent(e.target.value)
                  if (editError) setEditError(null)
                }}
                onKeyDown={handleTextareaKeyDown}
                onPaste={handleTextareaPaste}
                placeholder={t('composerPlaceholder', { defaultValue: 'Bạn đang nghĩ gì thế?' })}
                ref={textareaRef}
                value={editContent}
              />

              <div className="post-composer-dialog__writing-bar">
                <div
                  className="post-composer-quick-emojis"
                  aria-label={t('composerQuickEmojis', { defaultValue: 'Biểu tượng nhanh' })}
                >
                  {QUICK_POST_EMOJIS.map((emoji) => (
                    <button
                      aria-label={emoji}
                      className="post-composer-quick-emoji-btn"
                      disabled={isUpdatingPost}
                      key={emoji}
                      onClick={() => handleInsertEmoji(emoji)}
                      type="button"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>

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
                      onClick={() =>
                        openUpgradeModal({
                          feature: 'postLength',
                          requiredTier: effectiveTier === 'plus' ? 'pro' : 'plus',
                        })
                      }
                    >
                      {tCommon('subscription.upgradeShort', { defaultValue: 'Nâng cấp' })}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            {isEmojiPickerOpen && (
              <div className="post-composer-subpanel post-composer-emoji-tray">
                <div className="post-composer-subpanel__header">
                  <span>
                    {t('composerEmojiPanelTitle', { defaultValue: 'Chọn biểu tượng cảm xúc' })}
                  </span>
                  <button
                    aria-label={t('close', { defaultValue: 'Đóng' })}
                    className="post-composer-subpanel__close"
                    onClick={() => setIsEmojiPickerOpen(false)}
                    type="button"
                  >
                    <X size={15} />
                  </button>
                </div>
                <div className="post-composer-emoji-picker-wrap">
                  <Suspense
                    fallback={
                      <div className="post-composer-emoji-loading">
                        <Loader2 className="spin" size={16} />
                        <span>
                          {t('composerLoadingEmojis', { defaultValue: 'Đang tải biểu tượng...' })}
                        </span>
                      </div>
                    }
                  >
                    <EmojiPicker
                      emojiStyle={EmojiStyle.NATIVE}
                      height={270}
                      lazyLoadEmojis
                      onEmojiClick={(emojiData) => handleInsertEmoji(emojiData.emoji)}
                      previewConfig={{ showPreview: false }}
                      searchPlaceHolder={t('composerSearchEmojiPlaceholder', {
                        defaultValue: 'Tìm biểu tượng cảm xúc...',
                      })}
                      theme={appTheme === 'dark' ? Theme.DARK : Theme.LIGHT}
                      width="100%"
                    />
                  </Suspense>
                </div>
              </div>
            )}

            {isFeelingOpen && (
              <div className="post-composer-subpanel post-composer-feeling-tray">
                <div className="post-composer-subpanel__header">
                  <span>
                    {t('composerFeelingPanelTitle', { defaultValue: 'Bạn đang cảm thấy thế nào?' })}
                  </span>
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
                        defaultValue: 'Tìm cảm xúc hoặc hoạt động...',
                      })}
                      onChange={(e) => setFeelingSearch(e.target.value)}
                      placeholder={t('composerFeelingSearchPlaceholder', {
                        defaultValue: 'Tìm cảm xúc hoặc hoạt động...',
                      })}
                      type="search"
                      value={feelingSearch}
                    />
                  </div>
                  <div className="post-composer-feeling-tabs" role="tablist">
                    {(
                      [
                        { id: 'all', label: t('composerFeelingTabAll', { defaultValue: 'Tất cả' }) },
                        {
                          id: 'feeling',
                          label: t('composerFeelingTabFeelings', { defaultValue: 'Cảm xúc' }),
                        },
                        {
                          id: 'activity',
                          label: t('composerFeelingTabActivities', { defaultValue: 'Hoạt động' }),
                        },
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
                    const isSelected = editFeelingId === item.id
                    return (
                      <button
                        aria-pressed={isSelected}
                        className={`post-composer-feeling-chip${isSelected ? ' is-selected' : ''}`}
                        key={item.id}
                        onClick={() => {
                          setEditFeelingId(isSelected ? null : item.id)
                          if (editError) setEditError(null)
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
              onChange={handleEditMediaSelect}
              ref={editImageInputRef}
              style={{ display: 'none' }}
              type="file"
            />

            {(isMediaDockOpen || totalMediaCount > 0 || removedExistingUrls.length > 0) && (
              <div
                className={`post-composer-media-dock${isDragOverDock ? ' is-drag-over' : ''}`}
                onDragEnter={handleDockDragEnter}
                onDragLeave={handleDockDragLeave}
                onDragOver={handleDockDragOver}
                onDrop={handleDockDrop}
              >
                {totalMediaCount === 0 ? (
                  <div className="post-composer-dropzone">
                    <button
                      aria-label={t('close', { defaultValue: 'Đóng' })}
                      className="post-composer-dropzone__dismiss"
                      disabled={isUpdatingPost}
                      onClick={() => setIsMediaDockOpen(false)}
                      type="button"
                    >
                      <X size={15} />
                    </button>

                    <button
                      className="post-composer-dropzone__trigger"
                      disabled={isUpdatingPost}
                      onClick={() => editImageInputRef.current?.click()}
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
                          defaultValue:
                            'Kéo thả vào đây, dán từ clipboard hoặc nhấn để chọn từ thiết bị',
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
                          count: totalMediaCount,
                          max: maxPostMedia,
                          defaultValue: `Đã chọn ${totalMediaCount}/${maxPostMedia} tệp`,
                        })}
                        {totalMediaCount >= maxPostMedia && effectiveTier !== 'pro' ? (
                          <button
                            type="button"
                            className="sub-composer-limit-btn"
                            onClick={() =>
                              openUpgradeModal({
                                feature: 'postMedia',
                                requiredTier: effectiveTier === 'plus' ? 'pro' : 'plus',
                              })
                            }
                          >
                            {tCommon('subscription.upgradeShort', { defaultValue: 'Nâng cấp' })}
                          </button>
                        ) : null}
                      </span>

                      <div className="post-composer-media-populated__actions">
                        <button
                          className="post-composer-mini-btn"
                          disabled={isUpdatingPost || totalMediaCount >= maxPostMedia}
                          onClick={() => editImageInputRef.current?.click()}
                          type="button"
                        >
                          <Plus size={14} />
                          <span>{t('composerAddMoreMedia', { defaultValue: 'Thêm tệp' })}</span>
                        </button>
                      </div>
                    </div>

                    <div className="post-composer-media-grid" data-count={mediaGridCountMode}>
                      {editMediaUrls.map((url, idx) => (
                        <div className="post-composer-media-tile" key={`existing-${url}-${idx}`}>
                          <TimelineProtectedMedia
                            mediaUrl={url}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                          <span className="post-composer-media-tile__badge post-edit-media-badge is-existing">
                            {isTimelineVideo(url) ? <Film size={11} /> : null}
                            <span>
                              {t('editPostMediaExistingBadge', { defaultValue: 'Đã có' })}
                            </span>
                          </span>
                          <button
                            aria-label={t('close', { defaultValue: 'Xóa tệp' })}
                            className="post-composer-media-tile__remove"
                            disabled={isUpdatingPost}
                            onClick={() => handleRemoveEditMedia(idx)}
                            type="button"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ))}
                      {editNewMedia.map((item, idx) => (
                        <div className="post-composer-media-tile" key={`new-${item.previewUrl}`}>
                          {item.isVideo ? (
                            <video muted playsInline src={item.previewUrl} />
                          ) : (
                            <img alt={item.file.name || ''} decoding="async" src={item.previewUrl} />
                          )}
                          <span className="post-composer-media-tile__badge post-edit-media-badge is-new">
                            {item.isVideo ? (
                              <>
                                <Film size={11} />
                                <span>{t('editPostMediaNewBadge', { defaultValue: 'Mới' })}</span>
                              </>
                            ) : (
                              <>
                                <span>{t('editPostMediaNewBadge', { defaultValue: 'Mới' })}</span>
                                <span>• {formatMediaFileSize(item.file.size)}</span>
                              </>
                            )}
                          </span>
                          <button
                            aria-label={t('close', { defaultValue: 'Xóa tệp' })}
                            className="post-composer-media-tile__remove"
                            disabled={isUpdatingPost}
                            onClick={() => handleRemoveEditNewMedia(idx)}
                            type="button"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {removedExistingUrls.length > 0 && (
                  <div className="post-edit-removed-tray">
                    <span className="post-edit-removed-tray__label">
                      <Trash2 size={13} />
                      <span>
                        {t('editPostRemovedMediaTitle', {
                          count: removedExistingUrls.length,
                          defaultValue: `Đã gỡ ${removedExistingUrls.length} tệp cũ — nhấn để khôi phục:`,
                        })}
                      </span>
                    </span>
                    <div className="post-edit-removed-tray__list">
                      {removedExistingUrls.map((url, idx) => (
                        <button
                          className="post-edit-removed-chip"
                          disabled={isUpdatingPost || totalMediaCount >= maxPostMedia}
                          key={`removed-${url}-${idx}`}
                          onClick={() => handleRestoreEditMedia(url)}
                          title={t('editPostRestoreMedia', { defaultValue: 'Khôi phục' })}
                          type="button"
                        >
                          <RotateCcw size={12} />
                          <span>
                            {t('editPostRestoreMedia', { defaultValue: 'Khôi phục' })} #{idx + 1}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {editError && (
              <div className="post-composer-dialog__error" role="alert">
                <AlertCircle size={15} />
                <span>{editError}</span>
              </div>
            )}

            <div className="post-composer-addons-bar">
              <span className="post-composer-addons-bar__label">
                {t('composerAddToPost', { defaultValue: 'Thêm vào bài viết của bạn' })}
              </span>
              <div className="post-composer-addons-bar__actions">
                <button
                  aria-label={t('composerActionMedia', { defaultValue: 'Ảnh / Video' })}
                  aria-pressed={isMediaDockOpen || totalMediaCount > 0}
                  className={`post-composer-addon-btn is-media${isMediaDockOpen || totalMediaCount > 0 ? ' is-active' : ''}`}
                  disabled={isUpdatingPost}
                  onClick={() => setIsMediaDockOpen((prev) => !prev)}
                  title={t('composerActionMedia', { defaultValue: 'Ảnh / Video' })}
                  type="button"
                >
                  <ImageIcon size={18} />
                  {totalMediaCount > 0 && (
                    <span className="post-composer-addon-badge">{totalMediaCount}</span>
                  )}
                </button>

                <button
                  aria-label={t('composerActionFeeling', { defaultValue: 'Cảm xúc / Hoạt động' })}
                  aria-pressed={isFeelingOpen || Boolean(editFeelingOption)}
                  className={`post-composer-addon-btn is-feeling${isFeelingOpen || editFeelingOption ? ' is-active' : ''}`}
                  disabled={isUpdatingPost}
                  onClick={() => {
                    setIsFeelingOpen((prev) => !prev)
                    setIsEmojiPickerOpen(false)
                  }}
                  title={t('composerActionFeeling', { defaultValue: 'Cảm xúc / Hoạt động' })}
                  type="button"
                >
                  <SmilePlus size={18} />
                </button>

                <button
                  aria-label={t('composerEmojiPanelTitle', { defaultValue: 'Chọn biểu tượng cảm xúc' })}
                  aria-pressed={isEmojiPickerOpen}
                  className={`post-composer-addon-btn is-emoji${isEmojiPickerOpen ? ' is-active' : ''}`}
                  disabled={isUpdatingPost}
                  onClick={() => {
                    setIsEmojiPickerOpen((prev) => !prev)
                    setIsFeelingOpen(false)
                  }}
                  title={t('composerEmojiPanelTitle', { defaultValue: 'Chọn biểu tượng cảm xúc' })}
                  type="button"
                >
                  <Smile size={18} />
                </button>

                {isDirty && (
                  <button
                    aria-label={t('editPostResetChanges', { defaultValue: 'Đặt lại như ban đầu' })}
                    className="post-composer-addon-btn is-reset"
                    disabled={isUpdatingPost}
                    onClick={handleResetEdit}
                    title={t('editPostResetChanges', { defaultValue: 'Đặt lại như ban đầu' })}
                    type="button"
                  >
                    <RotateCcw size={16} />
                  </button>
                )}
              </div>
            </div>
          </div>

          {confirmDiscardOpen ? (
            <footer className="post-composer-dialog__footer post-edit-discard-bar">
              <span className="post-edit-discard-bar__text">
                <AlertCircle size={15} />
                <span>
                  {t('editPostDiscardConfirm', {
                    defaultValue: 'Bạn có thay đổi chưa lưu. Bỏ các thay đổi này?',
                  })}
                </span>
              </span>
              <div className="post-edit-footer-actions">
                <button
                  className="profile-btn profile-btn--ghost"
                  disabled={isUpdatingPost}
                  onClick={() => setConfirmDiscardOpen(false)}
                  type="button"
                >
                  <span>
                    {t('editPostContinueEditing', { defaultValue: 'Tiếp tục sửa' })}
                  </span>
                </button>
                <button
                  className="post-edit-cancel-btn is-solid"
                  disabled={isUpdatingPost}
                  onClick={performAnimatedClose}
                  type="button"
                >
                  <X size={15} />
                  <span>{t('editPostDiscardBtn', { defaultValue: 'Bỏ thay đổi' })}</span>
                </button>
              </div>
            </footer>
          ) : (
            <footer className="post-composer-dialog__footer">
              <span className="post-composer-dialog__shortcut-hint">
                {!isDirty
                  ? t('editPostNoChanges', { defaultValue: 'Chưa có thay đổi nào để lưu.' })
                  : t('editPostSubmitShortcut', {
                      defaultValue: 'Nhấn Ctrl + Enter để lưu nhanh',
                    })}
              </span>
              <div className="post-edit-footer-actions">
                <button
                  className="post-edit-cancel-btn"
                  disabled={isUpdatingPost}
                  onClick={requestClose}
                  type="button"
                >
                  <X size={15} />
                  <span>{t('cancelEdit', { defaultValue: 'Hủy' })}</span>
                </button>
                <button
                  className="profile-btn profile-btn--primary post-composer-submit-btn"
                  disabled={!canSave}
                  type="submit"
                >
                  {isUpdatingPost ? (
                    <>
                      <Loader2 className="spin" size={16} />
                      <span>{t('saving', { defaultValue: 'Đang lưu...' })}</span>
                    </>
                  ) : (
                    <>
                      <Save size={15} />
                      <span>{t('savePost', { defaultValue: 'Lưu thay đổi' })}</span>
                    </>
                  )}
                </button>
              </div>
            </footer>
          )}
        </form>
      </section>
    </div>,
    document.body,
  )
}
