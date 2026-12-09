export function slugifyProfileName(name?: string | null): string {
  if (!name) return ''
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '')
}

type ProfileSlugInput = {
  id?: string | number | null
  publicId?: string | null
  handle?: string | null
  displayName?: string | null
  fullName?: string | null
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function buildProfileSlug(user: ProfileSlugInput | null | undefined): string {
  if (!user) return ''

  const cleanHandle = user.handle ? String(user.handle).trim().replace(/^@/, '') : ''
  if (cleanHandle) {
    return cleanHandle
  }

  const rawId = String(user.publicId || user.id || '').trim()
  if (UUID_REGEX.test(rawId)) {
    const shortId = rawId.slice(0, 8).toLowerCase()
    const nameSlug = slugifyProfileName(user.displayName || user.fullName)
    return nameSlug ? `${nameSlug}-${shortId}` : shortId
  }

  return rawId
}

export function matchesProfileSlug(
  user: ProfileSlugInput | null | undefined,
  slug: string | null | undefined,
): boolean {
  if (!user || !slug) return false
  const clean = slug.trim().replace(/^@/, '').toLowerCase()
  if (!clean) return false

  const built = buildProfileSlug(user).toLowerCase()
  if (built && built === clean) return true

  const rawId = user.id != null ? String(user.id).toLowerCase() : ''
  const publicId = user.publicId ? String(user.publicId).toLowerCase() : ''
  const handle = user.handle ? String(user.handle).replace(/^@/, '').toLowerCase() : ''

  if (rawId === clean || (publicId && publicId === clean) || (handle && handle === clean)) {
    return true
  }

  const shortMatch = clean.match(/(?:^|-)([0-9a-f]{8})$/i)
  if (shortMatch) {
    const prefix = `${shortMatch[1].toLowerCase()}-`
    if ((publicId && publicId.startsWith(prefix)) || (rawId && rawId.startsWith(prefix))) {
      return true
    }
  }

  return false
}
