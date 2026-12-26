import type { AuthUser } from './authApi'
import { apiFetch, requestJson } from './apiClient'
import i18n from '../../i18n'
import { localizeServerMessage } from '../../utils/localizeServerMessage'
import { fetchPublicProfile, uploadCover } from './userApi'
import type { ContactUser } from '../../types'
import type {
  TimelinePost,
  PostComment,
  PostCommentsPage,
  PostReactionType,
  FollowStats,
  CreatePostPayload,
  PostPrivacy,
} from '../../types/timeline'

export type PaginatedPostsResponse = {
  posts: TimelinePost[]
  total: number
  hasMore: boolean
}

export const timelineApi = {
  async fetchUserPosts(userId: string, params?: { limit?: number; offset?: number }): Promise<TimelinePost[]> {
    const res = await timelineApi.fetchUserPostsPage(userId, params)
    return res.posts
  },

  async fetchUserPostsPage(
    userId: string,
    params?: { limit?: number; offset?: number; signal?: AbortSignal },
  ): Promise<PaginatedPostsResponse> {
    const search = new URLSearchParams()
    if (params?.limit) search.set('limit', String(params.limit))
    if (params?.offset) search.set('offset', String(params.offset))
    const qs = search.toString() ? `?${search.toString()}` : ''
    return requestJson<PaginatedPostsResponse>(
      `/users/${encodeURIComponent(userId)}/posts${qs}`,
      { signal: params?.signal },
      i18n.t('api.error'),
    )
  },

  async fetchSocialFeed(params?: {
    filter?: 'all' | 'friends' | 'following' | 'saved'
    limit?: number
    offset?: number
    signal?: AbortSignal
  }): Promise<PaginatedPostsResponse & { filter?: string }> {
    const search = new URLSearchParams()
    if (params?.filter) search.set('filter', params.filter)
    if (params?.limit) search.set('limit', String(params.limit))
    if (params?.offset) search.set('offset', String(params.offset))
    const qs = search.toString() ? `?${search.toString()}` : ''
    return requestJson<PaginatedPostsResponse & { filter?: string }>(
      `/users/feed${qs}`,
      { signal: params?.signal },
      i18n.t('api.error'),
    )
  },

  async fetchPostById(postId: string, signal?: AbortSignal): Promise<TimelinePost> {
    const res = await requestJson<{ post: TimelinePost }>(
      `/users/posts/${encodeURIComponent(postId)}`,
      { signal },
      i18n.t('api.error'),
    )
    return res.post
  },

  async createPost(_user: AuthUser, payload: CreatePostPayload): Promise<TimelinePost> {
    const formData = new FormData()
    formData.append('content', payload.content || '')
    formData.append('privacy', payload.privacy || 'public')
    if (Array.isArray(payload.files)) {
      payload.files.forEach((file) => {
        formData.append('media', file)
      })
    }

    const response = await apiFetch('/users/me/posts', {
      method: 'POST',
      body: formData,
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      throw new Error(localizeServerMessage(data?.message) || i18n.t('profile.postCreateFailed', { defaultValue: 'Không thể đăng bài viết!' }))
    }
    return data.post as TimelinePost
  },

  async deletePost(postId: string, _userId?: string): Promise<boolean> {
    await requestJson<{ success: boolean }>(
      `/users/posts/${encodeURIComponent(postId)}`,
      { method: 'DELETE' },
      i18n.t('api.error'),
    )
    return true
  },

  async updatePost(
    postId: string,
    _userId: string,
    updates: { content?: string; privacy?: PostPrivacy; mediaUrls?: string[]; newFiles?: File[] },
  ): Promise<TimelinePost> {
    if (Array.isArray(updates.newFiles) && updates.newFiles.length > 0) {
      const formData = new FormData()
      if (updates.content !== undefined) formData.append('content', updates.content)
      if (updates.privacy !== undefined) formData.append('privacy', updates.privacy)
      if (Array.isArray(updates.mediaUrls)) {
        formData.append('keepMediaUrls', JSON.stringify(updates.mediaUrls))
      }
      updates.newFiles.forEach((file) => {
        formData.append('media', file)
      })
      const response = await apiFetch(`/users/posts/${encodeURIComponent(postId)}`, {
        method: 'PATCH',
        body: formData,
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(localizeServerMessage(data?.message) || i18n.t('profile.postUpdateFailed', { defaultValue: 'Không thể cập nhật bài viết!' }))
      }
      return data.post as TimelinePost
    }

    const res = await requestJson<{ post: TimelinePost }>(
      `/users/posts/${encodeURIComponent(postId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          content: updates.content,
          privacy: updates.privacy,
          mediaUrls: updates.mediaUrls,
        }),
      },
      i18n.t('api.postUpdateErr', { defaultValue: 'Không thể cập nhật bài viết!' }),
    )
    return res.post
  },

  async toggleSavePost(postId: string): Promise<{ saved: boolean; postId: string }> {
    return requestJson<{ saved: boolean; postId: string }>(
      `/users/posts/${encodeURIComponent(postId)}/save`,
      { method: 'POST' },
      i18n.t('api.postSaveErr', { defaultValue: 'Không thể lưu bài viết!' }),
    )
  },

  async fetchSavedPostsPage(
    params?: { limit?: number; offset?: number },
  ): Promise<PaginatedPostsResponse> {
    const search = new URLSearchParams()
    if (params?.limit) search.set('limit', String(params.limit))
    if (params?.offset) search.set('offset', String(params.offset))
    const qs = search.toString() ? `?${search.toString()}` : ''
    return requestJson<PaginatedPostsResponse>(
      `/users/me/saved-posts${qs}`,
      {},
      i18n.t('api.savedPostsLoadErr', { defaultValue: 'Không thể tải danh sách bài viết đã lưu!' }),
    )
  },

  async toggleReaction(
    postId: string,
    _user: AuthUser,
    type: PostReactionType = 'like',
  ): Promise<TimelinePost> {
    const res = await requestJson<{ post: TimelinePost }>(
      `/users/posts/${encodeURIComponent(postId)}/react`,
      {
        method: 'POST',
        body: JSON.stringify({ type }),
      },
      i18n.t('api.reactionSubmitErr', { defaultValue: 'Không thể gửi tương tác!' }),
    )
    return res.post
  },

  async fetchPostComments(
    postId: string,
    options: { parentId?: string | null; cursor?: string | null; limit?: number } = {},
  ): Promise<PostCommentsPage> {
    const params = new URLSearchParams()
    if (options.parentId) params.set('parentId', options.parentId)
    if (options.cursor) params.set('cursor', options.cursor)
    if (options.limit) params.set('limit', String(options.limit))
    const qs = params.toString()
    return requestJson<PostCommentsPage>(
      `/users/posts/${encodeURIComponent(postId)}/comments${qs ? `?${qs}` : ''}`,
      {},
      i18n.t('api.commentsLoadErr', { defaultValue: 'Không thể tải bình luận!' }),
    )
  },

  async addComment(
    postId: string,
    _user: AuthUser,
    content: string,
    parentCommentId?: string | null,
  ): Promise<PostComment> {
    const res = await requestJson<{ comment: PostComment }>(
      `/users/posts/${encodeURIComponent(postId)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({
          content,
          ...(parentCommentId ? { parentCommentId } : {}),
        }),
      },
      i18n.t('api.commentSubmitErr', { defaultValue: 'Không thể gửi bình luận!' }),
    )
    return res.comment
  },

  async addThreadedComment(
    postId: string,
    payload: { content: string; parentCommentId?: string | null },
  ): Promise<{
    comment: PostComment
    totalCount: number
    parentCommentId: string | null
    parentDirectReplyCount: number | null
  }> {
    return requestJson(
      `/users/posts/${encodeURIComponent(postId)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({
          content: payload.content,
          ...(payload.parentCommentId ? { parentCommentId: payload.parentCommentId } : {}),
        }),
      },
      i18n.t('api.commentSubmitErr', { defaultValue: 'Không thể gửi bình luận!' }),
    )
  },

  async togglePostCommentLike(
    postId: string,
    commentId: string,
  ): Promise<{ commentId: string; likedByMe: boolean; likesCount: number }> {
    return requestJson(
      `/users/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/like`,
      { method: 'POST' },
      i18n.t('api.commentLikeErr', { defaultValue: 'Không thể cập nhật lượt thích!' }),
    )
  },

  async updateComment(postId: string, commentId: string, content: string): Promise<PostComment> {
    const res = await requestJson<{ comment: PostComment }>(
      `/users/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ content }),
      },
      i18n.t('api.commentUpdateErr', { defaultValue: 'Không thể cập nhật bình luận!' }),
    )
    return res.comment
  },

  async deleteComment(postId: string, commentId: string): Promise<boolean> {
    await requestJson<{ success: boolean }>(
      `/users/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
      i18n.t('api.commentDeleteErr', { defaultValue: 'Không thể xóa bình luận!' }),
    )
    return true
  },

  async deleteThreadedComment(
    postId: string,
    commentId: string,
  ): Promise<{
    success: boolean
    deletedCommentIds: string[]
    parentCommentId: string | null
    parentDirectReplyCount: number | null
    totalCount: number
  }> {
    return requestJson(
      `/users/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
      i18n.t('api.commentDeleteErr', { defaultValue: 'Không thể xóa bình luận!' }),
    )
  },

  async fetchFollowStats(
    targetUserId: string,
    _currentUserId?: string,
    options?: { signal?: AbortSignal },
  ): Promise<FollowStats> {
    return requestJson<FollowStats>(
      `/users/${encodeURIComponent(targetUserId)}/follow-stats`,
      { signal: options?.signal },
      i18n.t('api.followStatsLoadErr', { defaultValue: 'Không thể tải thống kê theo dõi!' }),
    )
  },

  async toggleFollowUser(
    targetUserId: string,
    _currentUserId?: string,
  ): Promise<{ isFollowing: boolean; stats: FollowStats }> {
    return requestJson<{ isFollowing: boolean; stats: FollowStats }>(
      `/users/${encodeURIComponent(targetUserId)}/follow`,
      { method: 'POST' },
      i18n.t('api.followUpdateErr', { defaultValue: 'Không thể cập nhật trạng thái theo dõi!' }),
    )
  },

  async fetchFollowersList(userId: string, options?: { signal?: AbortSignal }): Promise<ContactUser[]> {
    const res = await requestJson<{ users: ContactUser[] }>(
      `/users/${encodeURIComponent(userId)}/followers`,
      { signal: options?.signal },
      i18n.t('api.followersLoadErr', { defaultValue: 'Không thể tải danh sách người theo dõi!' }),
    )
    return res.users || []
  },

  async fetchFollowingList(userId: string, options?: { signal?: AbortSignal }): Promise<ContactUser[]> {
    const res = await requestJson<{ users: ContactUser[] }>(
      `/users/${encodeURIComponent(userId)}/following`,
      { signal: options?.signal },
      i18n.t('api.followingLoadErr', { defaultValue: 'Không thể tải danh sách đang theo dõi!' }),
    )
    return res.users || []
  },

  async fetchUserFriends(userId: string, options?: { signal?: AbortSignal }): Promise<ContactUser[]> {
    const res = await requestJson<{ friends: ContactUser[] }>(
      `/users/${encodeURIComponent(userId)}/friends`,
      { signal: options?.signal },
      i18n.t('api.friendsLoadErr', { defaultValue: 'Không thể tải danh sách bạn bè!' }),
    )
    return res.friends || []
  },

  async uploadCoverPhoto(file: File, _userId?: string): Promise<string> {
    const res = await uploadCover(file)
    return res.coverUrl || res.user?.coverUrl || ''
  },

  async getCoverPhoto(userId: string): Promise<string | null> {
    try {
      const res = await fetchPublicProfile(userId)
      return res.user?.coverUrl || null
    } catch {
      return null
    }
  },
}
