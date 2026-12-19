export type LocationAccuracyTier = 'high' | 'medium' | 'low'

export type LocationSample = {
  latitude: number
  longitude: number
  accuracy: number
  timestamp: number
}

export const LOCATION_IDEAL_ACCURACY_M = 25
export const LOCATION_MEDIUM_ACCURACY_M = 150
export const LOCATION_MAX_ACCEPTABLE_ACCURACY_M = 5000
export const LOCATION_WATCH_TIMEOUT_MS = 12000
export const LOCATION_GEOCODE_TIMEOUT_MS = 4000

/**
 * Validates raw device geolocation coordinates and rejects out-of-range,
 * non-finite, negative-accuracy, or coarse Null Island (0, 0) readings.
 */
export function isValidLocationSample(
  sample: Partial<LocationSample> | null | undefined,
): sample is LocationSample {
  if (!sample) return false
  const { latitude, longitude, accuracy } = sample
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    typeof accuracy !== 'number'
  ) {
    return false
  }
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(accuracy)) {
    return false
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    return false
  }
  if (accuracy < 0) {
    return false
  }
  // Reject classic bogus (0, 0) "Null Island" readings when accuracy is coarse.
  if (Math.abs(latitude) < 0.0001 && Math.abs(longitude) < 0.0001 && accuracy > 500) {
    return false
  }
  return true
}

/**
 * Chooses the more accurate reading from two samples, breaking ties by newer timestamp.
 */
export function pickBetterLocationSample(
  current: LocationSample | null,
  candidate: Partial<LocationSample> | null | undefined,
): LocationSample | null {
  if (!isValidLocationSample(candidate)) {
    return current
  }
  if (!current) {
    return candidate
  }
  if (candidate.accuracy < current.accuracy) {
    return candidate
  }
  if (candidate.accuracy === current.accuracy && candidate.timestamp >= current.timestamp) {
    return candidate
  }
  return current
}

export function classifyLocationAccuracy(accuracyMeters: number): LocationAccuracyTier {
  if (!Number.isFinite(accuracyMeters) || accuracyMeters < 0) return 'low'
  if (accuracyMeters <= 30) return 'high'
  if (accuracyMeters <= LOCATION_MEDIUM_ACCURACY_M) return 'medium'
  return 'low'
}

export function formatCoordinates(latitude: number, longitude: number): string {
  return `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`
}

export function formatAccuracyMeters(accuracyMeters: number): string {
  if (!Number.isFinite(accuracyMeters) || accuracyMeters < 0) return '—'
  if (accuracyMeters >= 1000) {
    return `${(accuracyMeters / 1000).toFixed(1)} km`
  }
  return `${Math.max(1, Math.round(accuracyMeters))} m`
}

/**
 * Builds an official Google Maps URL pointing precisely to the validated coordinates.
 */
export function buildGoogleMapsUrl(latitude: number, longitude: number): string | null {
  if (!isValidLocationSample({ latitude, longitude, accuracy: 0, timestamp: 0 })) {
    return null
  }
  return `https://www.google.com/maps/search/?api=1&query=${latitude.toFixed(6)},${longitude.toFixed(6)}`
}

/**
 * Builds an OpenStreetMap Nominatim reverse-geocoding URL for display-only address lookup.
 */
export function buildReverseGeocodeUrl(
  latitude: number,
  longitude: number,
  language = 'vi',
): string | null {
  if (!isValidLocationSample({ latitude, longitude, accuracy: 0, timestamp: 0 })) {
    return null
  }
  const acceptLang = String(language || 'vi').toLowerCase().startsWith('en') ? 'en' : 'vi'
  const params = new URLSearchParams({
    format: 'jsonv2',
    lat: latitude.toFixed(6),
    lon: longitude.toFixed(6),
    zoom: '18',
    addressdetails: '1',
    'accept-language': acceptLang,
  })
  return `https://nominatim.openstreetmap.org/reverse?${params.toString()}`
}

/**
 * Formats a concise readable address from a Nominatim reverse-geocode payload.
 */
export function extractReadableAddress(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const data = payload as {
    display_name?: unknown
    address?: Record<string, unknown>
  }
  if (typeof data.display_name === 'string' && data.display_name.trim()) {
    return data.display_name.trim().slice(0, 220)
  }
  if (data.address && typeof data.address === 'object') {
    const parts = [
      data.address.road,
      data.address.suburb || data.address.neighbourhood || data.address.quarter,
      data.address.city_district || data.address.county,
      data.address.city || data.address.town || data.address.province || data.address.state,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim())
    if (parts.length > 0) {
      return parts.join(', ').slice(0, 220)
    }
  }
  return null
}

/**
 * Formats the outgoing chat message for a confirmed real-device location reading.
 * Always preserves the exact raw coordinates and accuracy in the message.
 */
export function formatLocationShareMessage(params: {
  sample: LocationSample
  address?: string | null
  prefixLabel: string
  accuracyLabel: string
}): string | null {
  const { sample, address, prefixLabel, accuracyLabel } = params
  if (!isValidLocationSample(sample)) return null
  const url = buildGoogleMapsUrl(sample.latitude, sample.longitude)
  if (!url) return null

  const cleanAddress = typeof address === 'string' ? address.trim() : ''
  const accuracyText = formatAccuracyMeters(sample.accuracy)
  const lines = [`📍 ${prefixLabel}: ${url}`]
  if (cleanAddress) {
    lines.push(cleanAddress)
  }
  lines.push(`${accuracyLabel}: ±${accuracyText}`)
  return lines.join('\n')
}
