const { pool } = require('../../config/db')
const { emitToUsers } = require('../../realtime/socket')
const { assertSchemaReady } = require('../../services/schemaReadiness.service')

const VAULT_VERSION = 1
const MIN_KDF_ITERATIONS = 600_000
const MAX_KDF_ITERATIONS = 2_000_000
const MAX_BACKUP_RECORDS = 5000
const BASE64_PATTERN = /^[A-Za-z0-9+/=]+$/

function isBase64WithLength(value, { exact, min, max } = {}) {
  if (typeof value !== 'string' || !value || !BASE64_PATTERN.test(value)) return false
  try {
    const byteLength = Buffer.from(value, 'base64').length
    if (exact !== undefined) return byteLength === exact
    if (min !== undefined && byteLength < min) return false
    if (max !== undefined && byteLength > max) return false
    return true
  } catch {
    return false
  }
}

function isAllowedAccountId(accountId, user) {
  if (typeof accountId !== 'string' || !accountId) return false
  if (accountId === String(user.id)) return true
  if (user.public_id && accountId === String(user.public_id)) return true
  return false
}

function validateVaultBackupPayload(body, user) {
  if (!body || typeof body !== 'object') {
    return { error: 'Gói sao lưu kho mã hóa không hợp lệ!' }
  }
  if (body.version !== VAULT_VERSION) {
    return { error: 'Phiên bản sao lưu kho mã hóa không được hỗ trợ!' }
  }

  const header = body.header
  if (!header || typeof header !== 'object') {
    return { error: 'Thiếu header của kho mã hóa!' }
  }
  if (!isAllowedAccountId(header.accountId, user)) {
    return { error: 'Header kho mã hóa không khớp tài khoản hiện tại!' }
  }
  if (header.version !== VAULT_VERSION || header.kdf !== 'PBKDF2-SHA256') {
    return { error: 'Cấu hình KDF kho mã hóa không hợp lệ!' }
  }
  if (
    !Number.isSafeInteger(header.iterations) ||
    header.iterations < MIN_KDF_ITERATIONS ||
    header.iterations > MAX_KDF_ITERATIONS
  ) {
    return { error: 'Số vòng lặp PBKDF2 không hợp lệ!' }
  }
  if (
    !isBase64WithLength(header.salt, { exact: 16 }) ||
    !isBase64WithLength(header.iv, { exact: 12 }) ||
    !isBase64WithLength(header.wrappedKey, { exact: 48 })
  ) {
    return { error: 'Dữ liệu khóa bọc của kho mã hóa không hợp lệ!' }
  }

  if (!Array.isArray(body.records)) {
    return { error: 'Danh sách bản ghi kho mã hóa phải là mảng!' }
  }
  if (body.records.length > MAX_BACKUP_RECORDS) {
    return { error: `Số lượng bản ghi vượt quá giới hạn (${MAX_BACKUP_RECORDS})!` }
  }

  const sanitizedRecords = []
  for (let i = 0; i < body.records.length; i += 1) {
    const rec = body.records[i]
    if (!rec || typeof rec !== 'object') {
      return { error: 'Có bản ghi kho mã hóa không hợp lệ!' }
    }
    if (
      typeof rec.type !== 'string' ||
      !rec.type ||
      rec.type.length > 200 ||
      rec.type.startsWith('__vault')
    ) {
      return { error: 'Loại bản ghi kho mã hóa không hợp lệ!' }
    }
    if (typeof rec.key !== 'string' || !rec.key || rec.key.length > 4096) {
      return { error: 'Khóa bản ghi kho mã hóa không hợp lệ!' }
    }
    if (rec.version !== VAULT_VERSION) {
      return { error: 'Phiên bản bản ghi kho mã hóa không hợp lệ!' }
    }
    if (
      !isBase64WithLength(rec.iv, { exact: 12 }) ||
      !isBase64WithLength(rec.ciphertext, { min: 16, max: 2 * 1024 * 1024 })
    ) {
      return { error: 'Nội dung mã hóa của bản ghi không hợp lệ!' }
    }
    sanitizedRecords.push({
      type: rec.type,
      key: rec.key,
      version: VAULT_VERSION,
      iv: rec.iv,
      ciphertext: rec.ciphertext,
    })
  }

  const sanitizedHeader = {
    accountId: header.accountId,
    version: VAULT_VERSION,
    kdf: 'PBKDF2-SHA256',
    iterations: header.iterations,
    salt: header.salt,
    iv: header.iv,
    wrappedKey: header.wrappedKey,
  }
  if (header.migration && typeof header.migration === 'object') {
    sanitizedHeader.migration = {
      source: String(header.migration.source || '').slice(0, 64),
      cursor: header.migration.cursor ? String(header.migration.cursor).slice(0, 256) : null,
      verified: Number.isSafeInteger(header.migration.verified) ? header.migration.verified : 0,
      complete: Boolean(header.migration.complete),
      cleaned: Boolean(header.migration.cleaned),
    }
  }

  const deviceLabel =
    typeof body.deviceLabel === 'string'
      ? body.deviceLabel.trim().slice(0, 120) || null
      : null

  return {
    data: {
      version: VAULT_VERSION,
      header: sanitizedHeader,
      records: sanitizedRecords,
      recordCount: sanitizedRecords.length,
      deviceLabel,
    },
  }
}

async function getVaultBackupMeta(req, res, next) {
  try {
    await assertSchemaReady()
    const [rows] = await pool.execute(
      `SELECT version, record_count, device_label, updated_at
       FROM e2ee_vault_backups
       WHERE user_id = ?
       LIMIT 1`,
      [req.user.id],
    )
    const row = rows[0]
    if (!row) {
      return res.json({
        exists: false,
        version: null,
        recordCount: 0,
        deviceLabel: null,
        updatedAt: null,
      })
    }
    return res.json({
      exists: true,
      version: Number(row.version || VAULT_VERSION),
      recordCount: Number(row.record_count || 0),
      deviceLabel: row.device_label || null,
      updatedAt: row.updated_at || null,
    })
  } catch (error) {
    return next(error)
  }
}

async function getVaultBackup(req, res, next) {
  try {
    await assertSchemaReady()
    const [rows] = await pool.execute(
      `SELECT version, header_json, records_json, record_count, device_label, updated_at
       FROM e2ee_vault_backups
       WHERE user_id = ?
       LIMIT 1`,
      [req.user.id],
    )
    const row = rows[0]
    if (!row) {
      return res.json({ exists: false, backup: null })
    }
    return res.json({
      exists: true,
      backup: {
        version: Number(row.version || VAULT_VERSION),
        header: JSON.parse(row.header_json),
        records: JSON.parse(row.records_json),
        recordCount: Number(row.record_count || 0),
        deviceLabel: row.device_label || null,
        updatedAt: row.updated_at || null,
      },
    })
  } catch (error) {
    return next(error)
  }
}

async function putVaultBackup(req, res, next) {
  try {
    await assertSchemaReady()
    const validation = validateVaultBackupPayload(req.body, req.user)
    if (validation.error) {
      return res.status(400).json({ message: validation.error })
    }

    const { version, header, records, recordCount, deviceLabel } = validation.data
    const headerJson = JSON.stringify(header)
    const recordsJson = JSON.stringify(records)

    await pool.execute(
      `INSERT INTO e2ee_vault_backups (user_id, version, header_json, records_json, record_count, device_label)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         version = VALUES(version),
         header_json = VALUES(header_json),
         records_json = VALUES(records_json),
         record_count = VALUES(record_count),
         device_label = VALUES(device_label),
         updated_at = CURRENT_TIMESTAMP`,
      [req.user.id, version, headerJson, recordsJson, recordCount, deviceLabel],
    )

    const [metaRows] = await pool.execute(
      `SELECT updated_at FROM e2ee_vault_backups WHERE user_id = ? LIMIT 1`,
      [req.user.id],
    )
    const updatedAt = metaRows[0]?.updated_at || new Date().toISOString()

    emitToUsers([req.user.id], 'e2ee:vault-backup-updated', {
      exists: true,
      version,
      recordCount,
      deviceLabel,
      updatedAt,
    })

    return res.json({
      ok: true,
      exists: true,
      version,
      recordCount,
      deviceLabel,
      updatedAt,
    })
  } catch (error) {
    return next(error)
  }
}

async function deleteVaultBackup(req, res, next) {
  try {
    await assertSchemaReady()
    await pool.execute(`DELETE FROM e2ee_vault_backups WHERE user_id = ?`, [req.user.id])
    emitToUsers([req.user.id], 'e2ee:vault-backup-updated', {
      exists: false,
      version: null,
      recordCount: 0,
      deviceLabel: null,
      updatedAt: null,
    })
    return res.json({ ok: true, exists: false })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  getVaultBackupMeta,
  getVaultBackup,
  putVaultBackup,
  deleteVaultBackup,
  validateVaultBackupPayload,
}
