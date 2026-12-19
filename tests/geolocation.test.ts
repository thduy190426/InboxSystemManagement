import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildGoogleMapsUrl,
  buildReverseGeocodeUrl,
  classifyLocationAccuracy,
  extractReadableAddress,
  formatAccuracyMeters,
  formatCoordinates,
  formatLocationShareMessage,
  isValidLocationSample,
  pickBetterLocationSample,
} from '../src/utils/geolocation.ts'

describe('geolocation utilities', () => {
  it('validates real coordinate bounds and rejects invalid or coarse Null Island readings', () => {
    assert.equal(
      isValidLocationSample({ latitude: 10.776889, longitude: 106.700806, accuracy: 12, timestamp: 1 }),
      true,
    )
    // Out of bounds
    assert.equal(isValidLocationSample({ latitude: 95, longitude: 106, accuracy: 10, timestamp: 1 }), false)
    assert.equal(isValidLocationSample({ latitude: 10, longitude: 190, accuracy: 10, timestamp: 1 }), false)
    // Non-finite / negative accuracy
    assert.equal(isValidLocationSample({ latitude: Number.NaN, longitude: 106, accuracy: 10, timestamp: 1 }), false)
    assert.equal(isValidLocationSample({ latitude: 10, longitude: 106, accuracy: -5, timestamp: 1 }), false)
    // Coarse Null Island (0, 0) bogus reading
    assert.equal(isValidLocationSample({ latitude: 0, longitude: 0, accuracy: 2500, timestamp: 1 }), false)
    // Exact (0, 0) with high accuracy is still valid
    assert.equal(isValidLocationSample({ latitude: 0, longitude: 0, accuracy: 10, timestamp: 1 }), true)
  })

  it('picks the most accurate valid sample and ignores worse or invalid candidates', () => {
    const coarse = { latitude: 10.77, longitude: 106.70, accuracy: 180, timestamp: 100 }
    const sharp = { latitude: 10.776889, longitude: 106.700806, accuracy: 14, timestamp: 105 }
    const worseLater = { latitude: 10.78, longitude: 106.71, accuracy: 90, timestamp: 120 }
    const invalid = { latitude: 999, longitude: 0, accuracy: 1, timestamp: 200 }

    let best = pickBetterLocationSample(null, invalid)
    assert.equal(best, null)
    best = pickBetterLocationSample(best, coarse)
    assert.deepEqual(best, coarse)
    best = pickBetterLocationSample(best, sharp)
    assert.deepEqual(best, sharp)
    best = pickBetterLocationSample(best, worseLater)
    assert.deepEqual(best, sharp)
    best = pickBetterLocationSample(best, invalid)
    assert.deepEqual(best, sharp)

    // Same accuracy prefers newer timestamp
    const newerEqual = { ...sharp, timestamp: 150 }
    assert.deepEqual(pickBetterLocationSample(best, newerEqual), newerEqual)
  })

  it('classifies accuracy tiers and formats coordinates/distances cleanly', () => {
    assert.equal(classifyLocationAccuracy(12), 'high')
    assert.equal(classifyLocationAccuracy(30), 'high')
    assert.equal(classifyLocationAccuracy(85), 'medium')
    assert.equal(classifyLocationAccuracy(150), 'medium')
    assert.equal(classifyLocationAccuracy(151), 'low')
    assert.equal(classifyLocationAccuracy(-1), 'low')

    assert.equal(formatCoordinates(10.7768894, 106.7008062), '10.776889, 106.700806')
    assert.equal(formatAccuracyMeters(12.4), '12 m')
    assert.equal(formatAccuracyMeters(0.2), '1 m')
    assert.equal(formatAccuracyMeters(1460), '1.5 km')
  })

  it('builds safe Google Maps and Nominatim URLs and extracts readable addresses', () => {
    assert.equal(
      buildGoogleMapsUrl(10.776889, 106.700806),
      'https://www.google.com/maps/search/?api=1&query=10.776889,106.700806',
    )
    assert.equal(buildGoogleMapsUrl(999, 106), null)

    const geoUrl = buildReverseGeocodeUrl(10.776889, 106.700806, 'vi')
    assert.ok(geoUrl?.startsWith('https://nominatim.openstreetmap.org/reverse?'))
    assert.match(geoUrl || '', /accept-language=vi/)

    assert.equal(
      extractReadableAddress({ display_name: 'Nguyễn Huệ, Bến Nghé, Quận 1, TP.HCM' }),
      'Nguyễn Huệ, Bến Nghé, Quận 1, TP.HCM',
    )
    assert.equal(
      extractReadableAddress({
        address: { road: 'Nguyễn Huệ', suburb: 'Bến Nghé', city_district: 'Quận 1', city: 'TP.HCM' },
      }),
      'Nguyễn Huệ, Bến Nghé, Quận 1, TP.HCM',
    )
    assert.equal(extractReadableAddress(null), null)
  })

  it('formats honest outgoing location messages preserving exact coordinates and accuracy', () => {
    const msg = formatLocationShareMessage({
      sample: { latitude: 10.776889, longitude: 106.700806, accuracy: 18, timestamp: 1 },
      address: 'Nguyễn Huệ, Quận 1, TP.HCM',
      prefixLabel: 'Vị trí hiện tại',
      accuracyLabel: 'Độ chính xác',
    })
    assert.equal(
      msg,
      '📍 Vị trí hiện tại: https://www.google.com/maps/search/?api=1&query=10.776889,106.700806\nNguyễn Huệ, Quận 1, TP.HCM\nĐộ chính xác: ±18 m',
    )

    assert.equal(
      formatLocationShareMessage({
        sample: { latitude: Number.NaN, longitude: 0, accuracy: 10, timestamp: 1 },
        prefixLabel: 'Vị trí hiện tại',
        accuracyLabel: 'Độ chính xác',
      }),
      null,
    )
  })
})
