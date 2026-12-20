export type PostPrivacy = 'public' | 'friends' | 'only_me'

export type PostReactionType = 'like' | 'love' | 'haha' | 'wow' | 'sad' | 'angry'

export type PostReaction = {
  userId: string
  userName: string
  type: PostReactionType
  createdAt: string
}

export type PostCommentReplyTo = {
  id: string
  fullName: string
  handle?: string | null
}

export type PostComment = {
  id: string
  postId: string
  parentCommentId?: string | null
  rootCommentId?: string | null
  depth?: number
  userId: string
  userName: string
  userAvatar?: string | null
  userHandle?: string | null
  userRole?: string | null
  userVerifiedBadge?: boolean
  isPostAuthor?: boolean
  replyTo?: PostCommentReplyTo | null
  content: string
  likesCount?: number
  likedByMe?: boolean
  directReplyCount?: number
  canEdit?: boolean
  canDelete?: boolean
  createdAt: string
  updatedAt?: string
}

export type PostCommentsPage = {
  comments: PostComment[]
  hasMore: boolean
  nextCursor: string | null
  totalCount: number
  parentCommentId?: string
  directTotal?: number
}

export type TimelinePost = {
  id: string
  userId: string
  authorName: string
  authorAvatar?: string | null
  authorHandle?: string | null
  authorRole?: string | null
  authorVerifiedBadge?: boolean
  content: string
  mediaUrls: string[]
  privacy: PostPrivacy
  reactions: PostReaction[]
  comments: PostComment[]
  commentsCount?: number
  isSaved?: boolean
  createdAt: string
  updatedAt?: string
}

export type FollowStats = {
  followersCount: number
  followingCount: number
  isFollowing: boolean
}

export type CreatePostPayload = {
  content: string
  mediaUrls?: string[]
  files?: File[]
  privacy?: PostPrivacy
}
