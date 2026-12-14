import type { ChangeEvent, RefObject } from 'react'
import type { TFunction } from 'i18next'
import { Edit3, Image as ImageIcon, X } from 'lucide-react'
import type { PostPrivacy, TimelinePost } from '../../types/timeline'
import type { PendingMediaItem } from '../../hooks/views/useTimelineTabController'
import { PROFILE_LIMITS } from '../../utils/profileValidation'
import { AvatarFallback } from '../ui/AvatarFallback'
import { TimelineProtectedMedia } from './TimelineProtectedMedia'
import { PostPrivacySelect } from './PostPrivacySelect'

type PostEditModalProps = {
  editingPost: TimelinePost
  editContent: string
  setEditContent: (value: string) => void
  editPrivacy: PostPrivacy
  setEditPrivacy: (value: PostPrivacy) => void
  editMediaUrls: string[]
  editNewMedia: PendingMediaItem[]
  editImageInputRef: RefObject<HTMLInputElement | null>
  isUpdatingPost: boolean
  editError: string | null
  setEditError: (value: string | null) => void
  cancelEditingPost: () => void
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
  editPrivacy,
  setEditPrivacy,
  editMediaUrls,
  editNewMedia,
  editImageInputRef,
  isUpdatingPost,
  editError,
  setEditError,
  cancelEditingPost,
  handleEditMediaSelect,
  handleRemoveEditMedia,
  handleRemoveEditNewMedia,
  handleSaveEdit,
  t,
}: PostEditModalProps) {
  return (
    <div
      className="forward-dialog-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isUpdatingPost) {
          cancelEditingPost()
        }
      }}
      role="presentation"
    >
      <section aria-modal="true" className="forward-dialog edit-post-dialog" role="dialog">
        <header className="edit-post-dialog__header">
          <div className="edit-post-dialog__title-group">
            <span className="edit-post-dialog__icon">
              <Edit3 size={18} />
            </span>
            <div>
              <strong>{t('editPostModalTitle', { defaultValue: 'Chỉnh sửa bài viết' })}</strong>
              <span>{t('editPostModalSubtitle', { defaultValue: 'Cập nhật nội dung, quyền riêng tư và ảnh/video đính kèm' })}</span>
            </div>
          </div>
          <button
            aria-label={t('close', { defaultValue: 'Đóng' })}
            disabled={isUpdatingPost}
            onClick={cancelEditingPost}
            type="button"
          >
            <X size={18} />
          </button>
        </header>

        <div className="edit-post-dialog__body">
          <div className="edit-post-dialog__author-row">
            <AvatarFallback
              className="post-author-avatar"
              name={editingPost.authorName}
              src={editingPost.authorAvatar}
            />
            <div className="post-author-details">
              <div className="post-author-name">{editingPost.authorName}</div>
              <PostPrivacySelect
                ariaLabel={t('privacyLabel', { defaultValue: 'Quyền riêng tư:' })}
                disabled={isUpdatingPost}
                onChange={setEditPrivacy}
                value={editPrivacy}
              />
            </div>
          </div>

          <div className="edit-post-dialog__textarea-wrap">
            <textarea
              aria-label={t('composerPlaceholder', { defaultValue: 'Bạn đang nghĩ gì thế?' })}
              className="composer-textarea"
              maxLength={PROFILE_LIMITS.POST_CONTENT_MAX}
              onChange={(e) => {
                setEditContent(e.target.value)
                if (editError) setEditError(null)
              }}
              placeholder={t('composerPlaceholder', { defaultValue: 'Bạn đang nghĩ gì thế?' })}
              rows={5}
              value={editContent}
            />
            <div className="edit-post-dialog__char-count">
              {editContent.length}/{PROFILE_LIMITS.POST_CONTENT_MAX}
            </div>
          </div>

          {editError && (
            <div className="pp-field-error" role="alert" style={{ color: '#ef4444' }}>
              {editError}
            </div>
          )}

          {(editMediaUrls.length > 0 || editNewMedia.length > 0) && (
            <div className="composer-media-previews">
              {editMediaUrls.map((url, idx) => (
                <div className="composer-media-item" key={`existing-${url}-${idx}`}>
                  <TimelineProtectedMedia mediaUrl={url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  <button
                    aria-label={t('close', { defaultValue: 'Xóa tệp' })}
                    className="composer-media-remove"
                    disabled={isUpdatingPost}
                    onClick={() => handleRemoveEditMedia(idx)}
                    type="button"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
              {editNewMedia.map((item, idx) => (
                <div className="composer-media-item" key={`new-${item.previewUrl}`}>
                  {item.isVideo ? (
                    <video muted playsInline src={item.previewUrl} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <img alt="" decoding="async" src={item.previewUrl} />
                  )}
                  <button
                    aria-label={t('close', { defaultValue: 'Xóa tệp' })}
                    className="composer-media-remove"
                    disabled={isUpdatingPost}
                    onClick={() => handleRemoveEditNewMedia(idx)}
                    type="button"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="edit-post-dialog__add-media">
            <input
              accept="image/*,video/mp4,video/webm,video/quicktime"
              className="sr-only"
              multiple
              onChange={handleEditMediaSelect}
              ref={editImageInputRef}
              style={{ display: 'none' }}
              type="file"
            />
            <button
              className="composer-btn-icon"
              disabled={
                isUpdatingPost ||
                editMediaUrls.length + editNewMedia.length >= PROFILE_LIMITS.POST_MAX_MEDIA
              }
              onClick={() => editImageInputRef.current?.click()}
              type="button"
            >
              <ImageIcon size={16} />
              <span>
                {t('addPhotos', { defaultValue: 'Thêm ảnh / video' })} ({editMediaUrls.length + editNewMedia.length}/{PROFILE_LIMITS.POST_MAX_MEDIA})
              </span>
            </button>
          </div>
        </div>

        <footer className="edit-post-dialog__footer">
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
            disabled={
              isUpdatingPost ||
              (!editContent.trim() && editMediaUrls.length + editNewMedia.length === 0) ||
              (editContent.trim() === (editingPost.content || '').trim() &&
                editPrivacy === editingPost.privacy &&
                editMediaUrls.length === editingPost.mediaUrls.length &&
                editNewMedia.length === 0)
            }
            onClick={() => void handleSaveEdit(editingPost.id)}
            type="button"
          >
            {isUpdatingPost
              ? t('saving', { defaultValue: 'Đang lưu...' })
              : t('savePost', { defaultValue: 'Lưu thay đổi' })}
          </button>
        </footer>
      </section>
    </div>
  )
}
