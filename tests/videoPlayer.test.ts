import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  clampSeekTime,
  extractVideoExtensionFromMime,
  formatVideoTime,
  resolveSafeVideoDuration,
} from '../src/utils/videoPlayer.ts'

describe('videoPlayer utilities', () => {
  it('formats seconds into mm:ss and hh:mm:ss', () => {
    assert.equal(formatVideoTime(0), '00:00')
    assert.equal(formatVideoTime(3.8), '00:03')
    assert.equal(formatVideoTime(65), '01:05')
    assert.equal(formatVideoTime(3661), '1:01:01')
    assert.equal(formatVideoTime(NaN), '00:00')
    assert.equal(formatVideoTime(-5), '00:00')
  })

  it('clamps seek times within [0, duration]', () => {
    assert.equal(clampSeekTime(-4, 20), 0)
    assert.equal(clampSeekTime(12.5, 20), 12.5)
    assert.equal(clampSeekTime(25, 20), 20)
    assert.equal(clampSeekTime(5, 0), 5)
    assert.equal(clampSeekTime(NaN, 20), 0)
  })

  it('resolves safe finite duration with seekable fallback for WebM streams', () => {
    assert.equal(resolveSafeVideoDuration(32.4, 10), 32.4)
    assert.equal(resolveSafeVideoDuration(Infinity, 18.2), 18.2)
    assert.equal(resolveSafeVideoDuration(NaN, 0), 0)
  })

  it('extracts clean file extensions from video/image MIME types', () => {
    assert.equal(extractVideoExtensionFromMime('video/webm;codecs=vp8', true), 'webm')
    assert.equal(extractVideoExtensionFromMime('video/mp4', true), 'mp4')
    assert.equal(extractVideoExtensionFromMime('video/quicktime', true), 'mov')
    assert.equal(extractVideoExtensionFromMime('image/jpeg', false), 'jpg')
    assert.equal(extractVideoExtensionFromMime('', true), 'mp4')
    assert.equal(extractVideoExtensionFromMime('', false), 'jpg')
  })
})
