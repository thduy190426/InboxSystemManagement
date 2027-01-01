const assert = require('node:assert/strict')
const test = require('node:test')
const {
  _resetPlaceCacheForTests,
  buildSafeGoogleMapsUrl,
  normalizePostLocation,
  parseLatLng,
  searchPlaces,
  serializePostLocation,
} = require('../src/services/postPlaces.service')
const {
  MAX_TAGS_PER_POST,
  finalizeNewMediaTagBindings,
  parseTaggedUsersInput,
} = require('../src/controllers/core/postMeta.controller')
const { validatePrivacyPayload } = require('../src/utils/userProfileValidation')

test('parseLatLng rejects invalid, out-of-range, and Null Island coordinates', () => {
  assert.deepEqual(parseLatLng(10.776889, 106.700806), { lat: 10.776889, lng: 106.700806 })
  assert.equal(parseLatLng(91, 106), null)
  assert.equal(parseLatLng(10, -181), null)
  assert.equal(parseLatLng(0, 0), null)
  assert.equal(parseLatLng('abc', 106), null)
  assert.equal(parseLatLng('', ''), null)
})

test('normalizePostLocation validates JSON/object input, clears cleanly, and sanitizes control chars', () => {
  assert.deepEqual(normalizePostLocation(undefined), { provided: false, value: undefined })
  assert.deepEqual(normalizePostLocation(null), { provided: true, value: null })
  assert.deepEqual(normalizePostLocation(''), { provided: true, value: null })
  assert.ok(normalizePostLocation('{bad-json').error)
  assert.ok(normalizePostLocation({ name: '  ' }).error)
  assert.ok(normalizePostLocation({ name: 'Cafe', lat: 99, lng: 106 }).error)

  const valid = normalizePostLocation(JSON.stringify({
    name: 'Landmark\n81',
    address: 'Binh Thanh, Ho Chi Minh City',
    lat: 10.7949,
    lng: 106.7218,
    placeId: 'osm:way:123',
  }))
  assert.equal(valid.provided, true)
  assert.equal(valid.value.name, 'Landmark 81')
  assert.equal(valid.value.lat, 10.7949)
  assert.equal(valid.value.placeId, 'osm:way:123')
})

test('buildSafeGoogleMapsUrl prefers coordinates and safely encodes name/address', () => {
  assert.equal(
    buildSafeGoogleMapsUrl({ name: 'Ben Thanh', lat: 10.7725, lng: 106.698 }),
    'https://www.google.com/maps/search/?api=1&query=10.772500,106.698000',
  )
  const fallback = buildSafeGoogleMapsUrl({ name: 'Cafe Pho', address: 'District 1' })
  assert.ok(fallback.startsWith('https://www.google.com/maps/search/?api=1&query='))
  assert.ok(fallback.includes(encodeURIComponent('Cafe Pho, District 1')))

  const serialized = serializePostLocation({
    location_name: 'Cafe Pho',
    location_address: 'District 1',
    location_lat: 10.77,
    location_lng: 106.7,
    location_place_id: null,
  })
  assert.equal(serialized.name, 'Cafe Pho')
  assert.equal(serialized.url, 'https://www.google.com/maps/search/?api=1&query=10.770000,106.700000')
})

test('searchPlaces handles Nominatim results and degrades safely when offline', async () => {
  const mockedSearch = await searchPlaces({
    query: 'Ben Thanh',
    lang: 'vi',
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return [
          {
            osm_type: 'way',
            osm_id: 42,
            name: 'Chợ Bến Thành',
            display_name: 'Chợ Bến Thành, Quận 1, TP.HCM',
            lat: '10.7725',
            lon: '106.6980',
            address: { road: 'Lê Lợi', city_district: 'Quận 1', city: 'TP.HCM', country: 'Việt Nam' },
          },
        ]
      },
    }),
  })
  assert.equal(mockedSearch.source, 'nominatim')
  assert.equal(mockedSearch.places.length, 1)
  assert.equal(mockedSearch.places[0].name, 'Chợ Bến Thành')
  assert.equal(mockedSearch.places[0].placeId, 'osm:way:42')

  const offlineCoords = await searchPlaces({
    lat: 10.7725,
    lng: 106.698,
    lang: 'vi',
    fetchImpl: async () => { throw new Error('network down') },
  })
  assert.equal(offlineCoords.source, 'coordinates')
  assert.equal(offlineCoords.canUseCustom, true)
  assert.equal(offlineCoords.places.length, 1)
  assert.equal(offlineCoords.places[0].lat, 10.7725)

  const offlineQuery = await searchPlaces({
    query: 'Unknown place',
    lang: 'en',
    fetchImpl: async () => { throw new Error('timeout') },
  })
  assert.equal(offlineQuery.source, 'unavailable')
  assert.equal(offlineQuery.places.length, 0)
  assert.equal(offlineQuery.canUseCustom, true)
})

test('parseTaggedUsersInput deduplicates, binds media metadata, and caps at MAX_TAGS_PER_POST', () => {
  assert.deepEqual(parseTaggedUsersInput(undefined), { provided: false, tags: [] })
  assert.ok(parseTaggedUsersInput('{oops').error)

  const parsed = parseTaggedUsersInput(JSON.stringify([
    { userId: 'u-1', mediaIndex: 0, posX: 45.126, posY: 120 },
    { userId: 'u-1', mediaId: 9 },
    'u-2',
  ]))
  assert.equal(parsed.provided, true)
  assert.equal(parsed.tags.length, 2)
  assert.equal(parsed.tags[0].mediaIndex, 0)
  assert.equal(parsed.tags[0].posX, 45.13)
  assert.equal(parsed.tags[0].posY, null)
  assert.equal(parsed.tags[1].userId, 'u-2')

  const bound = finalizeNewMediaTagBindings(parsed.tags, [99])
  assert.equal(bound[0].mediaId, 99)
  assert.equal(bound[1].mediaId, null)

  const tooMany = Array.from({ length: MAX_TAGS_PER_POST + 1 }, (_, i) => `u-${i}`)
  assert.ok(parseTaggedUsersInput(tooMany).error)
})

test('validatePrivacyPayload accepts allowPostTagging and reviewTaggedPosts booleans only', () => {
  const ok = validatePrivacyPayload({ allowPostTagging: false, reviewTaggedPosts: true })
  assert.equal(ok.isValid, true)
  assert.deepEqual(ok.data, { allowPostTagging: false, reviewTaggedPosts: true })

  const bad = validatePrivacyPayload({ allowPostTagging: 'yes' })
  assert.equal(bad.isValid, false)
  assert.ok(bad.errors.allowPostTagging)
})

test('searchPlaces deduplicates concurrent in-flight requests and serves cached results', async () => {
  _resetPlaceCacheForTests()
  let fetchCalls = 0
  const mockFetch = async () => {
    fetchCalls += 1
    await new Promise((resolve) => setTimeout(resolve, 25))
    return {
      ok: true,
      async json() {
        return [
          {
            osm_type: 'node',
            osm_id: 9001,
            name: 'Hồ Hoàn Kiếm',
            display_name: 'Hồ Hoàn Kiếm, Hoàn Kiếm, Hà Nội',
            lat: '21.0285',
            lon: '105.8542',
            address: { city_district: 'Hoàn Kiếm', city: 'Hà Nội', country: 'Việt Nam' },
          },
        ]
      },
    }
  }

  const [r1, r2] = await Promise.all([
    searchPlaces({ query: 'Hoan Kiem', lang: 'vi', fetchImpl: mockFetch, useCache: true, paceNominatim: false }),
    searchPlaces({ query: 'Hoan Kiem', lang: 'vi', fetchImpl: mockFetch, useCache: true, paceNominatim: false }),
  ])
  assert.equal(fetchCalls, 1)
  assert.equal(r1.places[0].name, 'Hồ Hoàn Kiếm')
  assert.equal(r2.places[0].name, 'Hồ Hoàn Kiếm')

  const r3 = await searchPlaces({
    query: 'Hoan Kiem',
    lang: 'vi',
    fetchImpl: mockFetch,
    useCache: true,
    paceNominatim: false,
  })
  assert.equal(fetchCalls, 1)
  assert.equal(r3.places[0].placeId, 'osm:node:9001')
  _resetPlaceCacheForTests()
})
