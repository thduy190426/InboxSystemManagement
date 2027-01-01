const { pool } = require('../../config/db')

const PAIR_PREKEY_WINDOW_MS = 10 * 60 * 1000
const PAIR_PREKEY_LIMIT = 5
const MAX_PAIR_PREKEY_ENTRIES = 10_000
const pairPrekeyBuckets = new Map()

function allowPairPrekeyFetch(requesterId, targetId) {
  const now = Date.now()
  if (pairPrekeyBuckets.size >= MAX_PAIR_PREKEY_ENTRIES) {
    for (const [k, hits] of pairPrekeyBuckets.entries()) {
      const fresh = hits.filter((ts) => now - ts < PAIR_PREKEY_WINDOW_MS)
      if (!fresh.length) pairPrekeyBuckets.delete(k)
      else pairPrekeyBuckets.set(k, fresh)
    }
    // Enforce hard upper bound even under active flood so RAM cannot grow unbounded.
    while (pairPrekeyBuckets.size >= MAX_PAIR_PREKEY_ENTRIES) {
      const oldestKey = pairPrekeyBuckets.keys().next().value
      if (oldestKey === undefined) break
      pairPrekeyBuckets.delete(oldestKey)
    }
  }
  const key = `${requesterId}:${targetId}`
  const fresh = (pairPrekeyBuckets.get(key) || []).filter((ts) => now - ts < PAIR_PREKEY_WINDOW_MS)
  if (fresh.length >= PAIR_PREKEY_LIMIT) return false
  fresh.push(now)
  pairPrekeyBuckets.delete(key)
  pairPrekeyBuckets.set(key, fresh)
  return true
}

function isPositiveInt(value, max = 2147483647) {
  return Number.isInteger(value) && value >= 0 && value <= max
}

function isValidBase64Bytes(value, expectedByteLengths) {
  if (typeof value !== 'string' || !value || value.length > 512) return false
  if (!/^[A-Za-z0-9+/=]+$/.test(value)) return false
  try {
    const decoded = Buffer.from(value, 'base64')
    return expectedByteLengths.includes(decoded.length)
  } catch {
    return false
  }
}

async function uploadKeys(req, res, next) {
  try {
    const {
      deviceId,
      registrationId,
      identityKey,
      signedPreKey,
      oneTimePreKeys,
      replacePreKeys,
    } = req.body || {}
    const userId = req.user.id

    const numDeviceId = Number(deviceId)
    const numRegId = Number(registrationId)
    const numSignedKeyId = Number(signedPreKey?.keyId)

    if (
      !Number.isInteger(numDeviceId) ||
      numDeviceId < 1 ||
      numDeviceId > 1000 ||
      !isPositiveInt(numRegId) ||
      !isValidBase64Bytes(identityKey, [32, 33]) ||
      !signedPreKey ||
      !isPositiveInt(numSignedKeyId) ||
      !isValidBase64Bytes(signedPreKey.publicKey, [32, 33]) ||
      !isValidBase64Bytes(signedPreKey.signature, [64])
    ) {
      return res.status(400).json({
        message: 'Dữ liệu khóa E2EE không hợp lệ',
        error: 'Invalid E2EE key bundle payload',
      })
    }

    if (Array.isArray(oneTimePreKeys) && oneTimePreKeys.length > 200) {
      return res.status(400).json({
        message: 'Số lượng prekey vượt quá giới hạn tối đa (200)',
        error: 'Too many one-time prekeys (max 200)',
      })
    }

    const sanitizedPreKeys = []
    if (Array.isArray(oneTimePreKeys)) {
      for (const preKey of oneTimePreKeys) {
        const keyId = Number(preKey?.keyId)
        if (!isPositiveInt(keyId) || !isValidBase64Bytes(preKey?.publicKey, [32, 33])) {
          return res.status(400).json({
            message: 'Một hoặc nhiều one-time prekey không hợp lệ',
            error: 'Invalid preKey entry',
          })
        }
        sanitizedPreKeys.push({ keyId, publicKey: preKey.publicKey })
      }
    }

    const connection = await pool.getConnection()
    try {
      await connection.beginTransaction()

      await connection.execute(
        `INSERT INTO e2ee_devices (user_id, device_id, registration_id)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE registration_id = ?, last_seen_at = CURRENT_TIMESTAMP`,
        [userId, numDeviceId, numRegId, numRegId],
      )

      await connection.execute(
        `INSERT INTO e2ee_identity_keys (user_id, device_id, identity_key)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE identity_key = ?`,
        [userId, numDeviceId, identityKey, identityKey],
      )

      await connection.execute(
        `INSERT INTO e2ee_signed_prekeys (user_id, device_id, key_id, public_key, signature)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE public_key = ?, signature = ?, created_at = CURRENT_TIMESTAMP`,
        [
          userId,
          numDeviceId,
          numSignedKeyId,
          signedPreKey.publicKey,
          signedPreKey.signature,
          signedPreKey.publicKey,
          signedPreKey.signature,
        ],
      )

      if (sanitizedPreKeys.length > 0) {
        if (replacePreKeys === true) {
          await connection.execute(
            `DELETE FROM e2ee_onetime_prekeys WHERE user_id = ? AND device_id = ?`,
            [userId, numDeviceId],
          )
        }

        const values = []
        const placeholders = []
        for (const preKey of sanitizedPreKeys) {
          placeholders.push('(?, ?, ?, ?)')
          values.push(userId, numDeviceId, preKey.keyId, preKey.publicKey)
        }

        await connection.execute(
          `INSERT INTO e2ee_onetime_prekeys (user_id, device_id, key_id, public_key)
           VALUES ${placeholders.join(', ')}
           ON DUPLICATE KEY UPDATE public_key = VALUES(public_key)`,
          values,
        )
      }

      await connection.commit()
      res.json({ success: true })
    } catch (error) {
      await connection.rollback()
      throw error
    } finally {
      connection.release()
    }
  } catch (error) {
    next(error)
  }
}

async function getPreKeyCount(req, res, next) {
  try {
    const deviceId = Number(req.query.deviceId || 1)
    if (!Number.isInteger(deviceId) || deviceId < 1 || deviceId > 1000) {
      return res.status(400).json({ message: 'Device ID không hợp lệ' })
    }
    const [rows] = await pool.execute(
      `SELECT COUNT(*) AS count
       FROM e2ee_onetime_prekeys
       WHERE user_id = ? AND device_id = ?`,
      [req.user.id, deviceId],
    )
    res.json({
      count: Number(rows[0]?.count || 0),
      deviceId,
    })
  } catch (error) {
    next(error)
  }
}

async function uploadOneTimePreKeys(req, res, next) {
  try {
    const deviceId = Number(req.body?.deviceId || 1)
    const oneTimePreKeys = req.body?.oneTimePreKeys
    if (
      !Number.isInteger(deviceId) ||
      deviceId < 1 ||
      deviceId > 1000 ||
      !Array.isArray(oneTimePreKeys) ||
      oneTimePreKeys.length === 0 ||
      oneTimePreKeys.length > 200
    ) {
      return res.status(400).json({ message: 'Danh sách prekey không hợp lệ' })
    }

    const values = []
    const placeholders = []
    for (const preKey of oneTimePreKeys) {
      const keyId = Number(preKey?.keyId)
      if (!isPositiveInt(keyId) || !isValidBase64Bytes(preKey?.publicKey, [32, 33])) {
        return res.status(400).json({ message: 'Prekey không đúng định dạng' })
      }
      placeholders.push('(?, ?, ?, ?)')
      values.push(req.user.id, deviceId, keyId, preKey.publicKey)
    }

    await pool.execute(
      `INSERT INTO e2ee_onetime_prekeys (user_id, device_id, key_id, public_key)
       VALUES ${placeholders.join(', ')}
       ON DUPLICATE KEY UPDATE public_key = VALUES(public_key)`,
      values,
    )

    res.json({ success: true, added: oneTimePreKeys.length })
  } catch (error) {
    next(error)
  }
}

async function fetchKeys(req, res, next) {
  const connection = await pool.getConnection()
  try {
    const rawTarget = String(req.params.userId || '').trim()
    const isNumeric = /^\d+$/.test(rawTarget)
    const [targetUsers] = await connection.execute(
      `SELECT id FROM users
       WHERE ${isNumeric ? 'id = ?' : 'public_id = ?'}
         AND is_active = 1
         AND deleted_at IS NULL
         AND deactivated_at IS NULL
       LIMIT 1`,
      [isNumeric ? Number(rawTarget) : rawTarget],
    )
    const targetUserId = targetUsers[0]?.id
    if (!targetUserId) {
      return res.status(404).json({
        message: 'Không tìm thấy người dùng nhận khóa E2EE',
        error: 'Target user not found',
      })
    }

    const [blockRows] = await connection.execute(
      `SELECT 1 FROM contacts
       WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
         AND status = 'blocked'
       LIMIT 1`,
      [req.user.id, targetUserId, targetUserId, req.user.id],
    )
    if (blockRows[0]) {
      return res.status(403).json({
        message: 'Không thể lấy khóa của người dùng đã chặn',
        error: 'Cannot fetch keys for blocked user',
      })
    }

    if (Number(req.user.id) !== Number(targetUserId)) {
      const [relationRows] = await connection.execute(
        `SELECT 1 FROM contacts
         WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
           AND status = 'accepted'
         LIMIT 1`,
        [req.user.id, targetUserId, targetUserId, req.user.id],
      )
      if (!relationRows[0]) {
        const [sharedConvRows] = await connection.execute(
          `SELECT 1
           FROM conversation_participants cp_a
           INNER JOIN conversation_participants cp_b
             ON cp_b.conversation_id = cp_a.conversation_id
           INNER JOIN conversations c
             ON c.id = cp_a.conversation_id
           WHERE cp_a.user_id = ?
             AND cp_b.user_id = ?
             AND cp_a.left_at IS NULL
             AND cp_b.left_at IS NULL
             AND c.deleted_at IS NULL
           LIMIT 1`,
          [req.user.id, targetUserId],
        )
        if (!sharedConvRows[0]) {
          return res.status(403).json({
            message: 'Bạn cần kết bạn hoặc có hội thoại chung để lấy khóa E2EE của người dùng này',
            error: 'No authorized relationship for E2EE key bundle',
          })
        }
      }

      if (!allowPairPrekeyFetch(req.user.id, targetUserId)) {
        return res.status(429).json({
          message: 'Bạn yêu cầu khóa E2EE của người dùng này quá thường xuyên. Vui lòng thử lại sau.',
          error: 'Per-pair E2EE key fetch limit exceeded',
        })
      }
    }

    await connection.beginTransaction()
    const [devices] = await connection.execute(
      `SELECT device_id, registration_id
       FROM e2ee_devices
       WHERE user_id = ?
       ORDER BY last_seen_at DESC
       LIMIT 1`,
      [targetUserId],
    )

    if (devices.length === 0) {
      await connection.rollback()
      return res.status(404).json({
        message: 'Người nhận chưa khởi tạo khóa mã hóa đầu cuối trên thiết bị nào',
        error: 'Target user has no registered E2EE devices',
      })
    }

    const device = devices[0]

    const [identityKeys] = await connection.execute(
      `SELECT identity_key FROM e2ee_identity_keys WHERE user_id = ? AND device_id = ?`,
      [targetUserId, device.device_id],
    )
    const [signedPreKeys] = await connection.execute(
      `SELECT key_id, public_key, signature FROM e2ee_signed_prekeys WHERE user_id = ? AND device_id = ? ORDER BY created_at DESC LIMIT 1`,
      [targetUserId, device.device_id],
    )
    const [oneTimePreKeys] = await connection.execute(
      `SELECT key_id, public_key FROM e2ee_onetime_prekeys WHERE user_id = ? AND device_id = ? LIMIT 1 FOR UPDATE`,
      [targetUserId, device.device_id],
    )

    if (identityKeys.length === 0 || signedPreKeys.length === 0) {
      await connection.rollback()
      return res.status(404).json({
        message: 'Bộ khóa mã hóa của người nhận chưa hoàn chỉnh',
        error: 'Incomplete key bundle for target user',
      })
    }

    const bundle = {
      identityKey: identityKeys[0].identity_key,
      registrationId: device.registration_id,
      signedPreKey: {
        keyId: signedPreKeys[0].key_id,
        publicKey: signedPreKeys[0].public_key,
        signature: signedPreKeys[0].signature,
      },
      preKey: oneTimePreKeys.length > 0 ? {
        keyId: oneTimePreKeys[0].key_id,
        publicKey: oneTimePreKeys[0].public_key,
      } : null,
    }

    if (oneTimePreKeys.length > 0) {
      await connection.execute(
        `DELETE FROM e2ee_onetime_prekeys WHERE user_id = ? AND device_id = ? AND key_id = ?`,
        [targetUserId, device.device_id, oneTimePreKeys[0].key_id],
      )
    }

    await connection.commit()

    res.json({
      devices: [
        {
          deviceId: device.device_id,
          ...bundle,
        },
      ],
    })
  } catch (error) {
    try {
      await connection.rollback()
    } catch {
      // ignore rollback errors
    }
    next(error)
  } finally {
    connection.release()
  }
}

module.exports = {
  uploadKeys,
  uploadOneTimePreKeys,
  getPreKeyCount,
  fetchKeys,
}
