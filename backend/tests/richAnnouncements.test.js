const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  RICH_CONTENT_LIMITS,
  buildNotificationPlainExcerpt,
  normalizeContentFormat,
  sanitizeRichHtmlContent,
} = require('../src/utils/richNotificationContent')

describe('richNotificationContent backend helper', () => {
  it('enforces format normalization and expected character limits', () => {
    assert.equal(normalizeContentFormat('markdown'), 'markdown')
    assert.equal(normalizeContentFormat('html'), 'html')
    assert.equal(normalizeContentFormat('xml'), 'plain')
    assert.equal(RICH_CONTENT_LIMITS.plain, 1500)
    assert.equal(RICH_CONTENT_LIMITS.markdown, 10000)
    assert.equal(RICH_CONTENT_LIMITS.html, 20000)
  })

  it('strips scripts, forms, iframes, inline handlers, javascript URLs, and CSS @import', () => {
    const dirty = [
      '<style>@import url(https://evil.test/x.css); .notice { color: #0f9f8e; }</style>',
      '<div class="notice" onmouseover="evil()">Hello',
      '<script>alert("xss")</script>',
      '<iframe src="https://evil.test"></iframe>',
      '<a href="javascript:alert(1)">bad</a>',
      '<a href="https://example.com">good</a>',
      '</div>',
    ].join('\n')

    const sanitized = sanitizeRichHtmlContent(dirty)
    assert.doesNotMatch(sanitized, /<script/i)
    assert.doesNotMatch(sanitized, /<iframe/i)
    assert.doesNotMatch(sanitized, /onmouseover/i)
    assert.doesNotMatch(sanitized, /@import/i)
    assert.doesNotMatch(sanitized, /javascript:/i)
    assert.match(sanitized, /href="https:\/\/example\.com"/)
    assert.match(sanitized, /color:\s*#0f9f8e/)
  })

  it('builds clean truncated plain-text excerpts without style blocks or markdown tokens', () => {
    const htmlSummary = buildNotificationPlainExcerpt(
      '<style>.a{color:red}</style><div><h2>Maintenance</h2><p>Starts at 23:00 &amp; lasts 30m.</p></div>',
      'html',
      480,
    )
    assert.equal(htmlSummary, 'Maintenance Starts at 23:00 & lasts 30m.')

    const mdSummary = buildNotificationPlainExcerpt(
      '# Title\n\nCheck [status](https://example.com) for **details**.',
      'markdown',
      480,
    )
    assert.equal(mdSummary, 'Title Check status for details.')
  })
})
