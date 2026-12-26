import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Play, Image as ImageIcon, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Message } from '../../types'

type StoryReplyCardProps = {
  message: Message
}

export function StoryReplyCard({ message }: StoryReplyCardProps) {
  const { t } = useTranslation('story')
  const [showPreviewModal, setShowPreviewModal] = useState(false)
  const [mediaBroken, setMediaBroken] = useState(false)

  useEffect(() => {
    if (!showPreviewModal) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPreviewModal(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showPreviewModal])

  let metadata: any = null
  try {
    if (typeof (message as any).metadata === 'string') {
      metadata = JSON.parse((message as any).metadata)
    } else if ((message as any).metadata) {
      metadata = (message as any).metadata
    }
  } catch {
    metadata = null
  }

  if (!metadata || metadata.type !== 'story_reply') {
    return null
  }

  const { storyMediaUrl, storyMediaType, storyTextContent, reaction, storyExpiresAt } = metadata
  const isExpired = storyExpiresAt ? new Date(storyExpiresAt).getTime() <= Date.now() : false
  const canOpenPreview = Boolean(storyMediaUrl && !mediaBroken)

  return (
    <>
      <div
        className="story-reply-card"
        role={canOpenPreview ? 'button' : undefined}
        tabIndex={canOpenPreview ? 0 : undefined}
        onClick={() => canOpenPreview && setShowPreviewModal(true)}
        onKeyDown={(e) => {
          if (!canOpenPreview) return
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setShowPreviewModal(true)
          }
        }}
        title={canOpenPreview ? t('viewOriginalStory') : t('storyExpired')}
        style={{ cursor: canOpenPreview ? 'pointer' : 'default' }}
      >
        {storyMediaUrl && !mediaBroken && (
          <div style={{ position: 'relative', width: '44px', height: '58px', flexShrink: 0 }}>
            {storyMediaType === 'video' ? (
              <>
                <video
                  src={storyMediaUrl}
                  className="story-reply-thumb"
                  muted
                  playsInline
                  onError={() => setMediaBroken(true)}
                />
                <span style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'rgba(0,0,0,0.3)',
                  borderRadius: '6px',
                  color: '#fff',
                }}>
                  <Play size={16} fill="#fff" />
                </span>
              </>
            ) : (
              <img
                src={storyMediaUrl}
                alt="Story thumbnail"
                className="story-reply-thumb"
                loading="lazy"
                decoding="async"
                onError={() => setMediaBroken(true)}
              />
            )}
          </div>
        )}

        <div className="story-reply-info">
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {storyMediaType === 'video' ? <Play size={12} color="var(--primary)" /> : <ImageIcon size={12} color="var(--primary)" />}
            <span className="story-reply-title">
              {reaction ? t('reactedToStory') : t('repliedToStory')}
            </span>
            {reaction && (
              <span style={{ fontSize: '16px', lineHeight: 1 }}>{reaction}</span>
            )}
          </div>

          {storyTextContent && (
            <span className="story-reply-snippet">
              "{storyTextContent}"
            </span>
          )}

          {(isExpired || mediaBroken) && (
            <span style={{ fontSize: '0.72rem', opacity: 0.72 }}>
              {t('storyExpired')}
            </span>
          )}
        </div>
      </div>

      {showPreviewModal && storyMediaUrl && typeof document !== 'undefined' && createPortal(
        <div
          className="story-viewer-overlay"
          onClick={() => setShowPreviewModal(false)}
          style={{ zIndex: 10005 }}
          role="dialog"
          aria-modal="true"
          aria-label={t('viewOriginalStory')}
        >
          <div className="story-viewer-backdrop" />
          <button
            type="button"
            className="story-close-btn"
            onClick={() => setShowPreviewModal(false)}
            style={{ position: 'absolute', top: '20px', right: '20px', zIndex: 20, color: '#fff' }}
            aria-label={t('close', { defaultValue: 'Đóng' })}
          >
            <X size={28} />
          </button>
          <div
            className="story-viewer-content"
            onClick={e => e.stopPropagation()}
            style={{ height: '80vh', maxWidth: '420px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            {storyMediaType === 'video' ? (
              <video src={storyMediaUrl} controls autoPlay playsInline className="story-media" />
            ) : (
              <img src={storyMediaUrl} alt="Story Preview" className="story-media" loading="lazy" decoding="async" />
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
