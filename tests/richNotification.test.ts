import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildAnnouncementExcerpt,
  buildAnnouncementSrcDoc,
  normalizeAnnouncementFormat,
  sanitizeAnnouncementCss,
  sanitizeAnnouncementHtml,
} from '../src/utils/richNotification.ts'

describe('richNotification utilities', () => {
  it('normalizes supported content formats safely', () => {
    assert.equal(normalizeAnnouncementFormat('markdown'), 'markdown')
    assert.equal(normalizeAnnouncementFormat('HTML'), 'html')
    assert.equal(normalizeAnnouncementFormat('plain'), 'plain')
    assert.equal(normalizeAnnouncementFormat('unknown'), 'plain')
  })

  it('sanitizes dangerous HTML tags, event handlers, URLs, and CSS vectors', () => {
    const dirty = `
      <style>
        @import url('https://evil.example/a.css');
        .card { color: red; background-image: expression(alert(1)); }
      </style>
      <div class="card" onclick="alert(1)" style="behavior: url(x.htc); color: green;">
        <script>alert(1)</script>
        <iframe src="https://evil.example"></iframe>
        <form action="/steal"><input type="password" /></form>
        <a href="javascript:alert(1)">Click</a>
        <a href="https://example.com">Safe</a>
      </div>
    `
    const clean = sanitizeAnnouncementHtml(dirty)
    assert.doesNotMatch(clean, /<script/i)
    assert.doesNotMatch(clean, /<iframe/i)
    assert.doesNotMatch(clean, /<form/i)
    assert.doesNotMatch(clean, /<input/i)
    assert.doesNotMatch(clean, /onclick=/i)
    assert.doesNotMatch(clean, /@import/i)
    assert.doesNotMatch(clean, /expression\s*\(/i)
    assert.doesNotMatch(clean, /behavior\s*:/i)
    assert.doesNotMatch(clean, /javascript:/i)
    assert.match(clean, /href="https:\/\/example\.com"/)
    assert.match(clean, /color:\s*green/)
  })

  it('sanitizes CSS helper directly', () => {
    const css = '@import "x.css"; .box { -moz-binding: url(a); width: 100%; }'
    const out = sanitizeAnnouncementCss(css)
    assert.doesNotMatch(out, /@import/i)
    assert.doesNotMatch(out, /-moz-binding/i)
    assert.match(out, /width:\s*100%/)
  })

  it('builds readable plain-text excerpts from html and markdown', () => {
    const htmlExcerpt = buildAnnouncementExcerpt(
      '<style>.x{color:red}</style><div class="x"><h3>Hello &amp; Welcome</h3><p>System update complete.</p></div>',
      'html',
    )
    assert.equal(htmlExcerpt, 'Hello & Welcome System update complete.')

    const mdExcerpt = buildAnnouncementExcerpt(
      '## Release Notes\n\n- **Faster** [chat](https://example.com)\n- `Fixed` bugs',
      'markdown',
    )
    assert.equal(mdExcerpt, 'Release Notes Faster chat Fixed bugs')
  })

  it('wraps sanitized HTML inside a strict CSP srcDoc for sandboxed iframe rendering', () => {
    const doc = buildAnnouncementSrcDoc('<div class="box">Hi</div><script>alert(1)</script>', 'dark')
    assert.match(doc, /Content-Security-Policy/i)
    assert.match(doc, /default-src 'none'/)
    assert.doesNotMatch(doc, /<script/i)
    assert.match(doc, /<div class="box">Hi<\/div>/)
    assert.match(doc, /color-scheme:\s*dark/)
  })
})
