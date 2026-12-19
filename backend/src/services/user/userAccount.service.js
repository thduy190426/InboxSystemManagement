const { pool } = require('../../config/db')

let userReportsTablePromise = null

async function ensureUserReportsTable() {
  if (!userReportsTablePromise) {
    userReportsTablePromise = pool
      .execute(
        `CREATE TABLE IF NOT EXISTS user_reports (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          reporter_id BIGINT UNSIGNED NOT NULL,
          reported_user_id BIGINT UNSIGNED NOT NULL,
          reason VARCHAR(120) NOT NULL,
          notes VARCHAR(500) NULL,
          status ENUM('pending', 'reviewed', 'dismissed') NOT NULL DEFAULT 'pending',
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_user_reports_reported (reported_user_id, created_at),
          INDEX idx_user_reports_status (status, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      )
      .catch((error) => {
        userReportsTablePromise = null
        throw error
      })
  }
  await userReportsTablePromise
}

async function getUserPasswordRecord(userId) {
  const [rows] = await pool.execute(
    `SELECT
      id,
      full_name,
      email,
      password_hash,
      deactivated_at,
      deletion_scheduled_at,
      deletion_requested_at,
      deletion_reason
    FROM users
    WHERE id = ?
      AND is_active = 1
      AND deleted_at IS NULL
    LIMIT 1`,
    [userId],
  )

  return rows[0] || null
}

async function getUserMediaRecord(userId) {
  const [rows] = await pool.execute(
    `SELECT
      avatar_url,
      avatar_public_id,
      cover_url,
      cover_public_id
    FROM users
    WHERE id = ?
    LIMIT 1`,
    [userId],
  )

  return rows[0] || null
}

module.exports = {
  ensureUserReportsTable,
  getUserMediaRecord,
  getUserPasswordRecord,
}
