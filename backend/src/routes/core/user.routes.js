const express = require('express')
const { avatarUpload, coverUpload } = require('../../config/upload')
const {
  changePasswordRateLimit,
  reportMessageRateLimit,
  updateProfileRateLimit,
  uploadAvatarRateLimit,
} = require('../../middleware/rateLimit.middleware')
const {
  changePassword,
  getProfile,
  getPublicProfile,
  updateAvatar,
  updateCover,
  updatePrivacy,
  updateProfile,
} = require('../../controllers/core/user.controller')
const {
  listSessions,
  revokeOtherSessions,
  revokeSession,
} = require('../../controllers/core/session.controller')
const {
  blockUser,
  deactivateAccount,
  deleteAccount,
  reportUser,
  unblockUser,
} = require('../../controllers/core/accountSafety.controller')
const timelineRoutes = require('./timeline.routes')

const router = express.Router()

router.get('/me', getProfile)
router.patch('/me', updateProfileRateLimit, updateProfile)
router.patch('/me/password', changePasswordRateLimit, changePassword)
router.patch('/me/privacy', updateProfileRateLimit, updatePrivacy)
router.patch('/me/avatar', uploadAvatarRateLimit, avatarUpload.single('avatar'), updateAvatar)
router.patch('/me/cover', uploadAvatarRateLimit, coverUpload.single('cover'), updateCover)
router.get('/me/sessions', listSessions)
router.delete('/me/sessions/others', revokeOtherSessions)
router.delete('/me/sessions/:sessionId', revokeSession)
router.post('/me/deactivate', changePasswordRateLimit, deactivateAccount)
router.delete('/me', changePasswordRateLimit, deleteAccount)

router.use('/', timelineRoutes)

// Public profile, block & report
router.post('/:userId/block', blockUser)
router.delete('/:userId/block', unblockUser)
router.post('/:userId/report', reportMessageRateLimit, reportUser)
router.get('/:userId', getPublicProfile)

module.exports = router
