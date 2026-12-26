const express = require('express')
const {
  cancelAccountRecovery,
  getAuthConfig,
  forgotPassword,
  login,
  logout,
  recoverAccount,
  refreshSession,
  register,
  resendVerification,
  resetPassword,
  touchPresence,
  verifyAccount,
} = require('../../controllers/system/auth.controller')
const {
  facebookLogin,
  googleLogin,
} = require('../../controllers/system/authOAuth.controller')
const {
  disable2FA,
  login2FA,
  regenerateBackupCodes,
  setup2FA,
  verifySetup2FA,
} = require('../../controllers/system/authTwoFactor.controller')
const { authenticate, optionalAuthenticate } = require('../../middleware/auth.middleware')
const {
  forgotPasswordRateLimit,
  forgotPasswordTargetEmailRateLimit,
  login2FARateLimit,
  loginRateLimit,
  oauthRateLimit,
  presenceRateLimit,
  registerRateLimit,
  resendVerificationRateLimit,
  resendVerificationTargetEmailRateLimit,
  resetPasswordRateLimit,
  verificationRateLimit,
  verify2FASetupRateLimit,
} = require('../../middleware/rateLimit.middleware')

const router = express.Router()

router.get('/config', getAuthConfig)
router.post('/register', registerRateLimit, register)
router.post('/login', loginRateLimit, login)
router.post('/login-2fa', login2FARateLimit, login2FA)
router.post('/account/recover', loginRateLimit, recoverAccount)
router.post('/account/recovery-cancel', loginRateLimit, cancelAccountRecovery)
router.post('/google', oauthRateLimit, googleLogin)
router.post('/facebook', oauthRateLimit, facebookLogin)
router.post('/verify', verificationRateLimit, verifyAccount)
router.post('/resend-verification', resendVerificationTargetEmailRateLimit, resendVerificationRateLimit, resendVerification)
router.post('/forgot-password', forgotPasswordTargetEmailRateLimit, forgotPasswordRateLimit, forgotPassword)
router.post('/reset-password', resetPasswordRateLimit, resetPassword)
router.post('/refresh', loginRateLimit, refreshSession)
router.post('/logout', optionalAuthenticate, logout)
router.post('/presence', authenticate, presenceRateLimit, touchPresence)
router.post('/2fa/setup', authenticate, verify2FASetupRateLimit, setup2FA)
router.post('/2fa/verify-setup', authenticate, verify2FASetupRateLimit, verifySetup2FA)
router.post('/2fa/disable', authenticate, verify2FASetupRateLimit, disable2FA)
router.post('/2fa/backup-codes/regenerate', authenticate, verify2FASetupRateLimit, regenerateBackupCodes)

module.exports = router
