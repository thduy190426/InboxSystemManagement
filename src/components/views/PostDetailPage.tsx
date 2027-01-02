import '../../styles/core/post-comments-threaded.css'
import '../../styles/core/new-pages-redesign.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  FileWarning,
  Link2,
  UserRound,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AuthUser } from '../../services/api/authApi'
import { timelineApi } from '../../services/api/timelineApi'
import type { PostLocation, PostPrivacy, PostReactionType, PostTagDraft, TimelinePost } from '../../types/timeline'
import { useTimelineTabController } from '../../hooks/views/useTimelineTabController'
import { buildPostShareUrl, copyTextWithFallback } from '../../utils/postShare'
import { extractTimelineMediaId } from '../../utils/postMediaViewer'
import { groupTagsByMediaUrl } from '../../utils/postTagsAndLocation'
import { PostCard } from '../profile/PostCard'
import { PostEditModal } from '../profile/PostEditModal'
import { PostMediaLightbox } from '../profile/PostMediaLightbox'
import { SharePostModal } from '../profile/SharePostModal'
import { ConfirmDialog } from '../ui/ConfirmDialog'

type PostDetailPageProps = {
  postId: string
  currentUser: AuthUser | null
  pushToast: (text: string, tone?: 'info' | 'error') => void
  onBack: () => void
  onOpenProfile: (slug: string) => void
}

export function PostDetailPage({
  postId,
  currentUser,
  pushToast,
  onBack,
  onOpenProfile,
}: PostDetailPageProps) {
  const { t } = useTranslation('profile')
  const { t: tCommon } = useTranslation('common')

  const [post, setPost] = useState<TimelinePost | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)
  const [sharingPost, setSharingPost] = useState<TimelinePost | null>(null)
  const deepLinkedMediaRef = useRef<string | null>(null)

  const loadPost = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true)
      setErrorMsg(null)
      try {
        const fetched = await timelineApi.fetchPostById(postId, signal)
        if (signal?.aborted) return
        setPost(fetched)
      } catch (err) {
        if (signal?.aborted) return
        setPost(null)
        setErrorMsg(
          err instanceof Error
            ? err.message
            : tCommon('postDetail.notFound', { defaultValue: 'Không thể mở bài viết này.' }),
        )
      } finally {
        if (!signal?.aborted) setIsLoading(false)
      }
    },
    [postId, tCommon],
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadPost(controller.signal)
    return () => controller.abort()
  }, [loadPost])

  const postsList = post ? [post] : []

  const ctrl = useTimelineTabController({
    posts: postsList,
    currentUser,
    isOwnProfile: Boolean(post && String(post.userId) === String(currentUser?.id)),
    onCreatePost: async () => {},
    onUpdatePost: async (
      id,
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
      const updated = await timelineApi.updatePost(id, currentUser.id, updates)
      setPost(updated)
      pushToast(t('postUpdated', { defaultValue: 'Đã cập nhật bài viết' }), 'info')
    },
    onToggleSavePost: async (id) => {
      const res = await timelineApi.toggleSavePost(id)
      setPost((prev) => (prev && prev.id === id ? { ...prev, isSaved: res.saved } : prev))
      pushToast(
        res.saved
          ? t('postSaved', { defaultValue: 'Đã lưu bài viết' })
          : t('postUnsaved', { defaultValue: 'Đã bỏ lưu bài viết' }),
        'info',
      )
    },
    onSharePost: (target) => setSharingPost(target),
    onAddComment: async (id: string, text: string) => {
      if (!currentUser) return
      const res = await timelineApi.addComment(id, currentUser, text)
      setPost((prev) =>
        prev && prev.id === id
          ? { ...prev, commentsCount: (prev.commentsCount ?? prev.comments.length) + 1, comments: [res, ...prev.comments] }
          : prev,
      )
    },
    onUpdateComment: async (id, commentId, text) => {
      if (!currentUser) return
      const updated = await timelineApi.updateComment(id, commentId, text)
      setPost((prev) =>
        prev && prev.id === id
          ? { ...prev, comments: prev.comments.map((c) => (c.id === commentId ? { ...c, ...updated } : c)) }
          : prev,
      )
    },
    t,
  })

  const handleCopyLink = async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    const url = `${origin}/post/${encodeURIComponent(postId)}`
    const ok = await copyTextWithFallback(url)
    if (ok) {
      setCopiedLink(true)
      pushToast(tCommon('postDetail.linkCopied', { defaultValue: 'Đã sao chép liên kết bài viết' }), 'info')
      window.setTimeout(() => setCopiedLink(false), 1800)
    }
  }

  useEffect(() => {
    if (!post || post.mediaUrls.length === 0 || typeof window === 'undefined') return
    const rawMediaParam = new URLSearchParams(window.location.search).get('media')
    if (!rawMediaParam) return
    const deepLinkKey = `${post.id}:${rawMediaParam}`
    if (deepLinkedMediaRef.current === deepLinkKey) return
    const targetMediaId = Number(rawMediaParam)
    if (!Number.isSafeInteger(targetMediaId) || targetMediaId <= 0) return
    const matchedIdx = post.mediaUrls.findIndex(
      (url) => extractTimelineMediaId(url) === targetMediaId,
    )
    if (matchedIdx >= 0) {
      deepLinkedMediaRef.current = deepLinkKey
      ctrl.setLightboxState({
        images: post.mediaUrls,
        initialIndex: matchedIdx,
        tagsByUrl: groupTagsByMediaUrl(post.tags),
        post,
        initialMode: 'viewer',
      })
    }
  }, [post, ctrl.setLightboxState])

  return (
    <section className="feed-page-viewport ui-view-enter" aria-label={tCommon('postDetail.title', { defaultValue: 'Chi tiết bài viết' })}>
      <div className="feed-page-shell post-detail-shell">
        <div className="post-detail-topbar">
          <button type="button" className="feed-refresh-btn" onClick={onBack}>
            <ArrowLeft size={16} />
            <span>{tCommon('postDetail.back', { defaultValue: 'Quay lại' })}</span>
          </button>
          <div className="post-detail-topbar__actions">
            {post ? (
              <button
                type="button"
                className="feed-refresh-btn"
                onClick={() => onOpenProfile(post.authorHandle || post.userId)}
              >
                <UserRound size={15} />
                <span>{post.authorName}</span>
              </button>
            ) : null}
            <button type="button" className="feed-refresh-btn" onClick={() => void handleCopyLink()}>
              {copiedLink ? <Check size={15} /> : <Link2 size={15} />}
              <span>{tCommon('postDetail.copyLink', { defaultValue: 'Sao chép liên kết' })}</span>
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="profile-skeleton-post skeleton-loader" aria-busy="true" />
        ) : errorMsg || !post ? (
          <div className="feed-state-card" role="alert">
            <FileWarning size={30} strokeWidth={1.5} />
            <h2>{tCommon('postDetail.unavailableTitle', { defaultValue: 'Không thể xem bài viết' })}</h2>
            <p>{errorMsg || tCommon('postDetail.notFound', { defaultValue: 'Bài viết không tồn tại hoặc bạn không có quyền xem.' })}</p>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
              <button type="button" className="profile-btn profile-btn--primary" onClick={() => void loadPost()}>
                <span>{tCommon('retry', { defaultValue: 'Thử lại' })}</span>
              </button>
              <button type="button" className="profile-btn profile-btn--secondary" onClick={onBack}>
                <ArrowLeft size={15} />
                <span>{tCommon('postDetail.back', { defaultValue: 'Quay lại bảng tin' })}</span>
              </button>
            </div>
          </div>
        ) : (
          <PostCard
            post={post}
            currentUser={currentUser}
            isOwnProfile={String(post.userId) === String(currentUser?.id)}
            feedFilter="all"
            isHighlighted={false}
            isCommentsOpen={true}
            commentsPresentation="inline"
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
            onDeletePost={async (id) => {
              try {
                await timelineApi.deletePost(id)
                pushToast(t('postDeleted', { defaultValue: 'Đã xóa bài viết' }), 'info')
                onBack()
              } catch (err) {
                pushToast(
                  err instanceof Error ? err.message : t('postDeleteError', { defaultValue: 'Không thể xóa bài viết' }),
                  'error',
                )
              }
            }}
            onToggleReaction={async (id, type: PostReactionType) => {
              if (!currentUser) return
              try {
                const updated = await timelineApi.toggleReaction(id, currentUser, type)
                setPost(updated)
              } catch (err) {
                pushToast(
                  err instanceof Error ? err.message : t('reactionError', { defaultValue: 'Không thể cập nhật cảm xúc' }),
                  'error',
                )
              }
            }}
            toggleComments={() => {}}
            handleShareClick={ctrl.handleShareClick}
            handleToggleSaveClick={ctrl.handleToggleSaveClick}
            onToggleSavePost={async (id) => {
              const res = await timelineApi.toggleSavePost(id)
              setPost((prev) => (prev && prev.id === id ? { ...prev, isSaved: res.saved } : prev))
            }}
            onUpdateComment={async (id, commentId, text) => {
              if (!currentUser) return
              const updated = await timelineApi.updateComment(id, commentId, text)
              setPost((prev) =>
                prev && prev.id === id
                  ? { ...prev, comments: prev.comments.map((c) => (c.id === commentId ? { ...c, ...updated } : c)) }
                  : prev,
              )
            }}
            onDeleteComment={async (id, commentId) => {
              await timelineApi.deleteComment(id, commentId)
              setPost((prev) =>
                prev && prev.id === id
                  ? {
                      ...prev,
                      commentsCount: Math.max(0, (prev.commentsCount ?? prev.comments.length) - 1),
                      comments: prev.comments.filter((c) => c.id !== commentId),
                    }
                  : prev,
              )
            }}
            handleSendComment={ctrl.handleSendComment}
            handleSaveCommentEdit={ctrl.handleSaveCommentEdit}
            onManageMyTag={async (id, action) => {
              const updated = await ctrl.handleManageMyTag(id, action)
              if (updated) setPost(updated)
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
            }}
            onRemoveMyTag={async (id) => {
              const updated = await ctrl.handleRemoveMyTag(id)
              if (updated) setPost(updated)
              pushToast(t('tagRemovedToast', { defaultValue: 'Đã gỡ thẻ khỏi bài viết' }), 'info')
              return updated
            }}
            t={t}
          />
        )}
      </div>

      {ctrl.editingPost && (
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
      )}

      {ctrl.lightboxState ? (
        <PostMediaLightbox
          images={ctrl.lightboxState.images}
          initialIndex={ctrl.lightboxState.initialIndex}
          tagsByUrl={ctrl.lightboxState.tagsByUrl}
          post={ctrl.lightboxState.post || post || undefined}
          initialMode={ctrl.lightboxState.initialMode}
          currentUser={currentUser}
          onTogglePostReaction={async (id, type: PostReactionType) => {
            if (!currentUser) return
            try {
              const updated = await timelineApi.toggleReaction(id, currentUser, type)
              setPost(updated)
            } catch (err) {
              pushToast(
                err instanceof Error
                  ? err.message
                  : t('reactionError', { defaultValue: 'Không thể cập nhật cảm xúc' }),
                'error',
              )
            }
          }}
          onSharePost={(target) => setSharingPost(target)}
          onPostUpdated={(updated) => setPost(updated)}
          onOpenProfile={onOpenProfile}
          pushToast={pushToast}
          onClose={() => ctrl.setLightboxState(null)}
        />
      ) : null}

      <ConfirmDialog
        dialog={ctrl.confirmDialog}
        isWorking={ctrl.isConfirmWorking}
        onCancel={() => ctrl.setConfirmDialog(null)}
        onConfirm={ctrl.executeConfirmDialog}
      />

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
    </section>
  )
}
