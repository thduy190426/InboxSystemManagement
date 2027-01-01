const mysql = require('mysql2/promise')
const logger = require('../utils/logger')

const SLOW_QUERY_MS = Math.max(50, Number(process.env.DB_SLOW_QUERY_MS || 200))

function sanitizeSqlForLog(rawSql) {
  const sqlText = typeof rawSql === 'string' ? rawSql : String(rawSql?.sql || '')
  return sqlText
    .replace(/'(?:\\'|''|[^'])*'/g, "'?'")
    .replace(/"(?:\\"|""|[^"])*"/g, '"?"')
    .replace(/\b\d+\b/g, '?')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180)
}

if (process.env.NODE_ENV === 'production') {
  const missing = ['DB_HOST', 'DB_USER', 'DB_PASSWORD'].filter((key) => !String(process.env[key] || '').trim())
  if (missing.length > 0) {
    throw new Error(`Missing required production database environment variables: ${missing.join(', ')}`)
  }
}

const dbHost = process.env.DB_HOST || '127.0.0.1'
const isLoopbackHost = (host) => ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(String(host || '').trim().toLowerCase())
const dbSslEnabled = String(process.env.DB_SSL || '').trim().toLowerCase() === 'true'
const dbSslRejectUnauthorized = String(process.env.DB_SSL_REJECT_UNAUTHORIZED || '').trim().toLowerCase() !== 'false'
const rawAllowPublicKey = String(process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL || '').trim().toLowerCase()
// mysql2 3.27+ blocks RSA public key retrieval over plaintext connections by default;
// auto-allow only on local non-production loopback so remote/production links stay TLS-protected.
const allowPublicKeyRetrieval = dbSslEnabled
  ? false
  : rawAllowPublicKey === 'true'
    ? true
    : rawAllowPublicKey === 'false'
      ? false
      : process.env.NODE_ENV !== 'production' && isLoopbackHost(dbHost)

const connectionLimit = Math.max(1, Number(process.env.DB_CONNECTION_LIMIT || 30))
const configuredMaxIdle = Number(process.env.DB_MAX_IDLE || 0)
// mysql2 starts an unref-less 1s idle-reaper timer whenever maxIdle < connectionLimit;
// opt in via DB_MAX_IDLE (enabled in docker-compose) so tests/CLI imports exit cleanly.
const maxIdle =
  Number.isFinite(configuredMaxIdle) && configuredMaxIdle > 0
    ? Math.min(connectionLimit, Math.floor(configuredMaxIdle))
    : connectionLimit
const pool = mysql.createPool({
  host: dbHost,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'inbox_system_management',
  waitForConnections: true,
  connectionLimit,
  maxIdle,
  idleTimeout: Math.max(10_000, Number(process.env.DB_IDLE_TIMEOUT_MS || 60_000)),
  connectTimeout: Math.max(1_000, Number(process.env.DB_CONNECT_TIMEOUT_MS || 10_000)),
  queueLimit: Math.max(1, Number(process.env.DB_QUEUE_LIMIT || 200)),
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  namedPlaceholders: true,
  multipleStatements: false,
  charset: 'utf8mb4',
  ...(dbSslEnabled ? { ssl: { rejectUnauthorized: dbSslRejectUnauthorized } } : {}),
  ...(allowPublicKeyRetrieval ? { allowPublicKeyRetrieval: true } : {}),
})

if (pool.pool && typeof pool.pool.on === 'function') {
  pool.pool.on('error', (error) => {
    logger.warn('[DB][POOL_ERROR]', {
      code: error?.code || 'UNKNOWN',
      message: error?.message || String(error),
    })
  })
}

function wrapTimedPoolMethod(methodName) {
  const original = pool[methodName].bind(pool)
  pool[methodName] = async function timedPoolCall(sql, ...rest) {
    const startedAt = process.hrtime.bigint()
    try {
      return await original(sql, ...rest)
    } finally {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000
      if (durationMs >= SLOW_QUERY_MS) {
        logger.warn('[DB][SLOW_QUERY]', {
          op: methodName,
          durationMs: Number(durationMs.toFixed(2)),
          thresholdMs: SLOW_QUERY_MS,
          sql: sanitizeSqlForLog(sql),
        })
      }
    }
  }
}

wrapTimedPoolMethod('query')
wrapTimedPoolMethod('execute')

async function testConnection() {
  const connection = await pool.getConnection()

  try {
    await connection.ping()
  } finally {
    connection.release()
  }
}

module.exports = {
  pool,
  testConnection,
  sanitizeSqlForLog,
  SLOW_QUERY_MS,
}
