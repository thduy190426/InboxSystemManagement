import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPostMediaShareUrl,
  clampViewerZoom,
  detectSwipeDirection,
  extractTimelineMediaId,
  extractTimelinePostId,
  isUnavailableContentError,
  isUnavailableMediaStatus,
  isWholePostUnavailableError,
  resolveInitialViewerMode,
  shouldCloseViewerOnPopState,
  stepViewerZoom,
} from '../src/utils/postMediaViewer.ts'

const SAMPLE_URL =
  '/api/users/posts/11111111-1111-4111-8111-111111111111/media/42/image'

test('extractTimelineMediaId and extractTimelinePostId parse protected URLs and reject invalid ones', () => {
  assert.equal(extractTimelineMediaId(SAMPLE_URL), 42)
  assert.equal(extractTimelinePostId(SAMPLE_URL), '11111111-1111-4111-8111-111111111111')
  assert.equal(extractTimelineMediaId('https://cdn.example.com/photo.jpg'), null)
  assert.equal(extractTimelineMediaId('/api/users/posts/bad-id/media/0/image'), null)
  assert.equal(extractTimelinePostId(''), null)
})

test('zoom clamping and stepping stay within [1, 3]', () => {
  assert.equal(clampViewerZoom(0.5), 1)
  assert.equal(clampViewerZoom(2.25), 2.25)
  assert.equal(clampViewerZoom(5), 3)
  assert.equal(clampViewerZoom(Number.NaN), 1)
  assert.equal(stepViewerZoom(1, 'in'), 1.5)
  assert.equal(stepViewerZoom(3, 'in'), 3)
  assert.equal(stepViewerZoom(1.5, 'out'), 1)
  assert.equal(stepViewerZoom(1, 'out'), 1)
})

test('detectSwipeDirection distinguishes horizontal swipes from vertical scroll and short taps', () => {
  assert.equal(detectSwipeDirection(80, 10), 'prev')
  assert.equal(detectSwipeDirection(-95, -15), 'next')
  assert.equal(detectSwipeDirection(30, 0), null)
  assert.equal(detectSwipeDirection(60, 75), null)
})

test('resolveInitialViewerMode selects mobile vertical album for multi-image posts and theater viewer on desktop', () => {
  assert.equal(resolveInitialViewerMode(390, 6, true), 'album')
  assert.equal(resolveInitialViewerMode(768, 2, true), 'album')
  assert.equal(resolveInitialViewerMode(390, 1, true), 'viewer')
  assert.equal(resolveInitialViewerMode(390, 4, false), 'viewer')
  assert.equal(resolveInitialViewerMode(1280, 6, true), 'viewer')
  assert.equal(resolveInitialViewerMode(390, 6, true, 'viewer'), 'viewer')
  assert.equal(resolveInitialViewerMode(1280, 6, true, 'album'), 'album')
})

test('buildPostMediaShareUrl builds canonical deep links with optional media query param', () => {
  assert.equal(
    buildPostMediaShareUrl('https://app.example.com/', '11111111-1111-4111-8111-111111111111', 42),
    'https://app.example.com/post/11111111-1111-4111-8111-111111111111?media=42',
  )
  assert.equal(
    buildPostMediaShareUrl('https://app.example.com', '11111111-1111-4111-8111-111111111111', null),
    'https://app.example.com/post/11111111-1111-4111-8111-111111111111',
  )
})

test('unavailable status and error detectors distinguish 403/404 from transient errors', () => {
  assert.equal(isUnavailableMediaStatus(403), true)
  assert.equal(isUnavailableMediaStatus(404), true)
  assert.equal(isUnavailableMediaStatus(500), false)
  assert.equal(isUnavailableMediaStatus(undefined), false)

  assert.equal(isUnavailableContentError({ status: 404 }), true)
  assert.equal(isUnavailableContentError({ status: 403 }), true)
  assert.equal(isUnavailableContentError({ code: 'POST_NOT_FOUND' }), true)
  assert.equal(isUnavailableContentError({ code: 'POST_ACCESS_DENIED' }), true)
  assert.equal(isUnavailableContentError({ code: 'MEDIA_NOT_FOUND' }), true)
  assert.equal(isUnavailableContentError({ status: 503, code: 'NETWORK_ERROR' }), false)
  assert.equal(isUnavailableContentError(null), false)
})

test('isWholePostUnavailableError only locks entire viewer for deleted/denied posts', () => {
  assert.equal(isWholePostUnavailableError({ code: 'POST_NOT_FOUND', status: 404 }), true)
  assert.equal(isWholePostUnavailableError({ code: 'POST_ACCESS_DENIED', status: 403 }), true)
  assert.equal(isWholePostUnavailableError({ code: 'MEDIA_NOT_FOUND', status: 404 }), false)
  assert.equal(isWholePostUnavailableError({ status: 404 }), false)
  assert.equal(isWholePostUnavailableError({ status: 403 }), false)
  assert.equal(isWholePostUnavailableError(null), false)
})

test('shouldCloseViewerOnPopState ignores stale viewer popstate events and double closes', () => {
  assert.equal(shouldCloseViewerOnPopState({ __pmvOpen: true }, false), false)
  assert.equal(shouldCloseViewerOnPopState(null, true), false)
  assert.equal(shouldCloseViewerOnPopState(null, false), true)
  assert.equal(shouldCloseViewerOnPopState({ __pmvOpen: false }, false), true)
})
