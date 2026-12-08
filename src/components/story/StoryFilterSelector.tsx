import { useTranslation } from 'react-i18next'

export interface StoryFilter {
  id: string
  nameKey: string
  defaultName: string
  className: string
}

export const STORY_FILTERS: StoryFilter[] = [
  { id: 'normal', nameKey: 'filters.normal', defaultName: 'Gốc', className: 'story-filter-normal' },
  { id: 'warm', nameKey: 'filters.warm', defaultName: 'Ấm áp', className: 'story-filter-warm' },
  { id: 'cool', nameKey: 'filters.cool', defaultName: 'Tươi mát', className: 'story-filter-cool' },
  { id: 'vintage', nameKey: 'filters.vintage', defaultName: 'Cổ điển', className: 'story-filter-vintage' },
  { id: 'noir', nameKey: 'filters.noir', defaultName: 'Đen trắng', className: 'story-filter-noir' },
  { id: 'vivid', nameKey: 'filters.vivid', defaultName: 'Rực rỡ', className: 'story-filter-vivid' },
  { id: 'cyberpunk', nameKey: 'filters.cyberpunk', defaultName: 'Cyber', className: 'story-filter-cyberpunk' },
  { id: 'dreamy', nameKey: 'filters.dreamy', defaultName: 'Mơ mộng', className: 'story-filter-dreamy' },
]

export const STORY_FILTER_CSS_MAP: Record<string, string> = {
  normal: 'none',
  warm: 'sepia(0.25) saturate(1.35) brightness(1.04) contrast(1.04)',
  cool: 'hue-rotate(15deg) saturate(1.15) brightness(1.03) contrast(1.04)',
  vintage: 'sepia(0.55) contrast(0.92) brightness(0.95) saturate(0.85)',
  noir: 'grayscale(1) contrast(1.22) brightness(0.95)',
  vivid: 'saturate(1.65) contrast(1.1) brightness(1.04)',
  cyberpunk: 'hue-rotate(285deg) saturate(1.8) contrast(1.18)',
  dreamy: 'brightness(1.1) saturate(1.2) contrast(0.92) sepia(0.12)',
}

interface StoryFilterSelectorProps {
  selectedFilter: string
  onSelectFilter: (filterId: string) => void
  previewUrl?: string
  isVideo?: boolean
}

export function StoryFilterSelector({
  selectedFilter,
  onSelectFilter,
  previewUrl,
  isVideo = false,
}: StoryFilterSelectorProps) {
  const { t } = useTranslation('story')

  const fallbackThumb =
    'https://images.unsplash.com/photo-1518791841217-8f162f1e1131?auto=format&fit=crop&w=150&q=80'

  return (
    <div
      className="story-filter-selector"
      role="toolbar"
      aria-label={t('filtersToolbar', { defaultValue: 'Bộ lọc màu' })}
    >
      {STORY_FILTERS.map(filter => {
        const isSelected = selectedFilter === filter.id
        return (
          <button
            key={filter.id}
            type="button"
            className={`story-filter-thumb-item ${isSelected ? 'is-selected' : ''}`}
            onClick={() => onSelectFilter(filter.id)}
            title={t(filter.nameKey, { defaultValue: filter.defaultName })}
          >
            <div className="story-filter-thumb-preview">
              {isVideo ? (
                <div
                  className={filter.className}
                  style={{
                    width: '100%',
                    height: '100%',
                    background: 'linear-gradient(135deg, #f43f5e 0%, #8b5cf6 50%, #0ea5e9 100%)',
                  }}
                />
              ) : (
                <img
                  src={previewUrl || fallbackThumb}
                  alt={t(filter.nameKey, { defaultValue: filter.defaultName })}
                  className={filter.className}
                  loading="lazy"
                />
              )}
            </div>
            <span className="story-filter-thumb-label">
              {t(filter.nameKey, { defaultValue: filter.defaultName })}
            </span>
          </button>
        )
      })}
    </div>
  )
}
