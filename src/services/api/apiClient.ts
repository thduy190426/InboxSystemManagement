import {
  clearStoredAuthSession,
  getAccessToken,
  getAuthTokenGeneration,
  isAccessTokenExpiringSoon,
  isCurrentSessionRemembered,
  setInMemoryAccessToken,
  storeAuthSession,
} from '../storage/authStorage'
import type { AuthResponse } from './authApi'
import { invokeRealtimeDisconnect } from '../realtime/realtimeDisconnect'
import i18n from '../../i18n'
import { captureAuthSnapshot, assertAuthSnapshot, invalidateVaultSessionBoundary } from '../../lib/e2ee/vaultSession'
import { localizeFieldErrors, localizeServerMessage } from '../../utils/localizeServerMessage'

export const API_BASE_URL = import.meta.env.VITE_API_URL ?? '/api'
export const SESSION_EXPIRED_EVENT = 'auth:session-expired'
export const MAINTENANCE_MODE_EVENT = 'system:maintenance-mode'
export const SUBSCRIPTION_UPGRADE_REQUIRED_EVENT = 'subscription:upgrade-required'

type ApiErrorBody = {
  code?: string
  email?: string
  message?: string
  feature?: string
  requiredTier?: 'free' | 'plus' | 'pro'
  currentTier?: 'free' | 'plus' | 'pro'
  limit?: number | null
  errors?: Record<string, string>
  retryAfterSeconds?: number
  remainingAttempts?: number
  recoveryMode?: 'reactivate' | 'cancel_deletion'
  recoveryToken?: string
  expiresInSeconds?: number
  deletionScheduledAt?: string | null
  deletionRequestedAt?: string | null
  account?: {
    id: string
    fullName: string
    displayName: string
    email: string
    avatarUrl: string | null
  }
  verification?: {
    requiredChannels?: string[]
    cooldownSecondsRemaining?: number
  }
}

type ApiFetchOptions = RequestInit & {
  auth?: boolean
}

export type ApiErrorMeta = {
  email?: string
  remainingAttempts?: number
  cooldownSecondsRemaining?: number
  feature?: string
  requiredTier?: 'free' | 'plus' | 'pro'
  currentTier?: 'free' | 'plus' | 'pro'
  limit?: number | null
  recoveryMode?: 'reactivate' | 'cancel_deletion'
  recoveryToken?: string
  expiresInSeconds?: number
  deletionScheduledAt?: string | null
  deletionRequestedAt?: string | null
  account?: ApiErrorBody['account']
}

export class ApiRequestError extends Error {
  status: number
  code?: string
  errors?: Record<string, string>
  retryAfterSeconds?: number
  email?: string
  remainingAttempts?: number
  cooldownSecondsRemaining?: number
  feature?: string
  requiredTier?: 'free' | 'plus' | 'pro'
  currentTier?: 'free' | 'plus' | 'pro'
  limit?: number | null
  recoveryMode?: 'reactivate' | 'cancel_deletion'
  recoveryToken?: string
  expiresInSeconds?: number
  deletionScheduledAt?: string | null
  deletionRequestedAt?: string | null
  account?: ApiErrorBody['account']

  constructor(
    message: string,
    status: number,
    errors?: Record<string, string>,
    retryAfterSeconds?: number,
    code?: string,
    meta?: ApiErrorMeta,
  ) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.code = code
    this.errors = errors
    this.retryAfterSeconds = retryAfterSeconds
    this.email = meta?.email
    this.remainingAttempts = meta?.remainingAttempts
    this.cooldownSecondsRemaining = meta?.cooldownSecondsRemaining
    this.feature = meta?.feature
    this.requiredTier = meta?.requiredTier
    this.currentTier = meta?.currentTier
    this.limit = meta?.limit
    this.recoveryMode = meta?.recoveryMode
    this.recoveryToken = meta?.recoveryToken
    this.expiresInSeconds = meta?.expiresInSeconds
    this.deletionScheduledAt = meta?.deletionScheduledAt
    this.deletionRequestedAt = meta?.deletionRequestedAt
    this.account = meta?.account
  }
}

let lastExpireTimestamp = 0
let suppressExpireUntil = 0

export function suppressSessionExpired(durationMs = 2500) {
  suppressExpireUntil = Math.max(suppressExpireUntil, Date.now() + durationMs)
}

export function expireSession() {
  if (Date.now() < suppressExpireUntil) {
    return
  }
  invalidateVaultSessionBoundary()
  const now = Date.now()
  if (now - lastExpireTimestamp < 3000) {
    return
  }
  lastExpireTimestamp = now

  clearStoredAuthSession()
  invokeRealtimeDisconnect()
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
}

export function onSessionExpired(listener: () => void) {
  window.addEventListener(SESSION_EXPIRED_EVENT, listener)

  return () => window.removeEventListener(SESSION_EXPIRED_EVENT, listener)
}

export function onMaintenanceMode(listener: (detail: { active: boolean; message?: string }) => void) {
  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<{ active: boolean; message?: string }>
    if (customEvent.detail) {
      listener(customEvent.detail)
    }
  }
  window.addEventListener(MAINTENANCE_MODE_EVENT, handler)
  return () => window.removeEventListener(MAINTENANCE_MODE_EVENT, handler)
}

const REFRESH_AUTH_FAILURE_COOLDOWN_MS = 10_000
let inFlightRefreshPromise: Promise<string | null> | null = null
let refreshFailedGeneration: number | null = null
let refreshFailedUntil = 0

export function resetRefreshFailureState(): void {
  refreshFailedGeneration = null
  refreshFailedUntil = 0
}

export async function refreshAccessToken(force = false): Promise<string | null> {
  if (!force && !isAccessTokenExpiringSoon()) {
    return getAccessToken()
  }
  const generation = getAuthTokenGeneration()
  if (refreshFailedGeneration === generation && Date.now() < refreshFailedUntil) {
    return null
  }
  if (inFlightRefreshPromise) {
    return inFlightRefreshPromise
  }

  inFlightRefreshPromise = (async () => {
    try {
      const response = await fetchWithTimeout(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Auth-Refresh': '1',
        },
      }, REFRESH_TIMEOUT_MS)
      if (!response.ok) {
        if (getAuthTokenGeneration() !== generation) {
          return null
        }
        if (response.status === 401 || response.status === 403) {
          refreshFailedGeneration = generation
          refreshFailedUntil = Date.now() + REFRESH_AUTH_FAILURE_COOLDOWN_MS
        }
        setInMemoryAccessToken(null)
        return null
      }
      const data = (await response.json().catch(() => null)) as AuthResponse | null
      if (getAuthTokenGeneration() !== generation) {
        return null
      }
      const nextToken = data?.session?.accessToken ?? null
      if (!nextToken || !data?.user) {
        refreshFailedGeneration = generation
        refreshFailedUntil = Date.now() + REFRESH_AUTH_FAILURE_COOLDOWN_MS
        setInMemoryAccessToken(null)
        return null
      }
      resetRefreshFailureState()
      storeAuthSession(data, isCurrentSessionRemembered())
      return nextToken
    } catch {
      return null
    } finally {
      inFlightRefreshPromise = null
    }
  })()

  return inFlightRefreshPromise
}

const DEFAULT_API_TIMEOUT_MS = 30_000
const REFRESH_TIMEOUT_MS = 15_000

function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = DEFAULT_API_TIMEOUT_MS): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(url, init)
  }
  const controller = new AbortController()
  const upstreamSignal = init.signal
  const onUpstreamAbort = () => controller.abort(upstreamSignal?.reason)
  if (upstreamSignal) {
    if (upstreamSignal.aborted) {
      controller.abort(upstreamSignal.reason)
    } else {
      upstreamSignal.addEventListener('abort', onUpstreamAbort, { once: true })
    }
  }
  const timer = setTimeout(() => {
    controller.abort(new DOMException('Request timeout', 'TimeoutError'))
  }, timeoutMs)

  return fetch(url, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timer)
    if (upstreamSignal) {
      upstreamSignal.removeEventListener('abort', onUpstreamAbort)
    }
  })
}

export async function ensureAccessToken(): Promise<string | null> {
  const existing = getAccessToken()
  if (existing && !isAccessTokenExpiringSoon()) {
    return existing
  }
  return refreshAccessToken(false)
}

export async function apiFetch(path: string, options: ApiFetchOptions = {}) {
  const { auth = true, headers, ...requestOptions } = options
  const session = auth ? captureAuthSnapshot() : null
  let token = auth ? await ensureAccessToken() : getAccessToken()

  if (auth && !token) {
    expireSession()
    throw new ApiRequestError(i18n.t('app.sessionExpired'), 401)
  }

  if (session) assertAuthSnapshot(session)
  let response = await fetchWithTimeout(`${API_BASE_URL}${path}`, {
    credentials: 'include',
    ...requestOptions,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  })

  if (session) assertAuthSnapshot(session)
  if (auth && response.status === 401) {
    const refreshedToken = await refreshAccessToken(true)
    if (refreshedToken) {
      token = refreshedToken
      if (session) assertAuthSnapshot(session)
      response = await fetchWithTimeout(`${API_BASE_URL}${path}`, {
        credentials: 'include',
        ...requestOptions,
        headers: {
          ...headers,
          Authorization: `Bearer ${refreshedToken}`,
        },
      })
      if (session) assertAuthSnapshot(session)
    }
    if (response.status === 401) {
      expireSession()
    }
  }

  if (response.status === 503) {
    void response
      .clone()
      .json()
      .then((body: ApiErrorBody) => {
        if (body?.code === 'MAINTENANCE_MODE') {
          window.dispatchEvent(
            new CustomEvent(MAINTENANCE_MODE_EVENT, {
              detail: { active: true, message: localizeServerMessage(body.message) },
            }),
          )
        }
      })
      .catch(() => undefined)
  }

  return response
}

export async function requestJson<T>(
  path: string,
  options: ApiFetchOptions = {},
  defaultErrorMessage = i18n.t('api.genericError', { defaultValue: 'Không thể xử lý yêu cầu' }),
) {
  const session = options.auth === false ? null : captureAuthSnapshot()
  const response = await apiFetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })
  const body = (await response.json().catch(() => ({}))) as ApiErrorBody | T
  if (session) assertAuthSnapshot(session)

  if (!response.ok) {
    const errorBody = body as ApiErrorBody
    const retryAfterHeader = response.headers.get('Retry-After')
    const retryAfterSeconds =
      typeof errorBody.retryAfterSeconds === 'number'
        ? errorBody.retryAfterSeconds
        : retryAfterHeader
          ? Number.parseInt(retryAfterHeader, 10)
          : undefined

    const localizedRawMessage = errorBody.message ? localizeServerMessage(errorBody.message) : ''
    let message = localizedRawMessage || localizeServerMessage(defaultErrorMessage)
    if (response.status === 429) {
      if (errorBody.code === 'OTP_ATTEMPTS_EXHAUSTED' && localizedRawMessage) {
        message = localizedRawMessage
      } else if (retryAfterSeconds) {
        message = i18n.t('api.rateLimitWithWait', {
          defaultValue: `Bạn thao tác quá nhanh. Vui lòng thử lại sau ${retryAfterSeconds} giây.`,
          seconds: retryAfterSeconds,
        })
      } else if (!localizedRawMessage) {
        message = i18n.t('api.rateLimitDefault', {
          defaultValue: 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng chờ trong giây lát.',
        })
      }
    }

    if (response.status === 403 && errorBody.code === 'PLAN_UPGRADE_REQUIRED') {
      window.dispatchEvent(
        new CustomEvent(SUBSCRIPTION_UPGRADE_REQUIRED_EVENT, {
          detail: {
            feature: errorBody.feature,
            requiredTier: errorBody.requiredTier,
            currentTier: errorBody.currentTier,
            limit: errorBody.limit ?? null,
            message,
          },
        }),
      )
    }

    throw new ApiRequestError(
      message,
      response.status,
      localizeFieldErrors(errorBody.errors),
      retryAfterSeconds,
      errorBody.code,
      {
        email: errorBody.email,
        remainingAttempts:
          typeof errorBody.remainingAttempts === 'number' ? errorBody.remainingAttempts : undefined,
        cooldownSecondsRemaining:
          typeof errorBody.verification?.cooldownSecondsRemaining === 'number'
            ? errorBody.verification.cooldownSecondsRemaining
            : undefined,
        feature: errorBody.feature,
        requiredTier: errorBody.requiredTier,
        currentTier: errorBody.currentTier,
        limit: errorBody.limit ?? null,
        recoveryMode: errorBody.recoveryMode,
        recoveryToken: errorBody.recoveryToken,
        expiresInSeconds: errorBody.expiresInSeconds,
        deletionScheduledAt: errorBody.deletionScheduledAt ?? null,
        deletionRequestedAt: errorBody.deletionRequestedAt ?? null,
        account: errorBody.account,
      },
    )
  }

  return body as T
}
