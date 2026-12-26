const { getAllowedOrigins, normalizeOrigin } = require('../../utils/allowedOrigins')

const REFRESH_COOKIE_NAME = 'ism_rt'
const REFRESH_COOKIE_PATH = '/api/auth'

function parseCookies(cookieHeader) {
  const result = {}
  if (typeof cookieHeader !== 'string' || !cookieHeader.trim()) {
    return result
  }
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const rawVal = part.slice(idx + 1).trim()
    if (!key) continue
    try {
      result[key] = decodeURIComponent(rawVal)
    } catch {
      result[key] = rawVal
    }
  }
  return result
}

function getRefreshTokenFromCookie(request) {
  const rawHeader =
    typeof request?.get === 'function'
      ? request.get('cookie')
      : request?.headers?.cookie
  const cookies = parseCookies(rawHeader)
  const token = cookies[REFRESH_COOKIE_NAME]
  return typeof token === 'string' && token.trim().length > 0 ? token.trim() : null
}

function resolveCookieSecurity(request) {
  const isProd = process.env.NODE_ENV === 'production'
  const forwardedProto =
    typeof request?.get === 'function'
      ? String(request.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase()
      : ''
  const isHttps = Boolean(request?.secure || forwardedProto === 'https')
  const rawSameSite = String(process.env.REFRESH_COOKIE_SAMESITE || '').trim().toLowerCase()
  const sameSite =
    rawSameSite === 'none'
      ? 'None'
      : rawSameSite === 'strict'
        ? 'Strict'
        : 'Lax'
  const secure = sameSite === 'None' ? true : (isProd || isHttps)
  return { sameSite, secure }
}

function serializeRefreshCookie(value, { maxAgeSeconds, expires, sameSite, secure }) {
  const attrs = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(value)}`,
    'HttpOnly',
    `Path=${REFRESH_COOKIE_PATH}`,
    `SameSite=${sameSite}`,
  ]
  if (secure) {
    attrs.push('Secure')
  }
  if (typeof maxAgeSeconds === 'number' && Number.isFinite(maxAgeSeconds)) {
    attrs.push(`Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`)
  }
  if (expires instanceof Date && !Number.isNaN(expires.getTime())) {
    attrs.push(`Expires=${expires.toUTCString()}`)
  }
  return attrs.join('; ')
}

function appendSetCookie(response, cookieHeader) {
  if (!response) return
  if (typeof response.append === 'function') {
    response.append('Set-Cookie', cookieHeader)
    return
  }
  if (typeof response.setHeader === 'function') {
    const existing = typeof response.getHeader === 'function' ? response.getHeader('Set-Cookie') : undefined
    if (!existing) {
      response.setHeader('Set-Cookie', cookieHeader)
    } else if (Array.isArray(existing)) {
      response.setHeader('Set-Cookie', [...existing, cookieHeader])
    } else {
      response.setHeader('Set-Cookie', [String(existing), cookieHeader])
    }
  }
}

function setRefreshTokenCookie(response, request, refreshToken, { expiresAt, remember = true } = {}) {
  const { sameSite, secure } = resolveCookieSecurity(request)
  let maxAgeSeconds
  let expires
  if (remember && expiresAt) {
    const expDate = expiresAt instanceof Date ? expiresAt : new Date(expiresAt)
    if (!Number.isNaN(expDate.getTime())) {
      maxAgeSeconds = Math.max(0, Math.floor((expDate.getTime() - Date.now()) / 1000))
      expires = expDate
    }
  }
  appendSetCookie(
    response,
    serializeRefreshCookie(refreshToken, { maxAgeSeconds, expires, sameSite, secure }),
  )
}

function clearRefreshTokenCookie(response, request) {
  const { sameSite, secure } = resolveCookieSecurity(request)
  appendSetCookie(
    response,
    serializeRefreshCookie('', {
      maxAgeSeconds: 0,
      expires: new Date(0),
      sameSite,
      secure,
    }),
  )
}

function assertRefreshCsrfOrigin(request) {
  const getHeader = (name) =>
    typeof request?.get === 'function'
      ? request.get(name)
      : request?.headers?.[name.toLowerCase()]

  const origin = String(getHeader('origin') || '').trim()
  const referer = String(getHeader('referer') || '').trim()
  const allowed = new Set(getAllowedOrigins())

  if (origin) {
    if (allowed.has('*') || allowed.has(normalizeOrigin(origin))) {
      return true
    }
    return false
  }

  if (referer) {
    try {
      const refOrigin = normalizeOrigin(new URL(referer).origin)
      if (allowed.has('*') || allowed.has(refOrigin)) {
        return true
      }
      return false
    } catch {
      return false
    }
  }

  // When neither Origin nor Referer is present (e.g. non-browser / stripped privacy header),
  // require a custom non-CORS-safelisted header so plain HTML forms cannot forge requests.
  const customMarker = String(getHeader('x-auth-refresh') || getHeader('x-requested-with') || '').trim()
  return Boolean(customMarker)
}

module.exports = {
  REFRESH_COOKIE_NAME,
  REFRESH_COOKIE_PATH,
  assertRefreshCsrfOrigin,
  clearRefreshTokenCookie,
  getRefreshTokenFromCookie,
  parseCookies,
  setRefreshTokenCookie,
}
