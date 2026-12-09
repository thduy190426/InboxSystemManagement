import type { ChangeEvent, FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import {
  Image as ImageIcon,
  Globe,
  Users,
  Lock,
  Send,
  Trash2,
  Heart,
  MessageCircle,
  X,
  Sparkles,
  Edit3,
  Check,
  Film,
  ChevronDown,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AvatarFallback } from '../ui/AvatarFallback'
import { ConfirmDialog, type ConfirmDialogState } from '../ui/ConfirmDialog'
import { PostMediaLightbox } from './PostMediaLightbox'
import type { AuthUser } from '../../services/api/authApi'
import type {
  TimelinePost,
  PostPrivacy,
  PostReactionType,
} from '../../types/timeline'
import {
  validateImageFile,
  validatePostContent,
  validateCommentContent,
  PROFILE_LIMITS,
} from '../../utils/profileValidation'

const ALLOWED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime'])
const MAX_VIDEO_SIZE_BYTES = 25 * 1024 * 1024

function isVideoUrl(url: string): boolean {
  return /\.(mp4|webm|mov)(\?|$)/i.test(url) || url.startsWith('data:video/')
}

type PendingMediaItem = {
  file: File
  previewUrl: string
  isVideo: boolean
}

type PrivacyOption = {
  value: PostPrivacy
  label: string
  icon: typeof Globe
}

function PostPrivacySelect({
  value,
  onChange,
  disabled = false,
  ariaLabel,
}: {
  value: PostPrivacy
  onChange: (value: PostPrivacy) => void
  disabled?: boolean
  ariaLabel: string
}) {
  const { t } = useTranslation('profile')
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const options: PrivacyOption[] = [
    { value: 'public', label: t('privacyPublic', { defaultValue: 'Công khai' }), icon: Globe },
    { value: 'friends', label: t('privacyFriends', { defaultValue: 'Bạn bè' }), icon: Users },
    { value: 'only_me', label: t('privacyOnlyMe', { defaultValue: 'Chỉ mình tôi' }), icon: Lock },
  ]

  const currentIndex = Math.max(
    0,
    options.findIndex((item) => item.value === value),
  )
  const selected = options[currentIndex] ?? options[0]
  const SelectedIcon = selected.icon

  useEffect(() => {
    if (!open) return undefined
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = (currentIndex + delta + options.length) % options.length
      onChange(options[nextIndex].value)
    }
  }

  return (
    <div className="composer-privacy-picker" ref={rootRef}>
      <button
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className={`composer-privacy-select composer-privacy-trigger${open ? ' is-open' : ''}`}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        ref={triggerRef}
        type="button"
      >
        <SelectedIcon size={14} />
        <span>{selected.label}</span>
        <ChevronDown
          size={14}
          className={`composer-privacy-chevron${open ? ' is-rotated' : ''}`}
        />
      </button>

      {open && (
        <div aria-label={ariaLabel} className="composer-privacy-menu" role="listbox">
          {options.map((option) => {
            const OptionIcon = option.icon
            const isSelected = option.value === selected.value
            return (
              <button
                aria-selected={isSelected}
                className={`composer-privacy-option${isSelected ? ' is-selected' : ''}`}
                key={option.value}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                  triggerRef.current?.focus()
                }}
                role="option"
                type="button"
              >
                <OptionIcon size={14} />
                <span className="composer-privacy-option-label">{option.label}</span>
                {isSelected && <Check size={14} className="composer-privacy-check" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

type TimelineTabProps = {
  posts: TimelinePost[]
  currentUser: AuthUser | null
  isOwnProfile: boolean
  isLoading?: boolean
  hasMore?: boolean
  isLoadingMore?: boolean
  onLoadMore?: () => Promise<void> | void
  onCreatePost: (payload: {
    content: string
    mediaUrls: string[]
    files?: File[]
    privacy: PostPrivacy
  }) => Promise<void>
  onDeletePost: (postId: string) => Promise<void>
  onUpdatePost?: (
    postId: string,
    updates: {
      content: string
      privacy: PostPrivacy
      mediaUrls: string[]
    },
  ) => Promise<void>
  onToggleReaction: (postId: string, type: PostReactionType) => Promise<void>
  onAddComment: (postId: string, content: string) => Promise<void>
  onUpdateComment?: (postId: string, commentId: string, content: string) => Promise<void>
  onDeleteComment?: (postId: string, commentId: string) => Promise<void>
}

export function TimelineTab({
  posts,
  currentUser,
  isOwnProfile,
  isLoading = false,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
  onCreatePost,
  onDeletePost,
  onUpdatePost,
  onToggleReaction,
  onAddComment,
  onUpdateComment,
  onDeleteComment,
}: TimelineTabProps) {
  const { t } = useTranslation('profile')

  const [content, setContent] = useState('')
  const [selectedMedia, setSelectedMedia] = useState<PendingMediaItem[]>([])
  const selectedMediaRef = useRef<PendingMediaItem[]>([])
  selectedMediaRef.current = selectedMedia
  const [privacy, setPrivacy] = useState<PostPrivacy>('public')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [composerError, setComposerError] = useState<string | null>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)

  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({})
  const [commentInputs, setCommentInputs] = useState<Record<string, string>>({})
  const [commentErrors, setCommentErrors] = useState<Record<string, string | null>>({})
  const [submittingCommentPostId, setSubmittingCommentPostId] = useState<string | null>(null)

  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editCommentContent, setEditCommentContent] = useState('')
  const [isUpdatingComment, setIsUpdatingComment] = useState(false)

  const [lightboxState, setLightboxState] = useState<{
    images: string[]
    initialIndex: number
  } | null>(null)

  const [editingPostId, setEditingPostId] = useState<string | null>(null)
  const [editContent, setEditContent] = useState('')
  const [editPrivacy, setEditPrivacy] = useState<PostPrivacy>('public')
  const [editMediaUrls, setEditMediaUrls] = useState<string[]>([])
  const [isUpdatingPost, setIsUpdatingPost] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [isConfirmWorking, setIsConfirmWorking] = useState(false)

  useEffect(() => {
    return () => {
      selectedMediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl))
    }
  }, [])

  function startEditingPost(post: TimelinePost) {
    setEditingPostId(post.id)
    setEditContent(post.content)
    setEditPrivacy(post.privacy)
    setEditMediaUrls([...post.mediaUrls])
    setEditError(null)
  }

  function cancelEditingPost() {
    setEditingPostId(null)
    setEditContent('')
    setEditMediaUrls([])
    setEditError(null)
  }

  async function handleSaveEdit(postId: string) {
    setEditError(null)
    const validation = validatePostContent(editContent, editMediaUrls.length, t)
    if (!validation.isValid) {
      setEditError(validation.error || t('errors.postInvalid', { defaultValue: 'Bài viết không hợp lệ!' }))
      return
    }

    if (!onUpdatePost) return
    try {
      setIsUpdatingPost(true)
      await onUpdatePost(postId, {
        content: editContent.trim(),
        privacy: editPrivacy,
        mediaUrls: editMediaUrls,
      })
      setEditingPostId(null)
    } catch {
      setEditError(t('postUpdateFailed', { defaultValue: 'Không thể cập nhật bài viết!' }))
    } finally {
      setIsUpdatingPost(false)
    }
  }

  function handleRemoveEditMedia(index: number) {
    setEditMediaUrls((prev) => prev.filter((_, i) => i !== index))
  }

  function handleMediaSelect(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files
    if (!files || files.length === 0) return

    setComposerError(null)
    const incomingFiles = Array.from(files)

    if (selectedMedia.length + incomingFiles.length > PROFILE_LIMITS.POST_MAX_MEDIA) {
      setComposerError(
        t('errors.postMediaTooMany', {
          defaultValue: `Mỗi bài viết chỉ được đính kèm tối đa ${PROFILE_LIMITS.POST_MAX_MEDIA} tệp media!`,
        }),
      )
      event.target.value = ''
      return
    }

    const validItems: PendingMediaItem[] = []
    for (const file of incomingFiles) {
      if (file.type.startsWith('video/')) {
        if (!ALLOWED_VIDEO_TYPES.has(file.type)) {
          setComposerError(
            t('errors.invalidImageType', {
              defaultValue: 'Định dạng tệp không được hỗ trợ (hỗ trợ ảnh JPG/PNG/WebP/GIF hoặc video MP4/WebM/MOV)!',
            }),
          )
          validItems.forEach((item) => URL.revokeObjectURL(item.previewUrl))
          event.target.value = ''
          return
        }
        if (file.size > MAX_VIDEO_SIZE_BYTES) {
          setComposerError(
            t('errors.imageTooLarge', {
              label: 'video',
              maxMb: 25,
              defaultValue: 'Dung lượng video vượt quá 25MB!',
            }),
          )
          validItems.forEach((item) => URL.revokeObjectURL(item.previewUrl))
          event.target.value = ''
          return
        }
        validItems.push({
          file,
          previewUrl: URL.createObjectURL(file),
          isVideo: true,
        })
      } else {
        const validation = validateImageFile(
          file,
          {
            maxSizeBytes: PROFILE_LIMITS.MAX_MEDIA_FILE_SIZE,
            label: t('postMediaPhotoLabel', { defaultValue: 'ảnh đính kèm' }),
          },
          t,
        )
        if (!validation.isValid) {
          setComposerError(
            validation.error || t('errors.invalidImage', { defaultValue: 'Ảnh không hợp lệ!' }),
          )
          validItems.forEach((item) => URL.revokeObjectURL(item.previewUrl))
          event.target.value = ''
          return
        }
        validItems.push({
          file,
          previewUrl: URL.createObjectURL(file),
          isVideo: false,
        })
      }
    }

    setSelectedMedia((prev) => [...prev, ...validItems])
    event.target.value = ''
  }

  function handleRemoveMedia(index: number) {
    setSelectedMedia((prev) => {
      const target = prev[index]
      if (target) {
        URL.revokeObjectURL(target.previewUrl)
      }
      return prev.filter((_, i) => i !== index)
    })
    setComposerError(null)
  }

  async function handleComposerSubmit(event: FormEvent) {
    event.preventDefault()
    setComposerError(null)

    const validation = validatePostContent(content, selectedMedia.length, t)
    if (!validation.isValid) {
      setComposerError(
        validation.error || t('errors.postInvalid', { defaultValue: 'Bài viết không hợp lệ!' }),
      )
      return
    }

    try {
      setIsSubmitting(true)
      await onCreatePost({
        content: content.trim(),
        mediaUrls: [],
        files: selectedMedia.map((item) => item.file),
        privacy,
      })
      selectedMedia.forEach((item) => URL.revokeObjectURL(item.previewUrl))
      setContent('')
      setSelectedMedia([])
    } catch {
      // Error toast is already displayed by ProfilePage
    } finally {
      setIsSubmitting(false)
    }
  }

  function toggleComments(postId: string) {
    setExpandedComments((prev) => ({
      ...prev,
      [postId]: !prev[postId],
    }))
  }

  async function handleSendComment(postId: string) {
    const text = commentInputs[postId]?.trim() || ''
    const validation = validateCommentContent(text, t)
    if (!validation.isValid) {
      setCommentErrors((prev) => ({
        ...prev,
        [postId]: validation.error || t('errors.commentEmpty', { defaultValue: 'Nội dung bình luận không hợp lệ!' }),
      }))
      return
    }

    setCommentErrors((prev) => ({ ...prev, [postId]: null }))
    try {
      setSubmittingCommentPostId(postId)
      await onAddComment(postId, text)
      setCommentInputs((prev) => ({ ...prev, [postId]: '' }))
      setExpandedComments((prev) => ({ ...prev, [postId]: true }))
    } catch {
      // Error toast handled by parent
    } finally {
      setSubmittingCommentPostId(null)
    }
  }

  async function handleSaveCommentEdit(postId: string, commentId: string) {
    if (!onUpdateComment) return
    const text = editCommentContent.trim()
    const validation = validateCommentContent(text, t)
    if (!validation.isValid) {
      setCommentErrors((prev) => ({
        ...prev,
        [postId]: validation.error || t('errors.commentEmpty', { defaultValue: 'Nội dung bình luận không hợp lệ!' }),
      }))
      return
    }
    try {
      setIsUpdatingComment(true)
      await onUpdateComment(postId, commentId, text)
      setEditingCommentId(null)
      setEditCommentContent('')
      setCommentErrors((prev) => ({ ...prev, [postId]: null }))
    } finally {
      setIsUpdatingComment(false)
    }
  }

  async function executeConfirmDialog() {
    if (!confirmDialog) return
    try {
      setIsConfirmWorking(true)
      await confirmDialog.onConfirm()
      setConfirmDialog(null)
    } finally {
      setIsConfirmWorking(false)
    }
  }

  function formatRelativeTime(dateStr: string) {
    const time = new Date(dateStr).getTime()
    const diff = Math.max(0, Date.now() - time)
    const minutes = Math.floor(diff / 60000)
    const hours = Math.floor(diff / 3600000)
    const days = Math.floor(diff / 86400000)

    if (minutes < 1) return t('justNow', { defaultValue: 'Vừa xong' })
    if (minutes < 60) return `${minutes} ${t('minutesAgo', { defaultValue: 'phút trước' })}`
    if (hours < 24) return `${hours} ${t('hoursAgo', { defaultValue: 'giờ trước' })}`
    return `${days} ${t('daysAgo', { defaultValue: 'ngày trước' })}`
  }

  const renderPrivacyIcon = (p: PostPrivacy) => {
    switch (p) {
      case 'friends':
        return (
          <span title={t('privacyFriends', { defaultValue: 'Bạn bè' })}>
            <Users size={13} />
          </span>
        )
      case 'only_me':
        return (
          <span title={t('privacyOnlyMe', { defaultValue: 'Chỉ mình tôi' })}>
            <Lock size={13} />
          </span>
        )
      default:
        return (
          <span title={t('privacyPublic', { defaultValue: 'Công khai' })}>
            <Globe size={13} />
          </span>
        )
    }
  }

  return (
    <div className="profile-tab-content">
      {isOwnProfile && currentUser && (
        <form className="timeline-composer-card" onSubmit={handleComposerSubmit}>
          <div className="composer-input-row">
            <AvatarFallback
              className="composer-avatar"
              name={currentUser.displayName || currentUser.fullName}
              src={currentUser.avatarUrl}
            />
            <textarea
              aria-label={t('composerPlaceholder', { defaultValue: 'Bạn đang nghĩ gì thế?' })}
              className="composer-textarea"
              maxLength={PROFILE_LIMITS.POST_CONTENT_MAX}
              onChange={(e) => {
                setContent(e.target.value)
                if (composerError) setComposerError(null)
              }}
              placeholder={t('composerPlaceholder', { defaultValue: 'Bạn đang nghĩ gì thế?' })}
              rows={3}
              value={content}
            />
          </div>

          {composerError && (
            <div className="pp-field-error" role="alert" style={{ padding: '4px 16px', color: '#ef4444' }}>
              {composerError}
            </div>
          )}

          {selectedMedia.length > 0 && (
            <div className="composer-media-previews">
              {selectedMedia.map((item, idx) => (
                <div className="composer-media-item" key={item.previewUrl}>
                  {item.isVideo ? (
                    <video muted playsInline src={item.previewUrl} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <img alt="" src={item.previewUrl} />
                  )}
                  <button
                    aria-label={t('close', { defaultValue: 'Xóa tệp' })}
                    className="composer-media-remove"
                    onClick={() => handleRemoveMedia(idx)}
                    type="button"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="composer-toolbar">
            <div className="composer-actions-left">
              <input
                accept="image/*,video/mp4,video/webm,video/quicktime"
                className="sr-only"
                multiple
                onChange={handleMediaSelect}
                ref={imageInputRef}
                style={{ display: 'none' }}
                type="file"
              />
              <button
                className="composer-btn-icon"
                onClick={() => imageInputRef.current?.click()}
                type="button"
              >
                <ImageIcon size={16} />
                <span>
                  {t('addPhotos', { defaultValue: 'Thêm ảnh / video' })} ({selectedMedia.length}/{PROFILE_LIMITS.POST_MAX_MEDIA})
                </span>
              </button>

              <PostPrivacySelect
                ariaLabel={t('privacyLabel', { defaultValue: 'Quyền riêng tư:' })}
                disabled={isSubmitting}
                onChange={setPrivacy}
                value={privacy}
              />
            </div>

            <button
              className="profile-btn profile-btn--primary"
              disabled={isSubmitting || (!content.trim() && selectedMedia.length === 0)}
              type="submit"
            >
              {isSubmitting ? (
                <span>{t('postingBtn', { defaultValue: 'Đang đăng...' })}</span>
              ) : (
                <>
                  <Sparkles size={14} />
                  <span>{t('postBtn', { defaultValue: 'Đăng bài' })}</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      <div className="timeline-posts-feed">
        {isLoading && posts.length === 0 ? (
          <div className="empty-tab-state">
            <p>{t('loadingPosts', { defaultValue: 'Đang tải bài viết trên dòng thời gian...' })}</p>
          </div>
        ) : posts.length === 0 ? (
          <div className="empty-tab-state">
            <p>{t('noPostsYet', { defaultValue: 'Chưa có bài viết nào trên dòng thời gian.' })}</p>
          </div>
        ) : (
          posts.map((post) => {
            const isLiked = post.reactions.some(
              (r) => String(r.userId) === String(currentUser?.id),
            )
            const isAuthor =
              isOwnProfile || String(post.userId) === String(currentUser?.id)
            const isCommentsOpen = expandedComments[post.id] ?? false

            return (
              <article className="timeline-post-card" key={post.id}>
                <header className="post-header-row">
                  <div className="post-author-info">
                    <AvatarFallback
                      className="post-author-avatar"
                      name={post.authorName}
                      src={post.authorAvatar}
                    />
                    <div>
                      <div className="post-author-name">{post.authorName}</div>
                      <div className="post-meta-row">
                        <span>{formatRelativeTime(post.createdAt)}</span>
                        <span>•</span>
                        {renderPrivacyIcon(post.privacy)}
                      </div>
                    </div>
                  </div>

                  {isAuthor && editingPostId !== post.id && (
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button
                        aria-label={t('editPost', { defaultValue: 'Chỉnh sửa bài viết' })}
                        className="profile-btn profile-btn--ghost"
                        onClick={() => startEditingPost(post)}
                        style={{ padding: '6px' }}
                        title={t('editPost', { defaultValue: 'Chỉnh sửa bài viết' })}
                        type="button"
                      >
                        <Edit3 size={15} />
                      </button>
                      <button
                        aria-label={t('deletePost', { defaultValue: 'Xóa bài viết' })}
                        className="profile-btn profile-btn--ghost"
                        onClick={() => {
                          setConfirmDialog({
                            title: t('deletePost', { defaultValue: 'Xóa bài viết' }),
                            description: t('deletePostConfirm', {
                              defaultValue: 'Bạn có chắc chắn muốn xóa bài viết này không?',
                            }),
                            confirmLabel: t('deletePost', { defaultValue: 'Xóa bài viết' }),
                            cancelLabel: t('cancel', { defaultValue: 'Hủy' }),
                            tone: 'danger',
                            onConfirm: () => onDeletePost(post.id),
                          })
                        }}
                        style={{ padding: '6px' }}
                        title={t('deletePost', { defaultValue: 'Xóa bài viết' })}
                        type="button"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  )}
                </header>

                {editingPostId === post.id ? (
                  <div className="timeline-post-inline-editor">
                    <textarea
                      className="composer-textarea"
                      maxLength={PROFILE_LIMITS.POST_CONTENT_MAX}
                      onChange={(e) => {
                        setEditContent(e.target.value)
                        if (editError) setEditError(null)
                      }}
                      rows={3}
                      value={editContent}
                    />

                    {editError && (
                      <div className="pp-field-error" role="alert" style={{ padding: '4px 0', color: '#ef4444' }}>
                        {editError}
                      </div>
                    )}

                    {editMediaUrls.length > 0 && (
                      <div className="composer-media-previews" style={{ marginTop: '8px' }}>
                        {editMediaUrls.map((url, idx) => (
                          <div className="composer-media-item" key={`${url}-${idx}`}>
                            {isVideoUrl(url) ? (
                              <video muted playsInline src={url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            ) : (
                              <img alt="" src={url} />
                            )}
                            <button
                              aria-label={t('close', { defaultValue: 'Xóa ảnh' })}
                              className="composer-media-remove"
                              onClick={() => handleRemoveEditMedia(idx)}
                              type="button"
                            >
                              <X size={12} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="inline-editor-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px' }}>
                      <PostPrivacySelect
                        ariaLabel={t('privacyLabel', { defaultValue: 'Quyền riêng tư:' })}
                        disabled={isUpdatingPost}
                        onChange={setEditPrivacy}
                        value={editPrivacy}
                      />

                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          className="profile-btn profile-btn--ghost"
                          disabled={isUpdatingPost}
                          onClick={cancelEditingPost}
                          type="button"
                        >
                          {t('cancelEdit', { defaultValue: 'Hủy' })}
                        </button>
                        <button
                          className="profile-btn profile-btn--primary"
                          disabled={isUpdatingPost || (!editContent.trim() && editMediaUrls.length === 0)}
                          onClick={() => handleSaveEdit(post.id)}
                          type="button"
                        >
                          {isUpdatingPost
                            ? t('saving', { defaultValue: 'Đang lưu...' })
                            : t('savePost', { defaultValue: 'Lưu thay đổi' })}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {post.content && (
                      <div className="post-content-text">{post.content}</div>
                    )}

                    {post.mediaUrls.length > 0 && (
                      <div className="post-media-grid">
                        {post.mediaUrls.map((mediaUrl, i) => (
                          <button
                            aria-label={`${t('lightboxTitle', { defaultValue: 'Xem media bài viết' })} ${i + 1}`}
                            className="post-media-btn"
                            key={`${mediaUrl}-${i}`}
                            onClick={() =>
                              setLightboxState({
                                images: post.mediaUrls,
                                initialIndex: i,
                              })
                            }
                            type="button"
                          >
                            {isVideoUrl(mediaUrl) ? (
                              <div className="post-media-video-thumb">
                                <video muted playsInline preload="metadata" src={mediaUrl} />
                                <span className="post-media-video-badge" aria-hidden="true">
                                  <Film size={14} />
                                </span>
                              </div>
                            ) : (
                              <img alt="" src={mediaUrl} />
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}

                <div className="post-actions-bar">
                  <button
                    className={`post-action-btn${isLiked ? ' post-action-btn--liked' : ''}`}
                    onClick={() => onToggleReaction(post.id, 'like')}
                    type="button"
                  >
                    <Heart fill={isLiked ? '#ef4444' : 'none'} size={17} />
                    <span>
                      {t('likeBtn', { defaultValue: 'Thích' })}{' '}
                      {post.reactions.length > 0 && `(${post.reactions.length})`}
                    </span>
                  </button>

                  <button
                    className="post-action-btn"
                    onClick={() => toggleComments(post.id)}
                    type="button"
                  >
                    <MessageCircle size={17} />
                    <span>
                      {t('commentBtn', { defaultValue: 'Bình luận' })}{' '}
                      {post.comments.length > 0 && `(${post.comments.length})`}
                    </span>
                  </button>
                </div>

                {isCommentsOpen && (
                  <div className="post-comments-container">
                    {post.comments.map((comment) => {
                      const isCommentAuthor =
                        currentUser && String(comment.userId) === String(currentUser.id)
                      const canDeleteComment = isCommentAuthor || isAuthor
                      const isEditingThisComment = editingCommentId === comment.id

                      return (
                        <div className="comment-item-row" key={comment.id}>
                          <AvatarFallback
                            className="comment-avatar"
                            name={comment.userName}
                            src={comment.userAvatar}
                          />
                          <div className="comment-bubble">
                            <div className="comment-bubble-header">
                              <div className="comment-author-name">{comment.userName}</div>
                              {!isEditingThisComment && (isCommentAuthor || canDeleteComment) && (
                                <div className="comment-actions">
                                  {isCommentAuthor && onUpdateComment && (
                                    <button
                                      aria-label={t('editComment', { defaultValue: 'Sửa bình luận' })}
                                      className="comment-action-icon"
                                      onClick={() => {
                                        setEditingCommentId(comment.id)
                                        setEditCommentContent(comment.content)
                                      }}
                                      title={t('editComment', { defaultValue: 'Sửa bình luận' })}
                                      type="button"
                                    >
                                      <Edit3 size={12} />
                                    </button>
                                  )}
                                  {canDeleteComment && onDeleteComment && (
                                    <button
                                      aria-label={t('deleteComment', { defaultValue: 'Xóa bình luận' })}
                                      className="comment-action-icon"
                                      onClick={() => {
                                        setConfirmDialog({
                                          title: t('deleteComment', { defaultValue: 'Xóa bình luận' }),
                                          description: t('deleteCommentConfirm', {
                                            defaultValue: 'Bạn có chắc chắn muốn xóa bình luận này không?',
                                          }),
                                          confirmLabel: t('deleteComment', { defaultValue: 'Xóa' }),
                                          cancelLabel: t('cancel', { defaultValue: 'Hủy' }),
                                          tone: 'danger',
                                          onConfirm: () => onDeleteComment(post.id, comment.id),
                                        })
                                      }}
                                      title={t('deleteComment', { defaultValue: 'Xóa bình luận' })}
                                      type="button"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>

                            {isEditingThisComment ? (
                              <div className="comment-edit-row">
                                <input
                                  className="comment-input-field"
                                  disabled={isUpdatingComment}
                                  maxLength={PROFILE_LIMITS.COMMENT_CONTENT_MAX}
                                  onChange={(e) => setEditCommentContent(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                      e.preventDefault()
                                      handleSaveCommentEdit(post.id, comment.id)
                                    } else if (e.key === 'Escape') {
                                      setEditingCommentId(null)
                                    }
                                  }}
                                  type="text"
                                  value={editCommentContent}
                                />
                                <button
                                  aria-label={t('savePost', { defaultValue: 'Lưu' })}
                                  className="comment-send-btn"
                                  disabled={isUpdatingComment || !editCommentContent.trim()}
                                  onClick={() => handleSaveCommentEdit(post.id, comment.id)}
                                  type="button"
                                >
                                  <Check size={14} />
                                </button>
                                <button
                                  aria-label={t('cancel', { defaultValue: 'Hủy' })}
                                  className="comment-action-icon"
                                  disabled={isUpdatingComment}
                                  onClick={() => setEditingCommentId(null)}
                                  type="button"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            ) : (
                              <div className="comment-content-text">{comment.content}</div>
                            )}
                          </div>
                        </div>
                      )
                    })}

                    {commentErrors[post.id] && (
                      <div className="pp-field-error" role="alert" style={{ color: '#ef4444', fontSize: '0.8rem' }}>
                        {commentErrors[post.id]}
                      </div>
                    )}

                    {currentUser && (
                      <div className="comment-input-row">
                        <input
                          aria-label={t('writeComment', { defaultValue: 'Viết bình luận công khai...' })}
                          className="comment-input-field"
                          disabled={submittingCommentPostId === post.id}
                          maxLength={PROFILE_LIMITS.COMMENT_CONTENT_MAX}
                          onChange={(e) => {
                            setCommentInputs((prev) => ({
                              ...prev,
                              [post.id]: e.target.value,
                            }))
                            if (commentErrors[post.id]) {
                              setCommentErrors((prev) => ({ ...prev, [post.id]: null }))
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault()
                              handleSendComment(post.id)
                            }
                          }}
                          placeholder={t('writeComment', {
                            defaultValue: 'Viết bình luận công khai...',
                          })}
                          type="text"
                          value={commentInputs[post.id] || ''}
                        />
                        <button
                          aria-label={t('commentBtn', { defaultValue: 'Gửi bình luận' })}
                          className="comment-send-btn"
                          disabled={
                            submittingCommentPostId === post.id ||
                            !commentInputs[post.id]?.trim()
                          }
                          onClick={() => handleSendComment(post.id)}
                          type="button"
                        >
                          <Send size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            )
          })
        )}

        {hasMore && onLoadMore && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '8px' }}>
            <button
              className="profile-btn profile-btn--secondary"
              disabled={isLoadingMore}
              onClick={() => onLoadMore()}
              type="button"
            >
              {isLoadingMore
                ? t('loadingPosts', { defaultValue: 'Đang tải...' })
                : t('loadMorePosts', { defaultValue: 'Xem thêm bài viết' })}
            </button>
          </div>
        )}
      </div>

      {lightboxState && (
        <PostMediaLightbox
          images={lightboxState.images}
          initialIndex={lightboxState.initialIndex}
          onClose={() => setLightboxState(null)}
        />
      )}

      <ConfirmDialog
        dialog={confirmDialog}
        isWorking={isConfirmWorking}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={executeConfirmDialog}
      />
    </div>
  )
}
