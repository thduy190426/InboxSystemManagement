import { useState, useRef, useEffect } from 'react'
import {
  X,
  Type,
  Smile,
  Music,
  Sliders,
  Eye,
  Trash2,
  Send,
  Globe,
  Users,
  Star,
  Lock,
  ChevronDown,
  Undo2,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Clock,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { StoryFilterSelector, STORY_FILTERS } from './StoryFilterSelector'
import { StoryMusicPicker } from './StoryMusicPicker'
import type { StoryMusicTrack } from './StoryMusicPicker'
import { StoryStickerPicker } from './StoryStickerPicker'
import type { StoryOverlayItem } from './StoryStickerPicker'
import {
  InteractivePollWidget,
  InteractiveSliderWidget,
  InteractiveCountdownWidget,
} from './StoryInteractiveWidgets'

export interface StoryStudioMetadata {
  version: 2
  caption?: string
  filter: string
  music: StoryMusicTrack | null
  overlays: StoryOverlayItem[]
}

interface StoryStudioEditorProps {
  mediaFile: File
  initialPrivacy?: 'public' | 'friends' | 'close_friends' | 'only_me'
  onPublish: (metadata: StoryStudioMetadata, privacy: 'public' | 'friends' | 'close_friends' | 'only_me') => void
  onClose: () => void
}

const TEXT_COLORS = [
  '#ffffff',
  '#000000',
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
]

const FONT_OPTIONS = [
  { id: 'modern', labelKey: 'fontModern', defaultLabel: 'Hiện đại', class: 'story-font-modern' },
  { id: 'handwritten', labelKey: 'fontHandwritten', defaultLabel: 'Viết tay', class: 'story-font-handwritten' },
  { id: 'impact', labelKey: 'fontImpact', defaultLabel: 'Nổi bật', class: 'story-font-impact' },
  { id: 'typewriter', labelKey: 'fontTypewriter', defaultLabel: 'Máy chữ', class: 'story-font-typewriter' },
]

export function StoryStudioEditor({
  mediaFile,
  initialPrivacy = 'friends',
  onPublish,
  onClose,
}: StoryStudioEditorProps) {
  const { t } = useTranslation('story')

  const [mediaUrl, setMediaUrl] = useState<string>('')
  const isVideo = mediaFile.type.startsWith('video/')

  
  const [selectedFilter, setSelectedFilter] = useState('normal')
  const [selectedMusic, setSelectedMusic] = useState<StoryMusicTrack | null>(null)
  const [overlays, setOverlays] = useState<StoryOverlayItem[]>([])
  const [undoStack, setUndoStack] = useState<StoryOverlayItem[][]>([])
  const [activeOverlayId, setActiveOverlayId] = useState<string | null>(null)
  const [privacy, setPrivacy] = useState<'public' | 'friends' | 'close_friends' | 'only_me'>(initialPrivacy)
  const [showPrivacyDropdown, setShowPrivacyDropdown] = useState(false)

  const [activeDrawer, setActiveDrawer] = useState<'none' | 'text' | 'stickers' | 'music' | 'filters' | 'preview'>('none')
  const [openTrimmerDirectly, setOpenTrimmerDirectly] = useState(false)

  const [textDraft, setTextDraft] = useState('')
  const [textColor, setTextColor] = useState('#ffffff')
  const [textBgStyle, setTextBgStyle] = useState<'none' | 'box' | 'solid'>('box')
  const [textFont, setTextFont] = useState('modern')
  const [editingOverlayId, setEditingOverlayId] = useState<string | null>(null)

  const canvasRef = useRef<HTMLDivElement>(null)
  const [draggingOverlayId, setDraggingOverlayId] = useState<string | null>(null)
  const [isOverTrash, setIsOverTrash] = useState(false)
  const dragStartPosRef = useRef<{ clientX: number; clientY: number; itemX: number; itemY: number } | null>(null)
  const dragMovedRef = useRef(false)
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null)
  const createdBlobUrlsRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    setPrivacy(initialPrivacy)
  }, [initialPrivacy])

  useEffect(() => {
    const url = selectedMusic?.url
    if (url && url.startsWith('blob:')) {
      createdBlobUrlsRef.current.add(url)
    }
  }, [selectedMusic?.url])

  useEffect(() => {
    const blobSet = createdBlobUrlsRef.current
    return () => {
      blobSet.forEach((u) => URL.revokeObjectURL(u))
      blobSet.clear()
    }
  }, [])

  useEffect(() => {
    const url = URL.createObjectURL(mediaFile)
    setMediaUrl(url)
    return () => {
      URL.revokeObjectURL(url)
      if (audioPreviewRef.current) {
        audioPreviewRef.current.pause()
        audioPreviewRef.current.src = ''
      }
    }
  }, [mediaFile])

  useEffect(() => {
    const audio = audioPreviewRef.current
    if (activeDrawer !== 'preview' || !selectedMusic) {
      if (audio) {
        audio.pause()
      }
      return
    }

    const activeAudio = audio || new Audio()
    if (!audioPreviewRef.current) {
      audioPreviewRef.current = activeAudio
    }

    const startTime = typeof selectedMusic.startTime === 'number' && selectedMusic.startTime >= 0 ? selectedMusic.startTime : 0
    const clipDuration = typeof selectedMusic.duration === 'number' && selectedMusic.duration > 0 ? selectedMusic.duration : 0
    const endTime = clipDuration > 0 ? startTime + clipDuration : 0

    activeAudio.loop = endTime <= 0
    activeAudio.src = selectedMusic.url

    const seekAndPlay = () => {
      if (startTime > 0 && Number.isFinite(activeAudio.duration) && activeAudio.duration > startTime) {
        activeAudio.currentTime = startTime
      }
      activeAudio.play().catch(e => console.warn('Preview audio play error:', e))
    }

    const handleLoadedMetadata = () => {
      if (startTime > 0 && Number.isFinite(activeAudio.duration) && activeAudio.duration > startTime) {
        activeAudio.currentTime = startTime
      }
    }

    const handleTimeUpdate = () => {
      if (endTime > 0 && activeAudio.currentTime >= endTime - 0.08) {
        activeAudio.currentTime = startTime
      }
    }

    activeAudio.addEventListener('loadedmetadata', handleLoadedMetadata)
    activeAudio.addEventListener('timeupdate', handleTimeUpdate)

    if (activeAudio.readyState >= 1) {
      seekAndPlay()
    } else {
      activeAudio.play().catch(e => console.warn('Preview audio play error:', e))
    }

    return () => {
      activeAudio.removeEventListener('loadedmetadata', handleLoadedMetadata)
      activeAudio.removeEventListener('timeupdate', handleTimeUpdate)
      activeAudio.pause()
    }
  }, [activeDrawer, selectedMusic])

  const pushUndoSnapshot = (snapshot: StoryOverlayItem[]) => {
    setUndoStack(prev => [...prev.slice(-14), snapshot])
  }

  const handleUndo = () => {
    setUndoStack(prev => {
      if (prev.length === 0) return prev
      const previous = prev[prev.length - 1]
      setOverlays(previous)
      setActiveOverlayId(null)
      return prev.slice(0, -1)
    })
  }

  const currentFilterClass =
    STORY_FILTERS.find(f => f.id === selectedFilter)?.className || 'story-filter-normal'

  const handleAddOverlay = (newItem: StoryOverlayItem) => {
    pushUndoSnapshot(overlays)
    setOverlays(prev => [...prev, newItem])
    setActiveOverlayId(newItem.id)
  }

  
  const handleOpenTextEditor = (existingItem?: StoryOverlayItem) => {
    if (existingItem) {
      setEditingOverlayId(existingItem.id)
      setTextDraft(existingItem.text || '')
      setTextColor(existingItem.color || '#ffffff')
      setTextBgStyle((existingItem.bgColor as any) || 'box')
      setTextFont(existingItem.font || 'modern')
    } else {
      setEditingOverlayId(null)
      setTextDraft('')
      setTextColor('#ffffff')
      setTextBgStyle('box')
      setTextFont('modern')
    }
    setActiveDrawer('text')
  }

  
  const handleSaveTextOverlay = () => {
    const trimmed = textDraft.trim()
    if (!trimmed) {
      if (editingOverlayId) {
        pushUndoSnapshot(overlays)
        setOverlays(prev => prev.filter(item => item.id !== editingOverlayId))
      }
      setActiveDrawer('none')
      return
    }

    pushUndoSnapshot(overlays)
    if (editingOverlayId) {
      setOverlays(prev =>
        prev.map(item =>
          item.id === editingOverlayId
            ? {
                ...item,
                text: trimmed,
                color: textColor,
                bgColor: textBgStyle,
                font: textFont,
              }
            : item
        )
      )
    } else {
      const newItem: StoryOverlayItem = {
        id: `overlay-text-${Date.now()}`,
        type: 'text',
        text: trimmed,
        color: textColor,
        bgColor: textBgStyle,
        font: textFont,
        x: 50,
        y: 40,
        scale: 1,
      }
      setOverlays(prev => [...prev, newItem])
      setActiveOverlayId(newItem.id)
    }
    setActiveDrawer('none')
  }

  
  const handleDeleteOverlay = (id: string) => {
    pushUndoSnapshot(overlays)
    setOverlays(prev => prev.filter(item => item.id !== id))
    if (activeOverlayId === id) setActiveOverlayId(null)
  }

  const handleAdjustOverlay = (id: string, delta: { scaleDelta?: number; rotateDelta?: number }) => {
    pushUndoSnapshot(overlays)
    setOverlays(prev =>
      prev.map(item => {
        if (item.id !== id) return item
        const nextScale = Math.max(0.5, Math.min(2.2, Number(((item.scale ?? 1) + (delta.scaleDelta ?? 0)).toFixed(2))))
        const nextRot = ((item.rotation ?? 0) + (delta.rotateDelta ?? 0)) % 360
        return { ...item, scale: nextScale, rotation: nextRot }
      }),
    )
  }

  const handlePointerDown = (e: React.PointerEvent, item: StoryOverlayItem) => {
    e.stopPropagation()
    setActiveOverlayId(item.id)
    setDraggingOverlayId(item.id)
    dragMovedRef.current = false
    dragStartPosRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      itemX: item.x,
      itemY: item.y,
    }
    try {
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    } catch {
      // ignore if synthetic pointer
    }
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingOverlayId || !dragStartPosRef.current || !canvasRef.current) return
    const rect = canvasRef.current.getBoundingClientRect()
    const pxDist = Math.hypot(
      e.clientX - dragStartPosRef.current.clientX,
      e.clientY - dragStartPosRef.current.clientY,
    )
    if (pxDist > 4) {
      dragMovedRef.current = true
    }

    const deltaX = ((e.clientX - dragStartPosRef.current.clientX) / rect.width) * 100
    const deltaY = ((e.clientY - dragStartPosRef.current.clientY) / rect.height) * 100

    const newX = Math.max(5, Math.min(95, dragStartPosRef.current.itemX + deltaX))
    const newY = Math.max(5, Math.min(95, dragStartPosRef.current.itemY + deltaY))

    setOverlays(prev =>
      prev.map(item => (item.id === draggingOverlayId ? { ...item, x: newX, y: newY } : item))
    )

    setIsOverTrash(newY > 82)
  }

  const handlePointerUp = () => {
    if (!draggingOverlayId) return

    if (isOverTrash) {
      handleDeleteOverlay(draggingOverlayId)
    }

    setDraggingOverlayId(null)
    setIsOverTrash(false)
    dragStartPosRef.current = null
  }

  
  const handlePublishClick = () => {
    const metadata: StoryStudioMetadata = {
      version: 2,
      caption: '',
      filter: selectedFilter,
      music: selectedMusic,
      overlays,
    }
    onPublish(metadata, privacy)
  }

  
  const renderTextOverlayStyle = (item: StoryOverlayItem) => {
    let background = 'transparent'
    let color = item.color || '#fff'

    if (item.bgColor === 'box') {
      background = 'rgba(0, 0, 0, 0.65)'
      if (item.color === '#000000') {
        background = 'rgba(255, 255, 255, 0.75)'
      }
    } else if (item.bgColor === 'solid') {
      background = item.color || '#fff'
      color = item.color === '#000000' ? '#fff' : '#000'
    }

    return {
      color,
      background,
    }
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (event.key === 'Escape' && activeDrawer !== 'none') {
        event.preventDefault()
        setActiveDrawer('none')
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [activeDrawer])

  return (
    <div
      className="story-studio-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t('createStory', { defaultValue: 'Chỉnh sửa Story' })}
    >
      <div className="story-studio-container">
        <header className="story-studio-top-toolbar">
          <button
            type="button"
            className="story-camera-circle-btn"
            data-modal-close="true"
            style={{ width: '38px', height: '38px' }}
            onClick={onClose}
            title={t('closeCancel', { defaultValue: 'Đóng / Hủy' })}
          >
            <X size={20} />
          </button>

          <div className="story-studio-tools-group">
            <button
              type="button"
              className={`story-studio-tool-btn ${activeDrawer === 'text' ? 'is-active' : ''}`}
              onClick={() => handleOpenTextEditor()}
              title={t('addTextTool', { defaultValue: 'Thêm văn bản' })}
            >
              <Type size={18} />
            </button>

            <button
              type="button"
              className={`story-studio-tool-btn ${activeDrawer === 'stickers' ? 'is-active' : ''}`}
              onClick={() => setActiveDrawer(d => (d === 'stickers' ? 'none' : 'stickers'))}
              title={t('stickersEmojiTool', { defaultValue: 'Nhãn dán & Emoji' })}
            >
              <Smile size={18} />
            </button>

            <button
              type="button"
              className={`story-studio-tool-btn ${selectedMusic ? 'is-active' : ''}`}
              onClick={() => setActiveDrawer(d => (d === 'music' ? 'none' : 'music'))}
              title={t('musicTool', { defaultValue: 'Nhạc nền' })}
            >
              <Music size={18} />
            </button>

            <button
              type="button"
              className={`story-studio-tool-btn ${selectedFilter !== 'normal' ? 'is-active' : ''}`}
              onClick={() => setActiveDrawer(d => (d === 'filters' ? 'none' : 'filters'))}
              title={t('colorFilterTool', { defaultValue: 'Bộ lọc màu' })}
            >
              <Sliders size={18} />
            </button>

            <button
              type="button"
              className="story-studio-tool-btn"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              title={t('undo', { defaultValue: 'Hoàn tác' })}
              aria-label={t('undo', { defaultValue: 'Hoàn tác' })}
            >
              <Undo2 size={18} />
            </button>

            <button
              type="button"
              className={`story-studio-tool-btn ${activeDrawer === 'preview' ? 'is-active' : ''}`}
              onClick={() => setActiveDrawer(d => (d === 'preview' ? 'none' : 'preview'))}
              title={t('previewStory', { defaultValue: 'Xem trước Story' })}
              aria-label={t('previewStory', { defaultValue: 'Xem trước Story' })}
            >
              <Eye size={18} />
            </button>
          </div>
        </header>

        <div
          ref={canvasRef}
          className="story-studio-canvas-area"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onClick={() => setActiveOverlayId(null)}
        >
          {isVideo ? (
            <video
              src={mediaUrl}
              autoPlay
              loop
              muted={activeDrawer !== 'preview'}
              playsInline
              className={`story-studio-media ${currentFilterClass}`}
            />
          ) : (
            <img
              src={mediaUrl}
              alt="Story draft"
              className={`story-studio-media ${currentFilterClass}`}
              decoding="async"
            />
          )}

          {selectedMusic && (
            <button
              type="button"
              className="story-viewer-music-badge story-viewer-music-badge--editable"
              onClick={(e) => {
                e.stopPropagation()
                setOpenTrimmerDirectly(true)
                setActiveDrawer('music')
              }}
              title={t('trimMusicAction', { defaultValue: 'Cắt đoạn nhạc' })}
            >
              {selectedMusic.artworkUrl ? (
                <img src={selectedMusic.artworkUrl} alt="" className="story-music-badge-art" />
              ) : (
                <div className="story-spinning-disc" />
              )}
              <span>
                {selectedMusic.title}
                {selectedMusic.artist ? ` · ${selectedMusic.artist}` : ''}
              </span>
            </button>
          )}

          {overlays.map(item => {
            const isSelected = activeOverlayId === item.id
            const scale = item.scale ?? 1
            const rotation = item.rotation ?? 0

            return (
              <div
                key={item.id}
                className={`story-studio-overlay-item ${isSelected ? 'is-selected' : ''}`}
                style={{
                  left: `${item.x}%`,
                  top: `${item.y}%`,
                  transform: `translate(-50%, -50%) scale(${scale}) rotate(${rotation}deg)`,
                }}
                onPointerDown={e => handlePointerDown(e, item)}
                onClick={e => {
                  e.stopPropagation()
                  if (dragMovedRef.current) {
                    dragMovedRef.current = false
                    return
                  }
                  if (item.type === 'text') {
                    handleOpenTextEditor(item)
                  }
                }}
              >
                {item.type === 'text' && (
                  <div
                    className={`story-text-overlay story-font-${item.font || 'modern'}`}
                    style={renderTextOverlayStyle(item)}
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
                  <div className="story-hashtag-tag">
                    <span>{item.text}</span>
                  </div>
                )}

                {item.type === 'mention' && (
                  <div className="story-mention-tag">
                    <span>{item.text}</span>
                  </div>
                )}

                {item.type === 'poll' && item.pollData && (
                  <InteractivePollWidget pollData={item.pollData} isStudioPreview={true} />
                )}

                {item.type === 'slider' && item.sliderData && (
                  <InteractiveSliderWidget sliderData={item.sliderData} isStudioPreview={true} />
                )}

                {item.type === 'countdown' && item.countdownData && (
                  <InteractiveCountdownWidget countdownData={item.countdownData} isStudioPreview={true} />
                )}
              </div>
            )
          })}

          {activeOverlayId && !draggingOverlayId && activeDrawer === 'none' && (
            <div
              className="story-overlay-transform-bar"
              onClick={e => e.stopPropagation()}
              onPointerDown={e => e.stopPropagation()}
            >
              <button
                type="button"
                className="story-studio-tool-btn"
                onClick={() => handleAdjustOverlay(activeOverlayId, { scaleDelta: -0.15 })}
                title={t('zoomOut', { defaultValue: 'Thu nhỏ' })}
                aria-label={t('zoomOut', { defaultValue: 'Thu nhỏ' })}
              >
                <ZoomOut size={15} />
              </button>
              <button
                type="button"
                className="story-studio-tool-btn"
                onClick={() => handleAdjustOverlay(activeOverlayId, { scaleDelta: 0.15 })}
                title={t('zoomIn', { defaultValue: 'Phóng to' })}
                aria-label={t('zoomIn', { defaultValue: 'Phóng to' })}
              >
                <ZoomIn size={15} />
              </button>
              <button
                type="button"
                className="story-studio-tool-btn"
                onClick={() => handleAdjustOverlay(activeOverlayId, { rotateDelta: 15 })}
                title={t('rotate', { defaultValue: 'Xoay' })}
                aria-label={t('rotate', { defaultValue: 'Xoay' })}
              >
                <RotateCw size={15} />
              </button>
              <button
                type="button"
                className="story-studio-tool-btn"
                style={{ color: '#f87171' }}
                onClick={() => handleDeleteOverlay(activeOverlayId)}
                title={t('deleteOverlay', { defaultValue: 'Xóa nhãn dán' })}
                aria-label={t('deleteOverlay', { defaultValue: 'Xóa nhãn dán' })}
              >
                <Trash2 size={15} />
              </button>
            </div>
          )}

          {draggingOverlayId && (
            <div className={`story-studio-trash-zone ${isOverTrash ? 'is-hovering' : ''}`}>
              <Trash2 size={24} />
            </div>
          )}
        </div>

        {activeDrawer === 'filters' && (
          <div style={{ position: 'absolute', bottom: '80px', left: 0, right: 0, zIndex: 40, background: 'linear-gradient(to top, rgba(0,0,0,0.95), transparent)' }}>
            <StoryFilterSelector
              selectedFilter={selectedFilter}
              onSelectFilter={setSelectedFilter}
              previewUrl={mediaUrl}
              isVideo={isVideo}
            />
          </div>
        )}

        {activeDrawer === 'music' && (
          <StoryMusicPicker
            selectedMusic={selectedMusic}
            initialTrimTrack={openTrimmerDirectly ? selectedMusic : null}
            onSelectMusic={track => setSelectedMusic(track)}
            onClose={() => {
              setOpenTrimmerDirectly(false)
              setActiveDrawer('none')
            }}
          />
        )}

        {activeDrawer === 'stickers' && (
          <StoryStickerPicker
            onAddOverlay={handleAddOverlay}
            onClose={() => setActiveDrawer('none')}
          />
        )}

        {activeDrawer === 'text' && (
          <div
            className="story-text-editor-overlay"
            role="dialog"
            aria-modal="true"
            aria-label={t('addTextTool', { defaultValue: 'Thêm văn bản' })}
          >
            <div className="story-text-editor-top">
              <button
                type="button"
                className="cp-btn cp-btn--secondary"
                style={{ padding: '6px 12px', fontSize: '0.85rem' }}
                onClick={() => {
                  const currentIndex = FONT_OPTIONS.findIndex(f => f.id === textFont)
                  const nextIndex = (currentIndex + 1) % FONT_OPTIONS.length
                  setTextFont(FONT_OPTIONS[nextIndex].id)
                }}
              >
                {(() => {
                  const activeFont = FONT_OPTIONS.find(f => f.id === textFont)
                  return activeFont ? t(activeFont.labelKey, { defaultValue: activeFont.defaultLabel }) : ''
                })()}
              </button>

              <button
                type="button"
                className="cp-btn cp-btn--secondary"
                style={{ padding: '6px 12px', fontSize: '0.85rem' }}
                onClick={() => {
                  if (textBgStyle === 'box') setTextBgStyle('solid')
                  else if (textBgStyle === 'solid') setTextBgStyle('none')
                  else setTextBgStyle('box')
                }}
              >
                {t('textBgLabel', { defaultValue: 'Nền chữ:' })}{' '}
                {textBgStyle === 'box'
                  ? t('textBgBox', { defaultValue: 'Mờ' })
                  : textBgStyle === 'solid'
                    ? t('textBgSolid', { defaultValue: 'Đặc' })
                    : t('textBgNone', { defaultValue: 'Trong suốt' })}
              </button>

              <button
                type="button"
                className="cp-btn cp-btn--primary"
                data-modal-confirm="true"
                style={{ padding: '6px 16px', fontWeight: 700 }}
                onClick={handleSaveTextOverlay}
              >
                {t('done', { defaultValue: 'Xong' })}
              </button>
            </div>

            <textarea
              className={`story-text-editor-input story-font-${textFont}`}
              style={{
                color: textBgStyle === 'solid' ? (textColor === '#000000' ? '#ffffff' : '#000000') : textColor,
                background:
                  textBgStyle === 'solid'
                    ? textColor
                    : textBgStyle === 'box'
                      ? textColor === '#000000'
                        ? 'rgba(255,255,255,0.75)'
                        : 'rgba(0,0,0,0.65)'
                      : 'transparent',
                borderRadius: '16px',
                padding: '12px 18px',
              }}
              placeholder={t('textEditorPlaceholder', { defaultValue: 'Nhập nội dung văn bản' })}
              value={textDraft}
              onChange={e => setTextDraft(e.target.value)}
              autoFocus
              rows={3}
            />

            <div className="story-text-editor-bottom">
              <div className="story-color-palette">
                {TEXT_COLORS.map(color => (
                  <button
                    key={color}
                    type="button"
                    className={`story-color-dot ${textColor === color ? 'is-active' : ''}`}
                    style={{ backgroundColor: color }}
                    onClick={() => setTextColor(color)}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        <footer className="story-studio-bottom-bar">
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="story-privacy-trigger"
              aria-haspopup="menu"
              aria-expanded={showPrivacyDropdown}
              onClick={() => setShowPrivacyDropdown(prev => !prev)}
            >
              {privacy === 'public' && <Globe size={15} color="#3b82f6" />}
              {privacy === 'friends' && <Users size={15} color="#10b981" />}
              {privacy === 'close_friends' && <Star size={15} color="#10b981" fill="#10b981" />}
              {privacy === 'only_me' && <Lock size={15} color="#94a3b8" />}
              <span>
                {privacy === 'public'
                  ? t('privacyPublic', { defaultValue: 'Công khai' })
                  : privacy === 'friends'
                  ? t('privacyFriends', { defaultValue: 'Bạn bè' })
                  : privacy === 'close_friends'
                  ? t('privacyCloseFriends', { defaultValue: 'Bạn thân' })
                  : t('privacyOnlyMe', { defaultValue: 'Chỉ mình tôi' })}
              </span>
              <ChevronDown size={14} />
            </button>

            {showPrivacyDropdown && (
              <div className="story-privacy-dropdown" role="menu">
                <button
                  type="button"
                  className={`story-privacy-option ${privacy === 'public' ? 'is-active' : ''}`}
                  onClick={() => { setPrivacy('public'); setShowPrivacyDropdown(false) }}
                >
                  <Globe size={16} color="#3b82f6" />
                  <span>{t('privacyPublic', { defaultValue: 'Công khai' })}</span>
                </button>
                <button
                  type="button"
                  className={`story-privacy-option ${privacy === 'friends' ? 'is-active' : ''}`}
                  onClick={() => { setPrivacy('friends'); setShowPrivacyDropdown(false) }}
                >
                  <Users size={16} color="#10b981" />
                  <span>{t('privacyFriends', { defaultValue: 'Bạn bè' })}</span>
                </button>
                <button
                  type="button"
                  className={`story-privacy-option ${privacy === 'close_friends' ? 'is-active' : ''}`}
                  onClick={() => { setPrivacy('close_friends'); setShowPrivacyDropdown(false) }}
                >
                  <Star size={16} color="#10b981" fill="#10b981" />
                  <span>{t('privacyCloseFriends', { defaultValue: 'Bạn thân' })}</span>
                </button>
                <button
                  type="button"
                  className={`story-privacy-option ${privacy === 'only_me' ? 'is-active' : ''}`}
                  onClick={() => { setPrivacy('only_me'); setShowPrivacyDropdown(false) }}
                >
                  <Lock size={16} color="#94a3b8" />
                  <span>{t('privacyOnlyMe', { defaultValue: 'Chỉ mình tôi' })}</span>
                </button>
              </div>
            )}
          </div>

          {isVideo && (
            <span className="story-video-ttl-pill" title={t('videoExpires24h', { defaultValue: 'Video tự hết hạn sau 24 giờ' })}>
              <Clock size={13} />
              <span>{t('videoExpires24h', { defaultValue: 'Video tự hết hạn sau 24 giờ' })}</span>
            </span>
          )}

          <button
            type="button"
            className="cp-btn cp-btn--primary"
            data-modal-confirm="true"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 20px',
              borderRadius: '24px',
              fontWeight: 700,
            }}
            onClick={handlePublishClick}
          >
            <span>{t('publishStory', { defaultValue: 'Chia sẻ lên Story' })}</span>
            <Send size={16} />
          </button>
        </footer>
      </div>
    </div>
  )
}
