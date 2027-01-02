import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAutoTour } from '../../features/tutorial'
import type { AuthUser } from '../../services/api/authApi'
import type { ContactUser } from '../../types'
import {
  blockUserById,
  fetchProfile,
  fetchPublicProfile,
  hasAuthUserProfileChanged,
  reportUser,
  unblockUserById,
  updateProfile,
  uploadAvatar,
  uploadCover,
  type ProfilePayload,
} from '../../services/api/userApi'
import {
  acceptFriendRequest,
  cancelFriendRequest,
  sendFriendRequest,
  unfriend,
} from '../../services/api/contactApi'
import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'
import { timelineApi } from '../../services/api/timelineApi'
import type {
  FollowStats,
  PostLocation,
  PostPrivacy,
  PostReactionType,
  PostTagDraft,
  TimelinePost,
} from '../../types/timeline'
import { PROFILE_LIMITS, validateImageFile } from '../../utils/profileValidation'
import { buildProfileSlug, matchesProfileSlug } from '../../utils/profileSlug'
import { copyTextWithFallback } from '../../utils/postShare'
import { toAppPath } from '../../services/core/appRoutes'

export type TabType = 'timeline' | 'about' | 'media' | 'friends' | 'followers'

const POSTS_PAGE_SIZE = 20

function matchesProfileIdentifier(user: AuthUser | null | undefined, identifier?: string | null): boolean {
  return matchesProfileSlug(user, identifier)
}

type UseProfilePageControllerParams = {
  currentUser: AuthUser | null
  routeProfileId?: string | null
  targetUser?: ContactUser | AuthUser | null
  onUserChange: (user: AuthUser) => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
}

export function useProfilePageController({
  currentUser,
  routeProfileId,
  targetUser,
  onUserChange,
  pushToast,
}: UseProfilePageControllerParams) {
  const { t } = useTranslation('profile')

  const isOwnProfile =
    (!targetUser && !routeProfileId) ||
    (targetUser
      ? String(targetUser.id) === String(currentUser?.id)
      : matchesProfileIdentifier(currentUser, routeProfileId))

  const [loadedPublicProfile, setLoadedPublicProfile] = useState<(AuthUser & Record<string, any>) | null>(null)
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null)
  const [isProfileLoading, setIsProfileLoading] = useState<boolean>(false)

  const displayUser = isOwnProfile
    ? currentUser
    : profileLoadError
      ? null
      : (loadedPublicProfile || targetUser)
  useAutoTour('profile', isOwnProfile && Boolean(displayUser), currentUser?.id)

  const [activeTab, setActiveTab] = useState<TabType>('timeline')
  const [followersSubTab, setFollowersSubTab] = useState<'followers' | 'following'>('followers')
  const [isEditingAbout, setIsEditingAbout] = useState(false)

  const [coverUrl, setCoverUrl] = useState<string | null>(null)
  const [isUploadingCover, setIsUploadingCover] = useState(false)
  const currentUserRef = useRef(currentUser)
  currentUserRef.current = currentUser
  const onUserChangeRef = useRef(onUserChange)
  onUserChangeRef.current = onUserChange
  const targetUserRef = useRef(targetUser)
  targetUserRef.current = targetUser
  const profileViewportRef = useRef<HTMLDivElement | null>(null)
  const cropObjectUrlRef = useRef<string | null>(null)

  const [cropImageSrc, setCropImageSrc] = useState<string | null>(null)
  const [isAvatarUploading, setIsAvatarUploading] = useState(false)

  const [posts, setPosts] = useState<TimelinePost[]>([])
  const [postsTotal, setPostsTotal] = useState(0)
  const [postsHasMore, setPostsHasMore] = useState(false)
  const [isPostsLoading, setIsPostsLoading] = useState(false)
  const loadedPostsOffsetRef = useRef(0)
  const [isLoadingMorePosts, setIsLoadingMorePosts] = useState(false)
  const [postsLoadMoreError, setPostsLoadMoreError] = useState<string | null>(null)

  const [friends, setFriends] = useState<ContactUser[]>([])
  const [isFriendsLoading, setIsFriendsLoading] = useState(false)
  const [followers, setFollowers] = useState<ContactUser[]>([])
  const [following, setFollowing] = useState<ContactUser[]>([])
  const [isFollowersLoading, setIsFollowersLoading] = useState(false)

  const [followStats, setFollowStats] = useState<FollowStats>({
    followersCount: 0,
    followingCount: 0,
    isFollowing: false,
  })
  const [isFollowLoading, setIsFollowLoading] = useState(false)
  const [friendshipStatus, setFriendshipStatus] = useState<string>(
    targetUser && 'friendshipStatus' in targetUser ? targetUser.friendshipStatus : 'none',
  )
  const [requestDirection, setRequestDirection] = useState<'incoming' | 'outgoing' | null>(null)
  const [contactId, setContactId] = useState<string | null>(
    targetUser && 'contactId' in targetUser ? (targetUser.contactId ?? null) : null,
  )

  const [isFriendLoading, setIsFriendLoading] = useState(false)
  const [isSavingProfile, setIsSavingProfile] = useState(false)
  const [isReportModalOpen, setIsReportModalOpen] = useState(false)
  const [hasOpenedReportModal, setHasOpenedReportModal] = useState(false)
  const [isQrModalOpen, setIsQrModalOpen] = useState(false)
  const [hasOpenedQrModal, setHasOpenedQrModal] = useState(false)
  const [sharingPost, setSharingPost] = useState<TimelinePost | null>(null)
  const [hasOpenedShareModal, setHasOpenedShareModal] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [isConfirmWorking, setIsConfirmWorking] = useState(false)

  useEffect(() => {
    if (isReportModalOpen) setHasOpenedReportModal(true)
  }, [isReportModalOpen])

  useEffect(() => {
    if (isQrModalOpen) setHasOpenedQrModal(true)
  }, [isQrModalOpen])

  useEffect(() => {
    return () => {
      if (cropObjectUrlRef.current) {
        URL.revokeObjectURL(cropObjectUrlRef.current)
        cropObjectUrlRef.current = null
      }
    }
  }, [])

  const publicLookupKey = isOwnProfile
    ? null
    : (targetUser?.id ? String(targetUser.id) : (routeProfileId ? String(routeProfileId) : null))

  const targetUserId = isOwnProfile
    ? currentUser?.id
    : (loadedPublicProfile?.id || targetUser?.id || null)

  const refreshPublicProfile = useCallback(async (signal?: AbortSignal) => {
    if (isOwnProfile) {
      setLoadedPublicProfile(null)
      setProfileLoadError(null)
      setIsProfileLoading(false)
      setCoverUrl(currentUserRef.current?.coverUrl ?? null)
      setFriendshipStatus('none')
      setRequestDirection(null)
      setContactId(null)
      if (currentUser?.id) {
        try {
          const stats = await timelineApi.fetchFollowStats(currentUser.id, currentUser.id, { signal })
          if (!signal?.aborted) {
            setFollowStats(stats)
          }
        } catch {
          // Non-fatal
        }
      }
      return
    }

    if (!publicLookupKey) return
    setIsProfileLoading(true)
    setProfileLoadError(null)
    try {
      const { user } = await fetchPublicProfile(publicLookupKey, { signal })
      if (signal?.aborted) return
      setLoadedPublicProfile(user)
      setCoverUrl(user.coverUrl ?? null)
      const canonicalSlug = buildProfileSlug(user)
      if (canonicalSlug && window.location.pathname.startsWith('/profile/')) {
        const canonicalPath = toAppPath({ view: 'profile', profileUserId: canonicalSlug })
        if (window.location.pathname !== canonicalPath) {
          window.history.replaceState(null, '', `${canonicalPath}${window.location.search}${window.location.hash}`)
        }
      }
      setFriendshipStatus(user.friendshipStatus || 'none')
      setRequestDirection(user.requestDirection ?? null)
      setContactId(user.contactId ?? null)
      if (user.followStats) {
        setFollowStats(user.followStats)
      } else {
        setFollowStats({
          followersCount: Number(user.followersCount ?? 0),
          followingCount: Number(user.followingCount ?? 0),
          isFollowing: Boolean(user.isFollowing),
        })
      }
    } catch (err) {
      if (signal?.aborted) return
      setLoadedPublicProfile(null)
      setProfileLoadError(
        err instanceof Error
          ? err.message
          : t('profileNotFoundDesc', { defaultValue: 'Hồ sơ này không tồn tại, đã bị xóa hoặc bạn không có quyền xem.' }),
      )
    } finally {
      if (!signal?.aborted) {
        setIsProfileLoading(false)
      }
    }
  }, [isOwnProfile, currentUser?.id, publicLookupKey, t])

  useEffect(() => {
    if (isOwnProfile) {
      setCoverUrl(currentUser?.coverUrl ?? null)
    }
  }, [isOwnProfile, currentUser?.coverUrl])

  useEffect(() => {
    const controller = new AbortController()
    const currentTarget = targetUserRef.current
    setActiveTab('timeline')
    setIsEditingAbout(false)
    setLoadedPublicProfile(null)
    setPosts([])
    setFriends([])
    setFollowers([])
    setFollowing([])
    setFriendshipStatus(
      currentTarget && 'friendshipStatus' in currentTarget ? currentTarget.friendshipStatus : 'none',
    )
    setContactId(currentTarget && 'contactId' in currentTarget ? (currentTarget.contactId ?? null) : null)
    setRequestDirection(null)
    if (profileViewportRef.current) {
      profileViewportRef.current.scrollTop = 0
    }
    void refreshPublicProfile(controller.signal)
    return () => controller.abort()
  }, [publicLookupKey, isOwnProfile, refreshPublicProfile])

  useEffect(() => {
    if (!isOwnProfile || !currentUser?.id) return
    let cancelled = false

    fetchProfile()
      .then(({ user }) => {
        if (cancelled || !user) return
        setCoverUrl(user.coverUrl ?? null)
        const prev = currentUserRef.current
        if (prev && String(prev.id) === String(user.id) && hasAuthUserProfileChanged(prev, user)) {
          onUserChangeRef.current({ ...prev, ...user })
        }
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [isOwnProfile, currentUser?.id])

  const loadPosts = useCallback(async (signal?: AbortSignal) => {
    if (!targetUserId) return
    try {
      setIsPostsLoading(true)
      setPostsLoadMoreError(null)
      const page = await timelineApi.fetchUserPostsPage(targetUserId, {
        limit: POSTS_PAGE_SIZE,
        offset: 0,
        signal,
      })
      if (signal?.aborted) return
      let mergedPosts = page.posts
      loadedPostsOffsetRef.current = page.posts.length

      const deepLinkPostId =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('post')?.trim() || ''
          : ''
      if (deepLinkPostId && !mergedPosts.some((item) => item.id === deepLinkPostId)) {
        try {
          const singlePost = await timelineApi.fetchPostById(deepLinkPostId, signal)
          if (signal?.aborted) return
          const belongsToTarget =
            singlePost &&
            (String(singlePost.userId) === String(targetUserId) ||
              (singlePost.authorHandle &&
                routeProfileId &&
                singlePost.authorHandle.toLowerCase() === String(routeProfileId).toLowerCase()))
          if (belongsToTarget) {
            mergedPosts = [singlePost, ...mergedPosts.filter((item) => item.id !== singlePost.id)]
          }
        } catch {
          // Deep-linked post may be deleted, private, or belong to another user; ignore silently.
        }
      }

      setPosts(mergedPosts)
      setPostsTotal(page.total)
      setPostsHasMore(page.hasMore)
    } catch (err) {
      if (signal?.aborted) return
      setPosts([])
      setPostsTotal(0)
      setPostsHasMore(false)
      loadedPostsOffsetRef.current = 0
      if (!profileLoadError) {
        pushToast(
          err instanceof Error ? err.message : t('postCreateFailed', { defaultValue: 'Không thể tải bài viết' }),
          'error',
        )
      }
    } finally {
      if (!signal?.aborted) {
        setIsPostsLoading(false)
      }
    }
  }, [targetUserId, routeProfileId, profileLoadError, pushToast, t])

  useEffect(() => {
    const controller = new AbortController()
    void loadPosts(controller.signal)
    return () => controller.abort()
  }, [loadPosts])

  async function handleLoadMorePosts() {
    if (!targetUserId || isLoadingMorePosts || !postsHasMore) return
    try {
      setIsLoadingMorePosts(true)
      setPostsLoadMoreError(null)
      const page = await timelineApi.fetchUserPostsPage(targetUserId, {
        limit: POSTS_PAGE_SIZE,
        offset: loadedPostsOffsetRef.current || posts.length,
      })
      loadedPostsOffsetRef.current = (loadedPostsOffsetRef.current || 0) + page.posts.length
      setPosts((prev) => {
        const existing = new Set(prev.map((p) => p.id))
        const next = page.posts.filter((p) => !existing.has(p.id))
        return [...prev, ...next]
      })
      setPostsTotal(page.total)
      setPostsHasMore(page.hasMore)
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('loadMorePostsFailed', { defaultValue: 'Không thể tải thêm bài viết. Vui lòng thử lại.' })
      setPostsLoadMoreError(msg)
      pushToast(msg, 'error')
    } finally {
      setIsLoadingMorePosts(false)
    }
  }

  const loadFriends = useCallback(async (signal?: AbortSignal) => {
    if (!targetUserId) return
    try {
      setIsFriendsLoading(true)
      const list = await timelineApi.fetchUserFriends(targetUserId, { signal })
      if (signal?.aborted) return
      setFriends(list)
    } catch {
      if (signal?.aborted) return
      setFriends([])
    } finally {
      if (!signal?.aborted) {
        setIsFriendsLoading(false)
      }
    }
  }, [targetUserId])

  useEffect(() => {
    const controller = new AbortController()
    void loadFriends(controller.signal)
    return () => controller.abort()
  }, [loadFriends])

  const loadFollowersAndFollowing = useCallback(async (signal?: AbortSignal) => {
    if (!targetUserId) return
    try {
      setIsFollowersLoading(true)
      const [fList, fgList] = await Promise.all([
        timelineApi.fetchFollowersList(targetUserId, { signal }),
        timelineApi.fetchFollowingList(targetUserId, { signal }),
      ])
      if (signal?.aborted) return
      setFollowers(fList)
      setFollowing(fgList)
    } catch {
      if (signal?.aborted) return
      setFollowers([])
      setFollowing([])
    } finally {
      if (!signal?.aborted) {
        setIsFollowersLoading(false)
      }
    }
  }, [targetUserId])

  useEffect(() => {
    const controller = new AbortController()
    void loadFollowersAndFollowing(controller.signal)
    return () => controller.abort()
  }, [loadFollowersAndFollowing])

  async function handleCoverChange(file: File) {
    if (!currentUser) return

    const validation = validateImageFile(
      file,
      {
        maxSizeBytes: PROFILE_LIMITS.MAX_COVER_SIZE,
        label: t('coverPhotoLabel', { defaultValue: 'ảnh bìa' }),
      },
      t,
    )
    if (!validation.isValid) {
      pushToast(
        validation.error || t('errors.invalidImage', { defaultValue: 'Ảnh không hợp lệ' }),
        'error',
      )
      return
    }

    try {
      setIsUploadingCover(true)
      const res = await uploadCover(file)
      const newUrl = res.coverUrl || res.user?.coverUrl || ''
      setCoverUrl(newUrl || null)
      onUserChange(
        res.user
          ? { ...currentUser, ...res.user, coverUrl: newUrl || res.user.coverUrl || null }
          : { ...currentUser, coverUrl: newUrl || null },
      )
      pushToast(t('coverUpdated'), 'info')
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('coverUpdateFailed'),
        'error',
      )
    } finally {
      setIsUploadingCover(false)
    }
  }

  function handleAvatarSelect(file: File) {
    const validation = validateImageFile(
      file,
      {
        maxSizeBytes: PROFILE_LIMITS.MAX_AVATAR_SIZE,
        label: t('avatarPhotoLabel'),
      },
      t,
    )
    if (!validation.isValid) {
      pushToast(validation.error || t('errors.invalidImage'), 'error')
      return
    }

    if (file.type === 'image/gif') {
      setIsAvatarUploading(true)
      uploadAvatar(file)
        .then((res) => {
          onUserChange(res.user)
          pushToast(t('avatarUpdated'), 'info')
        })
        .catch((err) => {
          pushToast(err instanceof Error ? err.message : t('avatarUpdateFailed'), 'error')
        })
        .finally(() => setIsAvatarUploading(false))
      return
    }

    if (cropObjectUrlRef.current) {
      URL.revokeObjectURL(cropObjectUrlRef.current)
      cropObjectUrlRef.current = null
    }
    const objectUrl = URL.createObjectURL(file)
    cropObjectUrlRef.current = objectUrl
    setCropImageSrc(objectUrl)
  }

  function clearCropImageSrc() {
    if (cropObjectUrlRef.current) {
      URL.revokeObjectURL(cropObjectUrlRef.current)
      cropObjectUrlRef.current = null
    }
    setCropImageSrc(null)
  }

  async function handleCroppedAvatar(croppedBlob: Blob) {
    clearCropImageSrc()
    const mime = croppedBlob.type || 'image/jpeg'
    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
    const file = new File([croppedBlob], `avatar.${ext}`, { type: mime })
    try {
      setIsAvatarUploading(true)
      const response = await uploadAvatar(file)
      onUserChange(response.user)
      pushToast(t('avatarUpdated'), 'info')
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('avatarUpdateFailed'), 'error')
    } finally {
      setIsAvatarUploading(false)
    }
  }

  async function handleCreatePost(payload: {
    content: string
    mediaUrls: string[]
    files?: File[]
    privacy: PostPrivacy
    location?: PostLocation | null
    tags?: PostTagDraft[]
  }) {
    if (!currentUser) return
    try {
      const newPost = await timelineApi.createPost(currentUser, payload)
      setPosts((prev) => [newPost, ...prev])
      setPostsTotal((prev) => prev + 1)
      pushToast(t('postCreated'), 'info')
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('postCreateFailed'), 'error')
      throw err
    }
  }

  async function handleDeletePost(postId: string) {
    if (!currentUser) return
    try {
      await timelineApi.deletePost(postId, currentUser.id)
      setPosts((prev) => prev.filter((p) => p.id !== postId))
      setPostsTotal((prev) => Math.max(0, prev - 1))
      pushToast(t('postDeleted'), 'info')
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('postUpdateFailed', { defaultValue: 'Không thể xóa bài viết' }),
        'error',
      )
    }
  }

  async function handleUpdatePost(
    postId: string,
    updates: {
      content: string
      privacy: PostPrivacy
      mediaUrls: string[]
      newFiles?: File[]
      location?: PostLocation | null
      tags?: PostTagDraft[]
    },
  ) {
    if (!currentUser) return
    try {
      const updatedPost = await timelineApi.updatePost(postId, currentUser.id, updates)
      setPosts((prev) => prev.map((p) => (p.id === postId ? updatedPost : p)))
      pushToast(t('postUpdated', { defaultValue: 'Đã cập nhật bài viết' }), 'info')
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : t('postUpdateFailed', { defaultValue: 'Không thể cập nhật bài viết' }),
        'error',
      )
      throw err
    }
  }

  async function handleToggleSavePost(postId: string) {
    if (!currentUser) return
    try {
      const res = await timelineApi.toggleSavePost(postId)
      setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, isSaved: res.saved } : p)))
      pushToast(
        res.saved
          ? t('postSavedSuccess', { defaultValue: 'Đã lưu bài viết' })
          : t('postUnsavedSuccess', { defaultValue: 'Đã bỏ lưu bài viết' }),
        'info',
      )
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('postSaveFailed', { defaultValue: 'Không thể lưu bài viết' }),
        'error',
      )
    }
  }

  function handleSharePost(post: TimelinePost): boolean {
    setHasOpenedShareModal(true)
    setSharingPost(post)
    return false
  }

  async function handleToggleReaction(postId: string, type: PostReactionType) {
    if (!currentUser) return
    try {
      const updatedPost = await timelineApi.toggleReaction(postId, currentUser, type)
      setPosts((prev) => prev.map((p) => (p.id === postId ? updatedPost : p)))
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('postUpdateFailed', { defaultValue: 'Không thể thả cảm xúc' }),
        'error',
      )
    }
  }

  async function handleAddComment(postId: string, content: string) {
    if (!currentUser) return
    try {
      const newComment = await timelineApi.addComment(postId, currentUser, content)
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, comments: [...p.comments, newComment] } : p)),
      )
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('postUpdateFailed', { defaultValue: 'Không thể gửi bình luận' }),
        'error',
      )
      throw err
    }
  }

  async function handleUpdateComment(postId: string, commentId: string, content: string) {
    try {
      const updated = await timelineApi.updateComment(postId, commentId, content)
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                comments: p.comments.map((c) => (c.id === commentId ? { ...c, ...updated } : c)),
              }
            : p,
        ),
      )
      pushToast(t('commentUpdated', { defaultValue: 'Đã cập nhật bình luận' }), 'info')
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('postUpdateFailed', { defaultValue: 'Không thể cập nhật bình luận' }),
        'error',
      )
      throw err
    }
  }

  async function handleDeleteComment(postId: string, commentId: string) {
    try {
      await timelineApi.deleteComment(postId, commentId)
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, comments: p.comments.filter((c) => c.id !== commentId) }
            : p,
        ),
      )
      pushToast(t('commentDeleted', { defaultValue: 'Đã xóa bình luận' }), 'info')
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('postUpdateFailed', { defaultValue: 'Không thể xóa bình luận' }),
        'error',
      )
    }
  }

  useEffect(() => {
    const targetId = displayUser?.id ? String(displayUser.id) : ''
    if (!targetId) return
    const handleFollowChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string; isFollowing?: boolean }>).detail
      if (!detail?.userId || String(detail.userId) !== targetId || typeof detail.isFollowing !== 'boolean') return
      setFollowStats((prev) => {
        if (prev.isFollowing === detail.isFollowing) return prev
        return {
          ...prev,
          isFollowing: detail.isFollowing as boolean,
          followersCount: Math.max(0, prev.followersCount + (detail.isFollowing ? 1 : -1)),
        }
      })
    }
    window.addEventListener('social:follow-changed', handleFollowChanged)
    return () => window.removeEventListener('social:follow-changed', handleFollowChanged)
  }, [displayUser?.id])

  async function handleToggleFollow() {
    if (!currentUser || !displayUser) return
    try {
      setIsFollowLoading(true)
      const res = await timelineApi.toggleFollowUser(displayUser.id, currentUser.id)
      setFollowStats(res.stats)
      window.dispatchEvent(
        new CustomEvent('social:follow-changed', {
          detail: { userId: String(displayUser.id), isFollowing: res.isFollowing },
        }),
      )
      if (res.isFollowing) {
        pushToast(
          t('followedSuccess', {
            name: displayUser.fullName,
            defaultValue: `Đã theo dõi ${displayUser.fullName}`,
          }),
          'info',
        )
      } else {
        pushToast(
          t('unfollowedSuccess', {
            name: displayUser.fullName,
            defaultValue: `Đã bỏ theo dõi ${displayUser.fullName}`,
          }),
          'info',
        )
      }
      loadFollowersAndFollowing()
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('friendActionError'), 'error')
    } finally {
      setIsFollowLoading(false)
    }
  }

  async function handleFriendAction() {
    if (!displayUser || isFriendLoading) return

    if (friendshipStatus === 'accepted') {
      if (!contactId) {
        pushToast(t('friendActionError'), 'error')
        return
      }
      setConfirmDialog({
        title: t('friendStatusAccepted', { defaultValue: 'Hủy kết bạn' }),
        description: t('unfriendConfirm', {
          name: displayUser.fullName,
          defaultValue: `Bạn có chắc chắn muốn hủy kết bạn với ${displayUser.fullName} không?`,
        }),
        confirmLabel: t('friendStatusAccepted', { defaultValue: 'Hủy kết bạn' }),
        cancelLabel: t('cancel', { defaultValue: 'Hủy' }),
        tone: 'danger',
        onConfirm: async () => {
          try {
            setIsFriendLoading(true)
            await unfriend(contactId)
            setFriendshipStatus('none')
            setRequestDirection(null)
            setContactId(null)
            pushToast(t('unfriendSuccess', { defaultValue: 'Đã hủy kết bạn.' }), 'info')
            loadFriends()
            loadPosts()
          } catch (err) {
            pushToast(err instanceof Error ? err.message : t('friendActionError'), 'error')
          } finally {
            setIsFriendLoading(false)
          }
        },
      })
      return
    }

    try {
      setIsFriendLoading(true)
      if (friendshipStatus === 'none') {
        await sendFriendRequest(displayUser.id)
        setFriendshipStatus('pending')
        setRequestDirection('outgoing')
        pushToast(t('friendRequestSent'), 'info')
        await refreshPublicProfile()
      } else if (friendshipStatus === 'pending' && requestDirection === 'incoming') {
        if (!contactId) {
          pushToast(t('friendActionError'), 'error')
          return
        }
        await acceptFriendRequest(contactId)
        setFriendshipStatus('accepted')
        setRequestDirection(null)
        pushToast(t('friendStatusAccepted', { defaultValue: 'Đã chấp nhận lời mời kết bạn' }), 'info')
        loadFriends()
        loadPosts()
      } else if (friendshipStatus === 'pending') {
        if (!contactId) {
          pushToast(t('friendActionError'), 'error')
          return
        }
        await cancelFriendRequest(contactId)
        setFriendshipStatus('none')
        setRequestDirection(null)
        setContactId(null)
        pushToast(t('friendRequestCancelled'), 'info')
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('friendActionError'), 'error')
    } finally {
      setIsFriendLoading(false)
    }
  }

  function handleCopyProfileLink(): Promise<boolean> {
    if (!displayUser) return Promise.resolve(false)
    const slug = buildProfileSlug(displayUser)
    const link = `${window.location.origin}/profile/${encodeURIComponent(slug)}`
    return copyTextWithFallback(link).then((copied) => {
      if (copied) {
        pushToast(t('copyLinkSuccess', { defaultValue: 'Đã sao chép liên kết trang cá nhân' }), 'info')
      } else {
        pushToast(t('copyLinkFailed', { defaultValue: 'Không thể sao chép liên kết' }), 'error')
      }
      return copied
    })
  }

  function handleBlockUser() {
    if (!displayUser || !currentUser || isOwnProfile) return
    setConfirmDialog({
      title: t('blockUser', { defaultValue: 'Chặn người dùng' }),
      description: t('blockConfirm', {
        defaultValue:
          'Bạn có chắc chắn muốn chặn người dùng này không? Họ sẽ không thể gửi tin nhắn hoặc xem bài viết của bạn.',
      }),
      confirmLabel: t('blockUser', { defaultValue: 'Chặn người dùng' }),
      cancelLabel: t('cancel', { defaultValue: 'Hủy' }),
      tone: 'danger',
      onConfirm: async () => {
        try {
          await blockUserById(displayUser.id)
          setFriendshipStatus('blocked')
          setRequestDirection(null)
          setPosts([])
          setFriends([])
          pushToast(t('blockSuccess', { defaultValue: 'Đã chặn người dùng thành công.' }), 'info')
        } catch (err) {
          pushToast(
            err instanceof Error
              ? err.message
              : t('blockFailed', { defaultValue: 'Không thể chặn người dùng' }),
            'error',
          )
        }
      },
    })
  }

  async function handleUnblockUser() {
    if (!displayUser || !currentUser || isOwnProfile) return
    try {
      const res = await unblockUserById(displayUser.id)
      setFriendshipStatus(res.friendshipStatus || 'none')
      pushToast(t('unblockSuccess', { defaultValue: 'Đã bỏ chặn người dùng.' }), 'info')
      await refreshPublicProfile()
      loadPosts()
      loadFriends()
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('blockFailed', { defaultValue: 'Không thể bỏ chặn người dùng' }),
        'error',
      )
    }
  }

  async function handleReportSubmit(reason: string, notes: string) {
    if (!displayUser || isOwnProfile) return
    try {
      const response = await reportUser(String(displayUser.id), { reason, notes })
      pushToast(
        response?.message ||
          t('reportSuccess', {
            defaultValue: 'Cảm ơn bạn, báo cáo đã được gửi tới đội ngũ quản trị viên.',
          }),
        'info',
      )
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : t('reportFailed', { defaultValue: 'Không thể gửi báo cáo người dùng' }),
        'error',
      )
      throw err
    }
  }

  async function handleSaveProfile(payload: ProfilePayload) {
    try {
      setIsSavingProfile(true)
      const res = await updateProfile(payload)
      onUserChange(res.user)
      pushToast(t('profileSaved'), 'info')
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('profileSaveFailed'), 'error')
      throw err
    } finally {
      setIsSavingProfile(false)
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

  return {
    t,
    isOwnProfile,
    profileLoadError,
    isProfileLoading,
    displayUser,
    activeTab,
    setActiveTab,
    followersSubTab,
    setFollowersSubTab,
    isEditingAbout,
    setIsEditingAbout,
    coverUrl,
    isUploadingCover,
    profileViewportRef,
    cropImageSrc,
    isAvatarUploading,
    posts,
    postsTotal,
    postsHasMore,
    isPostsLoading,
    isLoadingMorePosts,
    postsLoadMoreError,
    friends,
    isFriendsLoading,
    followers,
    following,
    isFollowersLoading,
    followStats,
    isFollowLoading,
    friendshipStatus,
    requestDirection,
    isFriendLoading,
    isSavingProfile,
    isReportModalOpen,
    setIsReportModalOpen,
    hasOpenedReportModal,
    isQrModalOpen,
    setIsQrModalOpen,
    hasOpenedQrModal,
    sharingPost,
    setSharingPost,
    hasOpenedShareModal,
    confirmDialog,
    setConfirmDialog,
    isConfirmWorking,
    refreshPublicProfile,
    handleLoadMorePosts,
    loadFriends,
    loadFollowersAndFollowing,
    handleCoverChange,
    handleAvatarSelect,
    clearCropImageSrc,
    handleCroppedAvatar,
    handleCreatePost,
    handleDeletePost,
    handleUpdatePost,
    handleToggleSavePost,
    handleSharePost,
    handleToggleReaction,
    handleAddComment,
    handleUpdateComment,
    handleDeleteComment,
    handleToggleFollow,
    handleFriendAction,
    handleCopyProfileLink,
    handleBlockUser,
    handleUnblockUser,
    handleReportSubmit,
    handleSaveProfile,
    executeConfirmDialog,
  }
}
