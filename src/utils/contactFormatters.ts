import type { ContactUser } from '../types'

export function getActionLabel(user: ContactUser, t: any) {
  if (user.friendshipStatus === 'accepted') return t('statusFriend')
  if (user.friendshipStatus === 'pending' && user.requestDirection === 'outgoing') return t('statusCancelReq')
  if (user.friendshipStatus === 'pending' && user.requestDirection === 'incoming') return t('statusAcceptReq')
  return t('statusAddFriend')
}

export function getGenderLabel(gender: string | null | undefined, t: any) {
  if (gender === 'male') return t('genderM', { defaultValue: 'Nam' })
  if (gender === 'female') return t('genderF')
  if (gender === 'other') return t('genderO')
  if (gender === 'prefer_not_to_say') return t('genderHidden')
  return t('genderUnset')
}

export function formatProfileDate(value?: string | null, locale = 'vi-VN') {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

export function getPrimaryContactName(user: Pick<ContactUser, 'displayName' | 'fullName'>) {
  return user.displayName || user.fullName
}

export function getContactDisplayTitle(user: Pick<ContactUser, 'nickname' | 'displayName' | 'fullName'>) {
  return user.nickname || user.displayName || user.fullName
}

export function readContactsQuery() {
  return new URLSearchParams(window.location.search).get('q')?.trim() ?? ''
}

export function updateContactsQuery(query: string) {
  if (window.location.pathname !== '/contacts') return
  const trimmedQuery = query.trim()
  const nextUrl = trimmedQuery ? `/contacts?q=${encodeURIComponent(trimmedQuery)}` : '/contacts'
  if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
    window.history.replaceState(null, '', nextUrl)
  }
}
