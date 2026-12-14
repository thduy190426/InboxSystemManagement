const express = require('express')
const {
  listBlockedUsers,
  listFriends,
  listIncomingRequests,
  listMutualFriends,
  listOutgoingRequests,
  listSuggestions,
  searchUsers,
} = require('../../controllers/core/contact.controller')
const {
  acceptFriendRequest,
  blockContact,
  cancelFriendRequest,
  declineFriendRequest,
  sendFriendRequest,
  unblockContact,
  unfriend,
  updateContactNickname,
} = require('../../controllers/core/contactActions.controller')
const {
  contactMutationRateLimit,
  friendRequestRateLimit,
  searchRateLimit,
} = require('../../middleware/rateLimit.middleware')

const router = express.Router()

router.get('/search', searchRateLimit, searchUsers)
router.get('/friends', listFriends)
router.get('/requests', listIncomingRequests)
router.get('/requests/outgoing', listOutgoingRequests)
router.get('/blocked', listBlockedUsers)
router.get('/suggestions', listSuggestions)
router.get('/:userId/mutual-friends', listMutualFriends)
router.post('/request', friendRequestRateLimit, sendFriendRequest)
router.post('/:contactId/accept', contactMutationRateLimit, acceptFriendRequest)
router.post('/:contactId/decline', contactMutationRateLimit, declineFriendRequest)
router.post('/:contactId/block', contactMutationRateLimit, blockContact)
router.post('/:contactId/unblock', contactMutationRateLimit, unblockContact)
router.patch('/:contactId/nickname', contactMutationRateLimit, updateContactNickname)
router.delete('/:contactId/request', contactMutationRateLimit, cancelFriendRequest)
router.delete('/:contactId', contactMutationRateLimit, unfriend)

module.exports = router
