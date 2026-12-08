import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Globe, Image as ImageIcon, Video, FileText } from 'lucide-react'
import { fetchLinkPreview } from '../../services/api/linkApi'
import { useTutorialStore } from '../../stores/tutorialStore'

export interface LinkPreviewProps {
  url: string
}

function toSafeHttpUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null
  try {
    const parsed = new URL(rawUrl.trim())
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null
    }
    if (parsed.username || parsed.password) {
      return null
    }
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\.|^10\.|^192\.168\.|^169\.254\.|^0\./.test(host) ||
      host === '::1' ||
      host === '::'
    ) {
      return null
    }
    return parsed.href
  } catch {
    return null
  }
}

function getHostname(urlStr: string): string {
  try {
    return new URL(urlStr).hostname.replace(/^www\./i, '')
  } catch {
    return urlStr
  }
}

function isVideoDomain(urlStr: string): boolean {
  const host = getHostname(urlStr).toLowerCase()
  return (
    host === 'youtube.com' ||
    host.endsWith('.youtube.com') ||
    host === 'youtu.be' ||
    host === 'tiktok.com' ||
    host.endsWith('.tiktok.com')
  )
}

export function LinkPreview({ url }: LinkPreviewProps) {
  const { t } = useTranslation('panels')
  const markFeatureInteracted = useTutorialStore((state) => state.markFeatureInteracted)
  const [imageIndex, setImageIndex] = useState(0)
  const [faviconFailed, setFaviconFailed] = useState(false)

  useEffect(() => {
    setImageIndex(0)
    setFaviconFailed(false)
  }, [url])

  const safeHref = toSafeHttpUrl(url)

  const { data: preview, isLoading, isError } = useQuery({
    queryKey: ['linkPreview', safeHref],
    queryFn: ({ signal }) => fetchLinkPreview(safeHref!, signal),
    enabled: Boolean(safeHref),
    staleTime: 1000 * 60 * 60,
    retry: 1,
    refetchOnWindowFocus: false,
  })

  if (!safeHref) {
    return null
  }

  if (isLoading) {
    return (
      <div
        className={`link-preview-skeleton animate-pulse${isVideoDomain(safeHref) ? ' is-vertical' : ''}`}
        role="status"
        aria-busy="true"
        aria-label={t('linkPreviewLoading', { defaultValue: 'Đang tải xem trước liên kết' })}
      >
        <div className="skeleton-img" />
        <div className="skeleton-content">
          <div className="skeleton-title" />
          <div className="skeleton-desc" />
          <div className="skeleton-domain" />
        </div>
      </div>
    )
  }

  if (isError || !preview) {
    return null
  }

  const { title, description, images, siteName, mediaType, favicons } = preview
  const targetUrl = toSafeHttpUrl(preview.url) || safeHref
  const safeImages = (images || []).map(toSafeHttpUrl).filter((item): item is string => Boolean(item))
  const safeFavicons = (favicons || []).map(toSafeHttpUrl).filter((item): item is string => Boolean(item))

  const image = imageIndex < safeImages.length ? safeImages[imageIndex] : undefined
  const favicon = !faviconFailed ? safeFavicons[0] : undefined
  const domain = getHostname(targetUrl)

  const isVideo = Boolean(mediaType?.toLowerCase().startsWith('video')) || isVideoDomain(targetUrl)

  let Icon = Globe
  if (isVideo) {
    Icon = Video
  } else if (mediaType === 'image') {
    Icon = ImageIcon
  } else if (mediaType === 'article') {
    Icon = FileText
  }

  const hasRenderableSummary = Boolean(title || description || image || siteName)
  if (!hasRenderableSummary) {
    return null
  }

  const displayLabel = title || siteName || domain
  const externalAriaLabel = t('linkPreviewOpenAria', {
    title: displayLabel,
    domain,
    defaultValue: `Mở liên kết ${displayLabel} (${domain}) trong tab mới`,
  })

  return (
    <a
      href={targetUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={externalAriaLabel}
      onClick={() => markFeatureInteracted('linkPreview')}
      className={`link-preview-card ${isVideo ? 'layout-vertical' : 'layout-horizontal'}`}
    >
      {image && (
        <div className="link-preview-image-container">
          <img
            src={image}
            alt={title ? '' : t('linkPreviewImageAlt', { domain, defaultValue: `Ảnh xem trước từ ${domain}` })}
            className="link-preview-image"
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImageIndex((prev) => prev + 1)}
          />
          {isVideo && (
            <div className="link-preview-play-icon" aria-hidden="true">
              <PlayIcon />
            </div>
          )}
        </div>
      )}
      <div className="link-preview-content">
        {title && (
          <div className="link-preview-title" title={title}>
            {title}
          </div>
        )}
        {description && (
          <div className="link-preview-desc" title={description}>
            {description}
          </div>
        )}
        <div className="link-preview-footer">
          {favicon ? (
            <img
              src={favicon}
              alt=""
              className="link-preview-favicon"
              referrerPolicy="no-referrer"
              onError={() => setFaviconFailed(true)}
            />
          ) : (
            <Icon size={14} className="link-preview-icon" aria-hidden="true" />
          )}
          <span className="link-preview-domain">{siteName || domain}</span>
        </div>
      </div>
    </a>
  )
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" width="24" height="24" style={{ color: 'white', opacity: 0.9 }} aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  )
}
