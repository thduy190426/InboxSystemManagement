import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { resolveRouteSeo } from '../src/services/core/seoMetadata.ts'

describe('SEO route metadata resolver', () => {
  it('marks public legal, help, login, and register routes as indexable with localized metadata', () => {
    const termsVi = resolveRouteSeo({ pathname: '/terms', isAuthenticated: false, isRouteKnown: true, language: 'vi' })
    assert.equal(termsVi.robots, 'index, follow')
    assert.equal(termsVi.canonicalPath, '/terms')
    assert.equal(termsVi.lang, 'vi')
    assert.match(termsVi.title, /TDuyyMessage/)

    const privacyEn = resolveRouteSeo({ pathname: '/privacy', isAuthenticated: true, isRouteKnown: true, language: 'en' })
    assert.equal(privacyEn.robots, 'index, follow')
    assert.equal(privacyEn.canonicalPath, '/privacy')
    assert.equal(privacyEn.lang, 'en')
    assert.match(privacyEn.title, /Privacy Policy/)

    const helpEn = resolveRouteSeo({ pathname: '/support', isAuthenticated: false, isRouteKnown: true, language: 'en' })
    assert.equal(helpEn.canonicalPath, '/help')
    assert.equal(helpEn.robots, 'index, follow')
  })

  it('marks private authenticated routes, invite/token routes, offline, and 404 as noindex', () => {
    for (const sample of [
      { pathname: '/chat/12', isAuthenticated: true, isRouteKnown: true },
      { pathname: '/search', isAuthenticated: true, isRouteKnown: true },
      { pathname: '/join/abc123', isAuthenticated: false, isRouteKnown: true },
      { pathname: '/reset-password', isAuthenticated: false, isRouteKnown: true, authScreen: 'reset-password' },
      { pathname: '/offline', isAuthenticated: false, isRouteKnown: true },
      { pathname: '/non-existent-path', isAuthenticated: false, isRouteKnown: false },
    ]) {
      const meta = resolveRouteSeo(sample)
      assert.equal(meta.robots, 'noindex, nofollow', `Expected noindex for ${sample.pathname}`)
      assert.equal(meta.canonicalPath, null)
    }
  })
})
