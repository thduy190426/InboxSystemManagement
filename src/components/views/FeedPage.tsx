import '../../styles/core/post-comments-threaded.css'
import '../../styles/core/new-pages-redesign.css'
import '../../styles/core/search-redesign.css'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  Bookmark,
  LayoutGrid,
  Loader2,
  Newspaper,
  RefreshCw,
  UserCheck,
  Users,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Virtuoso, type Components } from 'react-virtuoso'
import type { AuthUser } from '../../services/api/authApi'
import { timelineApi } from '../../services/api/timelineApi'
import type { CreatePostPayload, PostLocation, PostPrivacy, PostReactionType, PostTagDraft, TimelinePost } from '../../types/timeline'
import { useTimelineTabController } from '../../hooks/views/useTimelineTabController'
import { mergeUniqueFeedItems, useInfiniteScroll } from '../../hooks/useInfiniteScroll'
import { buildPostShareUrl } from '../../utils/postShare'
import { TimelineComposerCard } from '../profile/TimelineComposerCard'
import { PostCard } from '../profile/PostCard'
import { ConfirmDialog } from '../ui/ConfirmDialog'

const PostComposerModal = lazy(() => import('../profile/PostComposerModal').then((m) => ({ default: m.PostComposerModal })))
const PostEditModal = lazy(() => import('../profile/PostEditModal').then((m) => ({ default: m.PostEditModal })))
const PostMediaLightbox = lazy(() => import('../profile/PostMediaLightbox').then((m) => ({ default: m.PostMediaLightbox })))
const SharePostModal = lazy(() => import('../profile/SharePostModal').then((m) => ({ default: m.SharePostModal })))

export type FeedFilter = 'all' | 'friends' | 'following' | 'saved'

type FeedPageProps = {
  currentUser: AuthUser | null
  pushToast: (text: string, tone?: 'info' | 'error') => void
  onOpenPostDetail: (postId: string) => void
  onOpenProfile?: (slug: string) => void
}

const FEED_PAGE_SIZE = 12
const FEED_VIRTUOSO_VIEWPORT = { top: 600, bottom: 900 }
const FEED_VIRTUOSO_OVERSCAN = { main: 800, reverse: 500 }
const computeFeedPostKey = (_index: number, post: TimelinePost) => post.id

type FeedFooterContext = {
  hasMore: boolean
  isLoadingMore: boolean
  loadMoreError: string | null
  postCount: number
  onLoadMore: () => void
  onScrollToTop: () => void
  loadMoreLabel: string
  loadingMoreLabel: string
  retryLabel: string
  endOfFeedLabel: string
  scrollToTopLabel: string
}

function FeedFooterContent({ context }: { context?: FeedFooterContext }) {
  if (!context || context.postCount === 0) return null
  if (context.isLoadingMore) {
    return (
      <div className="feed-footer-area" aria-live="polite" aria-busy="true">
        <div className="feed-load-more-skeleton">
          <div className="profile-skeleton-post skeleton-loader" />
          <div className="feed-loading-more-pill">
            <Loader2 size={14} className="animate-spin" />
            <span>{context.loadingMoreLabel}</span>
          </div>
        </div>
      </div>
    )
  }
  if (context.loadMoreError) {
    return (
      <div className="feed-footer-area">
        <div className="feed-load-more-error" role="alert">
          <span>{context.loadMoreError}</span>
          <button
            type="button"
            className="feed-scroll-top-btn"
            onClick={context.onLoadMore}
          >
            <RefreshCw size={13} />
            <span>{context.retryLabel}</span>
          </button>
        </div>
      </div>
    )
  }
  if (context.hasMore) {
    return (
      <div className="feed-footer-area">
        <button
          type="button"
          className="search-load-more-btn"
          onClick={context.onLoadMore}
        >
          <span>{context.loadMoreLabel}</span>
        </button>
      </div>
    )
  }
  if (context.postCount >= 6) {
    return (
      <div className="feed-footer-area">
        <div className="feed-end-state">
          <span className="feed-end-state__text">{context.endOfFeedLabel}</span>
          <button
            type="button"
            className="feed-scroll-top-btn"
            onClick={context.onScrollToTop}
          >
            <ArrowUp size={13} />
            <span>{context.scrollToTopLabel}</span>
          </button>
        </div>
      </div>
    )
  }
  return null
}

const FEED_VIRTUOSO_COMPONENTS: Components<TimelinePost, FeedFooterContext> = {
  Footer: FeedFooterContent,
}

export function FeedPage({
  currentUser,
  pushToast,
  onOpenPostDetail,
  onOpenProfile,
}: FeedPageProps) {
  const { t } = useTranslation('profile')
  const { t: tCommon } = useTranslation('common')

  const [filter, setFilter] = useState<FeedFilter>('all')
  const [posts, setPosts] = useState<TimelinePost[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null)
  const [sharingPost, setSharingPost] = useState<TimelinePost | null>(null)
  const [hasOpenedShareModal, setHasOpenedShareModal] = useState(false)
  const scrollContainerRef = useRef<HTMLElement | null>(null)
  const [scrollParentEl, setScrollParentEl] = useState<HTMLElement | null>(null)
  const attachScrollContainerRef = useCallback((el: HTMLElement | null) => {
    scrollContainerRef.current = el
    setScrollParentEl(el)
  }, [])
  const requestGenRef = useRef(0)
  const loadMoreAbortRef = useRef<AbortController | null>(null)
  const inFlightLoadMoreRef = useRef(false)
  const hasMoreRef = useRef(false)
  const nextCursorRef = useRef<string | null>(null)
  const postCountRef = useRef(0)
  const postsRef = useRef<TimelinePost[]>([])

  hasMoreRef.current = hasMore
  postCountRef.current = posts.length
  postsRef.current = posts

  const loadFeed = useCallback(
    async (targetFilter: FeedFilter, signal?: AbortSignal) => {
      requestGenRef.current += 1
      const gen = requestGenRef.current
      loadMoreAbortRef.current?.abort()
      loadMoreAbortRef.current = null
      inFlightLoadMoreRef.current = false
      nextCursorRef.current = null
      setIsLoading(true)
      setIsLoadingMore(false)
      setLoadError(null)
      setLoadMoreError(null)
      try {
        const res = await timelineApi.fetchSocialFeed({
          filter: targetFilter,
          limit: FEED_PAGE_SIZE,
          offset: 0,
          signal,
        })
        if (signal?.aborted || gen !== requestGenRef.current) return
        const nextPosts = Array.isArray(res.posts) ? res.posts : []
        const more = Boolean(res.hasMore) && nextPosts.length > 0
        postsRef.current = nextPosts
        postCountRef.current = nextPosts.length
        hasMoreRef.current = more
        setPosts(nextPosts)
        setHasMore(more)
        nextCursorRef.current = more ? (res.nextCursor ?? null) : null
        scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' })
      } catch (err) {
        if (signal?.aborted || gen !== requestGenRef.current) return
        setPosts([])
        setHasMore(false)
        nextCursorRef.current = null
        setLoadError(
          err instanceof Error
            ? err.message
            : tCommon('feed.loadError', { defaultValue: 'Không thể tải bảng tin. Vui lòng thử lại.' }),
        )
      } finally {
        if (!signal?.aborted && gen === requestGenRef.current) setIsLoading(false)
      }
    },
    [tCommon],
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadFeed(filter, controller.signal)
    return () => {
      controller.abort()
      loadMoreAbortRef.current?.abort()
      loadMoreAbortRef.current = null
      inFlightLoadMoreRef.current = false
    }
  }, [filter, currentUser?.id, loadFeed])

  const handleLoadMore = useCallback(async () => {
    if (inFlightLoadMoreRef.current || !hasMoreRef.current) return
    const gen = requestGenRef.current
    const controller = new AbortController()
    loadMoreAbortRef.current = controller
    inFlightLoadMoreRef.current = true
    setIsLoadingMore(true)
    setLoadMoreError(null)
    try {
      const cursor = nextCursorRef.current
      const res = await timelineApi.fetchSocialFeed({
        filter,
        limit: FEED_PAGE_SIZE,
        cursor: cursor ?? undefined,
        offset: cursor ? undefined : postCountRef.current,
        signal: controller.signal,
      })
      if (controller.signal.aborted || gen !== requestGenRef.current) return
      const incoming = Array.isArray(res.posts) ? res.posts : []
      // Compute addedCount synchronously against postsRef because React 18+ may defer state updaters.
      const { addedCount } = mergeUniqueFeedItems(postsRef.current, incoming)
      if (addedCount > 0) {
        setPosts((prev) => {
          const merged = mergeUniqueFeedItems(prev, incoming)
          postsRef.current = merged.items
          postCountRef.current = merged.items.length
          return merged.items
        })
      }
      // Stop auto-paging if the backend reports more rows but yields zero new unique posts.
      const more = Boolean(res.hasMore) && addedCount > 0
      hasMoreRef.current = more
      setHasMore(more)
      nextCursorRef.current = more ? (res.nextCursor ?? null) : null
    } catch (err) {
      if (controller.signal.aborted || gen !== requestGenRef.current) return
      setLoadMoreError(
        err instanceof Error
          ? err.message
          : tCommon('feed.loadMoreError', { defaultValue: 'Không thể tải thêm bài viết. Nhấn để thử lại.' }),
      )
    } finally {
      if (loadMoreAbortRef.current === controller) {
        loadMoreAbortRef.current = null
      }
      if (gen === requestGenRef.current) {
        inFlightLoadMoreRef.current = false
        setIsLoadingMore(false)
      }
    }
  }, [filter, tCommon])

  const handleVirtuosoEndReached = useCallback(() => {
    if (loadMoreError) return
    void handleLoadMore()
  }, [handleLoadMore, loadMoreError])

  const handleScrollToTop = useCallback(() => {
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  const sentinelRef = useInfiniteScroll<HTMLDivElement>({
    rootRef: scrollContainerRef,
    enabled: !isLoading && posts.length < 8,
    hasMore,
    isLoading: isLoadingMore,
    hasError: Boolean(loadMoreError || loadError),
    itemCount: posts.length,
    rootMargin: '600px 0px',
    onLoadMore: () => void handleLoadMore(),
  })

  const feedFooterContext = useMemo<FeedFooterContext>(
    () => ({
      hasMore,
      isLoadingMore,
      loadMoreError,
      postCount: posts.length,
      onLoadMore: () => void handleLoadMore(),
      onScrollToTop: handleScrollToTop,
      loadMoreLabel: tCommon('feed.loadMore', { defaultValue: 'Xem thêm bài viết' }),
      loadingMoreLabel: tCommon('feed.loadingMore', { defaultValue: 'Đang tải thêm bài viết...' }),
      retryLabel: tCommon('feed.retry', { defaultValue: 'Thử lại' }),
      endOfFeedLabel: tCommon('feed.endOfFeed', { defaultValue: 'Bạn đã xem hết bài viết mới nhất.' }),
      scrollToTopLabel: tCommon('feed.scrollToTop', { defaultValue: 'Lên đầu trang' }),
    }),
    [hasMore, isLoadingMore, loadMoreError, posts.length, handleLoadMore, handleScrollToTop, tCommon],
  )

  const handleCreatePost = useCallback(async (payload: CreatePostPayload) => {
    if (!currentUser) return
    const newPost = await timelineApi.createPost(currentUser, payload)
    if (filter !== 'saved' && filter !== 'following') {
      setPosts((prev) => (prev.some((p) => p.id === newPost.id) ? prev : [newPost, ...prev]))
    }
    pushToast(t('postCreated', { defaultValue: 'Đã đăng bài viết' }), 'info')
  }, [currentUser, filter, pushToast, t])

  const handleUpdatePost = useCallback(async (
    postId: string,
    updates: {
      content?: string
      privacy?: PostPrivacy
      mediaUrls?: string[]
      newFiles?: File[]
      location?: PostLocation | null
      tags?: PostTagDraft[]
    },
  ) => {
    if (!currentUser) return
    const updated = await timelineApi.updatePost(postId, currentUser.id, updates)
    setPosts((prev) => prev.map((p) => (p.id === postId ? updated : p)))
    pushToast(t('postUpdated', { defaultValue: 'Đã cập nhật bài viết' }), 'info')
  }, [currentUser, pushToast, t])

  const handleDeletePost = useCallback(async (postId: string) => {
    try {
      await timelineApi.deletePost(postId)
      setPosts((prev) => prev.filter((p) => p.id !== postId))
      pushToast(t('postDeleted', { defaultValue: 'Đã xóa bài viết' }), 'info')
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('postDeleteError', { defaultValue: 'Không thể xóa bài viết' }),
        'error',
      )
    }
  }, [pushToast, t])

  const handleToggleReaction = useCallback(async (postId: string, type: PostReactionType) => {
    if (!currentUser) return
    try {
      const updated = await timelineApi.toggleReaction(postId, currentUser, type)
      setPosts((prev) => prev.map((p) => (p.id === postId ? updated : p)))
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('reactionError', { defaultValue: 'Không thể cập nhật cảm xúc' }),
        'error',
      )
    }
  }, [currentUser, pushToast, t])

  const handleToggleSavePost = useCallback(async (postId: string) => {
    const res = await timelineApi.toggleSavePost(postId)
    setPosts((prev) => {
      if (filter === 'saved' && !res.saved) {
        return prev.filter((p) => p.id !== postId)
      }
      return prev.map((p) => (p.id === postId ? { ...p, isSaved: res.saved } : p))
    })
    pushToast(
      res.saved
        ? t('postSaved', { defaultValue: 'Đã lưu bài viết' })
        : t('postUnsaved', { defaultValue: 'Đã bỏ lưu bài viết' }),
      'info',
    )
  }, [filter, pushToast, t])

  const handleAddComment = useCallback(async (postId: string, text: string) => {
    if (!currentUser) return
    const res = await timelineApi.addComment(postId, currentUser, text)
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? { ...p, commentsCount: (p.commentsCount ?? p.comments.length) + 1, comments: [res, ...p.comments] }
          : p,
      ),
    )
  }, [currentUser])

  const handleUpdateComment = useCallback(async (postId: string, commentId: string, text: string) => {
    if (!currentUser) return
    const updated = await timelineApi.updateComment(postId, commentId, text)
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? { ...p, comments: p.comments.map((c) => (c.id === commentId ? { ...c, ...updated } : c)) }
          : p,
      ),
    )
  }, [currentUser])

  const handleDeleteComment = useCallback(async (postId: string, commentId: string) => {
    await timelineApi.deleteComment(postId, commentId)
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              commentsCount: Math.max(0, (p.commentsCount ?? p.comments.length) - 1),
              comments: p.comments.filter((c) => c.id !== commentId),
            }
          : p,
      ),
    )
  }, [])

  const handleOpenSharePost = useCallback((post: TimelinePost) => {
    setHasOpenedShareModal(true)
    setSharingPost(post)
  }, [])

  const ctrl = useTimelineTabController({
    posts,
    currentUser,
    isOwnProfile: false,
    onCreatePost: handleCreatePost,
    onUpdatePost: handleUpdatePost,
    onToggleSavePost: handleToggleSavePost,
    onSharePost: handleOpenSharePost,
    onAddComment: handleAddComment,
    onUpdateComment: handleUpdateComment,
    t,
  })

  const handleManageMyTag = useCallback(
    async (id: string, action: 'approve' | 'reject' | 'hide' | 'unhide') => {
      const updated = await ctrl.handleManageMyTag(id, action)
      if (updated) {
        setPosts((prev) => prev.map((p) => (p.id === id ? updated : p)))
      }
      pushToast(
        action === 'approve'
          ? t('tagApprovedToast', { defaultValue: 'Đã duyệt thẻ bài viết' })
          : action === 'reject'
            ? t('tagRejectedToast', { defaultValue: 'Đã từ chối thẻ bài viết' })
            : action === 'hide'
              ? t('tagHiddenToast', { defaultValue: 'Đã ẩn bài viết khỏi trang cá nhân' })
              : t('tagShownToast', { defaultValue: 'Đã hiện lại bài viết trên trang cá nhân' }),
        'info',
      )
      return updated
    },
    [ctrl.handleManageMyTag, pushToast, t],
  )

  const handleRemoveMyTag = useCallback(
    async (id: string) => {
      const updated = await ctrl.handleRemoveMyTag(id)
      if (updated) {
        setPosts((prev) => prev.map((p) => (p.id === id ? updated : p)))
      }
      pushToast(t('tagRemovedToast', { defaultValue: 'Đã gỡ thẻ khỏi bài viết' }), 'info')
      return updated
    },
    [ctrl.handleRemoveMyTag, pushToast, t],
  )

  const filterOptions: Array<{ id: FeedFilter; label: string; icon: typeof LayoutGrid }> = [
    { id: 'all', label: tCommon('feed.filterAll', { defaultValue: 'Tất cả' }), icon: LayoutGrid },
    { id: 'friends', label: tCommon('feed.filterFriends', { defaultValue: 'Bạn bè' }), icon: Users },
    { id: 'following', label: tCommon('feed.filterFollowing', { defaultValue: 'Đang theo dõi' }), icon: UserCheck },
    { id: 'saved', label: tCommon('feed.filterSaved', { defaultValue: 'Đã lưu' }), icon: Bookmark },
  ]

  const renderFeedPostItem = useCallback(
    (_index: number, post: TimelinePost) => (
      <div className="feed-post-wrapper" style={{ paddingBottom: '16px' }}>
        <PostCard
          post={post}
          currentUser={currentUser}
          isOwnProfile={String(post.userId) === String(currentUser?.id)}
          feedFilter={filter === 'saved' ? 'saved' : 'all'}
          isHighlighted={false}
          isCommentsOpen={ctrl.expandedComments[post.id] ?? false}
          copiedPostId={ctrl.copiedPostId}
          editingCommentId={ctrl.editingCommentId}
          editCommentContent={ctrl.editCommentContent}
          isUpdatingComment={ctrl.isUpdatingComment}
          submittingCommentPostId={ctrl.submittingCommentPostId}
          commentInput={ctrl.commentInputs[post.id] || ''}
          commentError={ctrl.commentErrors[post.id] || null}
          setLightboxState={ctrl.setLightboxState}
          setConfirmDialog={ctrl.setConfirmDialog}
          setEditingCommentId={ctrl.setEditingCommentId}
          setEditCommentContent={ctrl.setEditCommentContent}
          setCommentInputs={ctrl.setCommentInputs}
          setCommentErrors={ctrl.setCommentErrors}
          formatRelativeTime={ctrl.formatRelativeTime}
          startEditingPost={ctrl.startEditingPost}
          onDeletePost={handleDeletePost}
          onToggleReaction={handleToggleReaction}
          toggleComments={ctrl.toggleComments}
          handleShareClick={ctrl.handleShareClick}
          handleToggleSaveClick={ctrl.handleToggleSaveClick}
          onToggleSavePost={handleToggleSavePost}
          onUpdateComment={handleUpdateComment}
          onDeleteComment={handleDeleteComment}
          handleSendComment={ctrl.handleSendComment}
          handleSaveCommentEdit={ctrl.handleSaveCommentEdit}
          onManageMyTag={handleManageMyTag}
          onRemoveMyTag={handleRemoveMyTag}
          onOpenProfile={onOpenProfile}
          onOpenPostDetail={onOpenPostDetail}
          t={t}
        />
      </div>
    ),
    [
      currentUser,
      filter,
      ctrl.expandedComments,
      ctrl.copiedPostId,
      ctrl.editingCommentId,
      ctrl.editCommentContent,
      ctrl.isUpdatingComment,
      ctrl.submittingCommentPostId,
      ctrl.commentInputs,
      ctrl.commentErrors,
      ctrl.setLightboxState,
      ctrl.setConfirmDialog,
      ctrl.setEditingCommentId,
      ctrl.setEditCommentContent,
      ctrl.setCommentInputs,
      ctrl.setCommentErrors,
      ctrl.formatRelativeTime,
      ctrl.startEditingPost,
      handleDeletePost,
      handleToggleReaction,
      ctrl.toggleComments,
      ctrl.handleShareClick,
      ctrl.handleToggleSaveClick,
      handleToggleSavePost,
      handleUpdateComment,
      handleDeleteComment,
      ctrl.handleSendComment,
      ctrl.handleSaveCommentEdit,
      handleManageMyTag,
      handleRemoveMyTag,
      onOpenProfile,
      onOpenPostDetail,
      t,
    ],
  )

  return (
    <section
      ref={attachScrollContainerRef}
      className="feed-page-viewport ui-view-enter"
      aria-label={tCommon('feed.title', { defaultValue: 'Bảng tin' })}
    >
      <div className="feed-page-shell">
        <div className="feed-sticky-header">
          <header className="feed-page-header">
            <div className="feed-page-header__title">
              <span className="feed-page-header__icon" aria-hidden="true">
                <Newspaper size={22} />
              </span>
              <div className="feed-page-header__copy">
                <h1>{tCommon('feed.title', { defaultValue: 'Bảng tin' })}</h1>
                <p>
                  {tCommon('feed.subtitle', {
                    defaultValue: 'Cập nhật mới nhất từ bạn bè và những người bạn theo dõi.',
                  })}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="feed-refresh-btn feed-header-refresh-btn"
              disabled={isLoading}
              onClick={() => void loadFeed(filter)}
              title={tCommon('feed.refresh', { defaultValue: 'Làm mới bảng tin' })}
              aria-label={tCommon('feed.refresh', { defaultValue: 'Làm mới bảng tin' })}
            >
              <RefreshCw size={15} className={isLoading ? 'animate-spin' : undefined} />
              <span className="feed-refresh-label">{tCommon('feed.refreshShort', { defaultValue: 'Làm mới' })}</span>
            </button>
          </header>

          <div className="feed-filter-bar" role="tablist" aria-label={tCommon('feed.filterAria', { defaultValue: 'Lọc bảng tin' })}>
            {filterOptions.map((item) => {
              const Icon = item.icon
              const active = filter === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`timeline-filter-pill feed-filter-pill${active ? ' is-active' : ''}`}
                  onClick={() => setFilter(item.id)}
                >
                  <Icon size={14} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {currentUser && filter !== 'saved' ? (
          <TimelineComposerCard
            content={ctrl.content}
            currentUser={currentUser}
            feelingSubmissionTag={ctrl.feelingSubmissionTag}
            isSubmitting={ctrl.isSubmitting}
            onChangePrivacy={ctrl.setPrivacy}
            onDropFiles={ctrl.addComposerMediaFiles}
            onOpenComposer={ctrl.openComposer}
            privacy={ctrl.privacy}
            selectedFeelingOption={ctrl.selectedFeelingOption}
            selectedLocation={ctrl.selectedLocation}
            selectedMedia={ctrl.selectedMedia}
            selectedTags={ctrl.selectedTags}
          />
        ) : null}

        <div className="timeline-posts-feed feed-posts-stream">
          {isLoading ? (
            <div className="feed-skeleton-stack" aria-busy="true">
              <div className="profile-skeleton-post skeleton-loader" />
              <div className="profile-skeleton-post skeleton-loader" />
            </div>
          ) : loadError && posts.length === 0 ? (
            <div className="feed-state-card" role="alert">
              <Newspaper size={28} strokeWidth={1.5} />
              <h2>{tCommon('feed.loadErrorTitle', { defaultValue: 'Không thể tải bảng tin' })}</h2>
              <p>{loadError}</p>
              <button
                type="button"
                className="profile-btn profile-btn--primary"
                onClick={() => void loadFeed(filter)}
              >
                <RefreshCw size={15} />
                <span>{tCommon('feed.retry', { defaultValue: 'Thử lại' })}</span>
              </button>
            </div>
          ) : posts.length === 0 ? (
            <div className="feed-state-card">
              <Newspaper size={28} strokeWidth={1.5} />
              <h2>
                {filter === 'saved'
                  ? tCommon('feed.emptySavedTitle', { defaultValue: 'Chưa có bài viết đã lưu' })
                  : tCommon('feed.emptyTitle', { defaultValue: 'Bảng tin chưa có bài viết mới' })}
              </h2>
              <p>
                {filter === 'saved'
                  ? tCommon('feed.emptySavedDesc', {
                      defaultValue: 'Nhấn biểu tượng lưu trên bất kỳ bài viết nào để xem lại tại đây.',
                    })
                  : tCommon('feed.emptyDesc', {
                      defaultValue: 'Hãy kết bạn, theo dõi thêm mọi người hoặc đăng bài viết đầu tiên của bạn',
                    })}
              </p>
            </div>
          ) : posts.length >= 8 && scrollParentEl ? (
            <Virtuoso
              data={posts}
              context={feedFooterContext}
              customScrollParent={scrollParentEl}
              computeItemKey={computeFeedPostKey}
              overscan={FEED_VIRTUOSO_OVERSCAN}
              increaseViewportBy={FEED_VIRTUOSO_VIEWPORT}
              endReached={handleVirtuosoEndReached}
              components={FEED_VIRTUOSO_COMPONENTS}
              itemContent={renderFeedPostItem}
            />
          ) : (
            <>
              {posts.map((post) => (
                <div className="feed-post-wrapper" key={post.id}>
                  <PostCard
                    post={post}
                    currentUser={currentUser}
                    isOwnProfile={String(post.userId) === String(currentUser?.id)}
                    feedFilter={filter === 'saved' ? 'saved' : 'all'}
                    isHighlighted={false}
                    isCommentsOpen={ctrl.expandedComments[post.id] ?? false}
                    copiedPostId={ctrl.copiedPostId}
                    editingCommentId={ctrl.editingCommentId}
                    editCommentContent={ctrl.editCommentContent}
                    isUpdatingComment={ctrl.isUpdatingComment}
                    submittingCommentPostId={ctrl.submittingCommentPostId}
                    commentInput={ctrl.commentInputs[post.id] || ''}
                    commentError={ctrl.commentErrors[post.id] || null}
                    setLightboxState={ctrl.setLightboxState}
                    setConfirmDialog={ctrl.setConfirmDialog}
                    setEditingCommentId={ctrl.setEditingCommentId}
                    setEditCommentContent={ctrl.setEditCommentContent}
                    setCommentInputs={ctrl.setCommentInputs}
                    setCommentErrors={ctrl.setCommentErrors}
                    formatRelativeTime={ctrl.formatRelativeTime}
                    startEditingPost={ctrl.startEditingPost}
                    onDeletePost={handleDeletePost}
                    onToggleReaction={handleToggleReaction}
                    toggleComments={ctrl.toggleComments}
                    handleShareClick={ctrl.handleShareClick}
                    handleToggleSaveClick={ctrl.handleToggleSaveClick}
                    onToggleSavePost={handleToggleSavePost}
                    onUpdateComment={handleUpdateComment}
                    onDeleteComment={handleDeleteComment}
                    handleSendComment={ctrl.handleSendComment}
                    handleSaveCommentEdit={ctrl.handleSaveCommentEdit}
                    onManageMyTag={handleManageMyTag}
                    onRemoveMyTag={handleRemoveMyTag}
                    onOpenProfile={onOpenProfile}
                    onOpenPostDetail={onOpenPostDetail}
                    t={t}
                  />
                </div>
              ))}
              {hasMore ? <div ref={sentinelRef} aria-hidden="true" style={{ height: 1 }} /> : null}
              <FeedFooterContent context={feedFooterContext} />
            </>
          )}
        </div>
      </div>

      {currentUser && ctrl.isComposerOpen ? (
        <Suspense fallback={null}>
          <PostComposerModal
            composerError={ctrl.composerError}
            content={ctrl.content}
            currentUser={currentUser}
            feelingSubmissionTag={ctrl.feelingSubmissionTag}
            imageInputRef={ctrl.imageInputRef}
            initialSection={ctrl.composerSection}
            isOpen={ctrl.isComposerOpen}
            isSubmitting={ctrl.isSubmitting}
            onAddMediaFiles={ctrl.addComposerMediaFiles}
            onClearAllMedia={ctrl.clearAllComposerMedia}
            onClearDraft={ctrl.clearComposerDraft}
            onClose={ctrl.closeComposer}
            onMediaSelect={ctrl.handleMediaSelect}
            onRemoveMedia={ctrl.handleRemoveMedia}
            onSubmit={ctrl.handleComposerSubmit}
            privacy={ctrl.privacy}
            selectedFeelingId={ctrl.selectedFeelingId}
            selectedFeelingOption={ctrl.selectedFeelingOption}
            selectedLocation={ctrl.selectedLocation}
            selectedMedia={ctrl.selectedMedia}
            selectedTags={ctrl.selectedTags}
            setComposerError={ctrl.setComposerError}
            setContent={ctrl.setContent}
            setPrivacy={ctrl.setPrivacy}
            setSelectedFeelingId={ctrl.setSelectedFeelingId}
            setSelectedLocation={ctrl.setSelectedLocation}
            setSelectedTags={ctrl.setSelectedTags}
          />
        </Suspense>
      ) : null}

      {ctrl.editingPost ? (
        <Suspense fallback={null}>
          <PostEditModal
            editingPost={ctrl.editingPost}
            editContent={ctrl.editContent}
            setEditContent={ctrl.setEditContent}
            editFeelingId={ctrl.editFeelingId}
            setEditFeelingId={ctrl.setEditFeelingId}
            editFeelingOption={ctrl.editFeelingOption}
            editFeelingSubmissionTag={ctrl.editFeelingSubmissionTag}
            editPrivacy={ctrl.editPrivacy}
            setEditPrivacy={ctrl.setEditPrivacy}
            editMediaUrls={ctrl.editMediaUrls}
            editNewMedia={ctrl.editNewMedia}
            editTags={ctrl.editTags}
            setEditTags={ctrl.setEditTags}
            editLocation={ctrl.editLocation}
            setEditLocation={ctrl.setEditLocation}
            editImageInputRef={ctrl.editImageInputRef}
            isUpdatingPost={ctrl.isUpdatingPost}
            editError={ctrl.editError}
            setEditError={ctrl.setEditError}
            cancelEditingPost={ctrl.cancelEditingPost}
            handleResetEdit={ctrl.handleResetEdit}
            handleAddEditMediaFiles={ctrl.handleAddEditMediaFiles}
            handleRestoreEditMedia={ctrl.handleRestoreEditMedia}
            handleEditMediaSelect={ctrl.handleEditMediaSelect}
            handleRemoveEditMedia={ctrl.handleRemoveEditMedia}
            handleRemoveEditNewMedia={ctrl.handleRemoveEditNewMedia}
            handleSaveEdit={ctrl.handleSaveEdit}
            t={t}
          />
        </Suspense>
      ) : null}

      {ctrl.lightboxState ? (
        <Suspense fallback={null}>
          <PostMediaLightbox
            images={ctrl.lightboxState.images}
            initialIndex={ctrl.lightboxState.initialIndex}
            tagsByUrl={ctrl.lightboxState.tagsByUrl}
            post={ctrl.lightboxState.post}
            initialMode={ctrl.lightboxState.initialMode}
            currentUser={currentUser}
            onTogglePostReaction={handleToggleReaction}
            onSharePost={(target) => setSharingPost(target)}
            onPostUpdated={(updated) =>
              setPosts((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
            }
            onOpenProfile={onOpenProfile}
            pushToast={pushToast}
            onClose={() => ctrl.setLightboxState(null)}
          />
        </Suspense>
      ) : null}

      <ConfirmDialog
        dialog={ctrl.confirmDialog}
        isWorking={ctrl.isConfirmWorking}
        onCancel={() => ctrl.setConfirmDialog(null)}
        onConfirm={ctrl.executeConfirmDialog}
      />

      {Boolean(sharingPost) || hasOpenedShareModal ? (
        <Suspense fallback={null}>
          <SharePostModal
            isAuthenticated={Boolean(currentUser)}
            isOpen={Boolean(sharingPost)}
            onClose={() => setSharingPost(null)}
            post={sharingPost}
            pushToast={pushToast}
            shareUrl={
              sharingPost
                ? buildPostShareUrl(
                    typeof window !== 'undefined' ? window.location.origin : '',
                    sharingPost.authorHandle || sharingPost.userId,
                    sharingPost.id,
                  )
                : ''
            }
          />
        </Suspense>
      ) : null}
    </section>
  )
}
