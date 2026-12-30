import { lazy, Suspense, type Dispatch, type SetStateAction } from 'react'
import type { Theme } from 'emoji-picker-react'
import { ChevronRight, ImagePlus, Palette, Smile, Trash2 } from 'lucide-react'
import type { Conversation } from '../../../types'
import { LikeIcon, isDefaultLikeEmoji } from '../../ui/LikeIcon'

const EmojiPicker = lazy(() => import('emoji-picker-react'))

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
  appTheme,
  isEmojiPickerOpen,
  setIsEmojiPickerOpen,
  onUpdateBackground,
  onUpdateQuickEmoji,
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
        <button
          className="detail-soft-btn"
          onClick={() => {
            if (typeof window === 'undefined') return
            window.history.pushState(null, '', '/settings?section=app-settings')
            window.dispatchEvent(new PopStateEvent('popstate'))
          }}
          type="button"
        >
          <span className="detail-soft-btn-icon">
            <Palette size={15} />
          </span>
          <span>{t('systemThemeSettingsLink', { defaultValue: 'Màu chủ đề hệ thống' })}</span>
          <span
            aria-hidden="true"
            style={{
              marginLeft: 'auto',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              color: 'var(--muted)',
              fontSize: '12px',
            }}
          >
            <span
              style={{
                width: '12px',
                height: '12px',
                borderRadius: '50%',
                background: 'var(--chat-theme-color, var(--primary, #0f9f8e))',
                border: '1px solid rgba(148, 163, 184, 0.45)',
              }}
            />
            <ChevronRight size={14} />
          </span>
        </button>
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
