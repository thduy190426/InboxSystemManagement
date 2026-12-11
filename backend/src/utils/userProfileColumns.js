const { pool } = require('../config/db')

const profileColumns = [
  {
    name: 'handle',
    definition: 'VARCHAR(32) NULL AFTER display_name',
    indexName: 'uq_users_handle',
    indexDefinition: 'UNIQUE KEY uq_users_handle (handle)',
  },
  { name: 'gender', definition: 'VARCHAR(20) NULL' },
  { name: 'address', definition: 'VARCHAR(255) NULL' },
  { name: 'birth_date', definition: 'DATE NULL' },
  { name: 'avatar_public_id', definition: 'VARCHAR(255) NULL' },
  { name: 'cover_url', definition: 'VARCHAR(500) NULL' },
  { name: 'cover_public_id', definition: 'VARCHAR(255) NULL' },
  { name: 'status_emoji', definition: 'VARCHAR(16) NULL' },
  { name: 'status_expires_at', definition: 'DATETIME NULL' },
  { name: 'show_activity_status', definition: 'TINYINT(1) NOT NULL DEFAULT 1' },
  { name: 'show_phone', definition: 'TINYINT(1) NOT NULL DEFAULT 0' },
  { name: 'show_address', definition: 'TINYINT(1) NOT NULL DEFAULT 0' },
  { name: 'show_gender', definition: 'TINYINT(1) NOT NULL DEFAULT 1' },
  { name: 'show_birth_date', definition: 'TINYINT(1) NOT NULL DEFAULT 0' },
  { name: 'show_bio', definition: 'TINYINT(1) NOT NULL DEFAULT 1' },
  { name: 'show_status_message', definition: 'TINYINT(1) NOT NULL DEFAULT 1' },
  { name: 'show_typing_indicator', definition: 'TINYINT(1) NOT NULL DEFAULT 1' },
  { name: 'show_read_receipts', definition: 'TINYINT(1) NOT NULL DEFAULT 1' },
  { name: 'two_factor_secret', definition: 'VARCHAR(128) NULL' },
  { name: 'two_factor_enabled', definition: 'TINYINT(1) NOT NULL DEFAULT 0' },
  { name: 'two_factor_backup_codes', definition: 'TEXT NULL' },
  { name: 'deactivated_at', definition: 'DATETIME NULL DEFAULT NULL' },
  { name: 'deactivation_reason', definition: 'VARCHAR(255) NULL' },
]

let userProfileColumnsReady = null

async function ensureUserProfileColumns() {
  if (!userProfileColumnsReady) {
    userProfileColumnsReady = (async () => {
      const columnNames = profileColumns.map((c) => c.name)
      const [existingCols] = await pool.query(
        `SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'users'
          AND COLUMN_NAME IN (?)`,
        [columnNames],
      )
      const existingColSet = new Set(existingCols.map((row) => String(row.COLUMN_NAME)))

      const indexNames = profileColumns.map((c) => c.indexName).filter(Boolean)
      const existingIndexSet = new Set()
      if (indexNames.length > 0) {
        const [existingIndexes] = await pool.query(
          `SELECT INDEX_NAME
          FROM INFORMATION_SCHEMA.STATISTICS
          WHERE TABLE_SCHEMA = DATABASE()
            AND TABLE_NAME = 'users'
            AND INDEX_NAME IN (?)`,
          [indexNames],
        )
        for (const row of existingIndexes) {
          existingIndexSet.add(String(row.INDEX_NAME))
        }
      }

      for (const column of profileColumns) {
        if (!existingColSet.has(column.name)) {
          try {
            await pool.execute(`ALTER TABLE users ADD COLUMN ${column.name} ${column.definition}`)
          } catch (error) {
            if (error?.code !== 'ER_DUP_FIELDNAME') {
              throw error
            }
          }
        }
        if (column.indexName && !existingIndexSet.has(column.indexName)) {
          try {
            await pool.execute(`ALTER TABLE users ADD ${column.indexDefinition}`)
          } catch (error) {
            if (error?.code !== 'ER_DUP_KEYNAME') {
              throw error
            }
          }
        }
      }
    })().catch((error) => {
      userProfileColumnsReady = null
      throw error
    })
  }

  await userProfileColumnsReady
}

module.exports = {
  ensureUserProfileColumns,
}
