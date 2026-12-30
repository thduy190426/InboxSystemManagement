import '../../styles/core/post-composer-redesign.css'
import { useRef, useState, type DragEvent } from 'react'
import { FileText, Image as ImageIcon, MapPin, SmilePlus, UserPlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AuthUser } from '../../services/api/authApi'
import type { PostLocation, PostPrivacy, PostTagDraft } from '../../types/timeline'
import type { ComposerFocusSection, PendingMediaItem } from '../../hooks/views/useTimelineTabController'
import { PROFILE_LIMITS } from '../../utils/profileValidation'
import { useSubscription } from '../providers/SubscriptionProvider'
import {
  extractDroppedMediaFiles,
  getShortAuthorLabel,
  type PostFeelingOption,
} from '../../utils/postComposer'
import { AvatarFallback } from '../ui/AvatarFallback'
import { PostPrivacySelect } from './PostPrivacySelect'

type TimelineComposerCardProps = {
  currentUser: AuthUser
  content: string
  selectedMedia: PendingMediaItem[]
  selectedFeelingOption: PostFeelingOption | null
  feelingSubmissionTag: string | null
  selectedTags?: PostTagDraft[]
  selectedLocation?: PostLocation | null
  privacy: PostPrivacy
  onChangePrivacy: (value: PostPrivacy) => void
  onOpenComposer: (section?: ComposerFocusSection) => void
  onDropFiles: (files: File[]) => boolean
  isSubmitting: boolean
}

export function TimelineComposerCard({
  currentUser,
  content,
  selectedMedia,
  selectedFeelingOption,
  feelingSubmissionTag,
  selectedTags = [],
  selectedLocation = null,
  privacy,
  onChangePrivacy,
  onOpenComposer,
  onDropFiles,
  isSubmitting,
}: TimelineComposerCardProps) {
  const { t } = useTranslation('profile')
  const { entitlements } = useSubscription()
  const maxPostMedia = Math.min(PROFILE_LIMITS.POST_MAX_MEDIA, entitlements.maxPostMedia)
  const [isDragOver, setIsDragOver] = useState(false)
  const dragDepthRef = useRef(0)

  const shortAuthor = getShortAuthorLabel(currentUser.displayName, currentUser.fullName)
  const trimmedDraft = content.trim()
  const hasDraft = Boolean(
    trimmedDraft ||
      selectedMedia.length > 0 ||
      selectedFeelingOption ||
      selectedTags.length > 0 ||
      selectedLocation,
  )

  const feelingButtonLabel = selectedFeelingOption
    ? `${selectedFeelingOption.emoji} ${t(selectedFeelingOption.i18nKey, {
        defaultValue: selectedFeelingOption.defaultVi,
      })}`
    : t('composerActionFeeling', { defaultValue: 'Cảm xúc / Hoạt động' })

  const draftPreview =
    trimmedDraft ||
    feelingSubmissionTag ||
    t('composerDraftMediaOnly', {
      count: selectedMedia.length,
      defaultValue: `${selectedMedia.length} tệp ảnh/video đã chọn`,
    })

  function handleDragEnter(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer?.types?.includes('Files')) return
    event.preventDefault()
    dragDepthRef.current += 1
    setIsDragOver(true)
  }

  function handleDragOver(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer?.types?.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }

  function handleDragLeave(event: DragEvent<HTMLElement>) {
    if (!event.dataTransfer?.types?.includes('Files')) return
    event.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) {
      setIsDragOver(false)
    }
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    dragDepthRef.current = 0
    setIsDragOver(false)
    const files = extractDroppedMediaFiles(event.dataTransfer)
    if (files.length === 0) return
    onDropFiles(files)
    onOpenComposer('media')
  }

  return (
    <section
      aria-label={t('createPostModalTitle', { defaultValue: 'Tạo bài viết' })}
      className={`timeline-composer-card composer-entry-card${isDragOver ? ' is-drag-over' : ''}`}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <div className="composer-entry-top">
        <AvatarFallback
          className="composer-avatar"
          name={currentUser.displayName || currentUser.fullName}
          src={currentUser.avatarUrl}
        />

        <button
          aria-haspopup="dialog"
          className={`composer-trigger-pill${hasDraft ? ' has-draft' : ''}`}
          disabled={isSubmitting}
          onClick={() => onOpenComposer('default')}
          type="button"
        >
          {hasDraft ? (
            <span className="composer-trigger-draft">
              <span className="composer-draft-badge">
                <FileText size={12} />
                <span>{t('composerDraftBadge', { defaultValue: 'Bản nháp' })}</span>
              </span>
              <span className="composer-trigger-draft-text">{draftPreview}</span>
            </span>
          ) : (
            <span className="composer-trigger-placeholder">
              {shortAuthor
                ? t('composerPromptWithName', {
                    name: shortAuthor,
                    defaultValue: `Bạn đang nghĩ gì thế, ${shortAuthor}?`,
                  })
                : t('composerPlaceholder', { defaultValue: 'Bạn đang nghĩ gì thế?' })}
            </span>
          )}
        </button>
      </div>

      {isDragOver && (
        <div className="composer-entry-drop-banner">
          <ImageIcon size={16} />
          <span>{t('composerDropToAttach', { defaultValue: 'Thả ảnh hoặc video để tạo bài viết mới' })}</span>
        </div>
      )}

      <div className="composer-entry-actions">
        <div className="composer-entry-shortcuts">
          <button
            className="composer-shortcut-btn is-media"
            disabled={isSubmitting}
            onClick={() => onOpenComposer('media')}
            type="button"
          >
            <span className="composer-shortcut-icon">
              <ImageIcon size={18} />
            </span>
            <span className="composer-shortcut-label">
              {t('composerActionMedia', { defaultValue: 'Ảnh / Video' })}
            </span>
            {selectedMedia.length > 0 && (
              <span className="composer-shortcut-count">
                {selectedMedia.length}/{maxPostMedia}
              </span>
            )}
          </button>

          <button
            className={`composer-shortcut-btn is-feeling${selectedFeelingOption ? ' is-selected' : ''}`}
            disabled={isSubmitting}
            onClick={() => onOpenComposer('feeling')}
            type="button"
          >
            <span className="composer-shortcut-icon">
              <SmilePlus size={18} />
            </span>
            <span className="composer-shortcut-label">{feelingButtonLabel}</span>
          </button>

          <button
            className={`composer-shortcut-btn is-tag${selectedTags.length > 0 ? ' is-selected' : ''}`}
            disabled={isSubmitting}
            onClick={() => onOpenComposer('tag')}
            type="button"
          >
            <span className="composer-shortcut-icon">
              <UserPlus size={17} />
            </span>
            <span className="composer-shortcut-label">
              {t('composerActionTag', { defaultValue: 'Gắn thẻ' })}
            </span>
            {selectedTags.length > 0 && (
              <span className="composer-shortcut-count is-accent">{selectedTags.length}</span>
            )}
          </button>

          <button
            className={`composer-shortcut-btn is-location${selectedLocation ? ' is-selected' : ''}`}
            disabled={isSubmitting}
            onClick={() => onOpenComposer('location')}
            type="button"
          >
            <span className="composer-shortcut-icon">
              <MapPin size={17} />
            </span>
            <span className="composer-shortcut-label">
              {selectedLocation
                ? selectedLocation.name
                : t('composerActionLocation', { defaultValue: 'Check-in' })}
            </span>
          </button>
        </div>

        <div className="composer-entry-privacy">
          <PostPrivacySelect
            ariaLabel={t('privacyLabel', { defaultValue: 'Quyền riêng tư:' })}
            disabled={isSubmitting}
            onChange={onChangePrivacy}
            value={privacy}
          />
        </div>
      </div>
    </section>
  )
}
