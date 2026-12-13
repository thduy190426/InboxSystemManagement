import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { formatMusicDuration, MUSIC_CATEGORIES } from '../src/utils/musicHelpers.ts'

describe('musicHelpers utilities', () => {
  it('formats track durations cleanly in m:ss format', () => {
    assert.equal(formatMusicDuration(30), '0:30')
    assert.equal(formatMusicDuration(5), '0:05')
    assert.equal(formatMusicDuration(245), '4:05')
    assert.equal(formatMusicDuration(0), '')
    assert.equal(formatMusicDuration(null), '')
    assert.equal(formatMusicDuration(undefined), '')
  })

  it('exposes standard music genre categories', () => {
    assert.equal(MUSIC_CATEGORIES[0]?.id, 'trending')
    assert.equal(MUSIC_CATEGORIES.length, 6)
  })
})
