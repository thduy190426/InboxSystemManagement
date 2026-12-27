const { resolveVerifiedBadge } = require('../../utils/userDto')

const accentColors = ['#14b8a6', '#f97316', '#4f46e5', '#db2777', '#2563eb']

function formatOfflineDuration(lastSeenAt) {
  if (!lastSeenAt) {
    return 'Ngoại tuyến'
  }

  const elapsedMs = Date.now() - new Date(lastSeenAt).getTime()

  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    return 'Ngoại tuyến'
  }

  const elapsedSeconds = Math.floor(elapsedMs / 1000)
  const elapsedMinutes = Math.floor(elapsedSeconds / 60)
  const elapsedHours = Math.floor(elapsedMinutes / 60)
  const elapsedDays = Math.floor(elapsedHours / 24)

  if (elapsedSeconds < 60) {
    return 'Hoạt động vài giây trước'
  }

  if (elapsedMinutes < 60) {
    return `Hoạt động ${elapsedMinutes} phút trước`
  }

  if (elapsedHours < 24) {
    return `Hoạt động ${elapsedHours} giờ trước`
  }

  if (elapsedDays <= 3) {
    return `Hoạt động ${elapsedDays} ngày trước`
  }

  return 'Ngoại tuyến'
}

function getPresenceLabel(presence, lastSeenAt = null) {
  if (presence === 'online') {
    return 'Đang trực tuyến'
  }

  if (presence === 'away') {
    return 'Tạm vắng'
  }

  if (presence === 'busy') {
    return 'Đang bận'
  }

  return formatOfflineDuration(lastSeenAt)
}

function formatRelativeTime(value) {
  if (!value) {
    return ''
  }

  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function formatAttachmentSize(bytes) {
  const safeBytes = Number(bytes || 0)
  if (!Number.isFinite(safeBytes) || safeBytes <= 0) return '0 KB'
  if (safeBytes < 1024) return `${safeBytes} B`
  if (safeBytes < 1024 * 1024) return `${(safeBytes / 1024).toFixed(1)} KB`
  return `${(safeBytes / 1024 / 1024).toFixed(1)} MB`
}

function mapAttachment(row) {
  const attachmentType = row.mime_type.startsWith('image/')
    ? 'image'
    : row.mime_type.startsWith('audio/')
      ? 'audio'
      : row.mime_type.startsWith('video/')
        ? 'video'
        : 'file'

  return {
    name: row.original_name,
    meta: formatAttachmentSize(row.file_size_bytes),
    type: attachmentType,
    url: row.storage_url,
    mimeType: row.mime_type,
    sizeBytes: Number(row.file_size_bytes || 0),
  }
}

function getAttachmentPreview(type, mimeType = '') {
  if (type === 'image' && mimeType === 'image/gif') {
    return 'Đã gửi một GIF!'
  }

  if (type === 'image') {
    return 'Đã gửi một ảnh!'
  }

  if (type === 'audio') {
    return 'Đã gửi một tin nhắn thoại!'
  }

  if (type === 'video') {
    return 'Đã gửi một video!'
  }

  if (type === 'file') {
    return 'Đã gửi một tệp!'
  }

  return ''
}

function getConversationLastMessagePreview(row) {
  if (row.last_message_recalled_at) {
    return {
      text: '__MESSAGE_RECALLED__',
      isAttachment: false,
      isE2ee: false,
      isRecalled: true,
    }
  }

  if (row.last_message_is_e2ee) {
    return {
      text: '[Tin nhắn được mã hóa đầu cuối]',
      isAttachment: false,
      isE2ee: true,
      isRecalled: false,
    }
  }

  const attachmentPreview = getAttachmentPreview(
    row.last_message_type,
    row.last_message_attachment_mime,
  )

  if (attachmentPreview) {
    return {
      text: attachmentPreview,
      isAttachment: true,
      isE2ee: false,
      isRecalled: false,
    }
  }

  return {
    text: row.last_message_body || 'Chưa có tin nhắn!',
    isAttachment: false,
    isE2ee: false,
    isRecalled: false,
  }
}

function mapMessage(
  row,
  currentUserId,
  attachmentsByMessage = {},
  reactionsByMessage = {},
  mentionsByMessage = {},
  commentCountByMessage = {},
  reportedMessageIdSet = null,
) {
  const replyTo = row.parent_message_id
    ? {
        id: String(row.parent_message_id),
        author:
          row.parent_sender_id === currentUserId
            ? 'me'
            : row.parent_type === 'system'
              ? 'system'
              : 'them',
        text: row.parent_recalled_at
          ? ''
          : row.parent_deleted_at
            ? 'Tin nhắn đã bị xoá!'
            : row.parent_is_e2ee
              ? '[Tin nhắn được mã hóa đầu cuối]'
              : row.parent_body ||
                (row.parent_type === 'image'
                  ? 'Hình ảnh'
                  : row.parent_type === 'audio'
                    ? 'Tin nhắn thoại'
                    : 'Tệp đính kèm'),
        isRecalled: Boolean(row.parent_recalled_at),
        recalledAt: row.parent_recalled_at || null,
        isE2ee: row.parent_recalled_at ? false : Boolean(row.parent_is_e2ee),
        type: row.parent_recalled_at ? 'text' : row.parent_type,
        senderName: row.parent_sender_name || null,
      }
    : null

  if (row.type === 'system') {
    return {
      id: String(row.id),
      author: 'system',
      senderId: row.sender_id,
      text: row.body || '',
      time: formatRelativeTime(row.created_at),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      readAt: null,
      type: 'system',
      senderAvatar: row.sender_avatar_url,
      senderName: row.sender_name,
      senderVerifiedBadge: resolveVerifiedBadge(row.sender_verified_badge, row.sender_role),
      replyTo,
      mentions: [],
      reactions: [],
      attachments: [],
    }
  }

  const isOwnMessage = row.sender_id === currentUserId

  if (row.recalled_at) {
    return {
      id: String(row.id),
      author: isOwnMessage ? 'me' : 'them',
      text: '',
      isRecalled: true,
      recalledAt: row.recalled_at,
      isE2ee: false,
      e2eeType: null,
      senderId: row.sender_id,
      time: formatRelativeTime(row.created_at),
      type: 'text',
      state: undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      isEdited: false,
      isPinned: false,
      senderAvatar: row.sender_avatar_url,
      senderName: row.sender_name,
      senderVerifiedBadge: resolveVerifiedBadge(row.sender_verified_badge, row.sender_role),
      replyTo: null,
      mentions: [],
      reactions: [],
      attachments: [],
      commentCount: 0,
    }
  }
  const messageState = isOwnMessage
    ? row.latest_read_at
      ? 'seen'
      : row.latest_delivered_at
        ? 'delivered'
        : row.status
    : undefined

  let parsedMetadata = null
  if (row.metadata) {
    try {
      parsedMetadata = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata
    } catch {
      parsedMetadata = null
    }
  }

  return {
    id: String(row.id),
    author: isOwnMessage ? 'me' : 'them',
    text: row.body || '',
    ...(parsedMetadata ? { metadata: parsedMetadata } : {}),
    isE2ee: Boolean(row.is_e2ee),
    e2eeType: row.e2ee_type,
    senderId: row.sender_id,
    time: formatRelativeTime(row.created_at),
    type: row.type,
    state: messageState,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    readAt: isOwnMessage ? row.latest_read_at : undefined,
    seenAt: isOwnMessage ? formatRelativeTime(row.latest_read_at) : undefined,
    isEdited: Boolean(row.edited_at),
    isPinned: Boolean(row.pinned_at),
    pinnedAt: row.pinned_at || undefined,
    pinnedBy: row.pinned_at ? (row.pinned_by_name || undefined) : undefined,
    senderAvatar: row.sender_avatar_url,
    senderName: row.sender_name,
    senderVerifiedBadge: resolveVerifiedBadge(row.sender_verified_badge, row.sender_role),
    replyTo,
    mentions: mentionsByMessage[row.id] || [],
    reactions: reactionsByMessage[row.id] || [],
    attachments: attachmentsByMessage[row.id] || [],
    commentCount: Number(commentCountByMessage[row.id] || 0),
    ...(reportedMessageIdSet && reportedMessageIdSet.has(Number(row.id)) ? { reportedByMe: true } : {}),
  }
}

module.exports = {
  accentColors,
  formatOfflineDuration,
  formatRelativeTime,
  getAttachmentPreview,
  getConversationLastMessagePreview,
  getPresenceLabel,
  mapAttachment,
  mapMessage,
}
