const express = require('express')
const {
  acceptMessageRequest,
  addGroupMember,
  archiveConversation,
  closePollMessage,
  createAttachmentMessage,
  createDirectConversation,
  createGifMessage,
  createGroupConversation,
  createMessage,
  createPollMessage,
  createSecretConversation,
  declineMessageRequest,
  deleteMessage,
  votePollMessage,
  disbandGroupConversation,
  forwardMessage,
  getActiveConversationCall,
  getCallIceServers,
  getConversationMembers,
  getGroupInvite,
  hideConversation,
  listConversationCalls,
  listConversationLinks,
  listGroupJoinRequests,
  getTypingStatus,
  leaveGroupConversation,
  requestGroupJoin,
  resetGroupInvite,
  reviewGroupJoinRequest,
  updateMessage,
  getMessages,
  listConversations,
  markAttachmentViewedOnce,
  markConversationDelivered,
  markConversationRead,
  markConversationUnread,
  removeMessageReaction,
  recallMessage,
  removeGroupMember,
  reportMessage,
  searchConversationMessages,
  toggleMessageReaction,
  toggleMessagePin,
  unarchiveConversation,
  updateConversationSettings,
  updateConversationQuickEmoji,
  updateGroupConversation,
  updateGroupMemberNickname,
  updateGroupMemberRole,
  updateTypingStatus,
  transferGroupOwner,
  updateConversationBackground,
} = require('../../controllers/core/conversation.controller')
const { avatarUpload, messageUpload, backgroundUpload } = require('../../config/upload')
const {
  attachmentUploadRateLimit,
  createConversationRateLimit,
  createGroupRateLimit,
  groupInviteRateLimit,
  reactionRateLimit,
  reportMessageRateLimit,
  searchRateLimit,
  sendMessageRateLimit,
  typingRateLimit,
} = require('../../middleware/rateLimit.middleware')

const router = express.Router()

router.get('/', listConversations)
router.get('/calls/ice-servers', getCallIceServers)
router.post('/direct', createConversationRateLimit, createDirectConversation)
router.post('/secret', createConversationRateLimit, createSecretConversation)
router.post('/groups', createGroupRateLimit, avatarUpload.single('avatar'), createGroupConversation)
router.get('/:conversationId/calls/active', getActiveConversationCall)
router.get('/:conversationId/calls', listConversationCalls)
router.get('/:conversationId/links', listConversationLinks)
router.get('/:conversationId/invite', getGroupInvite)
router.get('/:conversationId/join-requests', listGroupJoinRequests)
router.get('/:conversationId/members', getConversationMembers)
router.get('/:conversationId/messages/search', searchRateLimit, searchConversationMessages)
router.get('/:conversationId/messages', getMessages)
router.get('/:conversationId/typing', getTypingStatus)
router.post('/:conversationId/members', addGroupMember)
router.post('/join/:token', groupInviteRateLimit, requestGroupJoin)
router.post('/:conversationId/invite/reset', groupInviteRateLimit, resetGroupInvite)
router.post('/:conversationId/join-requests/:requestId/review', reviewGroupJoinRequest)
router.post('/:conversationId/messages', sendMessageRateLimit, createMessage)
router.post(
  '/:conversationId/messages/attachments',
  attachmentUploadRateLimit,
  messageUpload.single('attachment'),
  createAttachmentMessage,
)
router.post('/:conversationId/messages/gif', sendMessageRateLimit, createGifMessage)
router.post('/:conversationId/messages/poll', sendMessageRateLimit, createPollMessage)
router.post('/:conversationId/messages/:messageId/vote', reactionRateLimit, votePollMessage)
router.post('/:conversationId/polls', sendMessageRateLimit, createPollMessage)
router.post('/:conversationId/polls/:pollId/vote', reactionRateLimit, votePollMessage)
router.post('/:conversationId/polls/:messageId/close', closePollMessage)
router.post('/:conversationId/messages/:messageId/view-once', markAttachmentViewedOnce)
router.post('/:conversationId/message-request/accept', acceptMessageRequest)
router.post('/:conversationId/message-request/decline', declineMessageRequest)
router.post('/:conversationId/read', markConversationRead)
router.post('/:conversationId/unread', markConversationUnread)
router.post('/:conversationId/delivered', markConversationDelivered)
router.post('/:conversationId/messages/:messageId/forward', sendMessageRateLimit, forwardMessage)
router.post('/:conversationId/messages/:messageId/pin', toggleMessagePin)
router.post('/:conversationId/messages/:messageId/report', reportMessageRateLimit, reportMessage)
router.post('/:conversationId/messages/:messageId/reactions', reactionRateLimit, toggleMessageReaction)
router.post('/:conversationId/typing', typingRateLimit, updateTypingStatus)
router.post('/:conversationId/archive', archiveConversation)
router.post('/:conversationId/unarchive', unarchiveConversation)
router.post('/:conversationId/leave', leaveGroupConversation)
router.patch('/:conversationId/group', avatarUpload.single('avatar'), updateGroupConversation)
router.patch('/:conversationId/settings', updateConversationSettings)
router.patch('/:conversationId/quick-emoji', updateConversationQuickEmoji)
router.patch('/:conversationId/background', backgroundUpload.single('backgroundImage'), updateConversationBackground)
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
