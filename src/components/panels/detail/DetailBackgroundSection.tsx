import { lazy, Suspense, type Dispatch, type SetStateAction } from 'react'
import type { Theme } from 'emoji-picker-react'
import { Check, ImagePlus, Palette, Smile, Trash2 } from 'lucide-react'
import type { Conversation } from '../../../types'
import { LikeIcon, isDefaultLikeEmoji } from '../../ui/LikeIcon'

const EmojiPicker = lazy(() => import('emoji-picker-react'))

const THEME_COLOR_SWATCHES: { label: string; value: string | null }[] = [
  { label: 'Default', value: null },
  { label: 'Ocean', value: '#2563eb' },
  { label: 'Violet', value: '#7c3aed' },
  { label: 'Berry', value: '#db2777' },
  { label: 'Sunset', value: '#ea580c' },
  { label: 'Emerald', value: '#059669' },
  { label: 'Cyan', value: '#0891b2' },
  { label: 'Crimson', value: '#dc2626' },
]

type DetailBackgroundSectionProps = {
  activeConversation: Conversation
  busyAction?: string
  canManageGroup?: boolean
  appTheme: string
  isEmojiPickerOpen: boolean
  setIsEmojiPickerOpen: Dispatch<SetStateAction<boolean>>
  onUpdateBackground?: (payload: { backgroundImage?: File | null; removeBackground?: boolean }) => Promise<void> | void
  onUpdateQuickEmoji?: (emoji: string) => Promise<void> | void
  onUpdateThemeColor?: (themeColor: string | null) => Promise<void> | void
  t: any
}

export function DetailBackgroundSection({
  activeConversation,
  busyAction,
  canManageGroup,
  appTheme,
  isEmojiPickerOpen,
  setIsEmojiPickerOpen,
  onUpdateBackground,
  onUpdateQuickEmoji,
  onUpdateThemeColor,
  t,
}: DetailBackgroundSectionProps) {
  return (
    <section className="detail-section background-section">
      <div className="detail-section-title">
        <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <ImagePlus size={16} /> {t('customizeChatTitle')}
        </h3>
      </div>
      <div className="detail-soft-list">
        <label className={`detail-soft-btn${Boolean(busyAction) ? ' is-disabled' : ''}`}>
          <span className="detail-soft-btn-icon">
            <ImagePlus size={15} />
          </span>
          <span>{t('changeBackgroundBtn')}</span>
          <input
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            disabled={Boolean(busyAction)}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file && onUpdateBackground) {
                onUpdateBackground({ backgroundImage: file })
                e.target.value = ''
              }
            }}
          />
        </label>
        <div className="detail-emoji-field">
          <button
            aria-expanded={isEmojiPickerOpen}
            className={`detail-soft-btn${isEmojiPickerOpen ? ' is-active' : ''}`}
            disabled={Boolean(busyAction)}
            onClick={() => setIsEmojiPickerOpen((prev) => !prev)}
            type="button"
          >
            <span className="detail-soft-btn-icon">
              <Smile size={15} />
            </span>
            <span>{t('changeEmojiBtn')}</span>
            <span className="detail-emoji-preview">
              {isDefaultLikeEmoji(activeConversation.quickEmoji) ? (
                <LikeIcon size={20} variant="preview" />
              ) : (
                activeConversation.quickEmoji
              )}
            </span>
          </button>
          {isEmojiPickerOpen && (
            <div className="detail-emoji-drawer">
              <Suspense fallback={<div className="detail-emoji-loading">{t('loadingTxtShort')}</div>}>
                <EmojiPicker
                  height={310}
                  onEmojiClick={(data: any) => {
                    if (onUpdateQuickEmoji) {
                      onUpdateQuickEmoji(data.emoji)
                    }
                    setIsEmojiPickerOpen(false)
                  }}
                  lazyLoadEmojis
                  previewConfig={{ showPreview: false }}
                  theme={appTheme as Theme}
                  width="100%"
                />
              </Suspense>
            </div>
          )}
        </div>
        {onUpdateThemeColor && (activeConversation.type !== 'group' || canManageGroup) ? (
          <div className="detail-theme-picker">
            <div className="detail-theme-label">
              <Palette size={15} />
              <span>{t('chatThemeColorLabel', { defaultValue: 'Màu chủ đề tin nhắn' })}</span>
            </div>
            <div className="detail-theme-swatches">
              {THEME_COLOR_SWATCHES.map((swatch) => {
                const isActive = (activeConversation.themeColor || null) === swatch.value
                return (
                  <button
                    key={swatch.label}
                    type="button"
                    disabled={Boolean(busyAction)}
                    className={`detail-theme-swatch ${isActive ? 'is-active' : ''}`}
                    style={{ background: swatch.value || 'var(--primary)' }}
                    title={swatch.label}
                    aria-label={swatch.label}
                    onClick={() => onUpdateThemeColor(swatch.value)}
                  >
                    {isActive ? <Check size={13} color="#fff" /> : null}
                  </button>
                )
              })}
            </div>
          </div>
        ) : null}
        {activeConversation.backgroundImage && (
          <button
            className="detail-soft-btn detail-soft-btn--danger"
            disabled={Boolean(busyAction)}
            onClick={() => {
              if (onUpdateBackground) {
                onUpdateBackground({ removeBackground: true })
              }
            }}
            type="button"
          >
            <span className="detail-soft-btn-icon is-danger">
              <Trash2 size={15} />
            </span>
            <span>{t('removeBackgroundBtn')}</span>
          </button>
        )}
      </div>
    </section>
  )
}
