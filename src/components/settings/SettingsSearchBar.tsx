import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { CornerDownLeft, Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { foldVietnamese } from '../../utils/searchUtils'

export type SettingsSearchItem = {
  id: string
  sectionId?: string
  parentLabel?: string
  label: string
  description?: string
  keywords: string[]
  icon: React.ReactNode
}

type SettingsSearchBarProps = {
  items: SettingsSearchItem[]
  onSelect: (sectionId: string) => void
}

export function SettingsSearchBar({ items, onSelect }: SettingsSearchBarProps) {
  const { t } = useTranslation('settings')
  const [query, setQuery] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const indexedItems = useMemo(
    () =>
      items.map((item) => ({
        item,
        label: foldVietnamese(item.label),
        parent: foldVietnamese(item.parentLabel || ''),
        desc: foldVietnamese(item.description || ''),
        haystack: foldVietnamese(
          [item.label, item.parentLabel || '', item.description || '', ...item.keywords].join(' '),
        ),
      })),
    [items],
  )

  const normalizedQuery = useMemo(() => foldVietnamese(query), [query])

  const filteredItems = useMemo(() => {
    if (!normalizedQuery) return items
    const scored: Array<{ item: SettingsSearchItem; score: number }> = []
    for (let i = 0; i < indexedItems.length; i += 1) {
      const entry = indexedItems[i]
      if (!entry.haystack.includes(normalizedQuery)) continue
      let score = entry.item.parentLabel ? 20 : 10
      if (entry.label === normalizedQuery) score -= 9
      else if (entry.label.startsWith(normalizedQuery)) score -= 6
      else if (entry.label.includes(normalizedQuery)) score -= 4
      else if (entry.parent.includes(normalizedQuery)) score -= 2
      else if (entry.desc.includes(normalizedQuery)) score -= 1
      scored.push({ item: entry.item, score })
    }
    scored.sort((a, b) => a.score - b.score)
    return scored.map((entry) => entry.item)
  }, [indexedItems, items, normalizedQuery])

  useEffect(() => {
    setActiveIndex(0)
  }, [normalizedQuery, isOpen])

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  function handleChoose(item: SettingsSearchItem) {
    onSelect(item.sectionId || item.id)
    setQuery(item.label)
    setIsOpen(false)
    inputRef.current?.blur()
  }

  function handleClear() {
    setQuery('')
    setActiveIndex(0)
    setIsOpen(true)
    inputRef.current?.focus()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      setIsOpen(false)
      inputRef.current?.blur()
      return
    }
    if (!isOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      setIsOpen(true)
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (filteredItems.length === 0) return
      setActiveIndex((prev) => (prev + 1) % filteredItems.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (filteredItems.length === 0) return
      setActiveIndex((prev) => (prev - 1 + filteredItems.length) % filteredItems.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const target = filteredItems[activeIndex]
      if (target) {
        handleChoose(target)
      }
    }
  }

  return (
    <div ref={containerRef} className="sp-search">
      <div className={`sp-search-field${isOpen ? ' is-open' : ''}`}>
        <Search size={16} className="sp-search-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          className="sp-search-input"
          value={query}
          placeholder={t('searchPlaceholder', {
            defaultValue: 'Tìm kiếm cài đặt (mật khẩu, quyền riêng tư, gói đăng ký...)',
          })}
          aria-label={t('searchAriaLabel', { defaultValue: 'Tìm kiếm chức năng trong cài đặt' })}
          aria-expanded={isOpen}
          aria-controls="sp-search-listbox"
          aria-autocomplete="list"
          role="combobox"
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            setIsOpen(true)
          }}
          onKeyDown={handleKeyDown}
        />
        {query ? (
          <button
            type="button"
            className="sp-search-clear"
            aria-label={t('searchClear', { defaultValue: 'Xóa từ khóa tìm kiếm' })}
            onClick={handleClear}
          >
            <X size={14} />
          </button>
        ) : null}
      </div>

      <div
        id="sp-search-listbox"
        role="listbox"
        className={`sp-search-dropdown${isOpen ? ' is-open' : ''}`}
        aria-hidden={!isOpen}
      >
        {filteredItems.length === 0 ? (
          <div className="sp-search-empty">
            {t('searchEmpty', {
              defaultValue: 'Không tìm thấy mục cài đặt phù hợp.',
            })}
          </div>
        ) : (
          filteredItems.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={idx === activeIndex}
              className={`sp-search-option${idx === activeIndex ? ' is-active' : ''}`}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => handleChoose(item)}
            >
              <span className="sp-search-option-icon" aria-hidden="true">
                {item.icon}
              </span>
              <span className="sp-search-option-copy">
                <span className="sp-search-option-title-row">
                  <span className="sp-search-option-title">{item.label}</span>
                  {item.parentLabel ? (
                    <span className="sp-search-option-parent">{item.parentLabel}</span>
                  ) : null}
                </span>
                {item.description ? (
                  <span className="sp-search-option-desc">{item.description}</span>
                ) : null}
              </span>
              <CornerDownLeft size={13} className="sp-search-option-enter" aria-hidden="true" />
            </button>
          ))
        )}
      </div>
    </div>
  )
}
