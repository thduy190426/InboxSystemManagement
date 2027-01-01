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

    const pricingEn = resolveRouteSeo({ pathname: '/pricing', isAuthenticated: false, isRouteKnown: true, language: 'en' })
    assert.equal(pricingEn.canonicalPath, '/pricing')
    assert.equal(pricingEn.robots, 'index, follow')
    assert.match(pricingEn.title, /Pricing/)

    const statusVi = resolveRouteSeo({ pathname: '/status', isAuthenticated: false, isRouteKnown: true, language: 'vi' })
    assert.equal(statusVi.canonicalPath, '/status')
    assert.equal(statusVi.robots, 'index, follow')

    const cookiesEn = resolveRouteSeo({ pathname: '/cookies', isAuthenticated: false, isRouteKnown: true, language: 'en' })
    assert.equal(cookiesEn.canonicalPath, '/cookies')
    assert.equal(cookiesEn.robots, 'index, follow')

    const guidelinesVi = resolveRouteSeo({ pathname: '/guidelines', isAuthenticated: false, isRouteKnown: true, language: 'vi' })
    assert.equal(guidelinesVi.canonicalPath, '/guidelines')
    assert.equal(guidelinesVi.robots, 'index, follow')

    const appealVi = resolveRouteSeo({ pathname: '/appeal', isAuthenticated: false, isRouteKnown: true, language: 'vi' })
    assert.equal(appealVi.robots, 'noindex, nofollow')
    assert.equal(appealVi.canonicalPath, null)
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

  it('syncs localized titles for all NavRail views and forbidden /admin state', () => {
    const cases: Array<[string, string, string, boolean?]> = [
      ['/', 'Tin nhắn · TDuyyMessage', 'Chat · TDuyyMessage'],
      ['/chat', 'Tin nhắn · TDuyyMessage', 'Chat · TDuyyMessage'],
      ['/chat/12', 'Tin nhắn · TDuyyMessage', 'Chat · TDuyyMessage'],
      ['/feed', 'Bảng tin · TDuyyMessage', 'Feed · TDuyyMessage'],
      ['/calls', 'Cuộc gọi · TDuyyMessage', 'Calls · TDuyyMessage'],
      ['/contacts', 'Danh bạ · TDuyyMessage', 'Contacts · TDuyyMessage'],
      ['/profile', 'Hồ sơ · TDuyyMessage', 'Profile · TDuyyMessage'],
      ['/profile/42', 'Hồ sơ · TDuyyMessage', 'Profile · TDuyyMessage'],
      ['/u/duy', 'Hồ sơ · TDuyyMessage', 'Profile · TDuyyMessage'],
      ['/admin', 'Quản trị · TDuyyMessage', 'Admin · TDuyyMessage', true],
      ['/admin', 'Không có quyền truy cập · TDuyyMessage', 'Access Denied · TDuyyMessage', false],
      ['/notifications', 'Thông báo · TDuyyMessage', 'Notifications · TDuyyMessage'],
      ['/settings', 'Cài đặt · TDuyyMessage', 'Settings · TDuyyMessage'],
    ]

    for (const [pathname, expectedVi, expectedEn, canAccessAdmin] of cases) {
      const viMeta = resolveRouteSeo({
        pathname,
        isAuthenticated: true,
        isRouteKnown: true,
        language: 'vi',
        canAccessAdmin,
      })
      const enMeta = resolveRouteSeo({
        pathname,
        isAuthenticated: true,
        isRouteKnown: true,
        language: 'en',
        canAccessAdmin,
      })
      assert.equal(viMeta.title, expectedVi, `VI title mismatch for ${pathname}`)
      assert.equal(enMeta.title, expectedEn, `EN title mismatch for ${pathname}`)
      assert.equal(viMeta.robots, 'noindex, nofollow')
      assert.equal(enMeta.robots, 'noindex, nofollow')
      assert.equal(viMeta.canonicalPath, null)
      assert.equal(enMeta.canonicalPath, null)
    }

    const legacyAdmin = resolveRouteSeo({
      pathname: '/',
      hash: '#/admin',
      isAuthenticated: true,
      isRouteKnown: true,
      language: 'en',
      canAccessAdmin: false,
    })
    assert.equal(legacyAdmin.title, 'Access Denied · TDuyyMessage')

    const chatMedia = resolveRouteSeo({
      pathname: '/chat/12/media',
      isAuthenticated: true,
      isRouteKnown: true,
      language: 'en',
    })
    assert.equal(chatMedia.title, 'Media, Files & Links · TDuyyMessage')
  })
})
