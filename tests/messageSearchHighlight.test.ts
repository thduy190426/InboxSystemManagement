import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  computeSearchNavigationIndex,
  formatSearchMatchCounter,
  splitTextByFoldedQuery,
} from '../src/utils/messageSearchHighlight.ts'

describe('messageSearchHighlight utilities', () => {
  it('highlights all occurrences case-insensitively without mutating source text', () => {
    const segments = splitTextByFoldedQuery('Hello world, HELLO again!', 'hello')
    assert.deepEqual(segments, [
      { text: 'Hello', matched: true },
      { text: ' world, ', matched: false },
      { text: 'HELLO', matched: true },
      { text: ' again!', matched: false },
    ])
  })

  it('matches Vietnamese text accent-insensitively including đ/Đ', () => {
    const segments = splitTextByFoldedQuery('Chào buổi sáng trên đường phố Đà Nẵng', 'duong')
    assert.deepEqual(segments, [
      { text: 'Chào buổi sáng trên ', matched: false },
      { text: 'đường', matched: true },
      { text: ' phố Đà Nẵng', matched: false },
    ])
  })

  it('treats regex special characters literally', () => {
    const segments = splitTextByFoldedQuery('Price is (100$)? Yes (100$)!', '(100$)')
    assert.deepEqual(segments, [
      { text: 'Price is ', matched: false },
      { text: '(100$)', matched: true },
      { text: '? Yes ', matched: false },
      { text: '(100$)', matched: true },
      { text: '!', matched: false },
    ])
  })

  it('navigates older messages with up/previous and newer messages with down/next', () => {
    assert.equal(computeSearchNavigationIndex(0, 4, 'previous'), 1)
    assert.equal(computeSearchNavigationIndex(3, 4, 'previous'), 0)
    assert.equal(computeSearchNavigationIndex(0, 4, 'next'), 3)
    assert.equal(computeSearchNavigationIndex(2, 4, 'next'), 1)
    assert.equal(computeSearchNavigationIndex(0, 0, 'next'), 0)
  })

  it('formats counter accurately when total exceeds loaded matches', () => {
    assert.equal(formatSearchMatchCounter(0, 5, 5), '1/5')
    assert.equal(formatSearchMatchCounter(2, 50, 128), '3/128')
    assert.equal(formatSearchMatchCounter(0, 0, 0), '0')
  })
})
