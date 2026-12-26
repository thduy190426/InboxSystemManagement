import { useEffect, useState } from 'react'
import { apiFetch, SESSION_EXPIRED_EVENT } from '../../services/api/apiClient'
import { getStoredRefreshToken } from '../../services/storage/authStorage'
import {
  loadTimelineMediaBlob,
  TimelineMediaError,
  type TimelineMediaErrorCode,
} from '../../services/api/timelineMediaClient'
import { clearAllVideoPlaybackStates } from './timelineVideoPlaybackStore'
import { localizeServerMessage } from '../../utils/localizeServerMessage'

export interface TimelineMediaBlobState {
  key: string
  token: string | null
  src?: string
  error?: string
  errorCode?: TimelineMediaErrorCode
}

const MAX_CACHE_ENTRIES = 64
let activeSessionToken: string | null = null
const blobUrlCache = new Map<string, string>()
const inFlightRequests = new Map<string, Promise<string>>()

function syncSessionCache(token: string | null) {
  if (token === activeSessionToken) return
  for (const url of blobUrlCache.values()) {
    try {
      URL.revokeObjectURL(url)
    } catch {
      // Ignore revoke errors during cleanup
    }
  }
  blobUrlCache.clear()
  inFlightRequests.clear()
  activeSessionToken = token
}

function getOrTouchCachedSrc(mediaUrl: string, token: string | null): string | null {
  if (!mediaUrl || !token) return null
  syncSessionCache(token)
  const cached = blobUrlCache.get(mediaUrl)
  if (!cached) return null
  // Refresh LRU recency
  blobUrlCache.delete(mediaUrl)
  blobUrlCache.set(mediaUrl, cached)
  return cached
}

function storeCachedSrc(mediaUrl: string, token: string, src: string) {
  if (token !== activeSessionToken) {
    try {
      URL.revokeObjectURL(src)
    } catch {
      // Ignore revoke errors
    }
    return
  }
  if (blobUrlCache.has(mediaUrl)) {
    const existing = blobUrlCache.get(mediaUrl)!
    if (existing !== src) {
      try {
        URL.revokeObjectURL(src)
      } catch {
        // Ignore revoke errors
      }
    }
    blobUrlCache.delete(mediaUrl)
    blobUrlCache.set(mediaUrl, existing)
    return
  }
  while (blobUrlCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = blobUrlCache.keys().next().value
    if (oldestKey === undefined) break
    const oldestUrl = blobUrlCache.get(oldestKey)
    blobUrlCache.delete(oldestKey)
    if (oldestUrl) {
      try {
        URL.revokeObjectURL(oldestUrl)
      } catch {
        // Ignore revoke errors
      }
    }
  }
  blobUrlCache.set(mediaUrl, src)
}

export function getCachedTimelineMediaSrc(mediaUrl: string): string | null {
  return getOrTouchCachedSrc(mediaUrl, getStoredRefreshToken())
}

export function clearTimelineMediaCache() {
  syncSessionCache(null)
  clearAllVideoPlaybackStates()
}

function fetchTimelineMediaSrc(mediaUrl: string, token: string): Promise<string> {
  syncSessionCache(token)
  const cached = blobUrlCache.get(mediaUrl)
  if (cached) return Promise.resolve(cached)

  const existing = inFlightRequests.get(mediaUrl)
  if (existing) return existing

  const controller = new AbortController()
  const promise = loadTimelineMediaBlob(
    mediaUrl,
    {
      fetchMedia: apiFetch,
      readSessionToken: getStoredRefreshToken,
    },
    controller.signal,
  )
    .then((blob) => {
      if (getStoredRefreshToken() !== token) {
        throw new TimelineMediaError('TIMELINE_MEDIA_SESSION_CHANGED', 'Phiên truy cập media đã thay đổi.')
      }
      const objectUrl = URL.createObjectURL(blob)
      storeCachedSrc(mediaUrl, token, objectUrl)
      return blobUrlCache.get(mediaUrl) ?? objectUrl
    })
    .finally(() => {
      if (inFlightRequests.get(mediaUrl) === promise) {
        inFlightRequests.delete(mediaUrl)
      }
    })

  inFlightRequests.set(mediaUrl, promise)
  return promise
}

export function useTimelineMediaBlob(mediaUrl: string, enabled = true) {
  const token = getStoredRefreshToken()
  const cachedSrc = enabled ? getOrTouchCachedSrc(mediaUrl, token) : null
  const [result, setResult] = useState<TimelineMediaBlobState | null>(() =>
    cachedSrc ? { key: mediaUrl, token, src: cachedSrc } : null,
  )

  useEffect(() => {
    if (!enabled || !mediaUrl) return

    let active = true
    const currentToken = getStoredRefreshToken()
    const hit = getOrTouchCachedSrc(mediaUrl, currentToken)
    if (hit) {
      setResult((prev) =>
        prev?.key === mediaUrl && prev.token === currentToken && prev.src === hit
          ? prev
          : { key: mediaUrl, token: currentToken, src: hit },
      )
    } else if (currentToken) {
      fetchTimelineMediaSrc(mediaUrl, currentToken)
        .then((src) => {
          if (!active) return
          setResult({ key: mediaUrl, token: currentToken, src })
        })
        .catch((error: unknown) => {
          if (!active) return
          const rawMessage = error instanceof Error ? error.message : 'Không thể tải media!'
          setResult({
            key: mediaUrl,
            token: currentToken,
            error: localizeServerMessage(rawMessage),
            errorCode:
              error instanceof TimelineMediaError ? error.code : 'TIMELINE_MEDIA_LOAD_FAILED',
          })
        })
    } else {
      setResult({
        key: mediaUrl,
        token: null,
        error: localizeServerMessage('Phiên truy cập media đã thay đổi.'),
        errorCode: 'TIMELINE_MEDIA_SESSION_CHANGED',
      })
    }

    const invalidate = () => {
      const latestToken = getStoredRefreshToken()
      if (latestToken === currentToken) return
      syncSessionCache(latestToken)
      if (!active) return
      setResult({
        key: mediaUrl,
        token: null,
        error: localizeServerMessage('Phiên truy cập media đã thay đổi.'),
        errorCode: 'TIMELINE_MEDIA_SESSION_CHANGED',
      })
    }

    window.addEventListener('storage', invalidate)
    window.addEventListener(SESSION_EXPIRED_EVENT, invalidate)
    window.addEventListener('focus', invalidate)
    document.addEventListener('visibilitychange', invalidate)

    return () => {
      active = false
      window.removeEventListener('storage', invalidate)
      window.removeEventListener(SESSION_EXPIRED_EVENT, invalidate)
      window.removeEventListener('focus', invalidate)
      document.removeEventListener('visibilitychange', invalidate)
    }
  }, [mediaUrl, token, enabled])

  if (!enabled) return null
  if (cachedSrc) return { key: mediaUrl, token, src: cachedSrc }
  return result?.key === mediaUrl && result.token === token ? result : null
}
