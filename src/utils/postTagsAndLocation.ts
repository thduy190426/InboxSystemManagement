import type { PostLocation, PostTag, PostTagDraft, TimelinePost } from '../types/timeline'
import { buildGoogleMapsUrl, isValidLocationSample } from './geolocation.ts'

export const MAX_POST_TAGS = 20

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g

export function buildSafePostLocationUrl(location: Partial<PostLocation> | null | undefined): string | null {
  if (!location) return null
  if (typeof location.url === 'string' && /^https:\/\/www\.google\.com\/maps\//i.test(location.url)) {
    return location.url
  }
  if (
    typeof location.lat === 'number' &&
    typeof location.lng === 'number' &&
    isValidLocationSample({ latitude: location.lat, longitude: location.lng, accuracy: 0, timestamp: 0 })
  ) {
    return buildGoogleMapsUrl(location.lat, location.lng)
  }
  const name = typeof location.name === 'string' ? location.name.replace(CONTROL_CHARS_RE, ' ').trim() : ''
  const address = typeof location.address === 'string' ? location.address.replace(CONTROL_CHARS_RE, ' ').trim() : ''
  const query =
    address && name && !address.toLowerCase().includes(name.toLowerCase())
      ? `${name}, ${address}`
      : (name || address)
  if (!query) return null
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
}

export function normalizeLocationDraft(input: Partial<PostLocation> | null | undefined): PostLocation | null {
  if (!input) return null
  const name = typeof input.name === 'string'
    ? input.name.replace(CONTROL_CHARS_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)
    : ''
  if (!name) return null
  const address = typeof input.address === 'string'
    ? input.address.replace(CONTROL_CHARS_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, 255) || null
    : null
  const placeId = typeof input.placeId === 'string'
    ? input.placeId.replace(CONTROL_CHARS_RE, '').trim().slice(0, 128) || null
    : null
  const hasValidCoords =
    typeof input.lat === 'number' &&
    typeof input.lng === 'number' &&
    isValidLocationSample({ latitude: input.lat, longitude: input.lng, accuracy: 0, timestamp: 0 })
  const normalized: PostLocation = {
    name,
    address,
    lat: hasValidCoords ? Number((input.lat as number).toFixed(6)) : null,
    lng: hasValidCoords ? Number((input.lng as number).toFixed(6)) : null,
    placeId,
  }
  normalized.url = buildSafePostLocationUrl(normalized)
  return normalized
}

export function haveSamePostLocation(
  a: PostLocation | null | undefined,
  b: PostLocation | null | undefined,
): boolean {
  if (!a && !b) return true
  if (!a || !b) return false
  return (
    (a.name || '').trim() === (b.name || '').trim() &&
    (a.address || '') === (b.address || '') &&
    (a.lat ?? null) === (b.lat ?? null) &&
    (a.lng ?? null) === (b.lng ?? null) &&
    (a.placeId || '') === (b.placeId || '')
  )
}

export function buildDraftTagsFromPost(post: Pick<TimelinePost, 'tags'> | null | undefined): PostTagDraft[] {
  if (!post?.tags || post.tags.length === 0) return []
  return post.tags.map((tag) => ({
    userId: tag.userId,
    userName: tag.userName,
    userHandle: tag.userHandle ?? null,
    userAvatar: tag.userAvatar ?? null,
    userRole: tag.userRole ?? 'user',
    userVerifiedBadge: tag.userVerifiedBadge,
    mediaId: tag.mediaId ?? null,
    mediaUrl: tag.mediaUrl ?? null,
    mediaIndex: null,
    posX: tag.posX ?? null,
    posY: tag.posY ?? null,
    status: tag.status,
  }))
}

export function haveSamePostTags(a: PostTagDraft[], b: PostTagDraft[]): boolean {
  if (a.length !== b.length) return false
  const normalize = (list: PostTagDraft[]) =>
    list
      .map((item) => [
        item.userId,
        item.mediaId ?? '',
        item.mediaUrl ?? '',
        item.mediaIndex ?? '',
        item.posX ?? '',
        item.posY ?? '',
      ].join('|'))
      .sort()
  const left = normalize(a)
  const right = normalize(b)
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false
  }
  return true
}

export function serializeTagsForSubmit(tags: PostTagDraft[]) {
  return tags.slice(0, MAX_POST_TAGS).map((tag) => ({
    userId: tag.userId,
    ...(tag.mediaId ? { mediaId: tag.mediaId } : {}),
    ...(tag.mediaUrl && !tag.mediaId ? { mediaUrl: tag.mediaUrl } : {}),
    ...(typeof tag.mediaIndex === 'number' && tag.mediaIndex >= 0 ? { mediaIndex: tag.mediaIndex } : {}),
    ...(typeof tag.posX === 'number' ? { posX: tag.posX } : {}),
    ...(typeof tag.posY === 'number' ? { posY: tag.posY } : {}),
  }))
}

export function groupTagsByMediaUrl(tags: PostTag[] | undefined | null): Map<string, PostTag[]> {
  const map = new Map<string, PostTag[]>()
  if (!Array.isArray(tags)) return map
  for (const tag of tags) {
    if (!tag.mediaUrl) continue
    const list = map.get(tag.mediaUrl)
    if (list) {
      list.push(tag)
    } else {
      map.set(tag.mediaUrl, [tag])
    }
  }
  return map
}

export function buildProfileHrefFromTag(tag: Pick<PostTag, 'userHandle' | 'userId'>): string {
  const slug = String(tag.userHandle || tag.userId || '').trim()
  return slug ? `/profile/${encodeURIComponent(slug)}` : ''
}
