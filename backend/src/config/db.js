const mysql = require('mysql2/promise')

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

const pool = mysql.createPool({
  host: dbHost,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'inbox_system_management',
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 30),
  queueLimit: Math.max(1, Number(process.env.DB_QUEUE_LIMIT || 200)),
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  namedPlaceholders: true,
  multipleStatements: false,
  charset: 'utf8mb4',
  ...(dbSslEnabled ? { ssl: { rejectUnauthorized: dbSslRejectUnauthorized } } : {}),
  ...(allowPublicKeyRetrieval ? { allowPublicKeyRetrieval: true } : {}),
})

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
}
