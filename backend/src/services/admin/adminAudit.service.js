const { pool } = require('../../config/db')
const logger = require('../../utils/logger')

let messageReportsTableReady = null

async function ensureMessageReportsTable() {
  if (messageReportsTableReady) {
    return messageReportsTableReady
  }

  messageReportsTableReady = (async () => {
    await pool.execute(
      `CREATE TABLE IF NOT EXISTS message_reports (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        public_id CHAR(36) NOT NULL,
        message_id BIGINT UNSIGNED NOT NULL,
        conversation_id BIGINT UNSIGNED NOT NULL,
        reporter_id BIGINT UNSIGNED NOT NULL,
        reported_user_id BIGINT UNSIGNED NOT NULL,
        reason VARCHAR(255) NULL,
        status ENUM('pending', 'reviewed', 'dismissed') NOT NULL DEFAULT 'pending',
        reviewed_by BIGINT UNSIGNED NULL,
        reviewed_at DATETIME NULL,
        resolution_note VARCHAR(500) NULL,
        action_taken VARCHAR(64) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_message_reports_public_id (public_id),
        UNIQUE KEY uq_message_reports_message_reporter (message_id, reporter_id),
        INDEX idx_message_reports_status_created (status, created_at),
        INDEX idx_message_reports_reporter (reporter_id, created_at),
        INDEX idx_message_reports_reported_user (reported_user_id, created_at)
      )`,
    )

    await pool.execute(
      `CREATE TABLE IF NOT EXISTS user_reports (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        reporter_id BIGINT UNSIGNED NOT NULL,
        reported_user_id BIGINT UNSIGNED NOT NULL,
        reason VARCHAR(120) NOT NULL,
        notes VARCHAR(500) NULL,
        status ENUM('pending', 'reviewed', 'dismissed') NOT NULL DEFAULT 'pending',
        reviewed_by BIGINT UNSIGNED NULL,
        reviewed_at DATETIME NULL,
        resolution_note VARCHAR(500) NULL,
        action_taken VARCHAR(64) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_user_reports_reported (reported_user_id, created_at),
        INDEX idx_user_reports_status (status, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    )

    const columnAdds = [
      ['message_reports', 'resolution_note', 'ADD COLUMN resolution_note VARCHAR(500) NULL AFTER reviewed_at'],
      ['message_reports', 'action_taken', 'ADD COLUMN action_taken VARCHAR(64) NULL AFTER resolution_note'],
      ['user_reports', 'reviewed_by', 'ADD COLUMN reviewed_by BIGINT UNSIGNED NULL AFTER status'],
      ['user_reports', 'reviewed_at', 'ADD COLUMN reviewed_at DATETIME NULL AFTER reviewed_by'],
      ['user_reports', 'resolution_note', 'ADD COLUMN resolution_note VARCHAR(500) NULL AFTER reviewed_at'],
      ['user_reports', 'action_taken', 'ADD COLUMN action_taken VARCHAR(64) NULL AFTER resolution_note'],
      ['user_reports', 'updated_at', 'ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at'],
    ]

    for (const [tableName, columnName, alterClause] of columnAdds) {
      const [existing] = await pool.execute(
        `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
        [tableName, columnName],
      )
      if (!existing[0]) {
        await pool.execute(`ALTER TABLE ${tableName} ${alterClause}`)
      }
    }
  })().catch((error) => {
    messageReportsTableReady = null
    logger.error('Không thể đảm bảo bảng báo cáo quản trị:', error)
    throw error
  })

  return messageReportsTableReady
}

let auditLogsTableEnsured = false

async function ensureAdminAuditLogsTable() {
  if (auditLogsTableEnsured) return

  try {
    await pool.execute(
      `CREATE TABLE IF NOT EXISTS admin_audit_logs (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        admin_id VARCHAR(64) NOT NULL,
        admin_name VARCHAR(255) NOT NULL,
        action VARCHAR(64) NOT NULL,
        target_type VARCHAR(64) NOT NULL,
        target_id VARCHAR(64) NULL,
        details TEXT NULL,
        ip_address VARCHAR(45) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_admin_created_at (created_at DESC),
        INDEX idx_admin_action (action)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    )
    auditLogsTableEnsured = true
  } catch (err) {
    logger.error('ensureAdminAuditLogsTable error:', err)
  }
}

async function runAdminTransaction(mutate) {
  // Keep initializer DDL outside the transaction: MySQL DDL can implicitly commit.
  await ensureAdminAuditLogsTable()
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const result = await mutate(connection)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    throw error
  } finally {
    connection.release()
  }
}

const AUDIT_METADATA_KEYS = [
  'role',
  'status',
  'actionTaken',
  'sessionId',
  'revokedCount',
  'scope',
  'changedFields',
  'ticketCode',
  'ticketStatus',
  'twoFactorReset',
  'emailVerified',
  'previousTier',
  'nextTier',
  'billingCycle',
  'expiresAt',
  'prices',
  'yearlyDiscountPercent',
  'highlighted',
  'resetToDefault',
  'promotionName',
  'occasion',
  'discountType',
  'discountValue',
  'isActive',
  'recipientCount',
]

async function logAdminAction(connection, adminUser, action, targetType, targetId, details = {}, options = {}) {
  const adminId = adminUser?.public_id || String(adminUser?.id || 'admin')
  const rawAdminName = adminUser?.display_name || adminUser?.full_name || adminUser?.name || ''
  const adminName = String(rawAdminName).trim().slice(0, 255) || 'Admin'
  const rawIp = options?.ipAddress || options?.ip || adminUser?._requestIp || null
  const ipAddress = rawIp ? String(rawIp).replace(/^::ffff:/, '').trim().slice(0, 45) : null
  // Actor/target IDs provide attribution without copying arbitrary PII into details JSON.
  const metadata = {}
  const safeDetails = details && typeof details === 'object' ? details : {}
  for (const key of AUDIT_METADATA_KEYS) {
    if (safeDetails[key] !== undefined) metadata[key] = safeDetails[key]
  }
  await connection.execute(
    `INSERT INTO admin_audit_logs (admin_id, admin_name, action, target_type, target_id, details, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [adminId, adminName, action, targetType, targetId ? String(targetId) : null, JSON.stringify(metadata), ipAddress],
  )
}

module.exports = {
  ensureAdminAuditLogsTable,
  ensureMessageReportsTable,
  logAdminAction,
  runAdminTransaction,
}
