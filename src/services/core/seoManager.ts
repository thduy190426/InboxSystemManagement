import { syncBaseDocumentTitle } from './alertNotifier'
import { resolveRouteSeo } from './seoMetadata'

export { resolveRouteSeo, type RouteSeoMetadata } from './seoMetadata'

function upsertMetaTag(attrName: 'name' | 'property', attrValue: string, content: string) {
  if (typeof document === 'undefined') return
  const head = document.head
  if (!head) return
  let el = head.querySelector<HTMLMetaElement>(`meta[${attrName}="${attrValue}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attrName, attrValue)
    head.appendChild(el)
  }
  el.setAttribute('content', content)
}

function updateCanonicalLink(canonicalPath: string | null) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return
  const head = document.head
  if (!head) return
  const existing = head.querySelector<HTMLLinkElement>('link[rel="canonical"]')

  if (!canonicalPath) {
    existing?.remove()
    return
  }

  const href = `${window.location.origin}${canonicalPath}`
  if (existing) {
    existing.setAttribute('href', href)
  } else {
    const link = document.createElement('link')
    link.setAttribute('rel', 'canonical')
    link.setAttribute('href', href)
    head.appendChild(link)
  }
}

export function applyDocumentSeo(options: {
  isAuthenticated: boolean
  isRouteKnown: boolean
  authScreen?: string
  language?: string
  canAccessAdmin?: boolean
}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return

  const seo = resolveRouteSeo({
    pathname: window.location.pathname,
    hash: window.location.hash,
    ...options,
  })

  document.documentElement.lang = seo.lang
  document.title = seo.title
  syncBaseDocumentTitle(seo.title)

  const siteOrigin = (String(import.meta.env.VITE_SITE_URL || '').trim() || window.location.origin).replace(/\/+$/, '')
  const absoluteOgImage = `${siteOrigin}/Favicon.png`

  upsertMetaTag('name', 'description', seo.description)
  upsertMetaTag('name', 'robots', seo.robots)
  upsertMetaTag('property', 'og:title', seo.title)
  upsertMetaTag('property', 'og:description', seo.description)
  upsertMetaTag('property', 'og:image', absoluteOgImage)
  upsertMetaTag('property', 'og:locale', seo.lang === 'en' ? 'en_US' : 'vi_VN')
  upsertMetaTag('name', 'twitter:title', seo.title)
  upsertMetaTag('name', 'twitter:description', seo.description)
  upsertMetaTag('name', 'twitter:image', absoluteOgImage)

  if (seo.canonicalPath) {
    upsertMetaTag('property', 'og:url', `${siteOrigin}${seo.canonicalPath}`)
  }
  updateCanonicalLink(seo.canonicalPath)
}
