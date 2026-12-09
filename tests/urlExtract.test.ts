import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  extractUrlsFromText,
  normalizeExtractableUrl,
  splitTextWithUrls,
} from '../src/utils/urlExtract.ts'

describe('urlExtract utilities', () => {
  it('preserves balanced Wikipedia parentheses and strips trailing sentence punctuation', () => {
    const urls = extractUrlsFromText(
      'Check https://en.wikipedia.org/wiki/Markdown_(markup), and https://example.com/test.',
    )
    assert.deepEqual(urls, [
      'https://en.wikipedia.org/wiki/Markdown_(markup)',
      'https://example.com/test',
    ])
  })

  it('deduplicates identical URLs differing only by hash fragments and filters non-HTTP schemes', () => {
    assert.equal(normalizeExtractableUrl('javascript:alert(1)'), null)
    const urls = extractUrlsFromText(
      'Visit https://example.com/docs#top and also https://example.com/docs#bottom and ftp://files.example.com',
    )
    assert.deepEqual(urls, ['https://example.com/docs#top'])
  })

  it('splits mixed prose and URLs accurately without losing trailing punctuation', () => {
    const segments = splitTextWithUrls('See (https://example.com/a)!')
    assert.deepEqual(segments, [
      { type: 'text', value: 'See (' },
      { type: 'url', value: 'https://example.com/a', href: 'https://example.com/a' },
      { type: 'text', value: ')!' },
    ])
  })
})
