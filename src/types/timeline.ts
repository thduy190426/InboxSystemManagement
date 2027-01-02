export type PostPrivacy = 'public' | 'friends' | 'only_me'

export type PostLocation = {
  name: string
  address?: string | null
  lat?: number | null
  lng?: number | null
  placeId?: string | null
  url?: string | null
}

export type PostTagStatus = 'approved' | 'pending' | 'rejected'

export type PostTag = {
  id: string
  userId: string
  userName: string
  userHandle?: string | null
  userAvatar?: string | null
  userRole?: string | null
  userVerifiedBadge?: boolean
  mediaId?: number | null
  mediaUrl?: string | null
  posX?: number | null
  posY?: number | null
  status: PostTagStatus
  isHiddenFromProfile?: boolean
  createdAt?: string
}

export type PostMyTag = {
  id: string
  status: PostTagStatus
  isHiddenFromProfile: boolean
  mediaId?: number | null
  mediaUrl?: string | null
}

export type TaggableUser = {
  userId: string
  userName: string
  userHandle?: string | null
  userAvatar?: string | null
  userRole?: string | null
  userVerifiedBadge?: boolean
  isFriend?: boolean
  requiresReview?: boolean
}

export type PostTagDraft = {
  userId: string
  userName: string
  userHandle?: string | null
  userAvatar?: string | null
  userRole?: string | null
  userVerifiedBadge?: boolean
  mediaId?: number | null
  mediaUrl?: string | null
  mediaIndex?: number | null
  posX?: number | null
  posY?: number | null
  status?: PostTagStatus
}

export type TaggedPostsPage = {
  posts: TimelinePost[]
  total: number
  pendingCount: number
  hasMore: boolean
}

export type PlacesSearchResponse = {
  places: PostLocation[]
  source: 'nominatim' | 'coordinates' | 'unavailable' | 'empty'
  canUseCustom: boolean
}

export type PostReactionType = 'like' | 'love' | 'haha' | 'wow' | 'sad' | 'angry'

export type PostReaction = {
  userId: string
  userName: string
  userAvatar?: string | null
  userHandle?: string | null
  userRole?: string | null
  userVerifiedBadge?: boolean
  type: PostReactionType
  createdAt: string
}

export type PostReactionSummary = Partial<Record<PostReactionType, number>>

export type PostReactionsPage = {
  postId: string
  filter: 'all' | PostReactionType
  totalCount: number
  totalFiltered: number
  summary: PostReactionSummary
  reactions: PostReaction[]
  hasMore: boolean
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
  authorIsFriend?: boolean
  authorIsFollowing?: boolean
  content: string
  mediaUrls: string[]
  privacy: PostPrivacy
  location?: PostLocation | null
  tags?: PostTag[]
  myTag?: PostMyTag | null
  reactions: PostReaction[]
  reactionsCount?: number
  reactionSummary?: PostReactionSummary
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
  location?: PostLocation | null
  tags?: PostTagDraft[]
}

export type PostMediaSummaryItem = {
  mediaId: number
  reactionsCount: number
  commentsCount: number
  myReaction: PostReactionType | null
  reactionSummary: PostReactionSummary
}

export type PostMediaSummaryResponse = {
  postId: string
  byMediaId: Record<string, PostMediaSummaryItem>
}

export type PostMediaComment = {
  id: string
  postId: string
  mediaId: number
  userId: string
  userName: string
  userAvatar?: string | null
  userHandle?: string | null
  userRole?: string | null
  userVerifiedBadge?: boolean
  isPostAuthor?: boolean
  content: string
  canDelete?: boolean
  createdAt: string
  updatedAt?: string
}

export type PostMediaInteractionsResponse = {
  postId: string
  mediaId: number
  reactionsCount: number
  reactionSummary: PostReactionSummary
  myReaction: PostReactionType | null
  reactions: PostReaction[]
  comments: PostMediaComment[]
  commentsCount: number
  hasMoreComments: boolean
}

export type PostMediaReactionResponse = {
  postId: string
  mediaId: number
  reactionsCount: number
  reactionSummary: PostReactionSummary
  myReaction: PostReactionType | null
  reactions: PostReaction[]
}

export type PostLightboxState = {
  images: string[]
  initialIndex: number
  tagsByUrl?: Map<string, PostTag[]>
  post?: TimelinePost
  initialMode?: 'album' | 'viewer'
}
