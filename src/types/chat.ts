export type AuthScreen = 'login' | 'register' | 'verify-account' | 'forgot-password' | 'reset-password'

export type AppView =
  | 'chat'
  | 'conversation-media'
  | 'feed'
  | 'calls'
  | 'post'
  | 'contacts'
  | 'notifications'
  | 'profile'
  | 'search'
  | 'settings'
  | 'billing'
  | 'admin'

export type Message = {
  id: string
  author: 'me' | 'them' | 'system'
  text: string
  time: string
  type?: 'text' | 'image' | 'file' | 'audio' | 'video' | 'system' | 'poll'
  state?: 'sending' | 'sent' | 'delivered' | 'seen' | 'failed'
  createdAt?: string
  updatedAt?: string
  readAt?: string | null
  seenAt?: string
  isEdited?: boolean
  isRecalled?: boolean
  recalledAt?: string | null
  isPinned?: boolean
  reportedByMe?: boolean
  pinnedBy?: string
  pinnedAt?: string
  senderAvatar?: string | null
  senderName?: string | null
  senderVerifiedBadge?: boolean
  replyTo?: MessageReply | null
  mentions?: MessageMention[]
  reactions?: MessageReaction[]
  attachments?: MessageAttachment[]
  commentCount?: number
  poll?: MessagePoll
  senderId?: number
  isE2ee?: boolean
  e2eeType?: number
  metadata?: Record<string, any> | null
}

export type MessageReply = {
  id: string
  author: 'me' | 'them' | 'system'
  text: string
  type?: 'text' | 'image' | 'file' | 'audio' | 'video' | 'system' | 'poll'
  senderName?: string | null
  isRecalled?: boolean
  recalledAt?: string | null
  isE2ee?: boolean
}

export type MessageMention = {
  id: string
  fullName: string
  handle?: string | null
  avatarUrl?: string | null
}

export type MessageCommentAuthor = {
  id: string
  fullName: string
  displayName: string
  handle?: string | null
  avatarUrl?: string | null
  isMessageAuthor: boolean
}

export type MessageCommentReplyTo = {
  id: string
  fullName: string
  handle?: string | null
}

export type MessageComment = {
  id: string
  conversationId: string
  messageId: string
  parentCommentId: string | null
  rootCommentId: string | null
  depth: number
  content: string
  createdAt: string
  updatedAt: string
  editedAt?: string | null
  author: MessageCommentAuthor
  replyTo: MessageCommentReplyTo | null
  likesCount: number
  likedByMe: boolean
  directReplyCount: number
  canEdit?: boolean
  canDelete: boolean
}

export type MessageCommentsPage = {
  comments: MessageComment[]
  hasMore: boolean
  nextCursor: string | null
  totalCount: number
  parentCommentId?: string
  directTotal?: number
}

export type MessageCommentRealtimeEvent =
  | {
      type: 'created'
      conversationId: string
      messageId: string
      comment: MessageComment
      totalCount: number
      parentCommentId: string | null
      parentDirectReplyCount: number | null
      actorUserId?: string
      actorPublicId?: string
    }
  | {
      type: 'liked'
      conversationId: string
      messageId: string
      commentId: string
      likesCount: number
      likedByActor: boolean
      actorUserId?: string
      actorPublicId?: string
    }
  | {
      type: 'updated'
      conversationId: string
      messageId: string
      commentId: string
      content: string
      editedAt: string
      actorUserId?: string
      actorPublicId?: string
    }
  | {
      type: 'deleted'
      conversationId: string
      messageId: string
      deletedCommentIds: string[]
      parentCommentId: string | null
      parentDirectReplyCount: number | null
      totalCount: number
      actorUserId?: string
      actorPublicId?: string
    }

export type PollOption = {
  id: string
  text: string
  voterIds: string[]
}

export type MessagePoll = {
  id: string
  question: string
  options: PollOption[]
  allowMultipleAnswers: boolean
  isAnonymous: boolean
  endTime?: string
  hideResultsUntilEnd: boolean
  isClosed: boolean
  totalVotes: number
}

export type AppNotification = {
  id: string
  type:
    | 'message'
    | 'mention'
    | 'reaction'
    | 'contact_request'
    | 'contact_accepted'
    | 'story_reply'
    | 'story_reaction'
    | 'post_comment'
    | 'post_comment_reply'
    | 'post_reaction'
    | 'post_tag'
    | 'post_tag_review'
    | 'follow'
    | 'note_reply'
    | 'call'
    | 'system'
    | 'birthday'
    | 'friendship_anniversary'
    | 'login_alert'
  securityEventId?: string | null
  postId?: string | null
  commentId?: string | null
  storyId?: string | null
  milestoneYear?: number | null
  leadDays?: number | null
  eventDate?: string | null
  title: string
  body: string
  contentFormat?: 'plain' | 'markdown' | 'html'
  richBody?: string | null
  readAt: string | null
  createdAt: string
  time: string
  actor: {
    id: string
    fullName: string
    avatarUrl: string | null
  } | null
  conversationId: string | null
  messageId: string | null
  conversationName: string | null
  conversationAvatar: string | null
}

export type MilestonePreferences = {
  birthdayNotificationsEnabled: boolean
  anniversaryNotificationsEnabled: boolean
  notifyOnDay: boolean
  daysBefore: 0 | 1 | 3 | 7
  reminderHour: number
  timezone: string
  shareBirthdayMilestone: boolean
  shareFriendshipAnniversary: boolean
}

export type UpcomingMilestone = {
  peerUserId: string
  peerPublicId: string | null
  peerName: string
  peerAvatarUrl: string | null
  directConversationId: string | null
  eventType: 'birthday' | 'friendship_anniversary'
  milestoneYear: number
  eventDate: string
  daysUntil: number
  yearsCount: number | null
}

export type CallType = 'audio' | 'video'

export type CallStatus =
  | 'idle'
  | 'ringing'
  | 'connecting'
  | 'ongoing'
  | 'declined'
  | 'missed'
  | 'cancelled'
  | 'completed'
  | 'failed'

export type CallParticipant = {
  id: string
  userId: number
  fullName: string
  avatarUrl?: string | null
}

export type CallSession = {
  callId: string
  conversationId: string
  conversationName: string
  conversationAvatar?: string | null
  type: CallType
  status: CallStatus
  startedAt?: string
  direction: 'incoming' | 'outgoing'
  callerSocketId?: string
  acceptedSocketId?: string
  reason?: string
  caller: CallParticipant
  participants: CallParticipant[]
  activeParticipants?: CallParticipant[]
  acceptedBy?: CallParticipant
  leftBy?: CallParticipant
}

export type CallHistoryItem = {
  id: string
  type: CallType
  status: Exclude<CallStatus, 'idle' | 'connecting' | 'failed'>
  direction: 'incoming' | 'outgoing'
  startedAt: string
  endedAt: string | null
  durationSeconds: number
  time: string
  durationLabel: string
  statusLabel: string
  isMissed: boolean
  caller: CallParticipant
}

export type MessageReactionReactor = {
  id: string
  fullName: string
  avatarUrl: string | null
}

export type MessageReaction = {
  emoji: string
  count: number
  reactedByMe: boolean
  reactors?: MessageReactionReactor[]
}

export type MessageAttachment = {
  id?: string
  messageId?: string
  name: string
  meta: string
  type: 'image' | 'file' | 'audio' | 'video' | 'link'
  url: string
  mimeType: string
  sizeBytes: number
  viewOnce?: boolean
  viewedAt?: string | null
}

export type ConversationLink = {
  id: string
  messageId: string
  url: string
  hostname: string
  title?: string | null
  siteName?: string | null
  thumbnailUrl?: string | null
  faviconUrl?: string | null
  senderName: string
  createdAt: string
  time: string
}

export type TypingUser = {
  userId: string
  userName: string
}

export type Attachment = {
  name: string
  meta: string
  type: 'image' | 'file' | 'audio' | 'video' | 'link'
  url?: string
  thumbnailUrl?: string | null
  faviconUrl?: string | null
}

export type Conversation = {
  id: string
  type?: 'direct' | 'group' | 'support' | 'secret'
  name: string
  role: string
  userRole?: string | null
  isVerifiedBadge?: boolean
  status: string
  avatar: string | null
  backgroundImage?: string | null
  themeColor?: string | null
  requireJoinApproval?: boolean
  onlyAdminsCanSend?: boolean
  accent: string
  lastMessage: string
  lastMessageType?: Message['type'] | null
  lastMessageByMe?: boolean
  lastMessageSenderName?: string | null
  lastMessageIsAttachment?: boolean
  lastMessageIsE2ee?: boolean
  lastMessageRecalled?: boolean
  lastTime: string
  lastMessageAt?: string | null
  unread: number
  markedUnread?: boolean
  pinned: boolean
  muted: boolean
  mutedUntil?: string | null
  archived: boolean
  messageRequestStatus?: 'none' | 'pending'
  contactId: string | null
  userId?: number
  userPublicId?: string | null
  nickname?: string | null
  onlineSince?: string | null
  lastSeenAt?: string | null
  friendshipStatus: ContactUser['friendshipStatus'] | null
  blocked: boolean
  restricted?: boolean
  presence: 'online' | 'away' | 'busy' | 'offline'
  quickEmoji?: string
  unreadSenders?: UnreadSender[]
  memberCount?: number
  members?: ConversationMember[]
  messages: Message[]
  attachments: Attachment[]
}

export type UnreadSender = {
  id: string
  fullName: string
  avatarUrl: string | null
  presence: 'online' | 'away' | 'busy' | 'offline'
}

export type ConversationMember = {
  id: string
  userId: number
  fullName: string
  handle?: string | null
  nickname?: string | null
  email: string
  avatarUrl: string | null
  isVerifiedBadge?: boolean
  role: 'member' | 'moderator' | 'admin' | 'owner'
  presence: 'online' | 'away' | 'busy' | 'offline'
  onlineSince?: string | null
  joinedAt: string
  createdAt?: string
  updatedAt?: string
  lastReadMessageId?: string | null
  lastReadAt?: string | null
}

export type GroupJoinRequest = {
  id: string
  user: {
    id: string
    userId: number
    fullName: string
    email: string
    avatarUrl: string | null
  }
  createdAt: string
}

export type ContactUser = {
  id: string
  userId: number
  fullName: string
  displayName?: string | null
  handle?: string | null
  email: string
  phone: string | null
  gender?: string | null
  address?: string | null
  birthDate?: string | null
  avatarUrl: string | null
  coverUrl?: string | null
  role?: string | null
  isVerifiedBadge?: boolean
  bio: string | null
  statusMessage: string | null
  statusEmoji?: string | null
  presence: 'online' | 'away' | 'busy' | 'offline'
  friendshipStatus: 'none' | 'pending' | 'accepted' | 'blocked'
  requestDirection: 'incoming' | 'outgoing' | null
  nickname?: string | null
  contactId: string | null
  lastSeenAt?: string | null
  onlineSince?: string | null
  showActivityStatus?: boolean
  showPhone?: boolean
  showAddress?: boolean
  showGender?: boolean
  showBirthDate?: boolean
  showBio?: boolean
  showStatusMessage?: boolean
  createdAt?: string | null
  updatedAt?: string | null
  contactCreatedAt?: string | null
  contactUpdatedAt?: string | null
  mutualCount?: number
  mutualPreviews?: MutualFriendPreview[]
}

export type MutualFriendPreview = {
  id: string
  userId?: number
  fullName: string
  avatarUrl: string | null
  handle?: string | null
}

export type MutualFriendDetail = {
  id: string
  userId: number
  fullName: string
  avatarUrl: string | null
  handle?: string | null
  statusMessage?: string | null
  bio?: string | null
  presence: 'online' | 'away' | 'busy' | 'offline'
  createdAt?: string
  friendSince?: string
}

export type AuthPageProps = {
  errorMessage?: string
  isSubmitting?: boolean
  onSubmit: (payload: Record<string, string>) => Promise<void> | void
  onSwitchMode: () => void
  onGoogleLogin?: (token: string, rememberLogin?: boolean) => Promise<void> | void
  onFacebookLogin?: (token: string, rememberLogin?: boolean) => Promise<void> | void
}

export type Story = {
  id: string
  user_id?: string | number
  media_url: string
  media_type: 'image' | 'video'
  text_content: string | null
  privacy: 'public' | 'friends' | 'close_friends' | 'only_me' | string
  views_count?: number
  reactions_count?: number
  has_viewed?: boolean
  my_reaction?: string | null
  is_close_friend?: boolean
  expires_at: string
  created_at: string
}

export type StoryViewerItem = {
  id: number
  full_name: string
  display_name?: string
  avatar_url?: string
  viewed_at: string
  reaction?: string | null
  mutualCount?: number
  mutualPreviews?: MutualFriendPreview[]
}

export type CloseFriendItem = {
  id: string | number
  full_name: string
  display_name?: string
  avatar_url?: string
  email?: string
  created_at?: string
}

export type UserStoryGroup = {
  user_id: string | number
  public_id: string
  full_name: string
  display_name: string
  avatar_url: string
  is_close_friend?: boolean
  items: Story[]
}

export type StoryHighlightSummary = {
  id: string
  user_id: string | number
  title: string
  cover_url: string | null
  story_count: number
  created_at: string
  updated_at: string
}

export type PollStats = {
  countA: number
  countB: number
  percentA: number
  percentB: number
  total: number
  myVote: number | null
}

export type SliderStats = {
  average: number | null
  myValue: number | null
  total: number
}

export type MusicProviderSource = 'itunes' | 'deezer' | 'custom' | 'curated'

export type NoteMusicMeta = {
  id?: string
  title: string
  artist: string
  emoji?: string
  previewUrl?: string
  artworkUrl?: string | null
  durationSeconds?: number | null
  source?: MusicProviderSource
}

export type UserNoteItem = {
  id: string
  user_id: string | number
  public_id?: string
  full_name: string
  display_name?: string
  avatar_url?: string
  content: string
  music?: NoteMusicMeta | null
  emoji?: string | null
  privacy: 'friends' | 'close_friends'
  created_at: string
  expires_at: string
}

