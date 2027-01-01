import '../../styles/core/search-redesign.css'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowUpRight, Clock, Loader2, Search, Trash2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  fetchSearchSuggestions,
  type SearchSuggestionUser,
} from '../../services/api/searchApi'
import { AvatarFallback } from '../ui/AvatarFallback'
import { VerifiedBadge } from '../ui/VerifiedBadge'
import {
  MAX_SEARCH_QUERY_LENGTH,
  SEARCH_DEBOUNCE_MS,
  loadRecentSearches,
  normalizeSearchQuery,
  removeRecentSearch,
  replaceRecentSearches,
  saveRecentSearch,
  clearRecentSearches,
} from '../../utils/searchUtils'
import { fetchClientState, patchClientState, type ClientStatePayload } from '../../services/api/clientStateApi'
import { getRealtimeSocket } from '../../services/realtime/realtime'

type GlobalSearchBarProps = {
  currentUserId?: string | number | null
  initialQuery?: string
  syncQuery?: string
  isCompact?: boolean
  isActive?: boolean
  variant?: 'rail' | 'page'
  autoFocus?: boolean
  onSubmitSearch: (query: string) => void
  onSelectPerson: (person: SearchSuggestionUser) => void
}

type DropdownRow =
  | { kind: 'recent'; key: string; value: string }
  | { kind: 'person'; key: string; person: SearchSuggestionUser }
  | { kind: 'search_all'; key: string; value: string }

const DROPDOWN_EXIT_MS = 150
const OVERLAY_EXIT_MS = 180

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export function GlobalSearchBar({
  currentUserId,
  initialQuery = '',
  syncQuery,
  isCompact = false,
  isActive = false,
  variant = 'rail',
  autoFocus = false,
  onSubmitSearch,
  onSelectPerson,
}: GlobalSearchBarProps) {
  const { t } = useTranslation('common')
  const listboxId = useId()
  const [inputValue, setInputValue] = useState(initialQuery)
  const [isOpen, setIsOpen] = useState(false)
  const [isDropdownMounted, setIsDropdownMounted] = useState(false)
  const [isDropdownClosing, setIsDropdownClosing] = useState(false)
  const [isOverlayOpen, setIsOverlayOpen] = useState(false)
  const [isOverlayMounted, setIsOverlayMounted] = useState(false)
  const [isOverlayClosing, setIsOverlayClosing] = useState(false)
  const [recentItems, setRecentItems] = useState<string[]>(() =>
    loadRecentSearches(currentUserId),
  )
  const [suggestions, setSuggestions] = useState<SearchSuggestionUser[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [suggestError, setSuggestError] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [portalStyle, setPortalStyle] = useState<{
    top: number
    left: number
    width: number
    maxHeight: number
  } | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const overlayInputRef = useRef<HTMLInputElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const triggerBtnRef = useRef<HTMLButtonElement>(null)
  const debounceTimerRef = useRef<number | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const requestSeqRef = useRef(0)
  const isComposingRef = useRef(false)

  const normalizedQuery = normalizeSearchQuery(inputValue)

  const cancelPendingSuggest = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    requestSeqRef.current += 1
  }, [])

  // Reset all search state strictly per account
  useEffect(() => {
    cancelPendingSuggest()
    setRecentItems(loadRecentSearches(currentUserId))
    setSuggestions([])
    setSuggestError(false)
    setIsLoading(false)
    setActiveIndex(-1)
    setIsOpen(false)
    setIsDropdownMounted(false)
    setIsDropdownClosing(false)
    setIsOverlayOpen(false)
    setIsOverlayMounted(false)
    setIsOverlayClosing(false)
    setInputValue(syncQuery !== undefined ? syncQuery : '')
  }, [currentUserId, cancelPendingSuggest])

  const tabUpdateIdRef = useRef(`gs-${Math.random().toString(36).slice(2, 10)}`)

  // Sync recent searches across devices/tabs via server + realtime socket
  useEffect(() => {
    if (!currentUserId) return
    let active = true

    void fetchClientState()
      .then((state) => {
        if (!active || !Array.isArray(state?.recentSearches)) return
        const local = loadRecentSearches(currentUserId)
        const merged = state.recentSearches.length > 0 ? state.recentSearches : local
        if (merged.length > 0) {
          setRecentItems(replaceRecentSearches(currentUserId, merged))
        }
      })
      .catch(() => {})

    const socket = getRealtimeSocket()
    const handleClientStateUpdated = (payload: ClientStatePayload) => {
      if (!active || !payload || !Array.isArray(payload.recentSearches)) return
      if (payload.clientUpdateId && payload.clientUpdateId === tabUpdateIdRef.current) return
      setRecentItems(replaceRecentSearches(currentUserId, payload.recentSearches))
    }
    socket?.on('user:client-state-updated', handleClientStateUpdated)
    return () => {
      active = false
      socket?.off('user:client-state-updated', handleClientStateUpdated)
    }
  }, [currentUserId])

  // Sync URL query when navigating back/forward or opening /search
  useEffect(() => {
    if (syncQuery !== undefined) {
      setInputValue(syncQuery)
    }
  }, [syncQuery])

  // Keep recent items fresh whenever the dropdown opens
  useEffect(() => {
    if (isOpen || isOverlayOpen) {
      setRecentItems(loadRecentSearches(currentUserId))
    }
  }, [isOpen, isOverlayOpen, currentUserId])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cancelPendingSuggest()
    }
  }, [cancelPendingSuggest])

  // Debounced suggestion fetch (>= 2 chars normalized, 300ms delay)
  useEffect(() => {
    cancelPendingSuggest()
    setActiveIndex(-1)

    if (!isOpen && !isOverlayOpen) {
      return
    }

    if (normalizedQuery.length < 2) {
      setSuggestions([])
      setSuggestError(false)
      setIsLoading(false)
      return
    }

    setIsLoading(true)
    setSuggestError(false)
    const seq = requestSeqRef.current

    debounceTimerRef.current = window.setTimeout(() => {
      const controller = new AbortController()
      abortControllerRef.current = controller

      fetchSearchSuggestions(normalizedQuery, controller.signal)
        .then((res) => {
          if (requestSeqRef.current !== seq) return
          setSuggestions(Array.isArray(res?.users) ? res.users : [])
          setSuggestError(false)
        })
        .catch((err) => {
          if (controller.signal.aborted || requestSeqRef.current !== seq) return
          if (err?.name === 'AbortError') return
          setSuggestions([])
          setSuggestError(true)
        })
        .finally(() => {
          if (requestSeqRef.current === seq) {
            setIsLoading(false)
          }
        })
    }, SEARCH_DEBOUNCE_MS)

    return () => {
      cancelPendingSuggest()
    }
  }, [normalizedQuery, isOpen, isOverlayOpen, cancelPendingSuggest])

  // Close inline dropdown when switching to compact mode
  useEffect(() => {
    if (isCompact && isOpen) {
      setIsOpen(false)
      setActiveIndex(-1)
    }
  }, [isCompact, isOpen])

  // Animated mount/unmount for inline & portal dropdown
  useEffect(() => {
    if (isOpen) {
      setIsDropdownMounted(true)
      setIsDropdownClosing(false)
      return
    }
    if (!isDropdownMounted) return
    if (prefersReducedMotion()) {
      setIsDropdownMounted(false)
      setIsDropdownClosing(false)
      return
    }
    setIsDropdownClosing(true)
    const timer = window.setTimeout(() => {
      setIsDropdownMounted(false)
      setIsDropdownClosing(false)
    }, DROPDOWN_EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [isOpen, isDropdownMounted])

  // Animated mount/unmount for compact/mobile search overlay
  useEffect(() => {
    if (isOverlayOpen) {
      setIsOverlayMounted(true)
      setIsOverlayClosing(false)
      return
    }
    if (!isOverlayMounted) return
    if (prefersReducedMotion()) {
      setIsOverlayMounted(false)
      setIsOverlayClosing(false)
      return
    }
    setIsOverlayClosing(true)
    const timer = window.setTimeout(() => {
      setIsOverlayMounted(false)
      setIsOverlayClosing(false)
    }, OVERLAY_EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [isOverlayOpen, isOverlayMounted])

  // Position portal dropdown below rail search input (avoids NavRail overflow:hidden clipping)
  useEffect(() => {
    if ((!isOpen && !isDropdownMounted) || variant !== 'rail' || isCompact) {
      setPortalStyle(null)
      return
    }
    const updatePosition = () => {
      const el = containerRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      const viewportW = window.innerWidth
      const viewportH = window.innerHeight
      const left = Math.max(8, Math.min(rect.left, viewportW - 248))
      const width = Math.min(340, Math.max(240, viewportW - left - 12))
      const top = Math.min(rect.bottom + 8, viewportH - 120)
      const maxHeight = Math.max(160, Math.min(420, viewportH - top - 12))
      setPortalStyle({ top, left, width, maxHeight })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [isOpen, isDropdownMounted, variant, isCompact])

  // Outside click listener for inline dropdown (supports portal dropdown)
  useEffect(() => {
    if (!isOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (containerRef.current?.contains(target)) return
      if (dropdownRef.current?.contains(target)) return
      setIsOpen(false)
      setActiveIndex(-1)
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [isOpen])

  // Outside click / Escape listener for compact overlay
  useEffect(() => {
    if (!isOverlayOpen) return
    const focusTimer = window.setTimeout(() => {
      overlayInputRef.current?.focus()
    }, 30)
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setIsOverlayOpen(false)
        setActiveIndex(-1)
        triggerBtnRef.current?.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.clearTimeout(focusTimer)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOverlayOpen])

  const dropdownRows = useMemo<DropdownRow[]>(() => {
    if (!normalizedQuery) {
      return recentItems.map((value) => ({
        kind: 'recent' as const,
        key: `recent:${value}`,
        value,
      }))
    }
    const rows: DropdownRow[] = []
    if (normalizedQuery.length >= 2) {
      for (const person of suggestions) {
        rows.push({
          kind: 'person',
          key: `person:${person.id}`,
          person,
        })
      }
    }
    rows.push({
      kind: 'search_all',
      key: `all:${normalizedQuery}`,
      value: normalizedQuery,
    })
    return rows
  }, [normalizedQuery, recentItems, suggestions])

  const commitSearch = useCallback(
    (rawQuery: string) => {
      const cleaned = normalizeSearchQuery(rawQuery)
      if (!cleaned) return
      cancelPendingSuggest()
      const nextRecent = saveRecentSearch(currentUserId, cleaned)
      setRecentItems(nextRecent)
      if (currentUserId) {
        void patchClientState({ recentSearches: nextRecent, clientUpdateId: tabUpdateIdRef.current }).catch(() => {})
      }
      setInputValue(cleaned)
      setIsOpen(false)
      setIsOverlayOpen(false)
      setActiveIndex(-1)
      onSubmitSearch(cleaned)
    },
    [cancelPendingSuggest, currentUserId, onSubmitSearch],
  )

  const handleChoosePerson = useCallback(
    (person: SearchSuggestionUser) => {
      cancelPendingSuggest()
      setIsOpen(false)
      setIsOverlayOpen(false)
      setActiveIndex(-1)
      onSelectPerson(person)
    },
    [cancelPendingSuggest, onSelectPerson],
  )

  const handleRemoveRecent = (item: string) => {
    const next = removeRecentSearch(currentUserId, item)
    setRecentItems(next)
    if (currentUserId) {
      void patchClientState({ recentSearches: next, clientUpdateId: tabUpdateIdRef.current }).catch(() => {})
    }
    setActiveIndex(-1)
  }

  const handleClearAllRecent = () => {
    clearRecentSearches(currentUserId)
    setRecentItems([])
    if (currentUserId) {
      void patchClientState({ recentSearches: [], clientUpdateId: tabUpdateIdRef.current }).catch(() => {})
    }
    setActiveIndex(-1)
  }

  const handleClearInput = (targetInput: HTMLInputElement | null) => {
    cancelPendingSuggest()
    setInputValue('')
    setSuggestions([])
    setSuggestError(false)
    setIsLoading(false)
    setActiveIndex(-1)
    targetInput?.focus()
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (isComposingRef.current || event.nativeEvent.isComposing) {
      return
    }

    if (event.key === 'ArrowDown') {
      if (dropdownRows.length === 0) return
      event.preventDefault()
      if (!isOpen && !isOverlayOpen) setIsOpen(true)
      setActiveIndex((prev) => (prev + 1) % dropdownRows.length)
      return
    }

    if (event.key === 'ArrowUp') {
      if (dropdownRows.length === 0) return
      event.preventDefault()
      if (!isOpen && !isOverlayOpen) setIsOpen(true)
      setActiveIndex((prev) => (prev <= 0 ? dropdownRows.length - 1 : prev - 1))
      return
    }

    if (event.key === 'Escape') {
      event.preventDefault()
      setIsOpen(false)
      setIsOverlayOpen(false)
      setActiveIndex(-1)
      return
    }

    if (event.key === 'Enter') {
      event.preventDefault()
      if (activeIndex >= 0 && dropdownRows[activeIndex]) {
        const chosen = dropdownRows[activeIndex]
        if (chosen.kind === 'person') {
          handleChoosePerson(chosen.person)
        } else {
          commitSearch(chosen.value)
        }
        return
      }
      if (normalizedQuery) {
        commitSearch(normalizedQuery)
      }
    }
  }

  const hasRenderedListbox = Boolean(normalizedQuery) || recentItems.length > 0

  const activeDescendantId =
    activeIndex >= 0 && dropdownRows[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined

  function renderDropdownBody() {
    if (!normalizedQuery) {
      if (recentItems.length === 0) {
        return (
          <div className="gsearch-empty">
            {t('search.recentEmpty', {
              defaultValue: 'Chưa có từ khóa tìm kiếm gần đây.',
            })}
          </div>
        )
      }
      return (
        <div className="gsearch-section">
          <div className="gsearch-section__head">
            <span>{t('search.recentTitle', { defaultValue: 'Tìm kiếm gần đây' })}</span>
            <button
              type="button"
              className="gsearch-clear-all-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleClearAllRecent}
            >
              <Trash2 size={12} />
              <span>{t('search.clearAllRecent', { defaultValue: 'Xóa tất cả' })}</span>
            </button>
          </div>
          <ul role="listbox" id={listboxId} className="gsearch-list">
            {dropdownRows.map((row, idx) => {
              if (row.kind !== 'recent') return null
              const isSelected = idx === activeIndex
              return (
                <li
                  key={row.key}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  className={`gsearch-item${isSelected ? ' is-selected' : ''}`}
                >
                  <button
                    type="button"
                    className="gsearch-item__main"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commitSearch(row.value)}
                  >
                    <span className="gsearch-item__icon">
                      <Clock size={15} />
                    </span>
                    <span className="gsearch-item__text">{row.value}</span>
                  </button>
                  <button
                    type="button"
                    className="gsearch-item__remove"
                    aria-label={t('search.removeRecentAria', {
                      query: row.value,
                      defaultValue: `Xóa từ khóa ${row.value}`,
                    })}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      e.stopPropagation()
                      handleRemoveRecent(row.value)
                    }}
                  >
                    <X size={13} />
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )
    }

    return (
      <div className="gsearch-section">
        {normalizedQuery.length >= 2 && isLoading ? (
          <div className="gsearch-status">
            <Loader2 size={14} className="animate-spin" />
            <span>{t('search.suggestLoading', { defaultValue: 'Đang tìm gợi ý' })}</span>
          </div>
        ) : null}

        {normalizedQuery.length >= 2 && !isLoading && suggestError ? (
          <div className="gsearch-status is-error">
            <span>
              {t('search.suggestError', {
                defaultValue: 'Không tải được gợi ý người dùng. Bạn vẫn có thể nhấn Enter để tìm.',
              })}
            </span>
          </div>
        ) : null}

        <ul role="listbox" id={listboxId} className="gsearch-list">
          {dropdownRows.map((row, idx) => {
            const isSelected = idx === activeIndex
            if (row.kind === 'person') {
              const displayName = row.person.displayName || row.person.fullName
              return (
                <li
                  key={row.key}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  className={`gsearch-item${isSelected ? ' is-selected' : ''}`}
                >
                  <button
                    type="button"
                    className="gsearch-item__main"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleChoosePerson(row.person)}
                  >
                    <AvatarFallback
                      className="gsearch-avatar"
                      name={displayName}
                      src={row.person.avatarUrl}
                    />
                    <span className="gsearch-person-meta">
                      <strong>
                        <span>{displayName}</span>
                        <VerifiedBadge verified={row.person.isVerifiedBadge} role={row.person.role} size="xs" />
                      </strong>
                      {row.person.handle ? <small>@{row.person.handle}</small> : null}
                    </span>
                  </button>
                </li>
              )
            }

            if (row.kind === 'search_all') {
              return (
                <li
                  key={row.key}
                  id={`${listboxId}-opt-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  className={`gsearch-item gsearch-item--all${isSelected ? ' is-selected' : ''}`}
                >
                  <button
                    type="button"
                    className="gsearch-item__main"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commitSearch(row.value)}
                  >
                    <span className="gsearch-item__icon is-accent">
                      <Search size={15} />
                    </span>
                    <span className="gsearch-item__text">
                      {t('search.searchAllFor', {
                        query: row.value,
                        defaultValue: `Tìm tất cả kết quả cho “${row.value}”`,
                      })}
                    </span>
                    <ArrowUpRight size={14} className="gsearch-item__arrow" aria-hidden="true" />
                  </button>
                </li>
              )
            }

            return null
          })}
        </ul>
      </div>
    )
  }

  if (variant === 'rail' && isCompact) {
    return (
      <>
        <button
          ref={triggerBtnRef}
          type="button"
          className={`nav-button gsearch-rail-trigger${isActive ? ' is-active' : ''}`}
          aria-label={t('search.ariaLabel', { defaultValue: 'Tìm kiếm người dùng và bài viết' })}
          aria-expanded={isOverlayOpen}
          onClick={() => setIsOverlayOpen(true)}
        >
          <Search size={20} strokeWidth={isActive ? 2.25 : 1.95} />
          <span>{t('search.shortLabel', { defaultValue: 'Tìm kiếm' })}</span>
        </button>

        {isOverlayMounted && typeof document !== 'undefined'
          ? createPortal(
              <div
                className={`gsearch-overlay-backdrop${isOverlayClosing ? ' is-closing' : ''}`}
                role="presentation"
                onMouseDown={(event) => {
                  if (event.target === event.currentTarget) {
                    setIsOverlayOpen(false)
                    setActiveIndex(-1)
                  }
                }}
              >
                <div
                  ref={overlayRef}
                  className={`gsearch-overlay-panel${isOverlayClosing ? ' is-closing' : ''}`}
                  role="dialog"
                  aria-modal="true"
                  aria-label={t('search.ariaLabel', { defaultValue: 'Tìm kiếm người dùng và bài viết' })}
                >
                  <div className="gsearch-overlay-header">
                    <button
                      type="button"
                      className="gsearch-close-overlay-btn"
                      aria-label={t('actions.close', { defaultValue: 'Đóng' })}
                      onClick={() => {
                        setIsOverlayOpen(false)
                        setActiveIndex(-1)
                      }}
                    >
                      <ArrowLeft size={18} />
                    </button>
                    <div className="gsearch-input-wrap is-overlay">
                      <Search size={17} className="gsearch-input-icon" aria-hidden="true" />
                      <input
                        ref={overlayInputRef}
                        type="search"
                        className="gsearch-input"
                        maxLength={MAX_SEARCH_QUERY_LENGTH}
                        value={inputValue}
                        placeholder={t('search.placeholder', {
                          defaultValue: 'Tìm người hoặc bài viết',
                        })}
                        aria-label={t('search.ariaLabel', {
                          defaultValue: 'Tìm kiếm người dùng và bài viết',
                        })}
                        aria-expanded={true}
                        aria-controls={hasRenderedListbox ? listboxId : undefined}
                        aria-activedescendant={hasRenderedListbox ? activeDescendantId : undefined}
                        role="combobox"
                        aria-autocomplete="list"
                        onChange={(e) => setInputValue(e.target.value)}
                        onKeyDown={handleKeyDown}
                        onCompositionStart={() => {
                          isComposingRef.current = true
                        }}
                        onCompositionEnd={() => {
                          isComposingRef.current = false
                        }}
                      />
                      {inputValue ? (
                        <button
                          type="button"
                          className="gsearch-clear-btn"
                          aria-label={t('search.clearInputAria', { defaultValue: 'Xóa từ khóa' })}
                          onClick={() => handleClearInput(overlayInputRef.current)}
                        >
                          <X size={15} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="gsearch-dropdown is-overlay">{renderDropdownBody()}</div>
                </div>
              </div>,
              document.body,
            )
          : null}
      </>
    )
  }

  return (
    <div
      ref={containerRef}
      className={`gsearch-wrap gsearch-wrap--${variant}${isOpen ? ' is-open' : ''}`}
    >
      <div className={`gsearch-input-wrap${variant === 'page' ? ' is-page' : ''}`}>
        <Search size={16} className="gsearch-input-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          className="gsearch-input"
          autoFocus={autoFocus}
          maxLength={MAX_SEARCH_QUERY_LENGTH}
          value={inputValue}
          placeholder={
            variant === 'rail'
              ? t('search.railPlaceholder', {
                  defaultValue: 'Tìm người, bài viết',
                })
              : t('search.placeholder', {
                  defaultValue: 'Tìm người hoặc bài viết',
                })
          }
          aria-label={t('search.ariaLabel', {
            defaultValue: 'Tìm kiếm người dùng và bài viết',
          })}
          aria-expanded={isOpen}
          aria-controls={isOpen && hasRenderedListbox ? listboxId : undefined}
          aria-activedescendant={isOpen && hasRenderedListbox ? activeDescendantId : undefined}
          role="combobox"
          aria-autocomplete="list"
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setInputValue(e.target.value)
            if (!isOpen) setIsOpen(true)
          }}
          onKeyDown={handleKeyDown}
          onCompositionStart={() => {
            isComposingRef.current = true
          }}
          onCompositionEnd={() => {
            isComposingRef.current = false
          }}
        />
        {inputValue ? (
          <button
            type="button"
            className="gsearch-clear-btn"
            aria-label={t('search.clearInputAria', { defaultValue: 'Xóa từ khóa' })}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => handleClearInput(inputRef.current)}
          >
            <X size={14} />
          </button>
        ) : null}
      </div>

      {isDropdownMounted && variant === 'rail' && !isCompact && portalStyle && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={dropdownRef}
              className={`gsearch-dropdown gsearch-dropdown--rail is-portal${isDropdownClosing ? ' is-closing' : ''}`}
              style={{
                top: `${portalStyle.top}px`,
                left: `${portalStyle.left}px`,
                width: `${portalStyle.width}px`,
                maxHeight: `${portalStyle.maxHeight}px`,
              }}
            >
              {renderDropdownBody()}
            </div>,
            document.body,
          )
        : null}

      {isDropdownMounted && variant !== 'rail' ? (
        <div
          ref={dropdownRef}
          className={`gsearch-dropdown gsearch-dropdown--${variant}${isDropdownClosing ? ' is-closing' : ''}`}
        >
          {renderDropdownBody()}
        </div>
      ) : null}
    </div>
  )
}
