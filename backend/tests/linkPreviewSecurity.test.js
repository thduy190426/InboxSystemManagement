const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  isPrivateOrReservedIp,
  assertSafeExternalUrl,
  normalizeCacheKey,
  sanitizeExternalAssetUrl,
  sanitizePreviewPayload,
} = require('../src/controllers/core/link.controller')

describe('link preview SSRF and sanitization security', () => {
  it('identifies private, loopback, link-local, CGNAT, and mapped IPv6 addresses', () => {
    assert.equal(isPrivateOrReservedIp('127.0.0.1'), true)
    assert.equal(isPrivateOrReservedIp('10.20.30.40'), true)
    assert.equal(isPrivateOrReservedIp('172.16.0.1'), true)
    assert.equal(isPrivateOrReservedIp('172.31.255.254'), true)
    assert.equal(isPrivateOrReservedIp('192.168.1.10'), true)
    assert.equal(isPrivateOrReservedIp('169.254.169.254'), true)
    assert.equal(isPrivateOrReservedIp('100.64.0.1'), true)
    assert.equal(isPrivateOrReservedIp('::1'), true)
    assert.equal(isPrivateOrReservedIp('fe80::1'), true)
    assert.equal(isPrivateOrReservedIp('fc00::1'), true)
    assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true)
    assert.equal(isPrivateOrReservedIp('8.8.8.8'), false)
    assert.equal(isPrivateOrReservedIp('172.32.0.1'), false)
  })

  it('blocks unsafe schemes, credentials, localhost, and private IPs in assertSafeExternalUrl', async () => {
    const rejected = [
      'http://127.0.0.1/admin',
      'http://169.254.169.254/latest/meta-data',
      'https://localhost:4000/api/health',
      'https://service.local/status',
      'https://user:pass@8.8.8.8/',
      'javascript:alert(1)',
      'file:///etc/passwd',
    ]

    for (const badUrl of rejected) {
      await assert.rejects(() => assertSafeExternalUrl(badUrl))
    }
  })

  it('normalizes cache keys by stripping fragments and default ports', () => {
    const a = normalizeCacheKey('https://example.com:443/post?id=42#section')
    const b = normalizeCacheKey('https://example.com/post?id=42')
    assert.equal(a, b)
    assert.equal(normalizeCacheKey('http://example.com:80/a#top'), 'http://example.com/a')
  })

  it('sanitizes asset URLs and strips dangerous fields from preview payloads', () => {
    assert.equal(sanitizeExternalAssetUrl('javascript:alert(1)', 'https://example.com'), null)
    assert.equal(sanitizeExternalAssetUrl('http://127.0.0.1/img.png', 'https://example.com'), null)
    assert.equal(
      sanitizeExternalAssetUrl('/assets/og.png', 'https://example.com/article'),
      'https://example.com/assets/og.png',
    )

    const clean = sanitizePreviewPayload(
      {
        title: '   Example Title   ',
        description: 'Desc',
        images: ['javascript:alert(1)', '/hero.jpg'],
        favicons: ['/favicon.ico'],
      },
      '',
      'https://example.com/page',
    )
    assert.equal(clean.title, 'Example Title')
    assert.deepEqual(clean.images, ['https://example.com/hero.jpg'])
    assert.deepEqual(clean.favicons, ['https://example.com/favicon.ico'])
    assert.deepEqual(clean.videos, [])
  })
})
