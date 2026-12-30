import type { AuthResponse, AuthUser } from '../api/authApi'
import { clearAuthTokenCache } from '../core/indexedDB'
import { clearAllRecentSearches } from '../../utils/searchUtils'

const AUTH_USER_KEY = 'auth_user'
const LEGACY_REFRESH_TOKEN_KEY = 'refresh_token'
const REFRESH_TOKEN_EXPIRES_AT_KEY = 'refresh_token_expires_at'
const SAVED_ACCOUNTS_KEY = 'saved_accounts'

// Short-lived access token lives exclusively in JS memory (never persisted to localStorage/sessionStorage/IndexedDB).
let inMemoryAccessToken: string | null = null
let inMemoryAccessTokenExpiresAtMs = 0
let authTokenGeneration = 0

export function getAuthTokenGeneration(): number {
  return authTokenGeneration
}

export type StoredAuthSession = {
  user: AuthUser
  refreshToken?: string
  accessToken?: string
  accessTokenExpiresAt?: string
  expiresAt: string
}

export type SavedAccount = {
  user: AuthUser
  refreshToken?: string
  expiresAt?: string
  lastActiveAt: string
  signedOut?: boolean
}

export function getAccessToken(): string | null {
  if (!inMemoryAccessToken) return null
  if (inMemoryAccessTokenExpiresAtMs > 0 && inMemoryAccessTokenExpiresAtMs <= Date.now()) {
    return null
  }
  return inMemoryAccessToken
}

export function isAccessTokenExpiringSoon(bufferMs = 30_000): boolean {
  if (!inMemoryAccessToken) return true
  if (inMemoryAccessTokenExpiresAtMs <= 0) return false
  return inMemoryAccessTokenExpiresAtMs - Date.now() <= bufferMs
}

export function setInMemoryAccessToken(accessToken: string | null, expiresAtIso?: string | null): void {
  const nextToken = accessToken && accessToken.trim() ? accessToken.trim() : null
  if (nextToken && nextToken !== inMemoryAccessToken) {
    authTokenGeneration += 1
  }
  inMemoryAccessToken = nextToken
  if (inMemoryAccessToken && expiresAtIso) {
    const parsed = new Date(expiresAtIso).getTime()
    inMemoryAccessTokenExpiresAtMs = Number.isNaN(parsed) ? 0 : parsed
  } else {
    inMemoryAccessTokenExpiresAtMs = 0
  }
}

export function isSavedAccountSessionActive(account: SavedAccount): boolean {
  if (account.signedOut) return false
  const current = getStoredAuthSession()
  return Boolean(current && String(current.user.id) === String(account.user.id) && getAccessToken())
}

function getStorage(rememberLogin: boolean) {
  return rememberLogin ? window.localStorage : window.sessionStorage
}

function clearStorage(storage: Storage) {
  storage.removeItem(AUTH_USER_KEY)
  storage.removeItem(LEGACY_REFRESH_TOKEN_KEY)
  storage.removeItem(REFRESH_TOKEN_EXPIRES_AT_KEY)
}

function readSessionFromStorage(storage: Storage): StoredAuthSession | null {
  // Always scrub any legacy refresh_token left from older builds.
  if (storage.getItem(LEGACY_REFRESH_TOKEN_KEY) !== null) {
    storage.removeItem(LEGACY_REFRESH_TOKEN_KEY)
  }
  const rawUser = storage.getItem(AUTH_USER_KEY)
  const expiresAt = storage.getItem(REFRESH_TOKEN_EXPIRES_AT_KEY)

  if (!rawUser || !expiresAt) {
    return null
  }

  if (new Date(expiresAt).getTime() <= Date.now()) {
    clearStorage(storage)
    return null
  }

  try {
    return {
      user: JSON.parse(rawUser) as AuthUser,
      expiresAt,
      ...(inMemoryAccessToken ? { accessToken: inMemoryAccessToken } : {}),
    }
  } catch {
    clearStorage(storage)
    return null
  }
}

export function getStoredAuthSession(): StoredAuthSession | null {
  return readSessionFromStorage(window.localStorage) ?? readSessionFromStorage(window.sessionStorage)
}

export function getStoredRefreshToken(): string | null {
  return getAccessToken()
}

export function getSavedAccounts(): SavedAccount[] {
  try {
    const raw = window.localStorage.getItem(SAVED_ACCOUNTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as SavedAccount[]
    if (!Array.isArray(parsed)) return []

    let hadLegacyTokens = false
    const cleaned = parsed
      .filter((item) => item?.user?.id)
      .map((item) => {
        if (item.refreshToken) {
          hadLegacyTokens = true
        }
        return {
          user: item.user,
          lastActiveAt: item.lastActiveAt,
          signedOut: Boolean(item.signedOut),
        }
      })
      .sort((a, b) => new Date(b.lastActiveAt || 0).getTime() - new Date(a.lastActiveAt || 0).getTime())

    if (hadLegacyTokens) {
      window.localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(cleaned))
    }
    return cleaned
  } catch {
    return []
  }
}

export function saveAccountSession(
  user: AuthUser,
  _session?: { refreshToken?: string; accessToken?: string; expiresAt: string },
): void {
  try {
    const accounts = getSavedAccounts()

    const existingIndex = accounts.findIndex(
      (acc) => String(acc.user.id) === String(user.id) || acc.user.email === user.email,
    )

    const updatedAccount: SavedAccount = {
      user,
      lastActiveAt: new Date().toISOString(),
      signedOut: false,
    }

    if (existingIndex >= 0) {
      accounts[existingIndex] = updatedAccount
    } else {
      accounts.unshift(updatedAccount)
    }

    window.localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(accounts))
  } catch (error) {
    console.error('Failed to save account to saved_accounts:', error)
  }
}

export function invalidateSavedAccountToken(
  userIdOrEmail: string | number,
  options?: { signedOut?: boolean },
): void {
  try {
    const accounts = getSavedAccounts()
    const targetIndex = accounts.findIndex(
      (acc) => String(acc.user.id) === String(userIdOrEmail) || acc.user.email === String(userIdOrEmail),
    )
    if (targetIndex >= 0) {
      accounts[targetIndex].signedOut = Boolean(options?.signedOut ?? true)
      window.localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(accounts))
    }
  } catch (error) {
    console.error('Failed to invalidate token in saved_accounts:', error)
  }
}

export function removeSavedAccount(userIdOrEmail: string | number): void {
  try {
    const accounts = getSavedAccounts().filter(
      (acc) => String(acc.user.id) !== String(userIdOrEmail) && acc.user.email !== String(userIdOrEmail),
    )
    window.localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(accounts))
  } catch (error) {
    console.error('Failed to remove account from saved_accounts:', error)
  }
}

export function switchActiveAccount(userIdOrEmail: string | number): SavedAccount | null {
  const accounts = getSavedAccounts()
  const target = accounts.find(
    (acc) => String(acc.user.id) === String(userIdOrEmail) || acc.user.email === String(userIdOrEmail),
  )

  if (!target || !isSavedAccountSessionActive(target)) {
    return null
  }

  target.lastActiveAt = new Date().toISOString()
  window.localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(accounts))

  return target
}

export function isCurrentSessionRemembered(): boolean {
  return Boolean(
    window.localStorage.getItem(AUTH_USER_KEY) &&
      window.localStorage.getItem(REFRESH_TOKEN_EXPIRES_AT_KEY),
  )
}

export function storeAuthSession(response: AuthResponse, rememberLogin: boolean) {
  const targetStorage = getStorage(rememberLogin)
  const unusedStorage = getStorage(!rememberLogin)

  clearStorage(unusedStorage)
  targetStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY)
  targetStorage.setItem(AUTH_USER_KEY, JSON.stringify(response.user))

  if (response.session) {
    const token = response.session.accessToken || response.session.refreshToken || null
    setInMemoryAccessToken(token, response.session.accessTokenExpiresAt)
    targetStorage.setItem(REFRESH_TOKEN_EXPIRES_AT_KEY, response.session.expiresAt)
    // Never cache raw tokens in IndexedDB; purge any legacy cache entry.
    void clearAuthTokenCache().catch(() => undefined)
    if (rememberLogin) {
      saveAccountSession(response.user)
    } else {
      removeSavedAccount(response.user.id)
    }
  }
}

export function updateStoredAuthUser(user: AuthUser) {
  const isRemembered = isCurrentSessionRemembered()
  const storage = isRemembered ? window.localStorage : window.sessionStorage

  storage.setItem(AUTH_USER_KEY, JSON.stringify(user))
  if (isRemembered) {
    saveAccountSession(user)
  }
}

export function clearStoredAuthSession() {
  setInMemoryAccessToken(null)
  clearAllRecentSearches()
  clearStorage(window.localStorage)
  clearStorage(window.sessionStorage)
  return clearAuthTokenCache().catch(console.error)
}
