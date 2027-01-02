import type { AppNotification } from '../types'

const notificationTimeFormatCache = new Map<string, Intl.DateTimeFormat>()
const notificationDateTimeFormatCache = new Map<string, Intl.DateTimeFormat>()

const POST_LIKE_TITLE_RE = /^(.*?)\s+(?:đã thích bài viết của bạn!?|liked your post!?)$/i
const POST_TAG_TITLE_RE = /^(.*?)\s+(?:đã gắn thẻ bạn trong một bài viết|tagged you in a post)$/i
const POST_TAG_REVIEW_TITLE_RE = /^(.*?)\s+(?:đã gắn thẻ bạn \(chờ duyệt\)|tagged you \(pending review\))$/i
const POST_COMMENT_TITLE_RE = /^(.*?)\s+(?:đã bình luận bài viết của bạn!?|commented on your post!?)$/i
const POST_COMMENT_REPLY_TITLE_RE = /^(.*?)\s+(?:đã phản hồi bình luận của bạn!?|replied to your comment!?)$/i
const SUPPORT_TICKET_TITLE_RE = /^(?:Cập nhật phiếu hỗ trợ|Support ticket update)\s+([A-Z0-9-]+)$/i
const SUPPORT_TICKET_BODY_RE =
  /^Trạng thái yêu cầu "(.+?)" đã chuyển sang:\s*([^.]+)\.?(?:\s*Phản hồi từ hỗ trợ:\s*([\s\S]+))?$/i
const NOTE_REPLY_TITLE_RE = /^(.*?)\s+(?:đã trả lời ghi chú của bạn!?|replied to your note!?)$/i
const MESSAGE_USER_REPORT_TITLE_RE = /^(?:Cập nhật báo cáo (tin nhắn|người dùng)|(?:Message|User) report update)$/i
const CONTENT_REPORT_TITLE_RE = /^(?:Cập nhật báo cáo nội dung|Content report update)$/i
const MODERATION_NOTICE_TITLE_RE = /^(?:Thông báo kiểm duyệt|Moderation notice)$/i
const MESSAGE_USER_REPORT_BODY_RE =
  /^Báo cáo (tin nhắn|người dùng) của bạn (đã được xem xét và bác bỏ|đã được quản trị viên xử lý)\.?(?:\s*Hình thức xử lý:\s*([\s\S]+?)\.?(?=\s+Ghi chú:|\s*$))?(?:\s*Ghi chú:\s*([\s\S]+))?$/i
const CONTENT_REPORT_BODY_RE =
  /^Báo cáo của bạn về một\s+(post|comment|story)\s+(đã được xem xét và bác bỏ|đã được quản trị viên xử lý)\.?(?:\s*Hình thức xử lý:\s*([\s\S]+?)\.?(?=\s+Ghi chú:|\s*$))?(?:\s*Ghi chú:\s*([\s\S]+))?$/i

export type ReportResolutionActionCode =
  | 'warn'
  | 'mute'
  | 'temp_ban'
  | 'delete_message'
  | 'delete_content'
  | 'lock_user'
  | 'internal'
  | 'dismissed'
  | 'unspecified'

export type ReportNotificationDetails = {
  kind: 'message' | 'user' | 'content'
  target?: 'post' | 'comment' | 'story'
  outcome: 'handled' | 'dismissed'
  summary: string
  actionCode: ReportResolutionActionCode
  actionLabel: string
  until?: string | null
  note?: string | null
}

function parseReportAction(
  rawAction: string | undefined,
  outcome: 'handled' | 'dismissed',
  t: (key: string, options?: Record<string, unknown>) => string,
): { code: ReportResolutionActionCode; label: string; until: string | null } {
  const cleaned = (rawAction || '').trim().replace(/\.+$/, '')
  if (!cleaned) {
    if (outcome === 'dismissed') {
      return {
        code: 'dismissed',
        label: t('reportNotif.actions.dismissed', { defaultValue: 'Không áp dụng biện pháp xử lý' }),
        until: null,
      }
    }
    return {
      code: 'unspecified',
      label: t('reportNotif.actions.unspecified', {
        defaultValue: 'Đã hoàn tất xử lý (thông báo cũ chưa lưu chi tiết biện pháp)',
      }),
      until: null,
    }
  }
  if (/cảnh báo/i.test(cleaned)) {
    return {
      code: 'warn',
      label: t('reportNotif.actions.warn', { defaultValue: 'Đã cảnh báo người vi phạm' }),
      until: null,
    }
  }
  const muteMatch = cleaned.match(/hạn chế tương tác(?:\s+đến\s+(.+))?/i)
  if (muteMatch) {
    const until = muteMatch[1]?.trim() || null
    return {
      code: 'mute',
      until,
      label: until
        ? t('reportNotif.actions.muteUntil', {
            until,
            defaultValue: `Đã hạn chế tương tác đến ${until}`,
          })
        : t('reportNotif.actions.mute', { defaultValue: 'Đã hạn chế tương tác' }),
    }
  }
  const tempBanMatch = cleaned.match(/tạm khóa tài khoản(?:\s+đến\s+(.+))?/i)
  if (tempBanMatch) {
    const until = tempBanMatch[1]?.trim() || null
    return {
      code: 'temp_ban',
      until,
      label: until
        ? t('reportNotif.actions.tempBanUntil', {
            until,
            defaultValue: `Đã tạm khóa tài khoản đến ${until}`,
          })
        : t('reportNotif.actions.tempBan', { defaultValue: 'Đã tạm khóa tài khoản' }),
    }
  }
  if (/xóa tin nhắn/i.test(cleaned)) {
    return {
      code: 'delete_message',
      label: t('reportNotif.actions.deleteMessage', { defaultValue: 'Đã xóa tin nhắn vi phạm' }),
      until: null,
    }
  }
  if (/gỡ bỏ nội dung/i.test(cleaned)) {
    return {
      code: 'delete_content',
      label: t('reportNotif.actions.deleteContent', { defaultValue: 'Đã gỡ bỏ nội dung vi phạm' }),
      until: null,
    }
  }
  if (/khóa tài khoản người vi phạm/i.test(cleaned)) {
    return {
      code: 'lock_user',
      label: t('reportNotif.actions.lockUser', {
        defaultValue: 'Đã khóa tài khoản người vi phạm',
      }),
      until: null,
    }
  }
  if (/ghi nhận và xử lý nội bộ/i.test(cleaned)) {
    return {
      code: 'internal',
      label: t('reportNotif.actions.internal', { defaultValue: 'Đã ghi nhận và xử lý nội bộ' }),
      until: null,
    }
  }
  return { code: 'internal', label: cleaned, until: null }
}

export function parseReportNotificationDetails(
  notification: AppNotification,
  t: (key: string, options?: Record<string, unknown>) => string,
): ReportNotificationDetails | null {
  const rawTitle = (notification.title || '').trim()
  const rawBody = (notification.body || '').trim()
  const titleMatch = rawTitle.match(MESSAGE_USER_REPORT_TITLE_RE)
  const isContentTitle = CONTENT_REPORT_TITLE_RE.test(rawTitle)
  const msgUserBody = rawBody.match(MESSAGE_USER_REPORT_BODY_RE)
  const contentBody = rawBody.match(CONTENT_REPORT_BODY_RE)

  if (!titleMatch && !isContentTitle && !msgUserBody && !contentBody) {
    return null
  }

  if (msgUserBody) {
    const [, rawKind, rawOutcome, rawAction, rawNote] = msgUserBody
    const kind: 'message' | 'user' = rawKind.toLowerCase() === 'tin nhắn' ? 'message' : 'user'
    const outcome: 'handled' | 'dismissed' = /bác bỏ/i.test(rawOutcome) ? 'dismissed' : 'handled'
    const summaryKey =
      kind === 'message'
        ? outcome === 'dismissed'
          ? 'reportNotif.messageReportDismissed'
          : 'reportNotif.messageReportHandled'
        : outcome === 'dismissed'
          ? 'reportNotif.userReportDismissed'
          : 'reportNotif.userReportHandled'
    const parsedAction = parseReportAction(rawAction, outcome, t)
    return {
      kind,
      outcome,
      summary: t(summaryKey, {
        defaultValue: `Báo cáo ${rawKind.toLowerCase()} của bạn ${rawOutcome}.`,
      }),
      actionCode: parsedAction.code,
      actionLabel: parsedAction.label,
      until: parsedAction.until,
      note: rawNote?.trim() || null,
    }
  }

  if (contentBody) {
    const [, rawTarget, rawOutcome, rawAction, rawNote] = contentBody
    const targetLower = rawTarget.toLowerCase() as 'post' | 'comment' | 'story'
    const outcome: 'handled' | 'dismissed' = /bác bỏ/i.test(rawOutcome) ? 'dismissed' : 'handled'
    const localizedTarget = t(`reportNotif.targets.${targetLower}`, {
      defaultValue: targetLower === 'post' ? 'bài viết' : targetLower === 'comment' ? 'bình luận' : 'tin',
    })
    const summaryKey =
      outcome === 'dismissed'
        ? 'reportNotif.contentReportDismissed'
        : 'reportNotif.contentReportHandled'
    const parsedAction = parseReportAction(rawAction, outcome, t)
    return {
      kind: 'content',
      target: targetLower,
      outcome,
      summary: t(summaryKey, {
        target: localizedTarget,
        defaultValue: `Báo cáo của bạn về một ${localizedTarget} ${rawOutcome}.`,
      }),
      actionCode: parsedAction.code,
      actionLabel: parsedAction.label,
      until: parsedAction.until,
      note: rawNote?.trim() || null,
    }
  }

  const kind: 'message' | 'user' | 'content' = isContentTitle
    ? 'content'
    : titleMatch?.[1]?.toLowerCase() === 'tin nhắn' || /^message\b/i.test(rawTitle)
      ? 'message'
      : 'user'
  const fallbackSummary =
    kind === 'message'
      ? t('reportNotif.messageReportHandled', {
          defaultValue: 'Báo cáo tin nhắn của bạn đã được quản trị viên xử lý.',
        })
      : kind === 'user'
        ? t('reportNotif.userReportHandled', {
            defaultValue: 'Báo cáo người dùng của bạn đã được quản trị viên xử lý.',
          })
        : t('reportNotif.contentReportHandled', {
            target: t('reportNotif.targets.post', { defaultValue: 'bài viết' }),
            defaultValue: 'Báo cáo nội dung của bạn đã được quản trị viên xử lý.',
          })
  return {
    kind,
    outcome: 'handled',
    summary: rawBody || fallbackSummary,
    actionCode: 'unspecified',
    actionLabel: t('reportNotif.actions.unspecified', {
      defaultValue: 'Đã hoàn tất xử lý (thông báo cũ chưa lưu chi tiết biện pháp)',
    }),
    until: null,
    note: null,
  }
}
const MODERATION_WARN_BODY_RE =
  /^(?:Bạn nhận được một cảnh báo vi phạm tiêu chuẩn cộng đồng|Cảnh báo vi phạm tiêu chuẩn cộng đồng)\.?(?:\s*(Ghi chú|Lý do):\s*([\s\S]+))?$/i
const MODERATION_MUTE_BODY_RE =
  /^Tài khoản(?: của bạn)? tạm bị hạn chế tương tác(?:\s+đến\s+([^.]+?))?\.?(?:\s*(Ghi chú|Lý do):\s*([\s\S]+))?$/i
const MODERATION_DELETE_MSG_BODY_RE =
  /^Một tin nhắn của bạn đã bị xóa do vi phạm tiêu chuẩn cộng đồng\.?(?:\s*(Ghi chú|Lý do):\s*([\s\S]+))?$/i
const MODERATION_DELETE_CONTENT_BODY_RE =
  /^Một\s+(post|comment|story)\s+của bạn đã bị gỡ bỏ do vi phạm tiêu chuẩn cộng đồng\.?(?:\s*(Ghi chú|Lý do):\s*([\s\S]+))?$/i
const GROUP_JOIN_REQUEST_RE = /^(.*?)\s+(?:yêu cầu tham gia nhóm|requested to join(?:\s+group)?)(?:\s+(.*))?$/i
const GROUP_JOIN_APPROVED_RE = /^(?:Bạn đã được duyệt tham gia|You were approved to join)\s+(.+)$/i
const MISSED_CALL_TITLE_RE =
  /^(.*?)\s*[—–-]\s*(Cuộc gọi video nhỡ|Cuộc gọi thoại nhỡ|Cuộc gọi nhỡ|Missed video call|Missed voice call|Missed call)$/i
const GENERIC_ACTOR_TITLE_RE =
  /^(.*?)\s+(?:đã gửi lời mời kết bạn!?|sent you a friend request!?|đã chấp nhận lời mời kết bạn!?|accepted your friend request!?|đã nhắc đến bạn!?|mentioned you!?|đã thả cảm xúc vào tin nhắn!?|đã thả cảm xúc vào tin của bạn!?|đã thả cảm xúc|reacted to your story!?|reacted to your message!?|reacted to|đã trả lời tin của bạn!?|replied to your story!?|đã trả lời ghi chú của bạn!?|replied to your note!?)/i
const SHORT_REACTION_ONLY_RE = /^[\p{Extended_Pictographic}\p{Emoji_Component}\uFE0F\u200D\s]{1,12}$/u

function getCachedTimeFormatter(locale: string) {
  let formatter = notificationTimeFormatCache.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })
    notificationTimeFormatCache.set(locale, formatter)
  }
  return formatter
}

function getCachedDateTimeFormatter(locale: string) {
  let formatter = notificationDateTimeFormatCache.get(locale)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    notificationDateTimeFormatCache.set(locale, formatter)
  }
  return formatter
}

function normalizeExtractedActor(rawActor: string | undefined | null, t: (key: string, options?: Record<string, unknown>) => string) {
  const trimmed = (rawActor || '').trim()
  if (!trimmed) return ''
  if (trimmed === 'Ai đó' || trimmed === 'Someone') {
    return t('someoneFallback', { defaultValue: 'Someone' })
  }
  return trimmed
}

export function formatNotificationTimestamp(createdAt: string | undefined, fallbackTime: string, language: string) {
  if (!createdAt) return fallbackTime || ''
  const date = new Date(createdAt)
  if (Number.isNaN(date.getTime())) return fallbackTime || ''
  const locale = language?.startsWith('en') ? 'en-US' : 'vi-VN'
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (sameDay) {
    return getCachedTimeFormatter(locale).format(date)
  }
  return getCachedDateTimeFormatter(locale).format(date)
}

export function formatNotificationDisplay(
  notification: AppNotification,
  t: (key: string, options?: Record<string, unknown>) => string,
) {
  const rawTitle = (notification.title || '').trim()
  const rawBody = (notification.body || '').trim()

  const postLikeMatch = rawTitle.match(POST_LIKE_TITLE_RE)
  const postTagMatch = rawTitle.match(POST_TAG_TITLE_RE)
  const postTagReviewMatch = rawTitle.match(POST_TAG_REVIEW_TITLE_RE)
  const postCommentMatch = rawTitle.match(POST_COMMENT_TITLE_RE)
  const postCommentReplyMatch = rawTitle.match(POST_COMMENT_REPLY_TITLE_RE)
  const supportTicketTitleMatch = rawTitle.match(SUPPORT_TICKET_TITLE_RE)
  const supportTicketBodyMatch = rawBody.match(SUPPORT_TICKET_BODY_RE)
  const noteReplyMatch = rawTitle.match(NOTE_REPLY_TITLE_RE)
  const messageUserReportTitleMatch = rawTitle.match(MESSAGE_USER_REPORT_TITLE_RE)
  const isContentReportTitle = CONTENT_REPORT_TITLE_RE.test(rawTitle)
  const isModerationNoticeTitle = MODERATION_NOTICE_TITLE_RE.test(rawTitle)
  const messageUserReportBodyMatch = rawBody.match(MESSAGE_USER_REPORT_BODY_RE)
  const contentReportBodyMatch = rawBody.match(CONTENT_REPORT_BODY_RE)
  const moderationWarnMatch = rawBody.match(MODERATION_WARN_BODY_RE)
  const moderationMuteMatch = rawBody.match(MODERATION_MUTE_BODY_RE)
  const moderationDeleteMsgMatch = rawBody.match(MODERATION_DELETE_MSG_BODY_RE)
  const moderationDeleteContentMatch = rawBody.match(MODERATION_DELETE_CONTENT_BODY_RE)
  const groupJoinReqMatch = rawTitle.match(GROUP_JOIN_REQUEST_RE)
  const groupJoinApprovedMatch = rawTitle.match(GROUP_JOIN_APPROVED_RE)
  const missedCallMatch = rawTitle.match(MISSED_CALL_TITLE_RE)
  const genericActorMatch = rawTitle.match(GENERIC_ACTOR_TITLE_RE)

  let actorName = normalizeExtractedActor(notification.actor?.fullName, t)
  if (!actorName) {
    actorName = normalizeExtractedActor(
      missedCallMatch?.[1] ||
        postLikeMatch?.[1] ||
        postTagReviewMatch?.[1] ||
        postTagMatch?.[1] ||
        postCommentReplyMatch?.[1] ||
        postCommentMatch?.[1] ||
        noteReplyMatch?.[1] ||
        groupJoinReqMatch?.[1] ||
        genericActorMatch?.[1],
      t,
    )
  }

  const isContactReq = notification.type === 'contact_request'
  const isContactAccepted = notification.type === 'contact_accepted'
  const isMention = notification.type === 'mention'
  const isPostReaction =
    Boolean(postLikeMatch) || (notification.type === 'reaction' && !notification.conversationId)
  const isPostTagReview =
    notification.type === 'post_tag_review' || Boolean(postTagReviewMatch)
  const isPostTag =
    !isPostTagReview && (notification.type === 'post_tag' || Boolean(postTagMatch))
  const isMessageReaction = notification.type === 'reaction' && !isPostReaction
  const isPostCommentReply = Boolean(postCommentReplyMatch)
  const isPostComment = Boolean(postCommentMatch)
  const isNoteReply = Boolean(noteReplyMatch)
  const isSupportTicketUpdate = Boolean(supportTicketTitleMatch)
  const isReportUpdate = Boolean(messageUserReportTitleMatch) || isContentReportTitle
  const isModerationNotice = isModerationNoticeTitle
  const isGroupJoinRequest = Boolean(groupJoinReqMatch)
  const isGroupJoinApproved = Boolean(groupJoinApprovedMatch)
  const isStoryReply = notification.type === 'story_reply'
  const isStoryReaction = notification.type === 'story_reaction'
  const isCallNotification = notification.type === 'call' || Boolean(missedCallMatch)
  const isBirthday = notification.type === 'birthday'
  const isAnniversary = notification.type === 'friendship_anniversary'
  const isLoginAlert = notification.type === 'login_alert'

  const resolvedConversationName =
    notification.conversationName === 'Nhóm chat'
      ? t('defaultGroupName', { defaultValue: 'Nhóm chat' })
      : notification.conversationName && notification.conversationName !== 'Hội thoại'
      ? notification.conversationName
      : ''

  let title = rawTitle
  if (isContactReq) {
    title = actorName ? t('contactRequestTitle', { name: actorName }) : t('friendRequestsTitle')
  } else if (isContactAccepted) {
    title = actorName
      ? t('contactAcceptedTitle', {
          name: actorName,
          defaultValue: `${actorName} đã chấp nhận lời mời kết bạn`,
        })
      : t('contactAcceptedGeneric', { defaultValue: 'Lời mời kết bạn đã được chấp nhận' })
  } else if (isMention) {
    title = actorName ? t('mentionTitle', { name: actorName }) : t('mentionsTitle')
  } else if (isPostReaction) {
    title = actorName
      ? t('postReactionTitle', {
          name: actorName,
          defaultValue: `${actorName} đã thích bài viết của bạn`,
        })
      : t('postReactionGenericTitle', { defaultValue: 'Ai đó đã thích bài viết của bạn' })
  } else if (isPostTagReview) {
    title = actorName
      ? t('postTagReviewTitle', {
          name: actorName,
          defaultValue: `${actorName} đã gắn thẻ bạn (chờ duyệt)`,
        })
      : t('postTagReviewGenericTitle', { defaultValue: 'Bạn có một thẻ bài viết đang chờ duyệt' })
  } else if (isPostTag) {
    title = actorName
      ? t('postTagTitle', {
          name: actorName,
          defaultValue: `${actorName} đã gắn thẻ bạn trong một bài viết`,
        })
      : t('postTagGenericTitle', { defaultValue: 'Bạn đã được gắn thẻ trong một bài viết' })
  } else if (isMessageReaction) {
    title = actorName
      ? t('reactionTitle', { name: actorName })
      : t('reactionGenericTitle', { defaultValue: 'Ai đó đã thả cảm xúc vào tin nhắn' })
  } else if (isPostCommentReply) {
    title = actorName
      ? t('postCommentReplyTitle', {
          name: actorName,
          defaultValue: `${actorName} đã phản hồi bình luận của bạn`,
        })
      : t('postCommentReplyGenericTitle', { defaultValue: 'Ai đó đã phản hồi bình luận của bạn' })
  } else if (isPostComment) {
    title = actorName
      ? t('postCommentTitle', {
          name: actorName,
          defaultValue: `${actorName} đã bình luận bài viết của bạn`,
        })
      : t('postCommentGenericTitle', { defaultValue: 'Ai đó đã bình luận bài viết của bạn' })
  } else if (isNoteReply) {
    title = actorName
      ? t('noteReplyTitle', {
          name: actorName,
          defaultValue: `${actorName} đã trả lời ghi chú của bạn`,
        })
      : t('noteReplyGenericTitle', { defaultValue: 'Ai đó đã trả lời ghi chú của bạn' })
  } else if (isSupportTicketUpdate) {
    title = t('supportTicketUpdateTitle', {
      code: supportTicketTitleMatch?.[1] || '',
      defaultValue: rawTitle,
    })
  } else if (messageUserReportTitleMatch) {
    const isMsgReport =
      messageUserReportTitleMatch[1]?.toLowerCase() === 'tin nhắn' || /^message\b/i.test(rawTitle)
    title = isMsgReport
      ? t('reportNotif.messageReportTitle', { defaultValue: 'Cập nhật báo cáo tin nhắn' })
      : t('reportNotif.userReportTitle', { defaultValue: 'Cập nhật báo cáo người dùng' })
  } else if (isContentReportTitle) {
    title = t('reportNotif.contentReportTitle', { defaultValue: 'Cập nhật báo cáo nội dung' })
  } else if (isModerationNotice) {
    title = t('moderationNotif.title', { defaultValue: 'Thông báo kiểm duyệt' })
  } else if (/^Mật khẩu tài khoản đã thay đổi$/i.test(rawTitle)) {
    title = t('securityNotif.passwordChangedTitle', { defaultValue: rawTitle })
  } else if (/^Mật khẩu tài khoản đã được đặt lại$/i.test(rawTitle)) {
    title = t('securityNotif.passwordResetTitle', { defaultValue: rawTitle })
  } else if (/^Đã thiết lập mật khẩu đăng nhập$/i.test(rawTitle)) {
    title = t('securityNotif.passwordSetTitle', { defaultValue: rawTitle })
  } else if (/^Đã kích hoạt Xác thực 2 bước \(2FA\)$/i.test(rawTitle)) {
    title = t('securityNotif.twoFactorEnabledTitle', { defaultValue: rawTitle })
  } else if (/^Đã tắt Xác thực 2 bước \(2FA\)$/i.test(rawTitle)) {
    title = t('securityNotif.twoFactorDisabledTitle', { defaultValue: rawTitle })
  } else if (isGroupJoinRequest) {
    const groupName =
      groupJoinReqMatch?.[2]?.trim() ||
      resolvedConversationName ||
      t('defaultGroupName', { defaultValue: 'Nhóm chat' })
    title = t('groupJoinRequestTitle', {
      name: actorName || t('someoneFallback', { defaultValue: 'Ai đó' }),
      group: groupName,
      defaultValue: `${actorName || 'Ai đó'} yêu cầu tham gia nhóm ${groupName}`,
    })
  } else if (isGroupJoinApproved) {
    const groupName =
      groupJoinApprovedMatch?.[1]?.trim() ||
      resolvedConversationName ||
      t('defaultGroupName', { defaultValue: 'Nhóm chat' })
    title = t('groupJoinApprovedTitle', {
      group: groupName,
      defaultValue: `Bạn đã được duyệt tham gia ${groupName}`,
    })
  } else if (isStoryReply) {
    title = actorName
      ? t('storyReplyTitle', { name: actorName, defaultValue: `${actorName} đã trả lời tin của bạn` })
      : t('storyReplyGenericTitle', { defaultValue: 'Ai đó đã trả lời tin của bạn' })
  } else if (isStoryReaction) {
    title = actorName
      ? t('storyReactionTitle', { name: actorName, defaultValue: `${actorName} đã thả cảm xúc vào tin của bạn` })
      : t('storyReactionGenericTitle', { defaultValue: 'Ai đó đã thả cảm xúc vào tin của bạn' })
  } else if (isCallNotification) {
    const isVideoCall = /video/i.test(rawTitle) || /video/i.test(rawBody)
    const isVoiceCall = /thoại|voice|audio/i.test(rawTitle) || /thoại|voice|audio/i.test(rawBody)
    const callerLabel = actorName || t('someoneFallback', { defaultValue: 'Ai đó' })
    if (isVideoCall) {
      title = t('missedVideoCallNotifTitle', {
        name: callerLabel,
        defaultValue: `${callerLabel} — Cuộc gọi video nhỡ`,
      })
    } else if (isVoiceCall) {
      title = t('missedVoiceCallNotifTitle', {
        name: callerLabel,
        defaultValue: `${callerLabel} — Cuộc gọi thoại nhỡ`,
      })
    } else {
      title = t('missedCallNotifTitle', {
        name: callerLabel,
        defaultValue: `${callerLabel} — Cuộc gọi nhỡ`,
      })
    }
  } else if (isBirthday) {
    const friendLabel = actorName || t('someoneFallback', { defaultValue: 'Ai đó' })
    const lead = notification.leadDays ?? (/hôm nay|today/i.test(rawTitle) ? 0 : 1)
    title =
      lead === 0
        ? t('birthdayTodayTitle', {
            name: friendLabel,
            defaultValue: `Hôm nay là sinh nhật của ${friendLabel}`,
          })
        : t('birthdayUpcomingTitle', {
            name: friendLabel,
            defaultValue: `Sắp tới sinh nhật của ${friendLabel}`,
          })
  } else if (isAnniversary) {
    const friendLabel = actorName || t('someoneFallback', { defaultValue: 'Ai đó' })
    const years = Math.max(
      1,
      Number((rawTitle.match(/(\d+)\s*(?:năm|year)/i) || rawBody.match(/(\d+)\s*(?:năm|year)/i) || [])[1] || 1),
    )
    const lead = notification.leadDays ?? (/sắp tới|upcoming|in \d+/i.test(rawTitle) ? 1 : 0)
    title =
      lead === 0
        ? t('anniversaryTodayTitle', {
            name: friendLabel,
            years,
            defaultValue: `Kỷ niệm ${years} năm kết bạn với ${friendLabel}`,
          })
        : t('anniversaryUpcomingTitle', {
            name: friendLabel,
            years,
            defaultValue: `Sắp tới kỷ niệm ${years} năm kết bạn với ${friendLabel}`,
          })
  } else if (isLoginAlert) {
    if (/Cảnh báo khẩn|sau nhiều lần thử sai|after multiple failed/i.test(rawTitle)) {
      title = t('loginAlertTitles.critical', { defaultValue: 'Cảnh báo khẩn: Đăng nhập sau nhiều lần thử sai' })
    } else if (/2FA thất bại|2FA verification failed/i.test(rawTitle)) {
      title = t('loginAlertTitles.twoFactorFailed', { defaultValue: 'Cảnh báo bảo mật: Xác thực 2FA thất bại' })
    } else if (/nhiều lần đăng nhập sai|Multiple failed login/i.test(rawTitle)) {
      title = t('loginAlertTitles.failedThreshold', { defaultValue: 'Phát hiện nhiều lần đăng nhập sai' })
    } else if (/dày đặc|High login frequency/i.test(rawTitle)) {
      title = t('loginAlertTitles.highFrequency', { defaultValue: 'Hoạt động đăng nhập dày đặc' })
    } else if (/thiết bị và vị trí mới|new device and location/i.test(rawTitle)) {
      title = t('loginAlertTitles.newDeviceAndLocation', { defaultValue: 'Đăng nhập từ thiết bị và vị trí mới' })
    } else if (/vị trí mới|new location/i.test(rawTitle)) {
      title = t('loginAlertTitles.newLocation', { defaultValue: 'Đăng nhập từ vị trí mới' })
    } else if (/thiết bị mới|new device/i.test(rawTitle)) {
      title = t('loginAlertTitles.newDevice', { defaultValue: 'Đăng nhập từ thiết bị mới' })
    } else {
      title = t('loginAlertTitles.default', { defaultValue: 'Cảnh báo đăng nhập bất thường' })
    }
  }

  let body = rawBody
  const formatReportSuffix = (labelRaw?: string, detailRaw?: string) => {
    const detail = (detailRaw || '').trim()
    if (!detail) return ''
    const isReason = /^lý do$/i.test((labelRaw || '').trim())
    return isReason
      ? ` ${t('moderationNotif.reasonPrefix', { reason: detail, defaultValue: `Lý do: ${detail}` })}`
      : ` ${t('reportNotif.notePrefix', { note: detail, defaultValue: `Ghi chú: ${detail}` })}`
  }
  const localizeReportTarget = (target: string) => {
    const lower = target.toLowerCase()
    if (lower === 'post') return t('reportNotif.targets.post', { defaultValue: 'bài viết' })
    if (lower === 'comment') return t('reportNotif.targets.comment', { defaultValue: 'bình luận' })
    if (lower === 'story') return t('reportNotif.targets.story', { defaultValue: 'tin' })
    return target
  }

  if (isContactReq) {
    body = t('wantsToConnect')
  } else if (isContactAccepted && (!body || /^Hai bạn đã trở thành bạn bè\.?$/i.test(body))) {
    body = t('nowFriendsDesc', { defaultValue: 'Hai bạn đã trở thành bạn bè.' })
  } else if (isPostReaction && !body) {
    body = t('postReactionDefaultBody', { defaultValue: 'Đã thích bài viết của bạn' })
  } else if (isPostCommentReply && !body) {
    body = t('postCommentReplyDefaultBody', { defaultValue: 'Đã phản hồi bình luận của bạn' })
  } else if (isPostComment && !body) {
    body = t('postCommentDefaultBody', { defaultValue: 'Đã bình luận bài viết của bạn' })
  } else if (isSupportTicketUpdate && supportTicketBodyMatch) {
    const [, subject, rawStatusLabel, rawReplyPreview] = supportTicketBodyMatch
    const normalizedStatus = rawStatusLabel.trim().toLowerCase()
    const localizedStatus =
      normalizedStatus === 'mới tiếp nhận'
        ? t('supportTicketStatus.open', { defaultValue: 'Mới tiếp nhận' })
        : normalizedStatus === 'đang xử lý'
          ? t('supportTicketStatus.inProgress', { defaultValue: 'Đang xử lý' })
          : normalizedStatus === 'đã giải quyết'
            ? t('supportTicketStatus.resolved', { defaultValue: 'Đã giải quyết' })
            : normalizedStatus === 'đã đóng'
              ? t('supportTicketStatus.closed', { defaultValue: 'Đã đóng' })
              : rawStatusLabel.trim()
    const baseBody = t('supportTicketUpdateBody', {
      subject,
      status: localizedStatus,
      defaultValue: `Trạng thái yêu cầu "${subject}" đã chuyển sang: ${localizedStatus}.`,
    })
    body = rawReplyPreview
      ? `${baseBody} ${t('supportTicketReplyPreview', {
          reply: rawReplyPreview.trim(),
          defaultValue: `Phản hồi từ hỗ trợ: ${rawReplyPreview.trim()}`,
        })}`
      : baseBody
  } else if ((isReportUpdate || messageUserReportBodyMatch || contentReportBodyMatch) && messageUserReportBodyMatch) {
    const [, rawKind, rawOutcome, rawAction, rawNote] = messageUserReportBodyMatch
    const isMsg = rawKind.toLowerCase() === 'tin nhắn'
    const isDismissed = /bác bỏ/i.test(rawOutcome)
    const key = isMsg
      ? isDismissed
        ? 'reportNotif.messageReportDismissed'
        : 'reportNotif.messageReportHandled'
      : isDismissed
        ? 'reportNotif.userReportDismissed'
        : 'reportNotif.userReportHandled'
    const actionPart = rawAction?.trim()
      ? ` ${t('reportNotif.actionPrefix', {
          action: parseReportAction(rawAction, isDismissed ? 'dismissed' : 'handled', t).label,
          defaultValue: `Hình thức xử lý: ${rawAction.trim()}.`,
        })}`
      : ''
    body = `${t(key, {
      defaultValue: `Báo cáo ${rawKind.toLowerCase()} của bạn ${rawOutcome}.`,
    })}${actionPart}${formatReportSuffix('Ghi chú', rawNote)}`
  } else if ((isReportUpdate || contentReportBodyMatch) && contentReportBodyMatch) {
    const [, rawTarget, rawOutcome, rawAction, rawNote] = contentReportBodyMatch
    const isDismissed = /bác bỏ/i.test(rawOutcome)
    const localizedTarget = localizeReportTarget(rawTarget)
    const key = isDismissed
      ? 'reportNotif.contentReportDismissed'
      : 'reportNotif.contentReportHandled'
    const actionPart = rawAction?.trim()
      ? ` ${t('reportNotif.actionPrefix', {
          action: parseReportAction(rawAction, isDismissed ? 'dismissed' : 'handled', t).label,
          defaultValue: `Hình thức xử lý: ${rawAction.trim()}.`,
        })}`
      : ''
    body = `${t(key, {
      target: localizedTarget,
      defaultValue: `Báo cáo của bạn về một ${localizedTarget} ${rawOutcome}.`,
    })}${actionPart}${formatReportSuffix('Ghi chú', rawNote)}`
  } else if (isModerationNotice && moderationWarnMatch) {
    const [, labelRaw, detailRaw] = moderationWarnMatch
    body = `${t('moderationNotif.warnBody', {
      defaultValue: 'Bạn nhận được một cảnh báo vi phạm tiêu chuẩn cộng đồng.',
    })}${formatReportSuffix(labelRaw, detailRaw)}`
  } else if (isModerationNotice && moderationMuteMatch) {
    const [, rawUntil, labelRaw, detailRaw] = moderationMuteMatch
    const baseBody = rawUntil
      ? t('moderationNotif.muteUntilBody', {
          until: rawUntil.trim(),
          defaultValue: `Tài khoản của bạn tạm bị hạn chế tương tác đến ${rawUntil.trim()}.`,
        })
      : t('moderationNotif.muteBody', {
          defaultValue: 'Tài khoản của bạn tạm bị hạn chế tương tác.',
        })
    body = `${baseBody}${formatReportSuffix(labelRaw, detailRaw)}`
  } else if (isModerationNotice && moderationDeleteMsgMatch) {
    const [, labelRaw, detailRaw] = moderationDeleteMsgMatch
    body = `${t('moderationNotif.deleteMessageBody', {
      defaultValue: 'Một tin nhắn của bạn đã bị xóa do vi phạm tiêu chuẩn cộng đồng.',
    })}${formatReportSuffix(labelRaw, detailRaw)}`
  } else if (isModerationNotice && moderationDeleteContentMatch) {
    const [, rawTarget, labelRaw, detailRaw] = moderationDeleteContentMatch
    const localizedTarget = localizeReportTarget(rawTarget)
    body = `${t('moderationNotif.deleteContentBody', {
      target: localizedTarget,
      defaultValue: `Một ${localizedTarget} của bạn đã bị gỡ bỏ do vi phạm tiêu chuẩn cộng đồng.`,
    })}${formatReportSuffix(labelRaw, detailRaw)}`
  } else if (/^Mật khẩu tài khoản Inbox System của bạn vừa được thay đổi thành công\.?$/i.test(rawBody)) {
    body = t('securityNotif.passwordChangedBody', { defaultValue: rawBody })
  } else if (/^Bạn vừa thiết lập mật khẩu đăng nhập cho tài khoản liên kết OAuth\.?$/i.test(rawBody)) {
    body = t('securityNotif.passwordSetBody', { defaultValue: rawBody })
  } else if (/^Mật khẩu tài khoản Inbox System của bạn vừa được đặt lại và tất cả các phiên đăng nhập khác đã được đăng xuất\.?$/i.test(rawBody)) {
    body = t('securityNotif.passwordResetBody', { defaultValue: rawBody })
  } else if (/^Tài khoản Inbox System của bạn vừa bật bảo mật xác thực 2 bước \(TOTP\)\. Hãy lưu giữ bộ mã dự phòng ở nơi an toàn\.?$/i.test(rawBody)) {
    body = t('securityNotif.twoFactorEnabledBody', { defaultValue: rawBody })
  } else if (/^Tính năng xác thực 2 bước \(2FA\) trên tài khoản Inbox System của bạn vừa bị tắt\.?$/i.test(rawBody)) {
    body = t('securityNotif.twoFactorDisabledBody', { defaultValue: rawBody })
  } else if (isMessageReaction && SHORT_REACTION_ONLY_RE.test(body)) {
    body = t('reactionEmojiBody', {
      emoji: body,
      defaultValue: `Đã thả cảm xúc ${body} vào tin nhắn`,
    })
  } else if (isStoryReaction && SHORT_REACTION_ONLY_RE.test(body)) {
    body = t('storyReactionEmojiBody', {
      emoji: body,
      defaultValue: `Đã thả cảm xúc ${body} vào tin của bạn`,
    })
  } else if (isStoryReply && (!body || body === 'Đã phản hồi tin của bạn')) {
    body = t('storyReplyDefaultBody', { defaultValue: 'Đã phản hồi tin của bạn' })
  } else if (isGroupJoinRequest && (!body || body === 'Nhóm chat')) {
    body = t('defaultGroupName', { defaultValue: 'Nhóm chat' })
  } else if (isGroupJoinRequest && body === 'Nhấn để xem xét yêu cầu tham gia nhóm.') {
    body = t('groupJoinRequestBody', { defaultValue: 'Nhấn để xem xét yêu cầu tham gia nhóm.' })
  } else if (isGroupJoinApproved && (!body || body === 'Nhấn để mở cuộc trò chuyện.')) {
    body = t('groupJoinApprovedBody', { defaultValue: 'Nhấn để mở cuộc trò chuyện.' })
  } else if (
    isCallNotification &&
    (!body || /^(Cuộc gọi nhỡ|Cuộc gọi video nhỡ|Cuộc gọi thoại nhỡ)$/i.test(body))
  ) {
    const isVideoCall = /video/i.test(rawTitle) || /video/i.test(body)
    const isVoiceCall = /thoại|voice|audio/i.test(rawTitle) || /thoại|voice|audio/i.test(body)
    body = isVideoCall
      ? t('missedVideoCallBody', { defaultValue: 'Cuộc gọi video nhỡ' })
      : isVoiceCall
      ? t('missedVoiceCallBody', { defaultValue: 'Cuộc gọi thoại nhỡ' })
      : t('missedCallBody', { defaultValue: 'Cuộc gọi nhỡ' })
  } else if (isBirthday) {
    const friendLabel = actorName || t('someoneFallback', { defaultValue: 'Ai đó' })
    const lead = notification.leadDays ?? (/hôm nay|today/i.test(rawTitle) ? 0 : 1)
    const dateMatch = notification.eventDate?.match(/^\d{4}-(\d{2})-(\d{2})$/)
    const shortDate = dateMatch ? `${dateMatch[2]}/${dateMatch[1]}` : (rawBody.match(/\((\d{2}\/\d{2})\)/)?.[1] || '')
    body =
      lead === 0
        ? t('birthdayTodayBody', {
            name: friendLabel,
            defaultValue: 'Hãy gửi một lời chúc ấm áp tới bạn của bạn ngay nhé.',
          })
        : t('birthdayUpcomingBody', {
            name: friendLabel,
            days: lead,
            date: shortDate,
            defaultValue: `Còn ${lead} ngày nữa (${shortDate}) là sinh nhật của ${friendLabel}.`,
          })
  } else if (isAnniversary) {
    const friendLabel = actorName || t('someoneFallback', { defaultValue: 'Ai đó' })
    const lead = notification.leadDays ?? (/sắp tới|upcoming|in \d+/i.test(rawTitle) ? 1 : 0)
    const years = Math.max(
      1,
      Number((rawTitle.match(/(\d+)\s*(?:năm|year)/i) || rawBody.match(/(\d+)\s*(?:năm|year)/i) || [])[1] || 1),
    )
    const dateMatch = notification.eventDate?.match(/^\d{4}-(\d{2})-(\d{2})$/)
    const shortDate = dateMatch ? `${dateMatch[2]}/${dateMatch[1]}` : (rawBody.match(/\((\d{2}\/\d{2})\)/)?.[1] || '')
    body =
      lead === 0
        ? t('anniversaryTodayBody', {
            name: friendLabel,
            years,
            defaultValue: `Hôm nay đánh dấu ${years} năm hai bạn trở thành bạn bè trên TDuyyMessage.`,
          })
        : t('anniversaryUpcomingBody', {
            name: friendLabel,
            years,
            days: lead,
            date: shortDate,
            defaultValue: `Còn ${lead} ngày nữa (${shortDate}) là tròn ${years} năm hai bạn kết nối cùng nhau.`,
          })
  } else if (isLoginAlert) {
    const reasonDefs: Array<{ code: string; pattern: RegExp; fallback: string }> = [
      { code: 'new_device', pattern: /thiết bị hoặc trình duyệt mới|new device or browser/i, fallback: 'thiết bị hoặc trình duyệt mới' },
      { code: 'new_location', pattern: /vị trí mới|new location/i, fallback: 'vị trí mới' },
      { code: 'failed_threshold', pattern: /nhiều lần đăng nhập sai liên tiếp|multiple consecutive failed/i, fallback: 'nhiều lần đăng nhập sai liên tiếp' },
      { code: 'two_factor_failed', pattern: /2FA thất bại|failed 2FA verification/i, fallback: 'đúng mật khẩu nhưng xác thực 2FA thất bại' },
      { code: 'success_after_failures', pattern: /thành công ngay sau nhiều lần thử sai|right after multiple failed/i, fallback: 'đăng nhập thành công ngay sau nhiều lần thử sai' },
      { code: 'high_success_frequency', pattern: /nhiều lần đăng nhập thành công trong thời gian ngắn|multiple successful logins/i, fallback: 'nhiều lần đăng nhập thành công trong thời gian ngắn' },
    ]
    const matchedReasons = reasonDefs
      .filter((def) => def.pattern.test(rawBody))
      .map((def) => t(`loginAlertReasons.${def.code}`, { defaultValue: def.fallback }))
    const reasonText =
      matchedReasons.length > 0
        ? matchedReasons.join(', ')
        : t('loginAlertReasons.default', { defaultValue: 'hoạt động đăng nhập bất thường' })
    const deviceMatch = rawBody.match(/(?:Thiết bị|Device):\s*([^.]+)\./i)
    const locationMatch = rawBody.match(/(?:Vị trí ước tính|Estimated location):\s*([^.]+)\./i)
    const attemptsMatch = rawBody.match(/(?:Số lần thử|Attempts):\s*(\d+)\./i)
    const parts = [
      t('loginAlertBodyDetected', {
        reason: reasonText,
        defaultValue: `Phát hiện ${reasonText}.`,
      }),
    ]
    if (deviceMatch?.[1]) {
      parts.push(
        t('loginAlertBodyDevice', {
          device: deviceMatch[1].trim(),
          defaultValue: `Thiết bị: ${deviceMatch[1].trim()}.`,
        }),
      )
    }
    if (locationMatch?.[1]) {
      parts.push(
        t('loginAlertBodyLocation', {
          location: locationMatch[1].trim(),
          defaultValue: `Vị trí ước tính: ${locationMatch[1].trim()}.`,
        }),
      )
    }
    if (attemptsMatch?.[1]) {
      parts.push(
        t('loginAlertBodyAttempts', {
          count: Number(attemptsMatch[1]),
          defaultValue: `Số lần thử: ${attemptsMatch[1]}.`,
        }),
      )
    }
    parts.push(
      t('loginAlertBodyAction', {
        defaultValue: 'Mở Cài đặt → Bảo mật → Hoạt động đăng nhập để kiểm tra và xử lý.',
      }),
    )
    body = parts.join(' ')
  }

  let category = ''
  if (isLoginAlert) {
    category = t('securityCategoryLabel', { defaultValue: 'Bảo mật đăng nhập' })
  } else if (isBirthday || isAnniversary) {
    category = t('milestoneCategoryLabel', { defaultValue: 'Sự kiện & Cột mốc' })
  } else if (isContactReq || isContactAccepted) {
    category = t('contactRequestNotificationLabel')
  } else if (isStoryReply || isStoryReaction) {
    category = t('storyCategoryLabel', { defaultValue: 'Tin 24h' })
  } else if (!notification.conversationId && (isPostReaction || isPostComment || isPostCommentReply || isPostTag || isPostTagReview)) {
    category = t('profileActivityCategory', { defaultValue: 'Trang cá nhân' })
  } else if (resolvedConversationName) {
    category = resolvedConversationName
  } else if (notification.conversationId || isMention) {
    category = t('defaultConversation')
  } else {
    category = t('systemNotificationsTitle')
  }

  return {
    actorName: actorName || notification.actor?.fullName || resolvedConversationName || '?',
    title,
    body,
    category,
  }
}
