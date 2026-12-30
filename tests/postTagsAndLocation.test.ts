import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildDraftTagsFromPost,
  buildProfileHrefFromTag,
  buildSafePostLocationUrl,
  groupTagsByMediaUrl,
  haveSamePostLocation,
  haveSamePostTags,
  normalizeLocationDraft,
  serializeTagsForSubmit,
} from '../src/utils/postTagsAndLocation.ts'

test('buildSafePostLocationUrl accepts only https google maps URLs or builds safe fallback', () => {
  assert.equal(
    buildSafePostLocationUrl({ name: 'Cafe', lat: 10.7769, lng: 106.7009 }),
    'https://www.google.com/maps/search/?api=1&query=10.776900,106.700900',
  )
  assert.equal(
    buildSafePostLocationUrl({ name: 'Cafe', url: 'javascript:alert(1)' }),
    'https://www.google.com/maps/search/?api=1&query=Cafe',
  )
  assert.equal(
    buildSafePostLocationUrl({ name: 'Landmark 81', address: 'Ho Chi Minh City' }),
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Landmark 81, Ho Chi Minh City')}`,
  )
})

test('normalizeLocationDraft and haveSamePostLocation sanitize and compare accurately', () => {
  assert.equal(normalizeLocationDraft({ name: '   ' }), null)
  const a = normalizeLocationDraft({ name: 'Bến\nThành', address: 'Q1, HCM', lat: 10.7725, lng: 106.698 })
  const b = normalizeLocationDraft({ name: 'Bến Thành', address: 'Q1, HCM', lat: 10.7725, lng: 106.698 })
  assert.ok(a && b)
  assert.equal(a.name, 'Bến Thành')
  assert.equal(haveSamePostLocation(a, b), true)
  assert.equal(haveSamePostLocation(a, { ...b, name: 'Khác' }), false)
  assert.equal(haveSamePostLocation(null, null), true)
  assert.equal(haveSamePostLocation(a, null), false)
})

test('post tag helpers detect changes, serialize bindings, group by media URL, and build profile hrefs', () => {
  const fromPost = buildDraftTagsFromPost({
    tags: [
      {
        id: 't1',
        userId: 'u1',
        userName: 'An',
        userHandle: 'an_user',
        mediaId: 7,
        mediaUrl: '/api/users/posts/p1/media/7/image',
        status: 'approved',
      },
    ],
  })
  assert.equal(haveSamePostTags(fromPost, [...fromPost]), true)
  assert.equal(haveSamePostTags(fromPost, [{ ...fromPost[0], mediaId: null, mediaUrl: null }]), false)

  const serialized = serializeTagsForSubmit([
    { userId: 'u1', userName: 'An', mediaId: 7, mediaUrl: '/api/...' },
    { userId: 'u2', userName: 'Binh', mediaIndex: 0 },
  ])
  assert.deepEqual(serialized, [
    { userId: 'u1', mediaId: 7 },
    { userId: 'u2', mediaIndex: 0 },
  ])

  const grouped = groupTagsByMediaUrl([
    { id: 't1', userId: 'u1', userName: 'An', mediaUrl: '/m1', status: 'approved' },
    { id: 't2', userId: 'u2', userName: 'Binh', mediaUrl: null, status: 'pending' },
    { id: 't3', userId: 'u3', userName: 'Chi', mediaUrl: '/m1', status: 'approved' },
  ])
  assert.equal(grouped.get('/m1')?.length, 2)
  assert.equal(buildProfileHrefFromTag({ userId: 'u1', userHandle: 'an_user' }), '/profile/an_user')
  assert.equal(buildProfileHrefFromTag({ userId: 'u2', userHandle: null }), '/profile/u2')
})
