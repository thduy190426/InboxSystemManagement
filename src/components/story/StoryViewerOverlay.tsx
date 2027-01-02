import '../../styles/story.css'
import '../../styles/story/studio-creator.css'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import {
  X,
  ChevronLeft,
  ChevronRight,
  Heart,
  Eye,
  Flag,
  Star,
  Volume2,
  VolumeX,
  Bookmark,
  Loader2,
  AlertCircle,
  Check,
  Trash2,
} from 'lucide-react'
import type { UserStoryGroup } from '../../types'
import { AvatarFallback } from '../ui/AvatarFallback'
import { ContentReportModal } from '../ui/ContentReportModal'
import { storyApi } from '../../services/api/storyApi'
import { toast } from 'sonner'
import { StoryReactionSelector } from './StoryReactionSelector'
import { StoryViewerDrawer } from './StoryViewerDrawer'
import {
  InteractivePollWidget,
  InteractiveSliderWidget,
  InteractiveCountdownWidget,
} from './StoryInteractiveWidgets'
import { useStoryPlayback } from '../../hooks/story/useStoryPlayback'

type StoryViewerOverlayProps = {
  initialGroup: UserStoryGroup
  allGroups: UserStoryGroup[]
  onClose: () => void
  onReply?: (userId: string | number, text: string, storyId?: string) => void
  onStoryDeleted?: (storyId: string) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
  isClosing?: boolean
}

export function StoryViewerOverlay({
  initialGroup,
  allGroups,
  onClose,
  onReply,
  onStoryDeleted,
  pushToast,
  isClosing,
}: StoryViewerOverlayProps) {
  const {
    t,
    i18n,
    mounted,
    currentGroup,
    safeItemIndex,
    currentItem,
    isAuthor,
    isExpired,
    currentReaction,
    displayViewsCount,
    storyMetadata,
    currentFilterClass,
    progress,
    setIsPaused,
    isMediaBuffering,
    setIsMediaBuffering,
    mediaError,
    setMediaError,
    setMediaDurationMs,
    replyText,
    setReplyText,
    showReactions,
    setShowReactions,
    isDrawerOpen,
    setIsDrawerOpen,
    showDeleteConfirm,
    setShowDeleteConfirm,
    isDeleting,
    isMuted,
    setIsMuted,
    showHighlightPicker,
    setShowHighlightPicker,
    myHighlights,
    loadingHighlights,
    addingHighlightId,
    imgRef,
    videoRef,
    activeProgressFillRef,
    handleNext,
    handlePrev,
    handlePointerDown,
    handlePointerUp,
    handlePointerCancel,
    handleMediaAreaClick,
    handleReact,
    handleSendReply,
    handleDeleteStory,
    handleOpenHighlightPicker,
    handleAddCurrentToHighlight,
  } = useStoryPlayback({
    initialGroup,
    allGroups,
    onClose,
    onReply,
    onStoryDeleted,
    pushToast,
    isClosing,
  })

  const [showReportModal, setShowReportModal] = useState(false)

  if (!currentItem || !mounted || typeof document === 'undefined') return null

  const isCloseFriendStory = currentItem.is_close_friend || currentItem.privacy === 'close_friends'

  return createPortal(
    <div
      className={`story-viewer-overlay ${isClosing ? 'is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('storyViewerLabel', { defaultValue: 'Trình xem Story' })}
    >
      <div className="story-viewer-backdrop" onClick={onClose} />

      <button
        className="story-nav-btn prev"
        onClick={handlePrev}
        type="button"
        title={t('prevStory', { defaultValue: 'Quay lại' })}
        aria-label={t('prevStory', { defaultValue: 'Quay lại' })}
      >
        <ChevronLeft size={32} />
      </button>

      <div className="story-viewer-content">
        <div className="story-progress-container">
          {currentGroup.items.map((item, idx) => (
            <div key={item.id} className="story-progress-bar">
              <div
                ref={idx === safeItemIndex ? activeProgressFillRef : undefined}
                className="story-progress-fill"
                style={{
                  transform: `scaleX(${idx < safeItemIndex ? 1 : idx === safeItemIndex ? Math.min(1, Math.max(0, progress / 100)) : 0})`,
                  background: isCloseFriendStory ? '#10b981' : '#ffffff',
                }}
              />
            </div>
          ))}
        </div>

        <header className="story-viewer-header">
          <div className="story-user-info">
            <AvatarFallback name={currentGroup.full_name} src={currentGroup.avatar_url} />
            <div className="story-meta">
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <strong>{currentGroup.display_name || currentGroup.full_name}</strong>
                {isCloseFriendStory && (
                  <span style={{ color: '#10b981', display: 'inline-flex', alignItems: 'center', gap: '2px', fontSize: '0.78rem', fontWeight: 600 }}>
                    <Star size={12} fill="#10b981" />
                    <span>{t('closeFriends')}</span>
                  </span>
                )}
              </div>
              <small>
                {new Date(currentItem.created_at).toLocaleTimeString(i18n.language || undefined, {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                {(() => {
                  if (!currentItem.expires_at) return null
                  const remainingMs = new Date(currentItem.expires_at).getTime() - Date.now()
                  if (remainingMs <= 0) {
                    return ` • ${t('expiredBadge', { defaultValue: 'Đã hết hạn' })}`
                  }
                  if (isAuthor || currentItem.media_type === 'video') {
                    const hours = Math.floor(remainingMs / (60 * 60 * 1000))
                    if (hours >= 1) {
                      return ` • ${t('expiresInHours', { hours, defaultValue: `Còn ${hours}g` })}`
                    }
                    const minutes = Math.max(1, Math.ceil(remainingMs / (60 * 1000)))
                    return ` • ${t('expiresInMinutes', { minutes, defaultValue: `Còn ${minutes}p` })}`
                  }
                  return null
                })()}
              </small>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', position: 'relative' }}>
            {isAuthor && (
              <>
                <button
                  className="story-action-icon-btn"
                  onClick={handleOpenHighlightPicker}
                  type="button"
                  style={{ color: '#fff' }}
                  title={t('addToHighlight', { defaultValue: 'Thêm vào Tin nổi bật' })}
                  aria-label={t('addToHighlight', { defaultValue: 'Thêm vào Tin nổi bật' })}
                >
                  <Bookmark size={19} />
                </button>
                <button
                  className="story-action-icon-btn story-viewer-delete-btn"
                  onClick={() => {
                    setShowHighlightPicker(false)
                    setShowDeleteConfirm(true)
                  }}
                  type="button"
                  title={t('removeStory', { defaultValue: 'Gỡ tin' })}
                  aria-label={t('removeStory', { defaultValue: 'Gỡ tin' })}
                >
                  <Trash2 size={18} />
                </button>
              </>
            )}
            {!isAuthor && (
              <button
                className="story-action-icon-btn"
                onClick={() => {
                  setIsPaused(true)
                  setShowReportModal(true)
                }}
                type="button"
                style={{ color: '#fff' }}
                title={t('reportStory', { defaultValue: 'Báo cáo tin' })}
                aria-label={t('reportStory', { defaultValue: 'Báo cáo tin' })}
              >
                <Flag size={18} />
              </button>
            )}
            {(currentItem.media_type === 'video' || storyMetadata?.music) && (
              <button
                className="story-action-icon-btn"
                onClick={() => setIsMuted(prev => !prev)}
                type="button"
                style={{ color: '#fff' }}
                title={isMuted ? t('unmuteAudio', { defaultValue: 'Bật âm thanh' }) : t('muteAudio', { defaultValue: 'Tắt âm thanh' })}
                aria-label={isMuted ? t('unmuteAudio', { defaultValue: 'Bật âm thanh' }) : t('muteAudio', { defaultValue: 'Tắt âm thanh' })}
              >
                {isMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
              </button>
            )}
            <button
              className="story-close-btn"
              onClick={onClose}
              type="button"
              aria-label={t('close', { defaultValue: 'Đóng' })}
            >
              <X size={24} />
            </button>

            {showHighlightPicker && (
              <div
                className="story-highlight-quick-popover"
                onClick={e => e.stopPropagation()}
                onPointerDown={e => e.stopPropagation()}
              >
                <div className="story-highlight-quick-title">
                  {t('addToHighlight', { defaultValue: 'Thêm vào Tin nổi bật' })}
                </div>
                {loadingHighlights ? (
                  <div style={{ padding: '12px', textAlign: 'center', fontSize: '0.8rem' }}>
                    <Loader2 size={16} className="animate-spin" style={{ margin: '0 auto' }} />
                  </div>
                ) : myHighlights.length === 0 ? (
                  <div style={{ padding: '10px', fontSize: '0.8rem', opacity: 0.75 }}>
                    {t('noHighlightsYet', { defaultValue: 'Bạn chưa có Tin nổi bật nào. Hãy tạo trong trang Hồ sơ.' })}
                  </div>
                ) : (
                  <div className="story-highlight-quick-list">
                    {myHighlights.map(hl => (
                      <button
                        key={hl.id}
                        type="button"
                        className="story-highlight-quick-item"
                        disabled={addingHighlightId === hl.id}
                        onClick={() => handleAddCurrentToHighlight(hl.id)}
                      >
                        <span>{hl.title}</span>
                        {addingHighlightId === hl.id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Check size={14} style={{ opacity: 0.7 }} />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <div
          className="story-media-container"
          onClick={handleMediaAreaClick}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          title={t('holdToPause')}
        >
          {mediaError ? (
            <div className="story-media-error-fallback">
              <AlertCircle size={36} color="#f59e0b" />
              <p>{t('mediaLoadError', { defaultValue: 'Không thể tải nội dung Story này.' })}</p>
            </div>
          ) : currentItem.media_type === 'video' ? (
            <video
              key={currentItem.id}
              ref={videoRef}
              src={currentItem.media_url}
              autoPlay
              playsInline
              muted={isMuted}
              className={`story-media ${currentFilterClass}`}
              onLoadedMetadata={e => {
                const dur = e.currentTarget.duration
                if (Number.isFinite(dur) && dur > 0) {
                  setMediaDurationMs(dur * 1000)
                }
                setIsMediaBuffering(false)
              }}
              onCanPlay={() => setIsMediaBuffering(false)}
              onWaiting={() => setIsMediaBuffering(true)}
              onEnded={handleNext}
              onError={() => {
                setIsMediaBuffering(false)
                setMediaError(true)
              }}
            />
          ) : (
            <img
              ref={imgRef}
              key={currentItem.id}
              src={currentItem.media_url}
              alt="Story"
              className={`story-media ${currentFilterClass}`}
              onLoad={() => setIsMediaBuffering(false)}
              onError={() => {
                setIsMediaBuffering(false)
                setMediaError(true)
              }}
            />
          )}

          {isMediaBuffering && !mediaError && (
            <div className="story-media-loading-indicator">
              <Loader2 size={28} className="animate-spin" color="#ffffff" />
            </div>
          )}

          {storyMetadata?.music && (
            <div className="story-viewer-music-badge">
              {storyMetadata.music.artworkUrl ? (
                <img src={storyMetadata.music.artworkUrl} alt="" className="story-music-badge-art" />
              ) : (
                <div className="story-spinning-disc" />
              )}
              <span>
                {storyMetadata.music.title}
                {storyMetadata.music.artist ? ` · ${storyMetadata.music.artist}` : ''}
              </span>
            </div>
          )}

          {storyMetadata ? (
            <>
              {storyMetadata.overlays?.map(item => {
                let background = 'transparent'
                let color = item.color || '#fff'

                if (item.bgColor === 'box') {
                  background = 'rgba(0, 0, 0, 0.65)'
                  if (item.color === '#000000') background = 'rgba(255, 255, 255, 0.75)'
                } else if (item.bgColor === 'solid') {
                  background = item.color || '#fff'
                  color = item.color === '#000000' ? '#fff' : '#000'
                }

                const scale = item.scale ?? 1
                const rotation = item.rotation ?? 0

                return (
                  <div
                    key={item.id}
                    className="story-studio-overlay-item"
                    style={{
                      left: `${item.x}%`,
                      top: `${item.y}%`,
                      transform: `translate(-50%, -50%) scale(${scale}) rotate(${rotation}deg)`,
                      cursor: 'default',
                    }}
                  >
                    {item.type === 'text' && (
                      <div
                        className={`story-text-overlay story-font-${item.font || 'modern'}`}
                        style={{ color, background }}
                      >
                        {item.text}
                      </div>
                    )}

                    {item.type === 'emoji' && (
                      <span className="story-sticker-overlay">{item.value}</span>
                    )}

                    {item.type === 'location' && (
                      <div className="story-location-tag">
                        <span style={{ color: '#ef4444' }}>📍</span>
                        <span>{item.text}</span>
                      </div>
                    )}

                    {item.type === 'hashtag' && (
                      <button
                        type="button"
                        className="story-hashtag-tag"
                        style={{ pointerEvents: 'auto', cursor: 'pointer', border: 'none' }}
                        onClick={(e) => {
                          e.stopPropagation()
                          const tag = String(item.text || '').trim()
                          if (!tag) return
                          onClose()
                          const targetUrl = `/search?q=${encodeURIComponent(tag)}&tab=posts`
                          window.history.pushState(null, '', targetUrl)
                          window.dispatchEvent(new PopStateEvent('popstate'))
                        }}
                      >
                        <span>{item.text}</span>
                      </button>
                    )}

                    {item.type === 'mention' && (
                      <button
                        type="button"
                        className="story-mention-tag"
                        style={{ pointerEvents: 'auto', cursor: 'pointer', border: 'none' }}
                        onClick={(e) => {
                          e.stopPropagation()
                          const slug = String(
                            item.mentionHandle || item.mentionUserId || item.text || '',
                          )
                            .trim()
                            .replace(/^@+/, '')
                          if (!slug) return
                          onClose()
                          const targetUrl = `/profile/${encodeURIComponent(slug)}`
                          window.history.pushState(null, '', targetUrl)
                          window.dispatchEvent(new PopStateEvent('popstate'))
                        }}
                      >
                        <span>{item.text}</span>
                      </button>
                    )}

                    {item.type === 'poll' && item.pollData && (
                      <InteractivePollWidget
                        storyId={currentItem.id}
                        overlayId={item.id}
                        pollData={item.pollData}
                        disabled={isExpired}
                      />
                    )}

                    {item.type === 'slider' && item.sliderData && (
                      <InteractiveSliderWidget
                        storyId={currentItem.id}
                        overlayId={item.id}
                        sliderData={item.sliderData}
                        disabled={isExpired}
                      />
                    )}

                    {item.type === 'countdown' && item.countdownData && (
                      <InteractiveCountdownWidget countdownData={item.countdownData} />
                    )}
                  </div>
                )
              })}
              {storyMetadata.caption && (
                <div className="story-text-overlay">{storyMetadata.caption}</div>
              )}
            </>
          ) : (
            currentItem.text_content && (
              <div className="story-text-overlay">{currentItem.text_content}</div>
            )
          )}
        </div>

        {isAuthor && (
          <button
            type="button"
            className="story-viewers-btn"
            onClick={() => setIsDrawerOpen(true)}
          >
            <Eye size={18} />
            <span>{displayViewsCount} {t('viewers')}</span>
          </button>
        )}

        {!isAuthor && (
          <footer className="story-viewer-footer">
            <input
              type="text"
              className="story-reply-input"
              placeholder={t('replyPlaceholder')}
              value={replyText}
              onChange={e => setReplyText(e.target.value)}
              onFocus={() => setIsPaused(true)}
              onBlur={() => setIsPaused(false)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  e.stopPropagation()
                  handleSendReply()
                }
              }}
              onClick={e => e.stopPropagation()}
            />

            {!isExpired && (
              <div
                className="story-reaction-wrapper"
                onClick={e => e.stopPropagation()}
                onMouseLeave={() => setShowReactions(false)}
              >
                <StoryReactionSelector
                  isOpen={showReactions}
                  currentReaction={currentReaction}
                  onReact={handleReact}
                />

                <button
                  type="button"
                  className="story-reaction-btn"
                  onMouseEnter={() => setShowReactions(true)}
                  onClick={() => {
                    const isTouchOnly =
                      typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches
                    if (isTouchOnly) {
                      setShowReactions(prev => !prev)
                      return
                    }
                    if (currentReaction) {
                      handleReact(currentReaction)
                    } else {
                      handleReact('❤️')
                    }
                  }}
                  style={{
                    fontSize: currentReaction ? '24px' : 'inherit',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: currentReaction ? 'inherit' : '#ffffff',
                  }}
                  title={
                    currentReaction
                      ? t('removeReaction', { defaultValue: 'Gỡ cảm xúc' })
                      : t('sendReaction', { defaultValue: 'Thả cảm xúc' })
                  }
                  aria-label={
                    currentReaction
                      ? t('removeReaction', { defaultValue: 'Gỡ cảm xúc' })
                      : t('sendReaction', { defaultValue: 'Thả cảm xúc' })
                  }
                >
                  {currentReaction ? <span>{currentReaction}</span> : <Heart size={24} />}
                </button>
              </div>
            )}
          </footer>
        )}
      </div>

      <button
        className="story-nav-btn next"
        onClick={handleNext}
        type="button"
        title={t('nextStory', { defaultValue: 'Tiếp theo' })}
        aria-label={t('nextStory', { defaultValue: 'Tiếp theo' })}
      >
        <ChevronRight size={32} />
      </button>

      {isAuthor && (
        <StoryViewerDrawer
          storyId={currentItem.id}
          isOpen={isDrawerOpen}
          onClose={() => setIsDrawerOpen(false)}
          onDelete={handleDeleteStory}
          isDeleting={isDeleting}
        />
      )}

      {isAuthor && showDeleteConfirm && (
        <div
          className="story-delete-confirm-backdrop"
          role="presentation"
          onClick={e => {
            e.stopPropagation()
            if (!isDeleting) setShowDeleteConfirm(false)
          }}
        >
          <div
            className="story-delete-confirm-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="story-delete-confirm-title"
            onClick={e => e.stopPropagation()}
          >
            <div className="story-delete-confirm-icon">
              <Trash2 size={20} />
            </div>
            <h4 id="story-delete-confirm-title">
              {t('removeStory', { defaultValue: 'Gỡ tin' })}
            </h4>
            <p>{t('deleteStoryConfirm')}</p>
            <div className="story-delete-confirm-actions">
              <button
                type="button"
                className="cp-btn cp-btn--ghost"
                data-modal-close="true"
                disabled={isDeleting}
                onClick={() => setShowDeleteConfirm(false)}
              >
                {t('cancel', { defaultValue: 'Hủy' })}
              </button>
              <button
                type="button"
                className="drawer-delete-btn"
                data-modal-confirm="true"
                disabled={isDeleting}
                onClick={handleDeleteStory}
              >
                {isDeleting ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                <span>{t('removeStory', { defaultValue: 'Gỡ tin' })}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      <ContentReportModal
        isOpen={showReportModal}
        targetType="story"
        onClose={() => {
          setShowReportModal(false)
          setIsPaused(false)
        }}
        onSubmit={async (reason) => {
          try {
            const res = await storyApi.reportStory(currentItem.id, reason)
            const msg = res.message || t('reportStorySent', { defaultValue: 'Đã gửi báo cáo tin thành công' })
            if (pushToast) pushToast(msg, 'info')
            else toast.success(msg)
          } catch (err) {
            const errMsg =
              err instanceof Error
                ? err.message
                : t('reportStoryFailed', { defaultValue: 'Không thể gửi báo cáo tin' })
            if (pushToast) pushToast(errMsg, 'error')
            else toast.error(errMsg)
            throw err
          }
        }}
      />
    </div>,
    document.body,
  )
}
