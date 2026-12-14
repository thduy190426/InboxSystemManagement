import { lazy, Suspense } from 'react'
import { Bookmark, Image as ImageIcon, Sparkles, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AuthUser } from '../../services/api/authApi'
import type { PostPrivacy, PostReactionType, TimelinePost } from '../../types/timeline'
import { PROFILE_LIMITS } from '../../utils/profileValidation'
import { AvatarFallback } from '../ui/AvatarFallback'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { PostPrivacySelect } from './PostPrivacySelect'
import { PostCard } from './PostCard'
import { PostEditModal } from './PostEditModal'
import { useTimelineTabController } from '../../hooks/views/useTimelineTabController'

const PostMediaLightbox = lazy(() => import('./PostMediaLightbox').then((m) => ({ default: m.PostMediaLightbox })))

type TimelineTabProps = {
  posts: TimelinePost[]
  currentUser: AuthUser | null
  isOwnProfile: boolean
  isLoading?: boolean
  hasMore?: boolean
  isLoadingMore?: boolean
  highlightedPostId?: string | null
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
      newFiles?: File[]
    },
  ) => Promise<void>
  onToggleReaction: (postId: string, type: PostReactionType) => Promise<void>
  onToggleSavePost?: (postId: string) => Promise<void>
  onSharePost?: (post: TimelinePost) => Promise<boolean | void> | boolean | void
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
  highlightedPostId = null,
  onLoadMore,
  onCreatePost,
  onDeletePost,
  onUpdatePost,
  onToggleReaction,
  onToggleSavePost,
  onSharePost,
  onAddComment,
  onUpdateComment,
  onDeleteComment,
}: TimelineTabProps) {
  const { t } = useTranslation('profile')
  const {
    content,
    setContent,
    selectedMedia,
    privacy,
    setPrivacy,
    isSubmitting,
    composerError,
    setComposerError,
    imageInputRef,
    expandedComments,
    commentInputs,
    setCommentInputs,
    commentErrors,
    setCommentErrors,
    submittingCommentPostId,
    editingCommentId,
    setEditingCommentId,
    editCommentContent,
    setEditCommentContent,
    isUpdatingComment,
    lightboxState,
    setLightboxState,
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
    feedFilter,
    setFeedFilter,
    savedPosts,
    savedHasMore,
    isLoadingSaved,
    isLoadingMoreSaved,
    copiedPostId,
    confirmDialog,
    setConfirmDialog,
    isConfirmWorking,
    handleLoadMoreSaved,
    startEditingPost,
    cancelEditingPost,
    handleEditMediaSelect,
    handleSaveEdit,
    handleRemoveEditMedia,
    handleRemoveEditNewMedia,
    handleToggleSaveClick,
    handleShareClick,
    handleMediaSelect,
    handleRemoveMedia,
    handleComposerSubmit,
    toggleComments,
    handleSendComment,
    handleSaveCommentEdit,
    executeConfirmDialog,
    formatRelativeTime,
  } = useTimelineTabController({
    posts,
    currentUser,
    isOwnProfile,
    highlightedPostId,
    onCreatePost,
    onUpdatePost,
    onToggleSavePost,
    onSharePost,
    onAddComment,
    onUpdateComment,
    t,
  })

  const visiblePosts = feedFilter === 'saved' ? savedPosts : posts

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
                    <img alt="" decoding="async" src={item.previewUrl} />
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

      {isOwnProfile && (
        <div className="timeline-feed-filter" role="tablist">
          <button
            aria-selected={feedFilter === 'all'}
            className={`timeline-filter-pill${feedFilter === 'all' ? ' is-active' : ''}`}
            onClick={() => setFeedFilter('all')}
            role="tab"
            type="button"
          >
            {t('allPostsTab', { defaultValue: 'Tất cả bài viết' })}
          </button>
          <button
            aria-selected={feedFilter === 'saved'}
            className={`timeline-filter-pill${feedFilter === 'saved' ? ' is-active' : ''}`}
            onClick={() => setFeedFilter('saved')}
            role="tab"
            type="button"
          >
            <Bookmark size={14} />
            <span>{t('savedPostsTab', { defaultValue: 'Bài viết đã lưu' })}</span>
          </button>
        </div>
      )}

      <div className="timeline-posts-feed">
        {(feedFilter === 'saved' ? isLoadingSaved && savedPosts.length === 0 : isLoading && posts.length === 0) ? (
          <div className="empty-tab-state">
            <p>{t('loadingPosts', { defaultValue: 'Đang tải bài viết trên dòng thời gian...' })}</p>
          </div>
        ) : visiblePosts.length === 0 ? (
          <div className="empty-tab-state">
            <p>
              {feedFilter === 'saved'
                ? t('noSavedPostsYet', { defaultValue: 'Bạn chưa lưu bài viết nào.' })
                : t('noPostsYet', { defaultValue: 'Chưa có bài viết nào trên dòng thời gian.' })}
            </p>
          </div>
        ) : (
          visiblePosts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              currentUser={currentUser}
              isOwnProfile={isOwnProfile}
              feedFilter={feedFilter}
              isHighlighted={highlightedPostId === post.id}
              isCommentsOpen={expandedComments[post.id] ?? false}
              copiedPostId={copiedPostId}
              editingCommentId={editingCommentId}
              editCommentContent={editCommentContent}
              isUpdatingComment={isUpdatingComment}
              submittingCommentPostId={submittingCommentPostId}
              commentInput={commentInputs[post.id] || ''}
              commentError={commentErrors[post.id] ?? null}
              setLightboxState={setLightboxState}
              setConfirmDialog={setConfirmDialog}
              setEditingCommentId={setEditingCommentId}
              setEditCommentContent={setEditCommentContent}
              setCommentInputs={setCommentInputs}
              setCommentErrors={setCommentErrors}
              formatRelativeTime={formatRelativeTime}
              startEditingPost={startEditingPost}
              onDeletePost={onDeletePost}
              onToggleReaction={onToggleReaction}
              toggleComments={toggleComments}
              handleShareClick={handleShareClick}
              handleToggleSaveClick={handleToggleSaveClick}
              onToggleSavePost={onToggleSavePost}
              onUpdateComment={onUpdateComment}
              onDeleteComment={onDeleteComment}
              handleSendComment={handleSendComment}
              handleSaveCommentEdit={handleSaveCommentEdit}
              t={t}
            />
          ))
        )}

        {((feedFilter === 'saved' && savedHasMore) || (feedFilter === 'all' && hasMore && onLoadMore)) && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '8px' }}>
            <button
              className="profile-btn profile-btn--secondary"
              disabled={feedFilter === 'saved' ? isLoadingMoreSaved : isLoadingMore}
              onClick={() =>
                feedFilter === 'saved' ? void handleLoadMoreSaved() : onLoadMore?.()
              }
              type="button"
            >
              {(feedFilter === 'saved' ? isLoadingMoreSaved : isLoadingMore)
                ? t('loadingPosts', { defaultValue: 'Đang tải...' })
                : t('loadMorePosts', { defaultValue: 'Xem thêm bài viết' })}
            </button>
          </div>
        )}
      </div>

      {editingPost && (
        <PostEditModal
          editingPost={editingPost}
          editContent={editContent}
          setEditContent={setEditContent}
          editPrivacy={editPrivacy}
          setEditPrivacy={setEditPrivacy}
          editMediaUrls={editMediaUrls}
          editNewMedia={editNewMedia}
          editImageInputRef={editImageInputRef}
          isUpdatingPost={isUpdatingPost}
          editError={editError}
          setEditError={setEditError}
          cancelEditingPost={cancelEditingPost}
          handleEditMediaSelect={handleEditMediaSelect}
          handleRemoveEditMedia={handleRemoveEditMedia}
          handleRemoveEditNewMedia={handleRemoveEditNewMedia}
          handleSaveEdit={handleSaveEdit}
          t={t}
        />
      )}

      {lightboxState && (
        <Suspense fallback={null}>
          <PostMediaLightbox
            images={lightboxState.images}
            initialIndex={lightboxState.initialIndex}
            onClose={() => setLightboxState(null)}
          />
        </Suspense>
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
