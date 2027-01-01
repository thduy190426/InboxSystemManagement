const { verifyPassword } = require('../../utils/passwordHash')
const { pool } = require('../../config/db')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const { sendSecurityAlertEmail } = require('../../services/mail.service')
const { recordLoginAttemptSafely } = require('../../services/security/loginAnomaly.service')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { getSystemSettings } = require('../../services/platformSettings.service')
const { guardAccountLifecycleOnLogin } = require('../../services/user/accountLifecycle.service')
const {
  AUTH_USER_SELECT_COLUMNS,
  MAX_TWO_FACTOR_ATTEMPTS,
  TWO_FACTOR_SETUP_TTL_MS,
  cleanupExpiredTwoFactorChallenges,
  completeAuthenticatedLogin,
  ensureTwoFactorChallengesTable,
  generateBackupCodePairs,
  verifyBackupCodeAgainstList,
} = require('../../services/auth/authSession.service')
const { authenticator } = require('otplib')
const qrcode = require('qrcode')

authenticator.options = { window: 1 }

async function setup2FA(req, res, next) {
  try {
    await ensureTwoFactorChallengesTable()
    await ensureUserProfileColumns()
    await cleanupExpiredTwoFactorChallenges()
    const user = req.user
    const [statusRows] = await pool.execute(
      'SELECT two_factor_enabled FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [user.id],
    )
    if (!statusRows[0]) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' })
    }
    if (Number(statusRows[0].two_factor_enabled) === 1) {
      return res.status(409).json({
        success: false,
        code: 'TWO_FACTOR_ALREADY_ENABLED',
        message: 'Tài khoản đã bật xác thực 2 bước. Vui lòng tắt 2FA trước khi thiết lập lại.',
      })
    }
    const secret = authenticator.generateSecret()
    const challengeKey = `setup:${user.id}`
    const expiresAt = new Date(Date.now() + TWO_FACTOR_SETUP_TTL_MS)

    await pool.execute(
      `INSERT INTO two_factor_challenges (challenge_key, kind, user_id, secret, attempts, expires_at)
       VALUES (?, 'setup', ?, ?, 0, ?)
       ON DUPLICATE KEY UPDATE secret = VALUES(secret), attempts = 0, expires_at = VALUES(expires_at)`,
      [challengeKey, user.id, secret, expiresAt],
    )

    const otpauth = authenticator.keyuri(user.email, 'InboxSystem', secret)
    const qrCodeUrl = await qrcode.toDataURL(otpauth)
    res.json({ success: true, secret, qrCodeUrl })
  } catch (e) {
    next(e)
  }
}

async function verifySetup2FA(req, res, next) {
  let connection = null
  let transactionOpen = false

  try {
    const { token } = req.body || {}
    if (typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({ success: false, message: 'Mã xác thực không hợp lệ' })
    }

    await ensureTwoFactorChallengesTable()
    await ensureUserProfileColumns()
    const challengeKey = `setup:${req.user.id}`

    connection = await pool.getConnection()
    await connection.beginTransaction()
    transactionOpen = true

    const [challengeRows] = await connection.execute(
      `SELECT challenge_key, secret, attempts, expires_at
       FROM two_factor_challenges
       WHERE challenge_key = ? AND kind = 'setup' AND user_id = ?
       LIMIT 1 FOR UPDATE`,
      [challengeKey, req.user.id],
    )
    const pending = challengeRows[0]
    if (!pending || !pending.secret || new Date(pending.expires_at).getTime() <= Date.now()) {
      await connection.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [challengeKey])
      await connection.commit()
      transactionOpen = false
      return res.status(400).json({
        success: false,
        message: 'Phiên thiết lập 2FA đã hết hạn. Vui lòng tạo lại mã QR.',
      })
    }

    if (Number(pending.attempts || 0) >= MAX_TWO_FACTOR_ATTEMPTS) {
      await connection.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [challengeKey])
      await connection.commit()
      transactionOpen = false
      return res.status(429).json({
        success: false,
        code: 'OTP_ATTEMPTS_EXHAUSTED',
        message: 'Bạn đã nhập sai mã 2FA quá nhiều lần. Vui lòng tạo lại mã QR.',
      })
    }

    const isValid = authenticator.verify({ token: token.trim(), secret: pending.secret })
    if (!isValid) {
      const nextAttempts = Number(pending.attempts || 0) + 1
      if (nextAttempts >= MAX_TWO_FACTOR_ATTEMPTS) {
        await connection.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [challengeKey])
        await connection.commit()
        transactionOpen = false
        return res.status(429).json({
          success: false,
          code: 'OTP_ATTEMPTS_EXHAUSTED',
          message: 'Bạn đã nhập sai mã 2FA quá 5 lần. Vui lòng tạo lại mã QR.',
        })
      }
      await connection.execute('UPDATE two_factor_challenges SET attempts = ? WHERE challenge_key = ?', [
        nextAttempts,
        challengeKey,
      ])
      await connection.commit()
      transactionOpen = false
      return res.status(400).json({ success: false, message: 'Mã xác thực không đúng' })
    }

    const [lockedUsers] = await connection.execute(
      'SELECT two_factor_enabled FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE',
      [req.user.id],
    )
    if (!lockedUsers[0]) {
      await connection.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [challengeKey])
      await connection.commit()
      transactionOpen = false
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' })
    }
    if (Number(lockedUsers[0].two_factor_enabled) === 1) {
      await connection.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [challengeKey])
      await connection.commit()
      transactionOpen = false
      return res.status(409).json({
        success: false,
        code: 'TWO_FACTOR_ALREADY_ENABLED',
        message: 'Tài khoản đã bật xác thực 2 bước. Vui lòng tắt 2FA trước khi thiết lập lại.',
      })
    }

    await connection.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [challengeKey])
    const { plainCodes, hashedCodes } = generateBackupCodePairs()
    await connection.execute(
      'UPDATE users SET two_factor_secret = ?, two_factor_enabled = 1, two_factor_backup_codes = ? WHERE id = ?',
      [pending.secret, JSON.stringify(hashedCodes), req.user.id],
    )

    await connection.commit()
    transactionOpen = false
    connection.release()
    connection = null

    invalidateUserSessionCache(req.user.id)
    if (req.user?.email) {
      sendSecurityAlertEmail({
        email: req.user.email,
        fullName: req.user.full_name,
        subject: 'Xác thực 2 bước (2FA) đã được bật',
        title: 'Đã kích hoạt Xác thực 2 bước (2FA)',
        description: 'Tài khoản Inbox System của bạn vừa bật bảo mật xác thực 2 bước (TOTP). Hãy lưu giữ bộ mã dự phòng ở nơi an toàn.',
      }).catch(() => undefined)
    }
    res.json({
      success: true,
      message: 'Đã bật 2FA thành công',
      backupCodes: plainCodes,
      backupCodesRemaining: plainCodes.length,
    })
  } catch (e) {
    if (connection && transactionOpen) {
      try {
        await connection.rollback()
      } catch {
        connection.destroy()
        connection = null
      }
    }
    next(e)
  } finally {
    if (connection) connection.release()
  }
}

async function regenerateBackupCodes(req, res, next) {
  try {
    const { token, password } = req.body || {}
    if (typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mã xác thực 6 số' })
    }

    await ensureUserProfileColumns()
    const [rows] = await pool.execute(
      'SELECT id, password_hash, two_factor_secret, two_factor_enabled FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [req.user.id],
    )
    const user = rows[0]
    if (!user || !user.two_factor_enabled || !user.two_factor_secret) {
      return res.status(400).json({ success: false, message: 'Tài khoản chưa kích hoạt xác thực 2 bước' })
    }

    if (user.password_hash) {
      if (typeof password !== 'string' || !password) {
        return res.status(400).json({ success: false, message: 'Vui lòng nhập mật khẩu hiện tại' })
      }
      const isPasswordValid = await verifyPassword(password, user.password_hash)
      if (!isPasswordValid) {
        return res.status(422).json({ success: false, code: 'INVALID_CURRENT_PASSWORD', message: 'Mật khẩu không đúng' })
      }
    }

    if (!authenticator.verify({ token: token.trim(), secret: user.two_factor_secret })) {
      return res.status(400).json({ success: false, message: 'Mã xác thực 6 số không đúng' })
    }

    const { plainCodes, hashedCodes } = generateBackupCodePairs()
    await pool.execute(
      'UPDATE users SET two_factor_backup_codes = ? WHERE id = ?',
      [JSON.stringify(hashedCodes), user.id],
    )
    invalidateUserSessionCache(user.id)
    res.json({
      success: true,
      message: 'Đã tạo lại bộ mã dự phòng mới',
      backupCodes: plainCodes,
      backupCodesRemaining: plainCodes.length,
    })
  } catch (e) {
    next(e)
  }
}

async function disable2FA(req, res, next) {
  try {
    const { token, password } = req.body || {}
    await ensureUserProfileColumns()
    const [rows] = await pool.execute(
      'SELECT id, password_hash, two_factor_secret, two_factor_backup_codes FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [req.user.id],
    )
    const user = rows[0]
    if (!user) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản' })

    if (user.password_hash) {
      if (typeof password !== 'string' || !password) {
        return res.status(400).json({ success: false, message: 'Vui lòng nhập mật khẩu hiện tại' })
      }
      const isPasswordValid = await verifyPassword(password, user.password_hash)
      if (!isPasswordValid) return res.status(422).json({ success: false, code: 'INVALID_CURRENT_PASSWORD', message: 'Mật khẩu không đúng' })
    }

    const trimmedToken = typeof token === 'string' ? token.trim() : ''
    if (!trimmedToken) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mã xác thực 2FA hoặc mã dự phòng' })
    }

    const secret = user.two_factor_secret
    let verified = false
    if (secret && /^\d{6}$/.test(trimmedToken)) {
      verified = authenticator.verify({ token: trimmedToken, secret })
    }
    if (!verified) {
      const backupMatch = verifyBackupCodeAgainstList(user.two_factor_backup_codes, trimmedToken)
      verified = backupMatch.matched
    }

    if (!verified) {
      return res.status(400).json({ success: false, message: 'Mã xác thực không đúng' })
    }

    await pool.execute(
      'UPDATE users SET two_factor_secret = NULL, two_factor_enabled = 0, two_factor_backup_codes = NULL WHERE id = ?',
      [user.id],
    )
    invalidateUserSessionCache(user.id)
    if (req.user?.email) {
      sendSecurityAlertEmail({
        email: req.user.email,
        fullName: req.user.full_name,
        subject: 'Cảnh báo bảo mật: Xác thực 2 bước (2FA) đã tắt',
        title: 'Đã tắt Xác thực 2 bước (2FA)',
        description: 'Tính năng xác thực 2 bước (2FA) trên tài khoản Inbox System của bạn vừa bị tắt.',
      }).catch(() => undefined)
    }
    res.json({ success: true, message: 'Đã tắt 2FA thành công' })
  } catch (e) {
    next(e)
  }
}

async function login2FA(req, res, next) {
  let connection = null
  let transactionOpen = false

  try {
    const { tempToken, token } = req.body || {}
    if (typeof tempToken !== 'string' || typeof token !== 'string' || !tempToken.trim() || !token.trim()) {
      return res.status(400).json({ message: 'Mã xác thực không hợp lệ' })
    }
    const trimmedTempToken = tempToken.trim()
    const trimmedToken = token.trim()

    await ensureTwoFactorChallengesTable()
    await ensureUserProfileColumns()

    connection = await pool.getConnection()
    await connection.beginTransaction()
    transactionOpen = true

    const [challengeRows] = await connection.execute(
      `SELECT challenge_key, user_id, attempts, expires_at
       FROM two_factor_challenges
       WHERE challenge_key = ? AND kind = 'login'
       LIMIT 1 FOR UPDATE`,
      [trimmedTempToken],
    )
    const cached = challengeRows[0]
    if (!cached || new Date(cached.expires_at).getTime() <= Date.now()) {
      await connection.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [trimmedTempToken])
      await connection.commit()
      transactionOpen = false
      return res.status(401).json({ message: 'Phiên đăng nhập đã hết hạn' })
    }
    if (Number(cached.attempts || 0) >= MAX_TWO_FACTOR_ATTEMPTS) {
      await connection.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [trimmedTempToken])
      await connection.commit()
      transactionOpen = false
      return res.status(429).json({
        code: 'OTP_ATTEMPTS_EXHAUSTED',
        message: 'Nhập sai mã 2FA quá nhiều lần. Vui lòng đăng nhập lại.',
      })
    }

    const [userRow] = await connection.execute(
      `SELECT ${AUTH_USER_SELECT_COLUMNS}
       FROM users WHERE id = ? AND is_active = 1 AND deleted_at IS NULL LIMIT 1 FOR UPDATE`,
      [cached.user_id],
    )
    const user = userRow[0]
    if (!user || !user.two_factor_enabled) {
      await connection.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [trimmedTempToken])
      await connection.commit()
      transactionOpen = false
      return res.status(400).json({ message: 'Lỗi xác thực' })
    }

    const twoFaSysSettings = await getSystemSettings()
    if (twoFaSysSettings.maintenanceMode && user.role !== 'admin' && user.role !== 'owner') {
      await connection.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [trimmedTempToken])
      await connection.commit()
      transactionOpen = false
      return res.status(503).json({
        code: 'MAINTENANCE_MODE',
        message: 'Hệ thống đang bảo trì. Vui lòng quay lại sau.',
      })
    }

    let isValid = false
    if (/^\d{6}$/.test(trimmedToken) && user.two_factor_secret) {
      isValid = authenticator.verify({ token: trimmedToken, secret: user.two_factor_secret })
    } else {
      const backupMatch = verifyBackupCodeAgainstList(user.two_factor_backup_codes, trimmedToken)
      if (backupMatch.matched) {
        isValid = true
        await connection.execute('UPDATE users SET two_factor_backup_codes = ? WHERE id = ?', [
          JSON.stringify(backupMatch.remainingCodes),
          user.id,
        ])
        user.two_factor_backup_codes = JSON.stringify(backupMatch.remainingCodes)
      }
    }

    if (!isValid) {
      recordLoginAttemptSafely({
        userId: user.id,
        authMethod: '2fa',
        outcome: 'failed_2fa',
        request: req,
        challengeKey: trimmedTempToken,
      })
      const nextAttempts = Number(cached.attempts || 0) + 1
      if (nextAttempts >= MAX_TWO_FACTOR_ATTEMPTS) {
        await connection.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [trimmedTempToken])
        await connection.commit()
        transactionOpen = false
        return res.status(429).json({
          code: 'OTP_ATTEMPTS_EXHAUSTED',
          remainingAttempts: 0,
          message: 'Bạn đã nhập sai mã 2FA quá 5 lần. Vui lòng đăng nhập lại.',
        })
      }
      await connection.execute('UPDATE two_factor_challenges SET attempts = ? WHERE challenge_key = ?', [
        nextAttempts,
        trimmedTempToken,
      ])
      await connection.commit()
      transactionOpen = false
      const remainingAttempts = MAX_TWO_FACTOR_ATTEMPTS - nextAttempts
      return res.status(400).json({
        remainingAttempts,
        message: `Mã xác thực không đúng. Bạn còn ${remainingAttempts} lần thử.`,
      })
    }

    await connection.execute('DELETE FROM two_factor_challenges WHERE challenge_key = ?', [trimmedTempToken])
    await connection.commit()
    transactionOpen = false
    connection.release()
    connection = null

    const lifecycleResponse = await guardAccountLifecycleOnLogin(user, res)
    if (lifecycleResponse) {
      return lifecycleResponse
    }

    return completeAuthenticatedLogin(user, req, res, { loginMessage: 'Đăng nhập thành công', authMethod: '2fa' })
  } catch (e) {
    if (connection && transactionOpen) {
      try {
        await connection.rollback()
      } catch {
        connection.destroy()
        connection = null
      }
    }
    next(e)
  } finally {
    if (connection) connection.release()
  }
}

module.exports = {
  disable2FA,
  login2FA,
  regenerateBackupCodes,
  setup2FA,
  verifySetup2FA,
}
