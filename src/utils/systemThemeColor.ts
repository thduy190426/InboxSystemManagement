export const SYSTEM_THEME_COLOR_EVENT = 'app:system-theme-color-changed'
export const SYSTEM_THEME_STORAGE_PREFIX = 'inbox_system_theme_color:'

export const SYSTEM_THEME_COLOR_SWATCHES: ReadonlyArray<{
  id: string
  label: string
  value: string | null
}> = [
  { id: 'default', label: 'Default', value: null },
  { id: 'ocean', label: 'Ocean', value: '#2563eb' },
  { id: 'violet', label: 'Violet', value: '#7c3aed' },
  { id: 'berry', label: 'Berry', value: '#db2777' },
  { id: 'sunset', label: 'Sunset', value: '#ea580c' },
  { id: 'emerald', label: 'Emerald', value: '#059669' },
  { id: 'cyan', label: 'Cyan', value: '#0891b2' },
  { id: 'crimson', label: 'Crimson', value: '#dc2626' },
]

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

export function normalizeThemeHexColor(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : null
}

export function getSystemThemeStorageKey(userId?: string | number | null): string | null {
  if (userId === undefined || userId === null) return null
  const id = String(userId).trim()
  return id ? `${SYSTEM_THEME_STORAGE_PREFIX}${id}` : null
}

export function readSystemThemeColor(
  userId?: string | number | null,
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined' ? window.localStorage : null,
): string | null {
  const key = getSystemThemeStorageKey(userId)
  if (!key || !storage) return null
  try {
    return normalizeThemeHexColor(storage.getItem(key))
  } catch {
    return null
  }
}

export function writeSystemThemeColor(
  userId: string | number | null | undefined,
  color: string | null,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null =
    typeof window !== 'undefined' ? window.localStorage : null,
): string | null {
  const normalized = normalizeThemeHexColor(color)
  const key = getSystemThemeStorageKey(userId)
  if (key && storage) {
    try {
      if (normalized) {
        storage.setItem(key, normalized)
      } else {
        storage.removeItem(key)
      }
    } catch {
      // Ignore storage quota/privacy mode failures; event still syncs current tab.
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(SYSTEM_THEME_COLOR_EVENT, {
        detail: {
          userId: userId === undefined || userId === null ? null : String(userId),
          color: normalized,
        },
      }),
    )
  }
  return normalized
}

export function resolveActiveSystemThemeColor(
  storedSystemColor?: string | null,
  activeConversationColor?: string | null,
): string | null {
  return (
    normalizeThemeHexColor(storedSystemColor) ??
    normalizeThemeHexColor(activeConversationColor) ??
    null
  )
}
