const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org'
const PLACE_CACHE_TTL_MS = 15 * 60 * 1000
const PLACE_CACHE_MAX_ENTRIES = 500
const PLACE_FETCH_TIMEOUT_MS = 4000
const NOMINATIM_MIN_INTERVAL_MS = 1000
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g

const placeCache = new Map()
const inFlightPlaceSearches = new Map()
let nominatimQueueTail = Promise.resolve()
let lastNominatimRequestAt = 0

function cleanText(raw, maxLen) {
  if (typeof raw !== 'string') return ''
  return raw.replace(CONTROL_CHARS_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen)
}

function parseLatLng(rawLat, rawLng) {
  if (rawLat === undefined || rawLat === null || rawLat === '' || rawLng === undefined || rawLng === null || rawLng === '') {
    return null
  }
  const lat = Number(rawLat)
  const lng = Number(rawLng)
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return null
  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
  }
}

function buildSafeGoogleMapsUrl(location) {
  if (!location || typeof location !== 'object') return null
  const coords = parseLatLng(location.lat, location.lng)
  if (coords) {
    return `https://www.google.com/maps/search/?api=1&query=${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}`
  }
  const name = cleanText(location.name, 160)
  const address = cleanText(location.address, 255)
  const query = address && !address.toLowerCase().includes(name.toLowerCase()) ? `${name}, ${address}` : (name || address)
  if (!query) return null
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
}

function normalizePostLocation(rawInput) {
  if (rawInput === undefined) return { provided: false, value: undefined }
  if (rawInput === null || rawInput === '') return { provided: true, value: null }

  let source = rawInput
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim()
    if (!trimmed || trimmed === 'null') return { provided: true, value: null }
    try {
      source = JSON.parse(trimmed)
    } catch {
      return { provided: true, error: 'Thông tin địa điểm check-in không hợp lệ' }
    }
  }

  if (source === null) return { provided: true, value: null }
  if (typeof source !== 'object' || Array.isArray(source)) {
    return { provided: true, error: 'Thông tin địa điểm check-in không hợp lệ' }
  }

  const name = cleanText(source.name, 160)
  if (!name) {
    return { provided: true, error: 'Vui lòng nhập tên địa điểm hợp lệ' }
  }
  const address = cleanText(source.address, 255) || null
  const placeId = cleanText(source.placeId, 128) || null
  const hasLat = source.lat !== undefined && source.lat !== null && source.lat !== ''
  const hasLng = source.lng !== undefined && source.lng !== null && source.lng !== ''
  let coords = null
  if (hasLat || hasLng) {
    coords = parseLatLng(source.lat, source.lng)
    if (!coords) {
      return { provided: true, error: 'Tọa độ địa điểm không hợp lệ' }
    }
  }

  return {
    provided: true,
    value: {
      name,
      address,
      lat: coords ? coords.lat : null,
      lng: coords ? coords.lng : null,
      placeId,
    },
  }
}

function serializePostLocation(row) {
  const name = cleanText(row?.location_name, 160)
  if (!name) return null
  const coords = parseLatLng(row.location_lat, row.location_lng)
  const location = {
    name,
    address: cleanText(row.location_address, 255) || null,
    lat: coords ? coords.lat : null,
    lng: coords ? coords.lng : null,
    placeId: cleanText(row.location_place_id, 128) || null,
  }
  return {
    ...location,
    url: buildSafeGoogleMapsUrl(location),
  }
}

function readCache(key) {
  const entry = placeCache.get(key)
  if (!entry) return null
  if (Date.now() - entry.at > PLACE_CACHE_TTL_MS) {
    placeCache.delete(key)
    return null
  }
  // True LRU: refresh insertion order on hit.
  placeCache.delete(key)
  placeCache.set(key, entry)
  return entry.data
}

function writeCache(key, data) {
  if (placeCache.has(key)) {
    placeCache.delete(key)
  } else if (placeCache.size >= PLACE_CACHE_MAX_ENTRIES) {
    const oldestKey = placeCache.keys().next().value
    if (oldestKey !== undefined) placeCache.delete(oldestKey)
  }
  placeCache.set(key, { at: Date.now(), data })
}

function scheduleNominatimRequest(task) {
  const run = async () => {
    const elapsed = Date.now() - lastNominatimRequestAt
    const waitMs = Math.max(0, NOMINATIM_MIN_INTERVAL_MS - elapsed)
    if (waitMs > 0) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, waitMs)
        if (timer.unref) timer.unref()
      })
    }
    lastNominatimRequestAt = Date.now()
    return task()
  }
  const scheduled = nominatimQueueTail.then(run, run)
  nominatimQueueTail = scheduled.catch(() => undefined)
  return scheduled
}

function formatNominatimAddress(item) {
  const addr = item && typeof item.address === 'object' ? item.address : null
  if (addr) {
    const parts = [
      addr.house_number && addr.road ? `${addr.house_number} ${addr.road}` : addr.road,
      addr.suburb || addr.neighbourhood || addr.quarter || addr.village,
      addr.city_district || addr.county || addr.district,
      addr.city || addr.town || addr.province || addr.state,
      addr.country,
    ]
      .filter((v) => typeof v === 'string' && v.trim())
      .map((v) => cleanText(v, 80))
    if (parts.length > 0) {
      return [...new Set(parts)].join(', ').slice(0, 255)
    }
  }
  return cleanText(item?.display_name, 255) || null
}

function mapNominatimPlace(item) {
  const coords = parseLatLng(item?.lat, item?.lon)
  if (!coords) return null
  const displayName = cleanText(item?.display_name, 255)
  const shortName =
    cleanText(item?.name, 160) ||
    cleanText(displayName.split(',')[0], 160)
  if (!shortName) return null
  const address = formatNominatimAddress(item)
  const place = {
    placeId: item?.osm_type && item?.osm_id
      ? `osm:${cleanText(String(item.osm_type), 16)}:${cleanText(String(item.osm_id), 32)}`
      : (item?.place_id ? `osm:${cleanText(String(item.place_id), 32)}` : null),
    name: shortName,
    address,
    lat: coords.lat,
    lng: coords.lng,
  }
  return {
    ...place,
    url: buildSafeGoogleMapsUrl(place),
  }
}

async function fetchNominatimJson(url, fetchImpl = globalThis.fetch, { pace = false } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch unavailable')
  }
  const execFetch = async () => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), PLACE_FETCH_TIMEOUT_MS)
    try {
      const res = await fetchImpl(url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'InboxSystemManagement/1.0 (check-in lookup)',
        },
      })
      if (!res.ok) {
        throw new Error(`Nominatim HTTP ${res.status}`)
      }
      return await res.json()
    } finally {
      clearTimeout(timer)
    }
  }
  return pace ? scheduleNominatimRequest(execFetch) : execFetch()
}

async function searchPlaces({
  query = '',
  lat = null,
  lng = null,
  lang = 'vi',
  fetchImpl = globalThis.fetch,
  useCache,
  paceNominatim,
} = {}) {
  const cleanQuery = cleanText(query, 100)
  const coords = parseLatLng(lat, lng)
  const acceptLang = String(lang || 'vi').toLowerCase().startsWith('en') ? 'en' : 'vi'

  if (!cleanQuery && !coords) {
    return { places: [], source: 'empty', canUseCustom: true }
  }

  const isLiveFetch = fetchImpl === globalThis.fetch
  const enableCache = typeof useCache === 'boolean' ? useCache : isLiveFetch
  const enablePacing = typeof paceNominatim === 'boolean' ? paceNominatim : isLiveFetch
  const cacheKey = `${acceptLang}|${cleanQuery.toLowerCase()}|${coords ? `${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}` : ''}`

  if (enableCache) {
    const cached = readCache(cacheKey)
    if (cached) return cached
    const pending = inFlightPlaceSearches.get(cacheKey)
    if (pending) return pending
  }

  const executeSearch = async () => {
    const places = []
    const seenKeys = new Set()
    const pushPlace = (place) => {
      if (!place) return
      const dedupeKey = place.placeId || `${place.name.toLowerCase()}|${place.lat ?? ''}|${place.lng ?? ''}`
      if (seenKeys.has(dedupeKey)) return
      seenKeys.add(dedupeKey)
      places.push(place)
    }

    try {
      if (cleanQuery) {
        const params = new URLSearchParams({
          format: 'jsonv2',
          q: cleanQuery,
          limit: '8',
          addressdetails: '1',
          'accept-language': acceptLang,
        })
        if (coords) {
          const delta = 0.15
          params.set(
            'viewbox',
            `${(coords.lng - delta).toFixed(4)},${(coords.lat + delta).toFixed(4)},${(coords.lng + delta).toFixed(4)},${(coords.lat - delta).toFixed(4)}`,
          )
        }
        const rows = await fetchNominatimJson(`${NOMINATIM_BASE}/search?${params.toString()}`, fetchImpl, { pace: enablePacing })
        if (Array.isArray(rows)) {
          for (const item of rows) pushPlace(mapNominatimPlace(item))
        }
      } else if (coords) {
        const reverseParams = new URLSearchParams({
          format: 'jsonv2',
          lat: coords.lat.toFixed(6),
          lon: coords.lng.toFixed(6),
          zoom: '18',
          addressdetails: '1',
          'accept-language': acceptLang,
        })
        const reverse = await fetchNominatimJson(`${NOMINATIM_BASE}/reverse?${reverseParams.toString()}`, fetchImpl, { pace: enablePacing })
        const primary = mapNominatimPlace(reverse)
        if (primary) pushPlace(primary)

        const broadHint = cleanText(
          reverse?.address?.suburb ||
            reverse?.address?.neighbourhood ||
            reverse?.address?.city_district ||
            reverse?.address?.city ||
            reverse?.address?.town ||
            '',
          80,
        )
        if (broadHint) {
          const delta = 0.03
          const nearParams = new URLSearchParams({
            format: 'jsonv2',
            q: broadHint,
            limit: '6',
            addressdetails: '1',
            bounded: '1',
            viewbox: `${(coords.lng - delta).toFixed(4)},${(coords.lat + delta).toFixed(4)},${(coords.lng + delta).toFixed(4)},${(coords.lat - delta).toFixed(4)}`,
            'accept-language': acceptLang,
          })
          const nearRows = await fetchNominatimJson(
            `${NOMINATIM_BASE}/search?${nearParams.toString()}`,
            fetchImpl,
            { pace: enablePacing },
          ).catch(() => [])
          if (Array.isArray(nearRows)) {
            for (const item of nearRows) pushPlace(mapNominatimPlace(item))
          }
        }
      }

      const result = {
        places: places.slice(0, 8),
        source: 'nominatim',
        canUseCustom: true,
      }
      if (enableCache) writeCache(cacheKey, result)
      return result
    } catch {
      if (coords && !cleanQuery) {
        const fallbackPlace = {
          placeId: `coords:${coords.lat.toFixed(5)},${coords.lng.toFixed(5)}`,
          name: acceptLang === 'en' ? 'Current location' : 'Vị trí hiện tại',
          address: `${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}`,
          lat: coords.lat,
          lng: coords.lng,
        }
        return {
          places: [{ ...fallbackPlace, url: buildSafeGoogleMapsUrl(fallbackPlace) }],
          source: 'coordinates',
          canUseCustom: true,
        }
      }
      return {
        places: [],
        source: 'unavailable',
        canUseCustom: true,
      }
    }
  }

  if (!enableCache) {
    return executeSearch()
  }

  const promise = executeSearch().finally(() => {
    inFlightPlaceSearches.delete(cacheKey)
  })
  inFlightPlaceSearches.set(cacheKey, promise)
  return promise
}

function _resetPlaceCacheForTests() {
  placeCache.clear()
  inFlightPlaceSearches.clear()
  lastNominatimRequestAt = 0
}

module.exports = {
  _resetPlaceCacheForTests,
  buildSafeGoogleMapsUrl,
  normalizePostLocation,
  parseLatLng,
  searchPlaces,
  serializePostLocation,
}
