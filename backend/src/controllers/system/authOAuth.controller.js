const { randomUUID } = require('crypto')
const { pool } = require('../../config/db')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const { getSystemSettings } = require('../../services/platformSettings.service')
const { guardAccountLifecycleOnLogin } = require('../../services/user/accountLifecycle.service')
const {
  buildUniqueOAuthHandle,
  completeAuthenticatedLogin,
  issueTwoFactorLoginChallenge,
} = require('../../services/auth/authSession.service')

async function googleLogin(req, res, next) {
  try {
    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(503).json({
        code: 'OAUTH_NOT_CONFIGURED',
        message: 'Đăng nhập bằng Google chưa được cấu hình trên máy chủ',
      })
    }

    const { token } = req.body || {}
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ message: 'Thiếu mã xác thực Google' })
    }

    const [response, tokenInfoRes] = await Promise.all([
      fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
      }),
      fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`, {
        signal: AbortSignal.timeout(8000),
      }),
    ])
    if (!response.ok) {
      return res.status(401).json({ message: 'Token Google không hợp lệ' })
    }
    const [payload, tokenInfo] = await Promise.all([
      response.json(),
      tokenInfoRes.ok ? tokenInfoRes.json() : Promise.resolve(null),
    ])

    if (!payload.email || payload.email_verified === false) {
      return res.status(400).json({ message: 'Tài khoản Google chưa có Email hoặc chưa được xác thực' })
    }

    const aud = tokenInfo?.aud || tokenInfo?.azp
    if (!aud || aud !== process.env.GOOGLE_CLIENT_ID) {
      return res.status(401).json({ message: 'Google token không khớp ứng dụng đã cấu hình' })
    }

    const normalizedEmail = String(payload.email).trim().toLowerCase()
    await ensureUserProfileColumns()
    const [users] = await pool.execute(
      `SELECT *, (deletion_scheduled_at IS NOT NULL AND deletion_scheduled_at <= CURRENT_TIMESTAMP) AS is_deletion_expired
       FROM users WHERE email = ? AND deleted_at IS NULL LIMIT 1`,
      [normalizedEmail],
    )
    let user = users[0]

    if (!user) {
      const sysSettings = await getSystemSettings()
      if (!sysSettings.allowRegistration) {
        return res.status(403).json({
          code: 'REGISTRATION_DISABLED',
          message: 'Hệ thống hiện đang tạm đóng đăng ký tài khoản mới',
        })
      }

      const handle = await buildUniqueOAuthHandle(normalizedEmail)
      const publicId = randomUUID()
      const displayName = String(payload.name || normalizedEmail.split('@')[0] || 'Người dùng mới').trim().slice(0, 80)
      const [result] = await pool.execute(
        `INSERT INTO users (
          public_id, email, full_name, display_name, handle, avatar_url, is_email_verified,
          password_hash, presence, role, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'offline', 'user', 1)`,
        [publicId, normalizedEmail, displayName, displayName, handle, payload.picture || null, ''],
      )
      const [newUsers] = await pool.execute('SELECT * FROM users WHERE id = ?', [result.insertId])
      user = newUsers[0]
    }

    if (!user.is_active) {
      return res.status(403).json({
        code: 'ACCOUNT_DISABLED',
        message: 'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết.',
      })
    }

    const oauthSysSettings = await getSystemSettings()
    if (oauthSysSettings.maintenanceMode && user.role !== 'admin' && user.role !== 'owner') {
      return res.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: 'Hệ thống đang bảo trì. Vui lòng quay lại sau.',
      })
    }

    if (user.two_factor_enabled) {
      return issueTwoFactorLoginChallenge(user, res)
    }

    const lifecycleResponse = await guardAccountLifecycleOnLogin(user, res)
    if (lifecycleResponse) {
      return lifecycleResponse
    }

    return completeAuthenticatedLogin(user, req, res, { loginMessage: 'Đăng nhập thành công', authMethod: 'google' })
  } catch (error) {
    next(error)
  }
}

async function facebookLogin(req, res, next) {
  try {
    if (!process.env.FACEBOOK_APP_ID || !process.env.FACEBOOK_APP_SECRET) {
      return res.status(503).json({
        code: 'OAUTH_NOT_CONFIGURED',
        message: 'Đăng nhập bằng Facebook chưa được cấu hình trên máy chủ',
      })
    }

    const { token } = req.body || {}
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ message: 'Thiếu mã xác thực Facebook' })
    }

    const appAccessToken = `${process.env.FACEBOOK_APP_ID}|${process.env.FACEBOOK_APP_SECRET}`
    const [response, debugRes] = await Promise.all([
      fetch(
        `https://graph.facebook.com/me?fields=id,name,email,picture.type(large)&access_token=${encodeURIComponent(token)}`,
        { signal: AbortSignal.timeout(8000) },
      ),
      fetch(
        `https://graph.facebook.com/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(appAccessToken)}`,
        { signal: AbortSignal.timeout(8000) },
      ),
    ])
    const [payload, debugData] = await Promise.all([
      response.json(),
      debugRes.ok ? debugRes.json() : Promise.resolve(null),
    ])

    if (!response.ok || payload.error || !payload.id) {
      return res.status(400).json({ message: 'Token Facebook không hợp lệ' })
    }

    if (!debugData?.data?.is_valid || String(debugData?.data?.app_id) !== String(process.env.FACEBOOK_APP_ID)) {
      return res.status(401).json({ message: 'Facebook token không khớp ứng dụng đã cấu hình' })
    }

    const hasRealEmail = Boolean(payload.email && typeof payload.email === 'string')
    const email = hasRealEmail
      ? String(payload.email).trim().toLowerCase()
      : `${payload.id}@facebook.local`

    await ensureUserProfileColumns()
    const [users] = await pool.execute(
      `SELECT id, public_id, full_name, display_name, handle, email, phone, gender, address, birth_date,
              avatar_url, cover_url, bio, status_message, status_emoji, status_expires_at,
              role, is_verified_badge, plan_tier, presence, is_email_verified, is_active,
              password_hash, two_factor_enabled, last_seen_at, online_since,
              show_activity_status, show_phone, show_address, show_gender, show_birth_date,
              show_bio, show_status_message, show_typing_indicator, show_read_receipts,
              allow_post_tagging, review_tagged_posts,
              deactivated_at, deactivation_reason, deletion_scheduled_at, deletion_requested_at,
              deletion_reason, deleted_at, created_at, updated_at,
              (deletion_scheduled_at IS NOT NULL AND deletion_scheduled_at <= CURRENT_TIMESTAMP) AS is_deletion_expired
       FROM users WHERE email = ? AND deleted_at IS NULL LIMIT 1`,
      [email],
    )
    let user = users[0]

    // Prevent silent takeover of an existing unverified password account via unverified OAuth email match.
    if (user && hasRealEmail && user.password_hash && !user.is_email_verified) {
      return res.status(403).json({
        code: 'OAUTH_EMAIL_VERIFICATION_REQUIRED',
        message: 'Email này đã gắn với tài khoản chưa xác thực. Vui lòng xác thực email trước khi đăng nhập bằng Facebook.',
      })
    }

    if (!user) {
      const sysSettings = await getSystemSettings()
      if (!sysSettings.allowRegistration) {
        return res.status(403).json({
          code: 'REGISTRATION_DISABLED',
          message: 'Hệ thống hiện đang tạm đóng đăng ký tài khoản mới',
        })
      }

      const handle = await buildUniqueOAuthHandle(hasRealEmail ? email : `fb${payload.id}`)
      const picture = payload.picture?.data?.url || null
      const publicId = randomUUID()
      const displayName = String(payload.name || 'Người dùng mới').trim().slice(0, 80)

      const [result] = await pool.execute(
        `INSERT INTO users (
          public_id, email, full_name, display_name, handle, avatar_url, is_email_verified,
          password_hash, presence, role, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'offline', 'user', 1)`,
        [publicId, email, displayName, displayName, handle, picture, 1, ''],
      )
      const [newUsers] = await pool.execute('SELECT * FROM users WHERE id = ?', [result.insertId])
      user = newUsers[0]
    }

    if (!user.is_active) {
      return res.status(403).json({
        code: 'ACCOUNT_DISABLED',
        message: 'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết.',
      })
    }

    const fbSysSettings = await getSystemSettings()
    if (fbSysSettings.maintenanceMode && user.role !== 'admin' && user.role !== 'owner') {
      return res.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: 'Hệ thống đang bảo trì. Vui lòng quay lại sau.',
      })
    }

    if (user.two_factor_enabled) {
      return issueTwoFactorLoginChallenge(user, res)
    }

    const lifecycleResponse = await guardAccountLifecycleOnLogin(user, res)
    if (lifecycleResponse) {
      return lifecycleResponse
    }

    return completeAuthenticatedLogin(user, req, res, { loginMessage: 'Đăng nhập thành công', authMethod: 'facebook' })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  facebookLogin,
  googleLogin,
}
