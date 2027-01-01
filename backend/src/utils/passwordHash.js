const crypto = require('node:crypto')
const bcrypt = require('bcryptjs')

// OWASP-aligned scrypt parameters run asynchronously on Node's libuv threadpool (non-blocking).
const SCRYPT_PREFIX = 'scrypt'
const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_KEYLEN = 64
const SCRYPT_MAXMEM = 32 * 1024 * 1024
const SALT_BYTES = 16

function deriveScryptAsync(password, salt, { N, r, p, keylen }) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, { N, r, p, maxmem: SCRYPT_MAXMEM }, (err, derivedKey) => {
      if (err) return reject(err)
      return resolve(derivedKey)
    })
  })
}

async function hashPassword(plainPassword) {
  const secret = String(plainPassword ?? '')
  const salt = crypto.randomBytes(SALT_BYTES)
  const derived = await deriveScryptAsync(secret, salt, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    keylen: SCRYPT_KEYLEN,
  })
  return `${SCRYPT_PREFIX}$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`
}

async function verifyPassword(plainPassword, storedHash) {
  if (typeof storedHash !== 'string' || !storedHash) return false
  const secret = String(plainPassword ?? '')

  if (storedHash.startsWith(`${SCRYPT_PREFIX}$`)) {
    const parts = storedHash.split('$')
    if (parts.length !== 6) return false
    const N = Number(parts[1])
    const r = Number(parts[2])
    const p = Number(parts[3])
    if (!Number.isSafeInteger(N) || N < 1024 || N > 131072 || !Number.isSafeInteger(r) || r < 1 || r > 32 || !Number.isSafeInteger(p) || p < 1 || p > 8) {
      return false
    }
    try {
      const salt = Buffer.from(parts[4], 'base64')
      const expected = Buffer.from(parts[5], 'base64')
      if (salt.length < 8 || expected.length < 16) return false
      const derived = await deriveScryptAsync(secret, salt, { N, r, p, keylen: expected.length })
      if (derived.length !== expected.length) return false
      return crypto.timingSafeEqual(derived, expected)
    } catch {
      return false
    }
  }

  // Backward-compatible verification for legacy bcryptjs hashes ($2a$/$2b$/$2y$).
  return bcrypt.compare(secret, storedHash)
}

function needsPasswordRehash(storedHash) {
  if (typeof storedHash !== 'string' || !storedHash) return false
  return !storedHash.startsWith(`${SCRYPT_PREFIX}$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$`)
}

module.exports = {
  hashPassword,
  verifyPassword,
  needsPasswordRehash,
}
