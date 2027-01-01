import { lazy, Suspense, useEffect, useState, type RefObject } from 'react'
import { Bookmark, LayoutGrid, Loader2, RotateCcw, Tag } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Virtuoso } from 'react-virtuoso'
import type { AuthUser } from '../../services/api/authApi'
import type { PostLocation, PostPrivacy, PostReactionType, PostTagDraft, TimelinePost } from '../../types/timeline'
import { useInfiniteScroll } from '../../hooks/useInfiniteScroll'
import { PostCard } from './PostCard'
import { TimelineComposerCard } from './TimelineComposerCard'
import { useTimelineTabController } from '../../hooks/views/useTimelineTabController'

const ConfirmDialog = lazy(() => import('../ui/ConfirmDialog').then((m) => ({ default: m.ConfirmDialog })))
const PostComposerModal = lazy(() => import('./PostComposerModal').then((m) => ({ default: m.PostComposerModal })))
const PostEditModal = lazy(() => import('./PostEditModal').then((m) => ({ default: m.PostEditModal })))
const PostMediaLightbox = lazy(() => import('./PostMediaLightbox').then((m) => ({ default: m.PostMediaLightbox })))

type TimelineTabProps = {
  posts: TimelinePost[]
  currentUser: AuthUser | null
  isOwnProfile: boolean
  isLoading?: boolean
  hasMore?: boolean
  isLoadingMore?: boolean
  loadMoreError?: string | null
  scrollContainerRef?: RefObject<HTMLElement | null>
  highlightedPostId?: string | null
  onLoadMore?: () => Promise<void> | void
  onCreatePost: (payload: {
    content: string
    mediaUrls: string[]
    files?: File[]
    privacy: PostPrivacy
    location?: PostLocation | null
    tags?: PostTagDraft[]
  }) => Promise<void>
  onDeletePost: (postId: string) => Promise<void>
  onUpdatePost?: (
    postId: string,
    updates: {
      content: string
      privacy: PostPrivacy
      mediaUrls: string[]
      newFiles?: File[]
      location?: PostLocation | null
      tags?: PostTagDraft[]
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
  loadMoreError = null,
  scrollContainerRef,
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
    selectedFeelingId,
    setSelectedFeelingId,
    selectedFeelingOption,
    feelingSubmissionTag,
    selectedTags,
    setSelectedTags,
    selectedLocation,
    setSelectedLocation,
    isComposerOpen,
    composerSection,
    openComposer,
    closeComposer,
    isSubmitting,
    composerError,
    setComposerError,
    imageInputRef,
    addComposerMediaFiles,
    clearAllComposerMedia,
    clearComposerDraft,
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
    editFeelingId,
    setEditFeelingId,
    editFeelingOption,
    editFeelingSubmissionTag,
    editPrivacy,
    setEditPrivacy,
    editMediaUrls,
    editNewMedia,
    editTags,
    setEditTags,
    editLocation,
    setEditLocation,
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
    savedLoadMoreError,
    taggedPosts,
    taggedHasMore,
    pendingTagsCount,
    isLoadingTagged,
    isLoadingMoreTagged,
    taggedLoadMoreError,
    copiedPostId,
    confirmDialog,
    setConfirmDialog,
    isConfirmWorking,
    handleLoadMoreSaved,
    handleLoadMoreTagged,
    handleManageMyTag,
    handleRemoveMyTag,
    startEditingPost,
    cancelEditingPost,
    handleResetEdit,
    handleAddEditMediaFiles,
    handleRestoreEditMedia,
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

  const [hasOpenedComposer, setHasOpenedComposer] = useState(false)
  useEffect(() => {
    if (isComposerOpen && !hasOpenedComposer) setHasOpenedComposer(true)
  }, [isComposerOpen, hasOpenedComposer])

  const visiblePosts =
    feedFilter === 'saved' ? savedPosts : feedFilter === 'tagged' ? taggedPosts : posts
  const activeHasMore =
    feedFilter === 'saved'
      ? savedHasMore
      : feedFilter === 'tagged'
        ? taggedHasMore
        : Boolean(hasMore && onLoadMore)
  const activeIsLoadingInitial =
    feedFilter === 'saved'
      ? isLoadingSaved
      : feedFilter === 'tagged'
        ? isLoadingTagged
        : isLoading
  const activeIsLoadingMore =
    feedFilter === 'saved'
      ? isLoadingMoreSaved
      : feedFilter === 'tagged'
        ? isLoadingMoreTagged
        : isLoadingMore
  const activeLoadMoreError =
    feedFilter === 'saved'
      ? savedLoadMoreError
      : feedFilter === 'tagged'
        ? taggedLoadMoreError
        : loadMoreError
  const triggerLoadMore = () => {
    if (feedFilter === 'saved') {
      void handleLoadMoreSaved()
    } else if (feedFilter === 'tagged') {
      void handleLoadMoreTagged()
    } else if (onLoadMore) {
      void onLoadMore()
    }
  }

  const sentinelRef = useInfiniteScroll<HTMLDivElement>({
    rootRef: scrollContainerRef,
    enabled: !activeIsLoadingInitial,
    hasMore: activeHasMore,
    isLoading: activeIsLoadingMore,
    hasError: Boolean(activeLoadMoreError),
    itemCount: visiblePosts.length,
    onLoadMore: triggerLoadMore,
  })

  return (
    <div className="profile-tab-content">
      {isOwnProfile && currentUser && (
        <TimelineComposerCard
          content={content}
          currentUser={currentUser}
          feelingSubmissionTag={feelingSubmissionTag}
          isSubmitting={isSubmitting}
          onChangePrivacy={setPrivacy}
          onDropFiles={addComposerMediaFiles}
          onOpenComposer={openComposer}
          privacy={privacy}
          selectedFeelingOption={selectedFeelingOption}
          selectedLocation={selectedLocation}
          selectedMedia={selectedMedia}
          selectedTags={selectedTags}
        />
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
            <LayoutGrid size={14} />
            <span>{t('allPostsTab', { defaultValue: 'Tất cả bài viết' })}</span>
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
          <button
            aria-selected={feedFilter === 'tagged'}
            className={`timeline-filter-pill${feedFilter === 'tagged' ? ' is-active' : ''}`}
            onClick={() => setFeedFilter('tagged')}
            role="tab"
            type="button"
          >
            <Tag size={14} />
            <span>{t('taggedPostsTab', { defaultValue: 'Được gắn thẻ' })}</span>
            {pendingTagsCount > 0 && (
              <span className="timeline-filter-badge">{pendingTagsCount}</span>
            )}
          </button>
        </div>
      )}

      <div className="timeline-posts-feed">
        {(feedFilter === 'saved'
          ? isLoadingSaved && savedPosts.length === 0
          : feedFilter === 'tagged'
            ? isLoadingTagged && taggedPosts.length === 0
            : isLoading && posts.length === 0) ? (
          <div className="empty-tab-state">
            <p>{t('loadingPosts', { defaultValue: 'Đang tải bài viết trên dòng thời gian' })}</p>
          </div>
        ) : visiblePosts.length === 0 ? (
          <div className="empty-tab-state">
            <p>
              {feedFilter === 'saved'
                ? t('noSavedPostsYet', { defaultValue: 'Bạn chưa lưu bài viết nào.' })
                : feedFilter === 'tagged'
                  ? t('noTaggedPostsYet', { defaultValue: 'Chưa có bài viết nào gắn thẻ bạn.' })
                  : t('noPostsYet', { defaultValue: 'Chưa có bài viết nào trên dòng thời gian.' })}
            </p>
          </div>
        ) : visiblePosts.length >= 8 && scrollContainerRef?.current ? (
          <Virtuoso
            data={visiblePosts}
            customScrollParent={scrollContainerRef.current}
            computeItemKey={(_index, post) => post.id}
            overscan={600}
            increaseViewportBy={{ top: 400, bottom: 600 }}
            itemContent={(_index, post) => (
              <div style={{ paddingBottom: '16px' }}>
                <PostCard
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
                  onManageMyTag={isOwnProfile ? handleManageMyTag : undefined}
                  onRemoveMyTag={isOwnProfile ? handleRemoveMyTag : undefined}
                  t={t}
                />
              </div>
            )}
          />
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
              onManageMyTag={isOwnProfile ? handleManageMyTag : undefined}
              onRemoveMyTag={isOwnProfile ? handleRemoveMyTag : undefined}
              t={t}
            />
          ))
        )}

        {activeLoadMoreError ? (
          <div className="infinite-scroll-error" role="alert">
            <span>{activeLoadMoreError}</span>
            <button
              className="profile-btn profile-btn--secondary"
              disabled={activeIsLoadingMore}
              onClick={triggerLoadMore}
              type="button"
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>{t('retry', { defaultValue: 'Thử lại' })}</span>
            </button>
          </div>
        ) : null}

        {activeHasMore ? (
          <div ref={sentinelRef} className="infinite-scroll-sentinel">
            {activeIsLoadingMore ? (
              <div className="infinite-scroll-status" role="status" aria-live="polite">
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                <span>{t('loadingMorePosts', { defaultValue: 'Đang tải thêm bài viết' })}</span>
              </div>
            ) : !activeLoadMoreError ? (
              <button
                className="profile-btn profile-btn--secondary"
                onClick={triggerLoadMore}
                type="button"
              >
                {t('loadMorePosts', { defaultValue: 'Xem thêm bài viết' })}
              </button>
            ) : null}
          </div>
        ) : visiblePosts.length > 0 && !activeIsLoadingInitial ? (
          <p className="infinite-scroll-end">
            {t('allPostsLoaded', { defaultValue: 'Đã hiển thị tất cả bài viết.' })}
          </p>
        ) : null}
      </div>

      {isOwnProfile && currentUser && (hasOpenedComposer || isComposerOpen) && (
        <Suspense fallback={null}>
          <PostComposerModal
            composerError={composerError}
            content={content}
            currentUser={currentUser}
            feelingSubmissionTag={feelingSubmissionTag}
            imageInputRef={imageInputRef}
            initialSection={composerSection}
            isOpen={isComposerOpen}
            isSubmitting={isSubmitting}
            onAddMediaFiles={addComposerMediaFiles}
            onClearAllMedia={clearAllComposerMedia}
            onClearDraft={clearComposerDraft}
            onClose={closeComposer}
            onMediaSelect={handleMediaSelect}
            onRemoveMedia={handleRemoveMedia}
            onSubmit={handleComposerSubmit}
            privacy={privacy}
            selectedFeelingId={selectedFeelingId}
            selectedFeelingOption={selectedFeelingOption}
            selectedLocation={selectedLocation}
            selectedMedia={selectedMedia}
            selectedTags={selectedTags}
            setComposerError={setComposerError}
            setContent={setContent}
            setPrivacy={setPrivacy}
            setSelectedFeelingId={setSelectedFeelingId}
            setSelectedLocation={setSelectedLocation}
            setSelectedTags={setSelectedTags}
          />
        </Suspense>
      )}

      {editingPost && (
        <Suspense fallback={null}>
          <PostEditModal
            editingPost={editingPost}
            editContent={editContent}
            setEditContent={setEditContent}
            editFeelingId={editFeelingId}
            setEditFeelingId={setEditFeelingId}
            editFeelingOption={editFeelingOption}
            editFeelingSubmissionTag={editFeelingSubmissionTag}
            editPrivacy={editPrivacy}
            setEditPrivacy={setEditPrivacy}
            editMediaUrls={editMediaUrls}
            editNewMedia={editNewMedia}
            editTags={editTags}
            setEditTags={setEditTags}
            editLocation={editLocation}
            setEditLocation={setEditLocation}
            editImageInputRef={editImageInputRef}
            isUpdatingPost={isUpdatingPost}
            editError={editError}
            setEditError={setEditError}
            cancelEditingPost={cancelEditingPost}
            handleResetEdit={handleResetEdit}
            handleAddEditMediaFiles={handleAddEditMediaFiles}
            handleRestoreEditMedia={handleRestoreEditMedia}
            handleEditMediaSelect={handleEditMediaSelect}
            handleRemoveEditMedia={handleRemoveEditMedia}
            handleRemoveEditNewMedia={handleRemoveEditNewMedia}
            handleSaveEdit={handleSaveEdit}
            t={t}
          />
        </Suspense>
      )}

      {lightboxState && (
        <Suspense fallback={null}>
          <PostMediaLightbox
            images={lightboxState.images}
            initialIndex={lightboxState.initialIndex}
            tagsByUrl={lightboxState.tagsByUrl}
            post={lightboxState.post}
            initialMode={lightboxState.initialMode}
            currentUser={currentUser}
            onTogglePostReaction={onToggleReaction}
            onSharePost={
              onSharePost
                ? (target) => {
                    void onSharePost(target)
                  }
                : undefined
            }
            onClose={() => setLightboxState(null)}
          />
        </Suspense>
      )}

      {confirmDialog && (
        <Suspense fallback={null}>
          <ConfirmDialog
            dialog={confirmDialog}
            isWorking={isConfirmWorking}
            onCancel={() => setConfirmDialog(null)}
            onConfirm={executeConfirmDialog}
          />
        </Suspense>
      )}
    </div>
  )
}
