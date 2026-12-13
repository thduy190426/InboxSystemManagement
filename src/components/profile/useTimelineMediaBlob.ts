import { useEffect, useState } from 'react'
import { apiFetch, SESSION_EXPIRED_EVENT } from '../../services/api/apiClient'
import { getStoredRefreshToken } from '../../services/storage/authStorage'
import {
  createTimelineMediaResource,
  TimelineMediaError,
  type TimelineMediaErrorCode,
} from '../../services/api/timelineMediaClient'

export interface TimelineMediaBlobState {
  key: string
  token: string | null
  src?: string
  error?: string
  errorCode?: TimelineMediaErrorCode
}

export function useTimelineMediaBlob(mediaUrl: string, enabled = true) {
  const token = getStoredRefreshToken()
  const [result, setResult] = useState<TimelineMediaBlobState | null>(null)

  useEffect(() => {
    if (!enabled) return
    const resource = createTimelineMediaResource(
      mediaUrl,
      {
        fetchMedia: apiFetch,
        readSessionToken: getStoredRefreshToken,
        createObjectURL: (blob) => URL.createObjectURL(blob),
        revokeObjectURL: (url) => URL.revokeObjectURL(url),
      },
      (src) => setResult({ key: mediaUrl, token, src }),
      (error) =>
        setResult({
          key: mediaUrl,
          token,
          error: error.message,
          errorCode:
            error instanceof TimelineMediaError ? error.code : 'TIMELINE_MEDIA_LOAD_FAILED',
        }),
    )

    const invalidate = () => {
      if (getStoredRefreshToken() === token) return
      resource.release()
      setResult({
        key: mediaUrl,
        token: null,
        error: 'Phiên truy cập media đã thay đổi.',
        errorCode: 'TIMELINE_MEDIA_SESSION_CHANGED',
      })
    }

    window.addEventListener('storage', invalidate)
    window.addEventListener(SESSION_EXPIRED_EVENT, invalidate)
    window.addEventListener('focus', invalidate)
    document.addEventListener('visibilitychange', invalidate)

    return () => {
      resource.release()
      window.removeEventListener('storage', invalidate)
      window.removeEventListener(SESSION_EXPIRED_EVENT, invalidate)
      window.removeEventListener('focus', invalidate)
      document.removeEventListener('visibilitychange', invalidate)
    }
  }, [mediaUrl, token, enabled])

  return enabled && result?.key === mediaUrl && result.token === token ? result : null
}
