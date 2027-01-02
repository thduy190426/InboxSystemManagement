import type { AuthUser } from './authApi'
import { apiFetch, requestJson } from './apiClient'
import i18n from '../../i18n'
import { localizeServerMessage } from '../../utils/localizeServerMessage'
import type { ContactUser } from '../../types'
import type {
  TimelinePost,
  PostComment,
  PostCommentsPage,
  PostLocation,
  PostMediaComment,
  PostMediaInteractionsResponse,
  PostMediaReactionResponse,
  PostMediaSummaryResponse,
  PostReactionType,
  PostReactionsPage,
  PostTagDraft,
  PlacesSearchResponse,
  TaggableUser,
  TaggedPostsPage,
  FollowStats,
  CreatePostPayload,
  PostPrivacy,
} from '../../types/timeline'
import { serializeTagsForSubmit } from '../../utils/postTagsAndLocation'

export type PaginatedPostsResponse = {
  posts: TimelinePost[]
  total: number
  hasMore: boolean
  nextCursor?: string | null
}

export class TimelineApiError extends Error {
  status: number
  code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'TimelineApiError'
    this.status = status
    this.code = code
  }
}

async function requestTimelineJson<T>(
  path: string,
  options: RequestInit,
  fallbackMessage: string,
): Promise<T> {
  const response = await apiFetch(path, options)
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const msg = localizeServerMessage(data?.message) || fallbackMessage
    throw new TimelineApiError(msg, response.status, typeof data?.code === 'string' ? data.code : undefined)
  }
  return data as T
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
    cursor?: string | null
    signal?: AbortSignal
  }): Promise<PaginatedPostsResponse & { filter?: string }> {
    const search = new URLSearchParams()
    if (params?.filter) search.set('filter', params.filter)
    if (params?.limit) search.set('limit', String(params.limit))
    if (params?.cursor) {
      search.set('cursor', params.cursor)
    } else if (params?.offset) {
      search.set('offset', String(params.offset))
    }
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
    if (payload.location !== undefined) {
      formData.append('location', payload.location ? JSON.stringify(payload.location) : '')
    }
    if (Array.isArray(payload.tags)) {
      formData.append('tags', JSON.stringify(serializeTagsForSubmit(payload.tags)))
    }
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
      throw new Error(localizeServerMessage(data?.message) || i18n.t('profile.postCreateFailed', { defaultValue: 'Không thể đăng bài viết' }))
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
    updates: {
      content?: string
      privacy?: PostPrivacy
      mediaUrls?: string[]
      newFiles?: File[]
      location?: PostLocation | null
      tags?: PostTagDraft[]
    },
  ): Promise<TimelinePost> {
    if (Array.isArray(updates.newFiles) && updates.newFiles.length > 0) {
      const formData = new FormData()
      if (updates.content !== undefined) formData.append('content', updates.content)
      if (updates.privacy !== undefined) formData.append('privacy', updates.privacy)
      if (Array.isArray(updates.mediaUrls)) {
        formData.append('keepMediaUrls', JSON.stringify(updates.mediaUrls))
      }
      if (updates.location !== undefined) {
        formData.append('location', updates.location ? JSON.stringify(updates.location) : '')
      }
      if (Array.isArray(updates.tags)) {
        formData.append('tags', JSON.stringify(serializeTagsForSubmit(updates.tags)))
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
        throw new Error(localizeServerMessage(data?.message) || i18n.t('profile.postUpdateFailed', { defaultValue: 'Không thể cập nhật bài viết' }))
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
          ...(updates.location !== undefined ? { location: updates.location } : {}),
          ...(Array.isArray(updates.tags) ? { tags: serializeTagsForSubmit(updates.tags) } : {}),
        }),
      },
      i18n.t('api.postUpdateErr', { defaultValue: 'Không thể cập nhật bài viết' }),
    )
    return res.post
  },

  async searchTaggableUsers(
    query: string,
    options?: { limit?: number; signal?: AbortSignal },
  ): Promise<TaggableUser[]> {
    const search = new URLSearchParams()
    if (query.trim()) search.set('q', query.trim())
    if (options?.limit) search.set('limit', String(options.limit))
    const qs = search.toString() ? `?${search.toString()}` : ''
    const res = await requestJson<{ users: TaggableUser[] }>(
      `/users/taggable${qs}`,
      { signal: options?.signal },
      i18n.t('api.error'),
    )
    return Array.isArray(res.users) ? res.users : []
  },

  async searchPlaces(params: {
    q?: string
    lat?: number | null
    lng?: number | null
    lang?: string
    signal?: AbortSignal
  }): Promise<PlacesSearchResponse> {
    const search = new URLSearchParams()
    if (params.q && params.q.trim()) search.set('q', params.q.trim())
    if (typeof params.lat === 'number' && typeof params.lng === 'number') {
      search.set('lat', String(params.lat))
      search.set('lng', String(params.lng))
    }
    if (params.lang) search.set('lang', params.lang)
    const qs = search.toString() ? `?${search.toString()}` : ''
    return requestJson<PlacesSearchResponse>(
      `/users/places/search${qs}`,
      { signal: params.signal },
      i18n.t('api.error'),
    )
  },

  async fetchMyTaggedPosts(params?: {
    status?: 'all' | 'pending' | 'approved' | 'hidden'
    limit?: number
    offset?: number
    signal?: AbortSignal
  }): Promise<TaggedPostsPage> {
    const search = new URLSearchParams()
    if (params?.status) search.set('status', params.status)
    if (params?.limit) search.set('limit', String(params.limit))
    if (params?.offset) search.set('offset', String(params.offset))
    const qs = search.toString() ? `?${search.toString()}` : ''
    return requestJson<TaggedPostsPage>(
      `/users/me/tagged-posts${qs}`,
      { signal: params?.signal },
      i18n.t('api.error'),
    )
  },

  async manageMyPostTag(
    postId: string,
    action: 'approve' | 'reject' | 'hide' | 'unhide',
  ): Promise<{ success: boolean; action: string; postId: string; post: TimelinePost | null }> {
    return requestJson(
      `/users/posts/${encodeURIComponent(postId)}/tags/me`,
      {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      },
      i18n.t('api.error'),
    )
  },

  async removeMyPostTag(
    postId: string,
  ): Promise<{ success: boolean; removed: boolean; postId: string; post: TimelinePost | null }> {
    return requestJson(
      `/users/posts/${encodeURIComponent(postId)}/tags/me`,
      { method: 'DELETE' },
      i18n.t('api.error'),
    )
  },

  async toggleSavePost(postId: string): Promise<{ saved: boolean; postId: string }> {
    return requestJson<{ saved: boolean; postId: string }>(
      `/users/posts/${encodeURIComponent(postId)}/save`,
      { method: 'POST' },
      i18n.t('api.postSaveErr', { defaultValue: 'Không thể lưu bài viết' }),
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
      i18n.t('api.savedPostsLoadErr', { defaultValue: 'Không thể tải danh sách bài viết đã lưu' }),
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
      i18n.t('api.reactionSubmitErr', { defaultValue: 'Không thể gửi tương tác' }),
    )
    return res.post
  },

  async fetchPostReactions(
    postId: string,
    options: { type?: 'all' | PostReactionType; limit?: number; offset?: number; signal?: AbortSignal } = {},
  ): Promise<PostReactionsPage> {
    const params = new URLSearchParams()
    if (options.type && options.type !== 'all') params.set('type', options.type)
    if (options.limit) params.set('limit', String(options.limit))
    if (options.offset) params.set('offset', String(options.offset))
    const qs = params.toString()
    return requestJson<PostReactionsPage>(
      `/users/posts/${encodeURIComponent(postId)}/reactions${qs ? `?${qs}` : ''}`,
      { signal: options.signal },
      i18n.t('api.reactionsLoadErr', { defaultValue: 'Không thể tải thống kê cảm xúc' }),
    )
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
      i18n.t('api.commentsLoadErr', { defaultValue: 'Không thể tải bình luận' }),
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
      i18n.t('api.commentSubmitErr', { defaultValue: 'Không thể gửi bình luận' }),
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
      i18n.t('api.commentSubmitErr', { defaultValue: 'Không thể gửi bình luận' }),
    )
  },

  async togglePostCommentLike(
    postId: string,
    commentId: string,
  ): Promise<{ commentId: string; likedByMe: boolean; likesCount: number }> {
    return requestJson(
      `/users/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/like`,
      { method: 'POST' },
      i18n.t('api.commentLikeErr', { defaultValue: 'Không thể cập nhật lượt thích' }),
    )
  },

  async updateComment(postId: string, commentId: string, content: string): Promise<PostComment> {
    const res = await requestJson<{ comment: PostComment }>(
      `/users/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ content }),
      },
      i18n.t('api.commentUpdateErr', { defaultValue: 'Không thể cập nhật bình luận' }),
    )
    return res.comment
  },

  async deleteComment(postId: string, commentId: string): Promise<boolean> {
    await requestJson<{ success: boolean }>(
      `/users/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
      i18n.t('api.commentDeleteErr', { defaultValue: 'Không thể xóa bình luận' }),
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
      i18n.t('api.commentDeleteErr', { defaultValue: 'Không thể xóa bình luận' }),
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
      i18n.t('api.followStatsLoadErr', { defaultValue: 'Không thể tải thống kê theo dõi' }),
    )
  },

  async toggleFollowUser(
    targetUserId: string,
    _currentUserId?: string,
  ): Promise<{ isFollowing: boolean; stats: FollowStats }> {
    return requestJson<{ isFollowing: boolean; stats: FollowStats }>(
      `/users/${encodeURIComponent(targetUserId)}/follow`,
      { method: 'POST' },
      i18n.t('api.followUpdateErr', { defaultValue: 'Không thể cập nhật trạng thái theo dõi' }),
    )
  },

  async fetchFollowersList(userId: string, options?: { signal?: AbortSignal }): Promise<ContactUser[]> {
    const res = await requestJson<{ users: ContactUser[] }>(
      `/users/${encodeURIComponent(userId)}/followers`,
      { signal: options?.signal },
      i18n.t('api.followersLoadErr', { defaultValue: 'Không thể tải danh sách người theo dõi' }),
    )
    return res.users || []
  },

  async fetchFollowingList(userId: string, options?: { signal?: AbortSignal }): Promise<ContactUser[]> {
    const res = await requestJson<{ users: ContactUser[] }>(
      `/users/${encodeURIComponent(userId)}/following`,
      { signal: options?.signal },
      i18n.t('api.followingLoadErr', { defaultValue: 'Không thể tải danh sách đang theo dõi' }),
    )
    return res.users || []
  },

  async fetchUserFriends(userId: string, options?: { signal?: AbortSignal }): Promise<ContactUser[]> {
    const res = await requestJson<{ friends: ContactUser[] }>(
      `/users/${encodeURIComponent(userId)}/friends`,
      { signal: options?.signal },
      i18n.t('api.friendsLoadErr', { defaultValue: 'Không thể tải danh sách bạn bè' }),
    )
    return res.friends || []
  },

  async fetchPostMediaSummary(
    postId: string,
    options?: { signal?: AbortSignal },
  ): Promise<PostMediaSummaryResponse> {
    return requestTimelineJson<PostMediaSummaryResponse>(
      `/users/posts/${encodeURIComponent(postId)}/media-interactions`,
      { signal: options?.signal },
      i18n.t('api.error'),
    )
  },

  async fetchPostMediaInteractions(
    postId: string,
    mediaId: number,
    options?: { limit?: number; offset?: number; signal?: AbortSignal },
  ): Promise<PostMediaInteractionsResponse> {
    const params = new URLSearchParams()
    if (options?.limit) params.set('limit', String(options.limit))
    if (options?.offset) params.set('offset', String(options.offset))
    const qs = params.toString() ? `?${params.toString()}` : ''
    return requestTimelineJson<PostMediaInteractionsResponse>(
      `/users/posts/${encodeURIComponent(postId)}/media/${mediaId}/interactions${qs}`,
      { signal: options?.signal },
      i18n.t('api.error'),
    )
  },

  async togglePostMediaReaction(
    postId: string,
    mediaId: number,
    type: PostReactionType = 'like',
  ): Promise<PostMediaReactionResponse> {
    return requestTimelineJson<PostMediaReactionResponse>(
      `/users/posts/${encodeURIComponent(postId)}/media/${mediaId}/react`,
      {
        method: 'POST',
        body: JSON.stringify({ type }),
      },
      i18n.t('api.reactionSubmitErr', { defaultValue: 'Không thể gửi tương tác' }),
    )
  },

  async addPostMediaComment(
    postId: string,
    mediaId: number,
    content: string,
  ): Promise<{ comment: PostMediaComment; commentsCount: number }> {
    return requestTimelineJson<{ comment: PostMediaComment; commentsCount: number }>(
      `/users/posts/${encodeURIComponent(postId)}/media/${mediaId}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({ content }),
      },
      i18n.t('api.commentSubmitErr', { defaultValue: 'Không thể gửi bình luận' }),
    )
  },

  async deletePostMediaComment(
    postId: string,
    mediaId: number,
    commentId: string,
  ): Promise<{ success: boolean; commentId: string; commentsCount: number }> {
    return requestTimelineJson<{ success: boolean; commentId: string; commentsCount: number }>(
      `/users/posts/${encodeURIComponent(postId)}/media/${mediaId}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
      i18n.t('api.commentDeleteErr', { defaultValue: 'Không thể xóa bình luận' }),
    )
  },

  async reportPostMedia(
    postId: string,
    mediaId: number,
    reason: string,
  ): Promise<{ message: string; reportId: string }> {
    return requestTimelineJson<{ message: string; reportId: string }>(
      `/users/posts/${encodeURIComponent(postId)}/media/${mediaId}/report`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
      i18n.t('api.error'),
    )
  },

  async reportPost(
    postId: string,
    reason: string,
  ): Promise<{ message: string; reportId: string }> {
    return requestTimelineJson<{ message: string; reportId: string }>(
      `/users/posts/${encodeURIComponent(postId)}/report`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
      i18n.t('api.error'),
    )
  },

  async reportPostComment(
    postId: string,
    commentId: string,
    reason: string,
  ): Promise<{ message: string; reportId: string }> {
    return requestTimelineJson<{ message: string; reportId: string }>(
      `/users/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/report`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
      i18n.t('api.error'),
    )
  },
}
