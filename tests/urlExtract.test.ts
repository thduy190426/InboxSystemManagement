import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  extractFirstUrl,
  extractUrlsFromText,
  normalizeExtractableUrl,
  splitTextWithUrls,
  toSafeUrl,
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

  it('extracts only the first valid URL for single-preview rules and returns null when removed', () => {
    assert.equal(
      extractFirstUrl('Check ftp://invalid.local and https://first.example.com/a then https://second.example.com/b'),
      'https://first.example.com/a',
    )
    assert.equal(
      extractFirstUrl('Updated to https://changed.example.com/new'),
      'https://changed.example.com/new',
    )
    assert.equal(extractFirstUrl('No URLs left here'), null)
  })

  it('validates safe URLs and blocks dangerous schemes or traversal prefixes', () => {
    assert.equal(toSafeUrl('https://example.com/file.pdf'), 'https://example.com/file.pdf')
    assert.equal(toSafeUrl('http://example.com/a'), 'http://example.com/a')
    assert.equal(toSafeUrl('/uploads/messages/a.png', { allowRelativeUploads: true }), '/uploads/messages/a.png')
    assert.equal(toSafeUrl('/uploads/messages/a.png'), null)
    assert.equal(toSafeUrl('javascript:alert(1)', { allowRelativeUploads: true }), null)
    assert.equal(toSafeUrl('data:text/html,<script>alert(1)</script>', { allowRelativeUploads: true }), null)
    assert.equal(toSafeUrl('vbscript:msgbox(1)', { allowRelativeUploads: true }), null)
    assert.equal(toSafeUrl('//evil.example/x', { allowRelativeUploads: true }), null)
    assert.equal(toSafeUrl('/uploads/foo\\bar', { allowRelativeUploads: true }), null)
  })
})
