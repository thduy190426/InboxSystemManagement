const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  CACHE_TTL_MS,
  FETCH_TIMEOUT_MS,
  inferKnownSiteMeta,
  isFacebookUrl,
  isFacebookVideoUrl,
  isInstagramUrl,
  isInstagramVideoUrl,
  isPrivateOrReservedIp,
  isTikTokUrl,
  isYouTubeUrl,
  isZaloUrl,
  assertSafeExternalUrl,
  normalizeCacheKey,
  sanitizeClientLinkPreviewMetadata,
  sanitizeExternalAssetUrl,
  sanitizePreviewPayload,
} = require('../src/services/linkPreview.service')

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

  it('uses 24-hour cache TTL and 5-second fetch timeout', () => {
    assert.equal(CACHE_TTL_MS, 24 * 60 * 60 * 1000)
    assert.equal(FETCH_TIMEOUT_MS, 5000)
  })

  it('detects YouTube watch, short, shorts, live, and music URLs', () => {
    assert.equal(isYouTubeUrl('https://www.youtube.com/watch?v=UKKaahoGaJA'), true)
    assert.equal(isYouTubeUrl('https://youtu.be/UKKaahoGaJA'), true)
    assert.equal(isYouTubeUrl('https://www.youtube.com/shorts/abc123'), true)
    assert.equal(isYouTubeUrl('https://m.youtube.com/watch?v=abc123'), true)
    assert.equal(isYouTubeUrl('https://www.youtube.com/'), false)
    assert.equal(isYouTubeUrl('https://example.com/watch?v=abc123'), false)
    assert.equal(isYouTubeUrl('not-a-url'), false)
  })

  it('detects TikTok, Instagram, Facebook, and Zalo URLs and infers video/branding defaults', () => {
    assert.equal(isTikTokUrl('https://www.tiktok.com/@user/video/1234567890'), true)
    assert.equal(isTikTokUrl('https://vt.tiktok.com/ZS12345/'), true)
    assert.equal(isTikTokUrl('https://www.tiktok.com/'), false)

    assert.equal(isInstagramUrl('https://www.instagram.com/reel/C12345/'), true)
    assert.equal(isInstagramVideoUrl('https://www.instagram.com/reel/C12345/'), true)
    assert.equal(isInstagramVideoUrl('https://www.instagram.com/p/C12345/'), false)

    assert.equal(isFacebookUrl('https://fb.watch/abc123/'), true)
    assert.equal(isFacebookVideoUrl('https://fb.watch/abc123/'), true)
    assert.equal(isFacebookVideoUrl('https://www.facebook.com/page/posts/123'), false)
    assert.equal(isFacebookVideoUrl('https://www.facebook.com/reel/12345'), true)

    assert.equal(isZaloUrl('https://zalo.me/0901234567'), true)
    assert.equal(isZaloUrl('https://oa.zalo.me/home'), true)

    assert.equal(inferKnownSiteMeta('https://vt.tiktok.com/ZS123/')?.siteName, 'TikTok')
    assert.equal(inferKnownSiteMeta('https://www.instagram.com/p/abc/')?.siteName, 'Instagram')
    assert.equal(inferKnownSiteMeta('https://www.facebook.com/watch/?v=1')?.mediaType, 'video.other')
    assert.equal(inferKnownSiteMeta('https://zalo.me/0901234567')?.siteName, 'Zalo')
    assert.equal(inferKnownSiteMeta('https://example.com/article'), null)
  })

  it('sanitizes client link preview metadata and preserves dismiss choice', () => {
    assert.equal(sanitizeClientLinkPreviewMetadata(null), null)
    assert.equal(sanitizeClientLinkPreviewMetadata('bad'), null)
    assert.deepEqual(
      sanitizeClientLinkPreviewMetadata({ linkPreviewDisabled: true, extra: 'ignored' }),
      { linkPreviewDisabled: true },
    )
    assert.equal(
      sanitizeClientLinkPreviewMetadata({
        linkPreview: { url: 'http://127.0.0.1/secret', title: 'Nope' },
      }),
      null,
    )
    const clean = sanitizeClientLinkPreviewMetadata({
      linkPreview: {
        url: 'https://www.youtube.com/watch?v=UKKaahoGaJA',
        title: 'Demo Video',
        description: 'Channel Name',
        siteName: 'YouTube',
        mediaType: 'video.other',
        images: ['javascript:alert(1)', 'https://i.ytimg.com/vi/UKKaahoGaJA/hqdefault.jpg'],
        favicons: ['http://192.168.1.1/icon.png', 'https://www.youtube.com/favicon.ico'],
      },
    })
    assert.equal(clean.linkPreview.title, 'Demo Video')
    assert.deepEqual(clean.linkPreview.images, ['https://i.ytimg.com/vi/UKKaahoGaJA/hqdefault.jpg'])
    assert.deepEqual(clean.linkPreview.favicons, ['https://www.youtube.com/favicon.ico'])
  })
})
