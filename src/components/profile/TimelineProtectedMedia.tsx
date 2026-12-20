import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Loader2, ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { isTimelineVideo, type TimelineMediaErrorCode } from '../../services/api/timelineMediaClient'
import { getCachedTimelineMediaSrc, useTimelineMediaBlob } from './useTimelineMediaBlob'

export function resolveTimelineMediaErrorText(
  t: TFunction<'profile'>,
  errorCode?: TimelineMediaErrorCode,
  fallbackMessage?: string,
): string {
  switch (errorCode) {
    case 'TIMELINE_MEDIA_ROLLOUT_BLOCKED':
      return t('mediaErrors.rolloutBlocked', {
        defaultValue:
          'Media cũ chưa được xác minh thu hồi quyền truy cập công khai. Tạm chặn hiển thị; không thay đổi hoặc xóa tệp gốc.',
      })
    case 'TIMELINE_MEDIA_BLOCKED_URL':
      return t('mediaErrors.blockedUrl', {
        defaultValue: 'Media cũ bị chặn; cần tải lại bài viết và xác minh quyền truy cập.',
      })
    case 'TIMELINE_MEDIA_SESSION_CHANGED':
      return t('mediaErrors.sessionChanged', {
        defaultValue: 'Phiên truy cập media đã thay đổi.',
      })
    case 'TIMELINE_MEDIA_TOO_LARGE':
      return t('mediaErrors.tooLarge', {
        defaultValue: 'Media vượt quá dung lượng cho phép.',
      })
    case 'TIMELINE_MEDIA_INVALID_TYPE':
      return t('mediaErrors.invalidType', {
        defaultValue: 'Nội dung media không hợp lệ.',
      })
    case 'TIMELINE_MEDIA_LOAD_FAILED':
    default:
      return t('mediaErrors.loadFailed', {
        defaultValue: fallbackMessage || 'Không thể tải media bài viết!',
      })
  }
}

export function TimelineProtectedMedia({ mediaUrl, style }: { mediaUrl: string; style?: CSSProperties }) {
  const { t } = useTranslation('profile')
  const ref = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(() => Boolean(getCachedTimelineMediaSrc(mediaUrl)))
  const result = useTimelineMediaBlob(mediaUrl, visible)

  useEffect(() => {
    if (!ref.current || !('IntersectionObserver' in window)) {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '200px' },
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])

  if (result?.src) {
    return (
      <span ref={ref} style={{ display: 'block', width: '100%', height: '100%' }}>
        {isTimelineVideo(mediaUrl) ? (
          <video muted playsInline preload="metadata" src={result.src} style={style} />
        ) : (
          <img alt="" decoding="async" loading="lazy" src={result.src} style={style} />
        )}
      </span>
    )
  }

  const hasError = Boolean(result?.error || result?.errorCode)

  return (
    <span ref={ref} className={`timeline-media-status-box${hasError ? ' is-error' : ''}`} role="status">
      {hasError ? (
        <ShieldAlert size={20} className="timeline-media-status-icon" aria-hidden="true" />
      ) : (
        <Loader2 size={20} className="animate-spin timeline-media-status-icon" aria-hidden="true" />
      )}
      <span className="timeline-media-status-text">
        {hasError
          ? resolveTimelineMediaErrorText(t, result?.errorCode, result?.error)
          : t('loadingMedia', { defaultValue: 'Đang tải media…' })}
      </span>
    </span>
  )
}
