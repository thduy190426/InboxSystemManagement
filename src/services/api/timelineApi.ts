import type { AuthUser } from './authApi'
import { apiFetch, requestJson } from './apiClient'
import { fetchPublicProfile, uploadCover } from './userApi'
import type { ContactUser } from '../../types'
import type {
  TimelinePost,
  PostComment,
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
    params?: { limit?: number; offset?: number },
  ): Promise<PaginatedPostsResponse> {
    const search = new URLSearchParams()
    if (params?.limit) search.set('limit', String(params.limit))
    if (params?.offset) search.set('offset', String(params.offset))
    const qs = search.toString() ? `?${search.toString()}` : ''
    return requestJson<PaginatedPostsResponse>(
      `/users/${encodeURIComponent(userId)}/posts${qs}`,
      {},
      'Không thể tải bài viết dòng thời gian!',
    )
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
      throw new Error(data?.message || 'Không thể đăng bài viết!')
    }
    return data.post as TimelinePost
  },

  async deletePost(postId: string, _userId?: string): Promise<boolean> {
    await requestJson<{ success: boolean }>(
      `/users/posts/${encodeURIComponent(postId)}`,
      { method: 'DELETE' },
      'Không thể xóa bài viết!',
    )
    return true
  },

  async updatePost(
    postId: string,
    _userId: string,
    updates: { content?: string; privacy?: PostPrivacy; mediaUrls?: string[] },
  ): Promise<TimelinePost> {
    const res = await requestJson<{ post: TimelinePost }>(
      `/users/posts/${encodeURIComponent(postId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(updates),
      },
      'Không thể cập nhật bài viết!',
    )
    return res.post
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
      'Không thể gửi tương tác!',
    )
    return res.post
  },

  async addComment(postId: string, _user: AuthUser, content: string): Promise<PostComment> {
    const res = await requestJson<{ comment: PostComment }>(
      `/users/posts/${encodeURIComponent(postId)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({ content }),
      },
      'Không thể gửi bình luận!',
    )
    return res.comment
  },

  async updateComment(postId: string, commentId: string, content: string): Promise<PostComment> {
    const res = await requestJson<{ comment: PostComment }>(
      `/users/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ content }),
      },
      'Không thể cập nhật bình luận!',
    )
    return res.comment
  },

  async deleteComment(postId: string, commentId: string): Promise<boolean> {
    await requestJson<{ success: boolean }>(
      `/users/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
      'Không thể xóa bình luận!',
    )
    return true
  },

  async fetchFollowStats(targetUserId: string, _currentUserId?: string): Promise<FollowStats> {
    return requestJson<FollowStats>(
      `/users/${encodeURIComponent(targetUserId)}/follow-stats`,
      {},
      'Không thể tải thống kê theo dõi!',
    )
  },

  async toggleFollowUser(
    targetUserId: string,
    _currentUserId?: string,
  ): Promise<{ isFollowing: boolean; stats: FollowStats }> {
    return requestJson<{ isFollowing: boolean; stats: FollowStats }>(
      `/users/${encodeURIComponent(targetUserId)}/follow`,
      { method: 'POST' },
      'Không thể cập nhật trạng thái theo dõi!',
    )
  },

  async fetchFollowersList(userId: string): Promise<ContactUser[]> {
    const res = await requestJson<{ users: ContactUser[] }>(
      `/users/${encodeURIComponent(userId)}/followers`,
      {},
      'Không thể tải danh sách người theo dõi!',
    )
    return res.users || []
  },

  async fetchFollowingList(userId: string): Promise<ContactUser[]> {
    const res = await requestJson<{ users: ContactUser[] }>(
      `/users/${encodeURIComponent(userId)}/following`,
      {},
      'Không thể tải danh sách đang theo dõi!',
    )
    return res.users || []
  },

  async fetchUserFriends(userId: string): Promise<ContactUser[]> {
    const res = await requestJson<{ friends: ContactUser[] }>(
      `/users/${encodeURIComponent(userId)}/friends`,
      {},
      'Không thể tải danh sách bạn bè!',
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
