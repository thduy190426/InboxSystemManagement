const { createHmac, randomBytes, timingSafeEqual } = require('crypto')

const TOKEN_PREFIX = 'v1'
const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 15 * 60 // 15 minutes
const MIN_PROD_SECRET_LENGTH = 32
let fallbackEphemeralSecret = null

function getConfiguredSigningSecret() {
  return String(
    process.env.ACCESS_TOKEN_SECRET ||
      process.env.JWT_SECRET ||
      process.env.SESSION_SECRET ||
      '',
  ).trim()
}

function assertAccessTokenSecretConfigured(env = process.env) {
  const configured = String(
    env.ACCESS_TOKEN_SECRET ||
      env.JWT_SECRET ||
      env.SESSION_SECRET ||
      '',
  ).trim()
  if (env.NODE_ENV === 'production' && configured.length < MIN_PROD_SECRET_LENGTH) {
    throw new Error(
      `ACCESS_TOKEN_SECRET (>= ${MIN_PROD_SECRET_LENGTH} characters) is required in production.`,
    )
  }
  return configured
}

function getSigningSecret() {
  const configured = getConfiguredSigningSecret()
  if (process.env.NODE_ENV === 'production') {
    if (configured.length < MIN_PROD_SECRET_LENGTH) {
      throw new Error(
        `ACCESS_TOKEN_SECRET (>= ${MIN_PROD_SECRET_LENGTH} characters) is required in production.`,
      )
    }
    return configured
  }
  if (configured.length >= 16) {
    return configured
  }
  if (!fallbackEphemeralSecret) {
    fallbackEphemeralSecret = randomBytes(32).toString('hex')
  }
  return fallbackEphemeralSecret
}

function getAccessTokenTtlSeconds() {
  const parsed = Number(process.env.ACCESS_TOKEN_TTL_SECONDS)
  if (Number.isInteger(parsed) && parsed >= 60 && parsed <= 3600) {
    return parsed
  }
  return DEFAULT_ACCESS_TOKEN_TTL_SECONDS
}

function base64UrlEncode(input) {
  return Buffer.from(input, 'utf8').toString('base64url')
}

function signPayload(encodedPayload) {
  return createHmac('sha256', getSigningSecret())
    .update(`${TOKEN_PREFIX}.${encodedPayload}`)
    .digest('base64url')
}

function isSignedAccessToken(token) {
  return typeof token === 'string' && token.startsWith(`${TOKEN_PREFIX}.`)
}

function issueAccessToken({ sessionId, userId, ttlSeconds = getAccessTokenTtlSeconds(), nowMs = Date.now() }) {
  const sid = Number(sessionId)
  const uid = Number(userId)
  if (!Number.isInteger(sid) || sid <= 0 || !Number.isInteger(uid) || uid <= 0) {
    throw new Error('Invalid sessionId or userId for access token')
  }
  const iat = Math.floor(nowMs / 1000)
  const exp = iat + Math.max(60, Math.floor(Number(ttlSeconds) || DEFAULT_ACCESS_TOKEN_TTL_SECONDS))
  const encodedPayload = base64UrlEncode(JSON.stringify({ sid, uid, iat, exp }))
  const signature = signPayload(encodedPayload)
  return {
    accessToken: `${TOKEN_PREFIX}.${encodedPayload}.${signature}`,
    accessTokenExpiresAt: new Date(exp * 1000).toISOString(),
    expiresInSeconds: exp - iat,
  }
}

function verifyAccessToken(token, { nowMs = Date.now() } = {}) {
  if (!isSignedAccessToken(token)) {
    return null
  }
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX || !parts[1] || !parts[2]) {
    return null
  }
  const [, encodedPayload, providedSignature] = parts
  const expectedSignature = signPayload(encodedPayload)

  const providedBuf = Buffer.from(providedSignature, 'utf8')
  const expectedBuf = Buffer.from(expectedSignature, 'utf8')
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return null
  }

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'))
    const sid = Number(payload?.sid)
    const uid = Number(payload?.uid)
    const exp = Number(payload?.exp)
    const iat = Number(payload?.iat)
    if (
      !Number.isInteger(sid) || sid <= 0 ||
      !Number.isInteger(uid) || uid <= 0 ||
      !Number.isFinite(exp) || !Number.isFinite(iat)
    ) {
      return null
    }
    if (exp * 1000 <= nowMs) {
      return null
    }
    return {
      sessionId: sid,
      userId: uid,
      iat,
      exp,
    }
  } catch {
    return null
  }
}

module.exports = {
  DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
  MIN_PROD_SECRET_LENGTH,
  TOKEN_PREFIX,
  assertAccessTokenSecretConfigured,
  getAccessTokenTtlSeconds,
  isSignedAccessToken,
  issueAccessToken,
  verifyAccessToken,
}
