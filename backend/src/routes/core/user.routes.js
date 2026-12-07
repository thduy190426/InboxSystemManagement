const express = require('express')
const { avatarUpload } = require('../../config/upload')
const {
  changePasswordRateLimit,
  reportMessageRateLimit,
  updateProfileRateLimit,
  uploadAvatarRateLimit,
} = require('../../middleware/rateLimit.middleware')
const {
  changePassword,
  deactivateAccount,
  deleteAccount,
  getProfile,
  listSessions,
  reportUser,
  revokeOtherSessions,
  revokeSession,
  updateAvatar,
  updatePrivacy,
  updateProfile,
} = require('../../controllers/core/user.controller')

const router = express.Router()

router.get('/me', getProfile)
router.patch('/me', updateProfileRateLimit, updateProfile)
router.patch('/me/password', changePasswordRateLimit, changePassword)
router.patch('/me/privacy', updatePrivacy)
router.patch('/me/avatar', uploadAvatarRateLimit, avatarUpload.single('avatar'), updateAvatar)
router.get('/me/sessions', listSessions)
router.delete('/me/sessions/others', revokeOtherSessions)
router.delete('/me/sessions/:sessionId', revokeSession)
router.post('/me/deactivate', changePasswordRateLimit, deactivateAccount)
router.delete('/me', deleteAccount)
router.post('/:userId/report', reportMessageRateLimit, reportUser)

module.exports = router
