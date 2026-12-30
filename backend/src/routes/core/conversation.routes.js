const express = require('express')
const {
  acceptMessageRequest,
  archiveConversation,
  clearAllCallHistory,
  createDirectConversation,
  createSecretConversation,
  declineMessageRequest,
  deleteCallHistoryEntry,
  getActiveConversationCall,
  getCallIceServers,
  getTypingStatus,
  hideConversation,
  listAllUserCalls,
  listConversationCalls,
  listConversations,
  markConversationUnread,
  unarchiveConversation,
  updateConversationBackground,
  updateConversationQuickEmoji,
  updateConversationSettings,
  updateTypingStatus,
} = require('../../controllers/core/conversation.controller')
const {
  addGroupMember,
  createGroupConversation,
  disbandGroupConversation,
  getConversationMembers,
  leaveGroupConversation,
  removeGroupMember,
  transferGroupOwner,
  updateGroupConversation,
  updateGroupMemberNickname,
  updateGroupMemberRole,
} = require('../../controllers/core/group.controller')
const {
  getGroupInvite,
  listGroupBannedUsers,
  listGroupJoinRequests,
  requestGroupJoin,
  resetGroupInvite,
  reviewGroupJoinRequest,
  revokeGroupInvite,
  unbanGroupUser,
} = require('../../controllers/core/groupInvite.controller')
const {
  createAttachmentMessage,
  createGifMessage,
  createMessage,
  getMessages,
  listConversationLinks,
  listConversationMedia,
  markAttachmentViewedOnce,
  markConversationDelivered,
  markConversationRead,
  searchConversationMessages,
  streamConversationAttachmentMedia,
} = require('../../controllers/core/message.controller')
const {
  deleteMessage,
  forwardMessage,
  listPinnedMessages,
  recallMessage,
  removeMessageReaction,
  reportMessage,
  toggleMessagePin,
  toggleMessageReaction,
  updateMessage,
} = require('../../controllers/core/messageActions.controller')
const {
  createMessageComment,
  deleteMessageComment,
  listMessageComments,
  toggleMessageCommentLike,
  updateMessageComment,
} = require('../../controllers/core/messageComment.controller')
const {
  closePollMessage,
  createPollMessage,
  votePollMessage,
} = require('../../controllers/core/poll.controller')
const { avatarUpload, messageUpload, backgroundUpload } = require('../../config/upload')
const {
  attachmentUploadRateLimit,
  commentRateLimit,
  contactMutationRateLimit,
  createConversationRateLimit,
  createGroupRateLimit,
  groupInviteRateLimit,
  reactionRateLimit,
  reportMessageRateLimit,
  searchRateLimit,
  sendMessageRateLimit,
  typingRateLimit,
} = require('../../middleware/rateLimit.middleware')

const { pool } = require('../../config/db')
const { findActiveParticipant } = require('../../services/conversations/conversationMembership.service')

async function requireConversationParticipantBeforeUpload(request, response, next) {
  try {
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return response.status(400).json({ message: 'Hội thoại không hợp lệ' })
    }
    const participant = await findActiveParticipant(pool, conversationId, request.user.id)
    if (!participant) {
      return response.status(403).json({ message: 'Bạn không thuộc hội thoại này' })
    }
    return next()
  } catch (error) {
    return next(error)
  }
}

async function requireGroupManagerBeforeUpload(request, response, next) {
  try {
    const conversationId = Number(request.params.conversationId)
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return response.status(400).json({ message: 'Hội thoại không hợp lệ' })
    }
    const participant = await findActiveParticipant(pool, conversationId, request.user.id)
    if (!participant) {
      return response.status(403).json({ message: 'Bạn không thuộc nhóm này' })
    }
    const role = String(participant.role || 'member').toLowerCase()
    if (!['owner', 'admin', 'moderator'].includes(role)) {
      return response.status(403).json({ message: 'Chỉ Quản trị viên nhóm mới có quyền thay đổi ảnh nhóm' })
    }
    return next()
  } catch (error) {
    return next(error)
  }
}

const router = express.Router()

router.get('/', listConversations)
router.get('/calls/ice-servers', getCallIceServers)
router.param('conversationId', (_request, response, next, value) => {
  const raw = String(value || '').trim()
  const parsed = Number(raw)
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(parsed) || parsed <= 0) {
    return response.status(400).json({ message: 'Đường dẫn hội thoại không hợp lệ' })
  }
  return next()
})

router.get('/calls/history', searchRateLimit, listAllUserCalls)
router.delete('/calls/history', contactMutationRateLimit, clearAllCallHistory)
router.delete('/calls/history/:callId', contactMutationRateLimit, deleteCallHistoryEntry)
router.post('/direct', createConversationRateLimit, createDirectConversation)
router.post('/secret', createConversationRateLimit, createSecretConversation)
router.post('/groups', createGroupRateLimit, avatarUpload.single('avatar'), createGroupConversation)
router.get('/:conversationId/calls/active', getActiveConversationCall)
router.get('/:conversationId/calls', listConversationCalls)
router.get('/:conversationId/pins', listPinnedMessages)
router.get('/:conversationId/links', listConversationLinks)
router.get('/:conversationId/media', listConversationMedia)
router.get('/:conversationId/invite', getGroupInvite)
router.delete('/:conversationId/invite', groupInviteRateLimit, revokeGroupInvite)
router.get('/:conversationId/bans', listGroupBannedUsers)
router.delete('/:conversationId/bans/:userId', groupInviteRateLimit, unbanGroupUser)
router.get('/:conversationId/join-requests', listGroupJoinRequests)
router.get('/:conversationId/members', getConversationMembers)
router.get('/:conversationId/messages/search', searchRateLimit, searchConversationMessages)
router.get('/:conversationId/messages', getMessages)
router.get('/:conversationId/typing', getTypingStatus)
router.post('/:conversationId/members', groupInviteRateLimit, addGroupMember)
router.post('/join/:token', groupInviteRateLimit, requestGroupJoin)
router.post('/:conversationId/invite/reset', groupInviteRateLimit, resetGroupInvite)
router.post('/:conversationId/join-requests/:requestId/review', groupInviteRateLimit, reviewGroupJoinRequest)
router.post('/:conversationId/messages', sendMessageRateLimit, createMessage)
router.get('/:conversationId/attachments/:attachmentId/media', streamConversationAttachmentMedia)
router.post(
  '/:conversationId/messages/attachments',
  attachmentUploadRateLimit,
  requireConversationParticipantBeforeUpload,
  messageUpload.single('attachment'),
  createAttachmentMessage,
)
router.post('/:conversationId/messages/gif', sendMessageRateLimit, createGifMessage)
router.post('/:conversationId/messages/poll', sendMessageRateLimit, createPollMessage)
router.post('/:conversationId/messages/:messageId/vote', reactionRateLimit, votePollMessage)
router.post('/:conversationId/polls', sendMessageRateLimit, createPollMessage)
router.post('/:conversationId/polls/:pollId/vote', reactionRateLimit, votePollMessage)
router.post('/:conversationId/polls/:messageId/close', contactMutationRateLimit, closePollMessage)
router.post('/:conversationId/messages/:messageId/view-once', markAttachmentViewedOnce)
router.post('/:conversationId/message-request/accept', acceptMessageRequest)
router.post('/:conversationId/message-request/decline', declineMessageRequest)
router.post('/:conversationId/read', markConversationRead)
router.post('/:conversationId/unread', markConversationUnread)
router.post('/:conversationId/delivered', markConversationDelivered)
router.post('/:conversationId/messages/:messageId/forward', sendMessageRateLimit, forwardMessage)
router.post('/:conversationId/messages/:messageId/pin', contactMutationRateLimit, toggleMessagePin)
router.post('/:conversationId/messages/:messageId/report', reportMessageRateLimit, reportMessage)
router.post('/:conversationId/messages/:messageId/reactions', reactionRateLimit, toggleMessageReaction)
router.get('/:conversationId/messages/:messageId/comments', listMessageComments)
router.post('/:conversationId/messages/:messageId/comments', commentRateLimit, createMessageComment)
router.post('/:conversationId/messages/:messageId/comments/:commentId/like', reactionRateLimit, toggleMessageCommentLike)
router.patch('/:conversationId/messages/:messageId/comments/:commentId', commentRateLimit, updateMessageComment)
router.delete('/:conversationId/messages/:messageId/comments/:commentId', deleteMessageComment)
router.post('/:conversationId/typing', typingRateLimit, updateTypingStatus)
router.post('/:conversationId/archive', archiveConversation)
router.post('/:conversationId/unarchive', unarchiveConversation)
router.post('/:conversationId/leave', leaveGroupConversation)
router.patch('/:conversationId/group', requireGroupManagerBeforeUpload, avatarUpload.single('avatar'), updateGroupConversation)
router.patch('/:conversationId/settings', updateConversationSettings)
router.patch('/:conversationId/quick-emoji', updateConversationQuickEmoji)
router.patch('/:conversationId/background', attachmentUploadRateLimit, requireConversationParticipantBeforeUpload, backgroundUpload.single('backgroundImage'), updateConversationBackground)
router.patch('/:conversationId/messages/:messageId', updateMessage)
router.patch('/:conversationId/members/:userId/nickname', updateGroupMemberNickname)
router.patch('/:conversationId/members/:userId/role', updateGroupMemberRole)
router.patch('/:conversationId/members/:userId/owner', transferGroupOwner)
router.delete('/:conversationId/group', disbandGroupConversation)
router.delete('/:conversationId/members/:userId', removeGroupMember)
router.delete('/:conversationId/messages/:messageId/reactions/:emoji', removeMessageReaction)
router.delete('/:conversationId/messages/:messageId/recall', recallMessage)
router.delete('/:conversationId/messages/:messageId', deleteMessage)
router.delete('/:conversationId', hideConversation)

module.exports = router
