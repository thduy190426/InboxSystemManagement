const express = require('express')
const {
  acceptMessageRequest,
  archiveConversation,
  createDirectConversation,
  createSecretConversation,
  declineMessageRequest,
  getActiveConversationCall,
  getCallIceServers,
  getTypingStatus,
  hideConversation,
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
  listGroupJoinRequests,
  requestGroupJoin,
  resetGroupInvite,
  reviewGroupJoinRequest,
} = require('../../controllers/core/groupInvite.controller')
const {
  createAttachmentMessage,
  createGifMessage,
  createMessage,
  getMessages,
  listConversationLinks,
  markAttachmentViewedOnce,
  markConversationDelivered,
  markConversationRead,
  searchConversationMessages,
} = require('../../controllers/core/message.controller')
const {
  deleteMessage,
  forwardMessage,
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
router.get('/:conversationId/messages/:messageId/comments', listMessageComments)
router.post('/:conversationId/messages/:messageId/comments', commentRateLimit, createMessageComment)
router.post('/:conversationId/messages/:messageId/comments/:commentId/like', reactionRateLimit, toggleMessageCommentLike)
router.delete('/:conversationId/messages/:messageId/comments/:commentId', deleteMessageComment)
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
