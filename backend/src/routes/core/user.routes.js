const express = require('express')
const { avatarUpload, coverUpload } = require('../../config/upload')
const {
  changePasswordRateLimit,
  contactMutationRateLimit,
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
  acknowledgeLoginActivity,
  confirmLoginActivity,
  listLoginActivity,
  listTrustedDevices,
  rejectLoginActivity,
  requestSecurityReauthOtp,
  revokeTrustedDevice,
} = require('../../controllers/core/loginSecurity.controller')
const {
  blockUser,
  deactivateAccount,
  deleteAccount,
  reportUser,
  unblockUser,
} = require('../../controllers/core/accountSafety.controller')
const {
  getClientState,
  patchClientState,
} = require('../../controllers/core/clientState.controller')
const {
  confirmEmailChange,
  confirmPhoneChange,
  exportMyData,
  listMyOauthAccounts,
  requestEmailChange,
  requestPhoneChange,
  unlinkMyOauthAccount,
} = require('../../controllers/core/accountExtras.controller')
const timelineRoutes = require('./timeline.routes')

const router = express.Router()

router.get('/me', getProfile)
router.get('/me/client-state', getClientState)
router.patch('/me/client-state', updateProfileRateLimit, patchClientState)
router.patch('/me', updateProfileRateLimit, updateProfile)
router.patch('/me/password', changePasswordRateLimit, changePassword)
router.patch('/me/privacy', updateProfileRateLimit, updatePrivacy)
router.patch('/me/avatar', uploadAvatarRateLimit, avatarUpload.single('avatar'), updateAvatar)
router.patch('/me/cover', uploadAvatarRateLimit, coverUpload.single('cover'), updateCover)
router.get('/me/sessions', listSessions)
router.delete('/me/sessions/others', revokeOtherSessions)
router.delete('/me/sessions/:sessionId', revokeSession)
router.get('/me/security/login-activity', listLoginActivity)
router.post('/me/security/login-activity/reauth-challenge', changePasswordRateLimit, requestSecurityReauthOtp)
router.post('/me/security/login-activity/:eventId/confirm', changePasswordRateLimit, confirmLoginActivity)
router.post('/me/security/login-activity/:eventId/reject', changePasswordRateLimit, rejectLoginActivity)
router.post('/me/security/login-activity/:eventId/acknowledge', changePasswordRateLimit, acknowledgeLoginActivity)
router.get('/me/security/trusted-devices', listTrustedDevices)
router.delete('/me/security/trusted-devices/:deviceId', revokeTrustedDevice)
router.post('/me/email/request-change', changePasswordRateLimit, requestEmailChange)
router.post('/me/email/confirm-change', changePasswordRateLimit, confirmEmailChange)
router.post('/me/phone/request-change', changePasswordRateLimit, requestPhoneChange)
router.post('/me/phone/confirm-change', changePasswordRateLimit, confirmPhoneChange)
router.get('/me/export', updateProfileRateLimit, exportMyData)
router.get('/me/oauth-accounts', listMyOauthAccounts)
router.delete('/me/oauth-accounts/:provider', changePasswordRateLimit, unlinkMyOauthAccount)
router.post('/me/deactivate', changePasswordRateLimit, deactivateAccount)
router.delete('/me', changePasswordRateLimit, deleteAccount)

router.use('/', timelineRoutes)

// Public profile, block & report
router.post('/:userId/block', contactMutationRateLimit, blockUser)
router.delete('/:userId/block', contactMutationRateLimit, unblockUser)
router.post('/:userId/report', reportMessageRateLimit, reportUser)
router.get('/:userId', getPublicProfile)

module.exports = router
