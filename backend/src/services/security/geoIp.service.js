const { createHash } = require('crypto')
const { assertSafeExternalUrl, isPrivateOrReservedIp } = require('../../utils/networkSafety')

const GEO_CACHE_TTL_MS = 24 * 60 * 60 * 1000
const GEO_NEGATIVE_CACHE_TTL_MS = 5 * 60 * 1000
const GEO_CACHE_MAX_SIZE = 2000
const GEO_FETCH_TIMEOUT_MS = 1200

const geoCache = new Map()

function cleanGeoPart(value, maxLen) {
  if (typeof value !== 'string') return ''
  const cleaned = value.trim().replace(/[\r\n\t]+/g, ' ').slice(0, maxLen)
  if (!cleaned || cleaned === 'XX' || cleaned === 'T1' || cleaned === '-' || cleaned.toLowerCase() === 'unknown') {
    return ''
  }
  return cleaned
}

function buildLocationKey(country, region) {
  const normCountry = String(country || '').trim().toLowerCase()
  const normRegion = String(region || '').trim().toLowerCase()
  if (!normCountry) return null
  return createHash('sha256').update(`${normCountry}|${normRegion}`).digest('hex')
}

function formatLocationLabel({ country, region, city } = {}) {
  const parts = [cleanGeoPart(city, 80), cleanGeoPart(region, 80), cleanGeoPart(country, 64)].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}

function normalizeIpAddress(raw) {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.replace(/^::ffff:/i, '').trim()
  if (!trimmed) return null
  if (trimmed === '::1' || trimmed === '0:0:0:0:0:0:0:1') {
    return '127.0.0.1'
  }
  return trimmed.slice(0, 45)
}

function getComparableIpVariants(ip) {
  const normalized = normalizeIpAddress(ip)
  if (!normalized) return []
  if (normalized === '127.0.0.1') {
    return ['127.0.0.1', '::1', '::ffff:127.0.0.1']
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(normalized)) {
    return [normalized, `::ffff:${normalized}`]
  }
  return [normalized]
}

function extractIpFromRequest(request) {
  const raw = request?.ip || request?.socket?.remoteAddress || null
  return normalizeIpAddress(raw)
}

function isProxyTrusted(env = process.env) {
  const hops = env.TRUST_PROXY_HOPS
  if (hops !== undefined && hops !== '') {
    return Number(hops) > 0
  }
  return env.NODE_ENV === 'production'
}

function readTrustedProxyGeoHeaders(request, env = process.env) {
  if (!isProxyTrusted(env)) return null
  const get = (name) => request?.get?.(name) || request?.headers?.[name] || ''

  const country = cleanGeoPart(String(get('cf-ipcountry') || get('x-geo-country') || get('x-vercel-ip-country') || ''), 64)
  const region = cleanGeoPart(String(get('cf-region') || get('x-geo-region') || get('x-vercel-ip-country-region') || ''), 80)
  const city = cleanGeoPart(String(get('cf-ipcity') || get('x-geo-city') || get('x-vercel-ip-city') || ''), 80)

  if (!country) return null
  return {
    country,
    region: region || null,
    city: city || null,
    source: 'proxy_header',
  }
}

function getCachedGeo(ip) {
  const entry = geoCache.get(ip)
  if (!entry) return null
  const ttl = entry.value?.country ? GEO_CACHE_TTL_MS : GEO_NEGATIVE_CACHE_TTL_MS
  if (Date.now() - entry.timestamp > ttl) {
    geoCache.delete(ip)
    return null
  }
  return entry.value
}

function setCachedGeo(ip, value) {
  if (geoCache.size >= GEO_CACHE_MAX_SIZE) {
    const oldestKey = geoCache.keys().next().value
    geoCache.delete(oldestKey)
  }
  geoCache.set(ip, { value, timestamp: Date.now() })
}

async function resolveGeoFromProvider(ip, providerTemplate, fetchImpl = fetch) {
  if (!providerTemplate || !ip || isPrivateOrReservedIp(ip)) return null
  const targetUrl = providerTemplate.includes('{ip}')
    ? providerTemplate.replace('{ip}', encodeURIComponent(ip))
    : `${providerTemplate.replace(/\/+$/, '')}/${encodeURIComponent(ip)}`

  await assertSafeExternalUrl(targetUrl)
  const response = await fetchImpl(targetUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(GEO_FETCH_TIMEOUT_MS),
  })
  if (!response.ok) return null

  const data = await response.json().catch(() => null)
  if (!data || data.success === false) return null

  const country = cleanGeoPart(data.country || data.country_name || data.countryCode || data.country_code || '', 64)
  const region = cleanGeoPart(data.region || data.regionName || data.region_name || data.state || '', 80)
  const city = cleanGeoPart(data.city || '', 80)
  if (!country) return null

  return {
    country,
    region: region || null,
    city: city || null,
    source: 'geoip_provider',
  }
}

async function resolveTrustedGeo(request, options = {}) {
  const env = options.env || process.env
  const ip = options.ipAddress !== undefined ? options.ipAddress : extractIpFromRequest(request)
  const empty = {
    ipAddress: ip,
    country: null,
    region: null,
    city: null,
    locationKey: null,
    source: 'unavailable',
  }

  // 1. Trusted reverse proxy geo headers (only when TRUST_PROXY_HOPS > 0 or production default).
  const fromHeaders = request ? readTrustedProxyGeoHeaders(request, env) : null
  if (fromHeaders) {
    return {
      ipAddress: ip,
      ...fromHeaders,
      locationKey: buildLocationKey(fromHeaders.country, fromHeaders.region),
    }
  }

  if (!ip) return empty
  if (isPrivateOrReservedIp(ip)) {
    return { ...empty, source: 'private_ip' }
  }

  // 2. Optional self-hosted/configured GeoIP HTTP provider with caching & SSRF guard.
  const providerUrl = String(env.GEOIP_PROVIDER_URL || '').trim()
  if (!providerUrl) return empty

  const cached = getCachedGeo(ip)
  if (cached) {
    return { ipAddress: ip, ...cached }
  }

  try {
    const resolved = await resolveGeoFromProvider(ip, providerUrl, options.fetchImpl || fetch)
    if (!resolved) {
      setCachedGeo(ip, { country: null, region: null, city: null, locationKey: null, source: 'unavailable' })
      return empty
    }
    const result = {
      ...resolved,
      locationKey: buildLocationKey(resolved.country, resolved.region),
    }
    setCachedGeo(ip, result)
    return { ipAddress: ip, ...result }
  } catch {
    setCachedGeo(ip, { country: null, region: null, city: null, locationKey: null, source: 'unavailable' })
    return empty
  }
}

module.exports = {
  buildLocationKey,
  extractIpFromRequest,
  formatLocationLabel,
  getComparableIpVariants,
  isProxyTrusted,
  normalizeIpAddress,
  readTrustedProxyGeoHeaders,
  resolveTrustedGeo,
}
