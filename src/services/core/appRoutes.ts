import type { AppView, AuthScreen } from '../../types'

export type AppRoute = {
  view: AppView
  conversationId?: string
  mediaTab?: 'image' | 'file' | 'link'
  profileUserId?: string
  postId?: string
  searchQuery?: string
  searchTab?: 'all' | 'people' | 'posts' | 'chats'
}

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment).trim()
  } catch {
    return segment.trim()
  }
}

type RouteLocation = Pick<Location, 'hash' | 'pathname'> & { search?: string }

function getPathSegments(location: RouteLocation) {
  return location.pathname
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean)
}

function getLegacyHash(location: RouteLocation) {
  return location.hash.replace(/^#\/?/, '').trim()
}

export function readAuthScreenFromLocation(location: RouteLocation = window.location): AuthScreen {
  const [firstSegment] = getPathSegments(location)
  const legacyHash = getLegacyHash(location)

  if (firstSegment === 'register' || legacyHash === 'register') {
    return 'register'
  }

  if (firstSegment === 'forgot-password' || legacyHash === 'forgot-password') {
    return 'forgot-password'
  }

  if (firstSegment === 'verify-account' || legacyHash === 'verify-account') {
    return 'verify-account'
  }

  if (firstSegment === 'reset-password' || legacyHash === 'reset-password') {
    return 'reset-password'
  }

  return 'login'
}

export function readAppRouteFromLocation(location: RouteLocation = window.location): AppRoute {
  const [firstSegment, secondSegment, thirdSegment] = getPathSegments(location)
  const legacyHash = getLegacyHash(location)

  if (firstSegment === 'feed' || legacyHash === 'feed') {
    return { view: 'feed' }
  }

  if (firstSegment === 'calls' || legacyHash === 'calls') {
    return { view: 'calls' }
  }

  if (firstSegment === 'post' && secondSegment) {
    return { view: 'post', postId: safeDecodeSegment(secondSegment) }
  }

  if (firstSegment === 'billing' || legacyHash === 'billing') {
    return { view: 'billing' }
  }

  if (firstSegment === 'contacts' || legacyHash === 'contacts') {
    return { view: 'contacts' }
  }

  if (firstSegment === 'profile' || legacyHash === 'profile') {
    const profileUserId = secondSegment ? safeDecodeSegment(secondSegment).replace(/^@/, '') : undefined
    return profileUserId ? { view: 'profile', profileUserId } : { view: 'profile' }
  }

  if (firstSegment === 'u' && secondSegment) {
    const profileUserId = safeDecodeSegment(secondSegment).replace(/^@/, '')
    return profileUserId ? { view: 'profile', profileUserId } : { view: 'profile' }
  }

  if (firstSegment === 'search' || legacyHash === 'search') {
    const params = new URLSearchParams(location.search || '')
    const rawQ = params.get('q') || ''
    const q = rawQ.trim().replace(/\s+/g, ' ').slice(0, 100)
    const rawTab = (params.get('tab') || '').trim().toLowerCase()
    const tab: 'all' | 'people' | 'posts' | 'chats' =
      rawTab === 'people' || rawTab === 'posts' || rawTab === 'chats' ? rawTab : 'all'
    return { view: 'search', searchQuery: q, searchTab: tab }
  }

  if (firstSegment === 'settings' || legacyHash === 'settings') {
    return { view: 'settings' }
  }

  if (firstSegment === 'notifications' || legacyHash === 'notifications') {
    return { view: 'notifications' }
  }

  if (firstSegment === 'admin' || legacyHash === 'admin') {
    return { view: 'admin' }
  }

  if (firstSegment === 'chat') {
    const conversationId = secondSegment ? safeDecodeSegment(secondSegment) : undefined
    if (conversationId && thirdSegment === 'media') {
      const rawTab = (new URLSearchParams(location.search || '').get('tab') || '').trim().toLowerCase()
      const mediaTab: 'image' | 'file' | 'link' =
        rawTab === 'file' || rawTab === 'link' ? rawTab : 'image'
      return {
        view: 'conversation-media',
        conversationId,
        mediaTab,
      }
    }
    return {
      view: 'chat',
      conversationId,
    }
  }

  return { view: 'chat' }
}

export function isAuthRoute(location: RouteLocation = window.location) {
  const [firstSegment] = getPathSegments(location)
  const legacyHash = getLegacyHash(location)

  return (
    firstSegment === 'login' ||
    firstSegment === 'register' ||
    firstSegment === 'forgot-password' ||
    firstSegment === 'verify-account' ||
    firstSegment === 'reset-password' ||
    legacyHash === 'login' ||
    legacyHash === 'register' ||
    legacyHash === 'forgot-password' ||
    legacyHash === 'verify-account' ||
    legacyHash === 'reset-password'
  )
}

export const PENDING_GROUP_JOIN_TOKEN_KEY = 'pending_group_join_token'
export const PENDING_RETURN_PATH_KEY = 'pending_auth_return_path'

export function sanitizeReturnPath(rawPath: string | null | undefined): string | null {
  if (typeof rawPath !== 'string') return null
  const trimmed = rawPath.trim()
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//') || /[\r\n\\]/.test(trimmed)) {
    return null
  }
  try {
    const parsed = new URL(trimmed, 'https://app.local')
    if (parsed.origin !== 'https://app.local') return null
    const loc = { pathname: parsed.pathname, search: parsed.search, hash: '' }
    if (!isKnownRoute(loc) || !isAppRoute(loc) || isAuthRoute(loc)) {
      return null
    }
    return `${parsed.pathname}${parsed.search}`
  } catch {
    return null
  }
}

export function isAdminRoute(location: RouteLocation = window.location): boolean {
  const [firstSegment] = getPathSegments(location)
  const legacyHash = getLegacyHash(location)
  return firstSegment === 'admin' || legacyHash === 'admin'
}

export function isPrivilegedAdminRole(role?: string | null): boolean {
  return role === 'admin' || role === 'owner'
}

export function resolvePostAuthPath(options: {
  role?: string | null
  pendingJoinToken?: string | null
  pendingReturnPath?: string | null
  currentLocation?: RouteLocation
}): string {
  const { role, pendingJoinToken, pendingReturnPath, currentLocation } = options
  if (pendingJoinToken) {
    return `/join/${encodeURIComponent(pendingJoinToken)}`
  }

  const canAccessAdmin = isPrivilegedAdminRole(role)
  const safeReturnPath = sanitizeReturnPath(pendingReturnPath)
  if (safeReturnPath) {
    const parsedReturn = new URL(safeReturnPath, 'https://app.local')
    if (isAdminRoute({ pathname: parsedReturn.pathname, search: parsedReturn.search, hash: '' }) && !canAccessAdmin) {
      return toAppPath({ view: 'chat' })
    }
    return safeReturnPath
  }

  const loc = currentLocation ?? window.location
  if (isAppRoute(loc)) {
    if (isAdminRoute(loc) && !canAccessAdmin) {
      return toAppPath({ view: 'chat' })
    }
    return toAppPath(readAppRouteFromLocation(loc))
  }

  return toAppPath({ view: 'chat' })
}

export function extractGroupJoinToken(location: Pick<Location, 'pathname' | 'search'> = window.location): string | null {
  const fromQuery = new URLSearchParams(location.search).get('join')?.trim()
  if (fromQuery) {
    return fromQuery
  }
  const segments = location.pathname.split('/').map((s) => s.trim()).filter(Boolean)
  if (segments[0] === 'join' && segments[1]) {
    try {
      return decodeURIComponent(segments[1]).trim() || null
    } catch {
      return segments[1].trim() || null
    }
  }
  return null
}

export function isAppRoute(location: RouteLocation = window.location) {
  const [firstSegment, secondSegment] = getPathSegments(location)
  const legacyHash = getLegacyHash(location)

  return (
    firstSegment === 'chat' ||
    firstSegment === 'feed' ||
    firstSegment === 'calls' ||
    firstSegment === 'post' ||
    firstSegment === 'billing' ||
    firstSegment === 'join' ||
    firstSegment === 'contacts' ||
    firstSegment === 'notifications' ||
    firstSegment === 'profile' ||
    (firstSegment === 'u' && Boolean(secondSegment)) ||
    firstSegment === 'search' ||
    firstSegment === 'settings' ||
    firstSegment === 'admin' ||
    legacyHash === 'chat' ||
    legacyHash === 'feed' ||
    legacyHash === 'calls' ||
    legacyHash === 'billing' ||
    legacyHash === 'contacts' ||
    legacyHash === 'notifications' ||
    legacyHash === 'profile' ||
    legacyHash === 'search' ||
    legacyHash === 'settings' ||
    legacyHash === 'admin'
  )
}

export function isValidConversationRouteId(rawId: string | undefined | null): boolean {
  if (typeof rawId !== 'string') return false
  if (!/^[1-9]\d*$/.test(rawId)) return false
  const parsed = Number(rawId)
  return Number.isSafeInteger(parsed) && parsed > 0
}

export function isKnownRoute(location: RouteLocation = window.location) {
  const segments = getPathSegments(location)
  const legacyHash = getLegacyHash(location)
  const [firstSegment] = segments
  const knownFirstSegments = [
    'login',
    'register',
    'forgot-password',
    'verify-account',
    'reset-password',
    'chat',
    'feed',
    'calls',
    'post',
    'billing',
    'join',
    'contacts',
    'notifications',
    'profile',
    'u',
    'search',
    'settings',
    'admin',
    'terms',
    'privacy',
    'cookies',
    'guidelines',
    'appeal',
    'pricing',
    'status',
    'welcome',
    'help',
    'support',
    'offline',
  ]
  const knownLegacyHashes = [
    '',
    'login',
    'register',
    'forgot-password',
    'verify-account',
    'reset-password',
    'chat',
    'feed',
    'calls',
    'billing',
    'contacts',
    'notifications',
    'profile',
    'search',
    'settings',
    'admin',
    'terms',
    'privacy',
    'cookies',
    'guidelines',
    'appeal',
    'pricing',
    'status',
    'welcome',
    'help',
    'support',
    'offline',
  ]

  if (segments.length === 0) {
    return knownLegacyHashes.includes(legacyHash)
  }

  if (!knownFirstSegments.includes(firstSegment)) {
    return false
  }

  if (firstSegment === 'join') {
    return segments.length === 2 && Boolean(segments[1]?.trim())
  }

  if (firstSegment === 'chat') {
    if (segments.length === 1) return true
    if (!isValidConversationRouteId(safeDecodeSegment(segments[1]))) {
      return false
    }
    return segments.length === 2 || (segments.length === 3 && segments[2] === 'media')
  }

  if (firstSegment === 'profile') {
    return segments.length <= 2
  }

  if (firstSegment === 'post') {
    return segments.length === 2
  }

  if (firstSegment === 'support') {
    return segments.length === 1 || (segments.length === 2 && segments[1] === 'tickets')
  }

  if (firstSegment === 'billing') {
    return segments.length === 1
  }

  if (firstSegment === 'u') {
    return segments.length === 2
  }

  return segments.length === 1
}

export function toAuthPath(screen: AuthScreen) {
  return `/${screen}`
}

export function toAppPath(route: AppRoute) {
  if (route.view === 'feed') {
    return '/feed'
  }

  if (route.view === 'calls') {
    return '/calls'
  }

  if (route.view === 'post') {
    return route.postId ? `/post/${encodeURIComponent(route.postId)}` : '/feed'
  }

  if (route.view === 'billing') {
    return '/billing'
  }

  if (route.view === 'contacts') {
    return '/contacts'
  }

  if (route.view === 'profile') {
    return route.profileUserId
      ? `/profile/${encodeURIComponent(route.profileUserId)}`
      : '/profile'
  }

  if (route.view === 'search') {
    const params = new URLSearchParams()
    const cleaned = (route.searchQuery || '').trim().replace(/\s+/g, ' ').slice(0, 100)
    if (cleaned) params.set('q', cleaned)
    if (route.searchTab && route.searchTab !== 'all') params.set('tab', route.searchTab)
    const qs = params.toString()
    return qs ? `/search?${qs}` : '/search'
  }

  if (route.view === 'settings') {
    return '/settings'
  }

  if (route.view === 'notifications') {
    return '/notifications'
  }

  if (route.view === 'admin') {
    return '/admin'
  }

  if (route.view === 'conversation-media' && route.conversationId) {
    const base = `/chat/${encodeURIComponent(route.conversationId)}/media`
    return route.mediaTab && route.mediaTab !== 'image' ? `${base}?tab=${route.mediaTab}` : base
  }

  if (route.conversationId) {
    return `/chat/${encodeURIComponent(route.conversationId)}`
  }

  return '/chat'
}
