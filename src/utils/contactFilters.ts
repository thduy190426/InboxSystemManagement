import type { ContactUser } from '../types'
import { foldVietnamese } from './searchUtils.ts'
import { getContactDisplayTitle } from './contactFormatters.ts'

export type ContactStatusFilter = 'all' | 'online' | 'recent' | 'offline'
export type ContactGenderFilter = 'all' | 'male' | 'female' | 'other'
export type ContactSortOrder =
  | 'default'
  | 'az'
  | 'za'
  | 'recent_active'
  | 'mutual_desc'
  | 'newest'

export type ContactAdvancedFilters = {
  gender: ContactGenderFilter
  verifiedOnly: boolean
  mutualOnly: boolean
  location: string
}

export const DEFAULT_CONTACT_ADVANCED_FILTERS: ContactAdvancedFilters = {
  gender: 'all',
  verifiedOnly: false,
  mutualOnly: false,
  location: '',
}

const PRESENCE_RANK: Record<ContactUser['presence'], number> = {
  online: 0,
  busy: 1,
  away: 2,
  offline: 3,
}

export function isContactVerified(user: Pick<ContactUser, 'isVerifiedBadge' | 'role'>): boolean {
  return Boolean(user.isVerifiedBadge || user.role === 'admin')
}

export function countActiveAdvancedFilters(filters: ContactAdvancedFilters): number {
  let count = 0
  if (filters.gender !== 'all') count += 1
  if (filters.verifiedOnly) count += 1
  if (filters.mutualOnly) count += 1
  if (filters.location.trim().length > 0) count += 1
  return count
}

export function hasAnyContactFilter(
  statusFilter: ContactStatusFilter,
  filters: ContactAdvancedFilters,
  query = '',
): boolean {
  return (
    statusFilter !== 'all' ||
    countActiveAdvancedFilters(filters) > 0 ||
    query.trim().length > 0
  )
}

function matchesFoldedContactQuery(user: ContactUser, foldedQuery: string): boolean {
  if (!foldedQuery) return true
  const fields = [
    user.nickname,
    user.displayName,
    user.fullName,
    user.handle,
    user.email,
    user.phone,
    user.address,
  ]
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i]
    if (field && foldVietnamese(field).includes(foldedQuery)) {
      return true
    }
  }
  return false
}

export function matchesContactQuery(user: ContactUser, rawQuery: string): boolean {
  const foldedQuery = foldVietnamese(rawQuery)
  return matchesFoldedContactQuery(user, foldedQuery)
}

export function matchesContactStatus(
  user: Pick<ContactUser, 'presence'>,
  statusFilter: ContactStatusFilter,
): boolean {
  if (statusFilter === 'all') return true
  if (statusFilter === 'online') return user.presence === 'online'
  if (statusFilter === 'recent') return user.presence === 'online' || user.presence === 'away' || user.presence === 'busy'
  if (statusFilter === 'offline') return user.presence === 'offline'
  return true
}

function matchesFoldedAdvancedFilters(
  user: ContactUser,
  filters: ContactAdvancedFilters,
  foldedLocation: string,
): boolean {
  if (filters.gender !== 'all') {
    if (user.gender !== filters.gender) return false
  }
  if (filters.verifiedOnly && !isContactVerified(user)) {
    return false
  }
  if (filters.mutualOnly && (user.mutualCount ?? 0) <= 0) {
    return false
  }
  if (foldedLocation) {
    const foldedAddress = foldVietnamese(user.address)
    if (!foldedAddress || !foldedAddress.includes(foldedLocation)) {
      return false
    }
  }
  return true
}

export function matchesContactAdvancedFilters(
  user: ContactUser,
  filters: ContactAdvancedFilters,
): boolean {
  return matchesFoldedAdvancedFilters(user, filters, foldVietnamese(filters.location))
}

function getTimestamp(value?: string | null): number {
  if (!value) return 0
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export function sortContacts(
  list: ContactUser[],
  sortOrder: ContactSortOrder,
  sortLocale = 'vi',
): ContactUser[] {
  if (sortOrder === 'default') return list
  const next = list.slice()
  const compareName = (a: ContactUser, b: ContactUser) =>
    getContactDisplayTitle(a).localeCompare(getContactDisplayTitle(b), sortLocale, {
      sensitivity: 'base',
    })

  if (sortOrder === 'az') {
    next.sort(compareName)
  } else if (sortOrder === 'za') {
    next.sort((a, b) => compareName(b, a))
  } else if (sortOrder === 'recent_active') {
    next.sort((a, b) => {
      const rankDiff = (PRESENCE_RANK[a.presence] ?? 3) - (PRESENCE_RANK[b.presence] ?? 3)
      if (rankDiff !== 0) return rankDiff
      const seenDiff = getTimestamp(b.lastSeenAt || b.onlineSince) - getTimestamp(a.lastSeenAt || a.onlineSince)
      if (seenDiff !== 0) return seenDiff
      return compareName(a, b)
    })
  } else if (sortOrder === 'mutual_desc') {
    next.sort((a, b) => {
      const diff = (b.mutualCount ?? 0) - (a.mutualCount ?? 0)
      if (diff !== 0) return diff
      return compareName(a, b)
    })
  } else if (sortOrder === 'newest') {
    next.sort((a, b) => {
      const timeA = getTimestamp(a.contactCreatedAt || a.createdAt)
      const timeB = getTimestamp(b.contactCreatedAt || b.createdAt)
      if (timeA !== timeB) return timeB - timeA
      return compareName(a, b)
    })
  }

  return next
}

export function filterAndSortContacts(
  list: ContactUser[],
  options: {
    query?: string
    statusFilter?: ContactStatusFilter
    advancedFilters?: ContactAdvancedFilters
    sortOrder?: ContactSortOrder
    sortLocale?: string
  },
): ContactUser[] {
  const {
    query = '',
    statusFilter = 'all',
    advancedFilters = DEFAULT_CONTACT_ADVANCED_FILTERS,
    sortOrder = 'default',
    sortLocale = 'vi',
  } = options

  const foldedQuery = foldVietnamese(query)
  const foldedLocation = foldVietnamese(advancedFilters.location)

  const filtered = list.filter(
    (user) =>
      matchesFoldedContactQuery(user, foldedQuery) &&
      matchesContactStatus(user, statusFilter) &&
      matchesFoldedAdvancedFilters(user, advancedFilters, foldedLocation),
  )

  return sortContacts(filtered, sortOrder, sortLocale)
}
