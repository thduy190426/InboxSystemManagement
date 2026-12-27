import { useEffect, useRef } from 'react'
import type { ConversationMember } from '../../types'
import type { MessageSearchType } from '../../services/api/chatApi'
import { Search, Filter, ChevronUp, ChevronDown, X, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { AdminSelect } from '../views/admin/AdminSelect'
import { useChatDropdownScrollLock } from '../../hooks/chat/useChatDropdownScrollLock'
import { formatSearchMatchCounter } from '../../utils/messageSearchHighlight'

export type MessageSearchUiProps = {
  messageSearch: string
  setMessageSearch: (s: string) => void
  isSearchFilterOpen: boolean
  setIsSearchFilterOpen: (fn: (current: boolean) => boolean) => void
  searchDateFrom: string
  setSearchDateFrom: (s: string) => void
  searchDateTo: string
  setSearchDateTo: (s: string) => void
  searchSenderId: string
  setSearchSenderId: (s: string) => void
  searchType: MessageSearchType
  setSearchType: (s: MessageSearchType) => void
  members: ConversationMember[]
  hasSearchFilters: boolean
  isSearchingMessages: boolean
  hasPendingSearch?: boolean
  hasCompletedSearch?: boolean
  runAdvancedSearch: () => Promise<void>
  searchMatchesLength: number
  searchTotalCount?: number
  activeSearchIndex: number
  moveSearchResult: (direction: 'next' | 'previous') => Promise<void>
  clearSearch: () => void
}

export function MessageSearchUi({
  messageSearch,
  setMessageSearch,
  isSearchFilterOpen,
  setIsSearchFilterOpen,
  searchDateFrom,
  setSearchDateFrom,
  searchDateTo,
  setSearchDateTo,
  searchSenderId,
  setSearchSenderId,
  searchType,
  setSearchType,
  members,
  hasSearchFilters,
  isSearchingMessages,
  hasPendingSearch = false,
  hasCompletedSearch = false,
  runAdvancedSearch,
  searchMatchesLength,
  searchTotalCount,
  activeSearchIndex,
  moveSearchResult,
  clearSearch
}: MessageSearchUiProps) {
  const { t } = useTranslation('panels')
  const filterWrapRef = useRef<HTMLSpanElement>(null)
  useChatDropdownScrollLock(isSearchFilterOpen)
  const hasAdvancedFilterValues = Boolean(
    searchDateFrom || searchDateTo || searchSenderId || searchType !== 'all',
  )
  const showSearchingState = isSearchingMessages || (hasPendingSearch && !hasCompletedSearch)
  const counterLabel = showSearchingState
    ? ''
    : searchMatchesLength > 0
      ? formatSearchMatchCounter(activeSearchIndex, searchMatchesLength, searchTotalCount)
      : hasCompletedSearch
        ? t('noSearchResultCount')
        : ''

  useEffect(() => {
    if (!isSearchFilterOpen) return undefined
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (filterWrapRef.current && !filterWrapRef.current.contains(event.target as Node)) {
        setIsSearchFilterOpen(() => false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsSearchFilterOpen(() => false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('touchstart', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('touchstart', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isSearchFilterOpen, setIsSearchFilterOpen])

  return (
    <div className={`message-search${hasSearchFilters ? ' has-active-results' : ''}`}>
      <div className="message-search-capsule">
        <label className="message-search-field">
          <Search size={15} />
          <input
            aria-label={t('messageSearchAria')}
            onChange={(event) => setMessageSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                if (isSearchFilterOpen) {
                  setIsSearchFilterOpen(() => false)
                } else if (hasSearchFilters) {
                  event.preventDefault()
                  clearSearch()
                }
                return
              }
              if (event.key === 'ArrowUp' && searchMatchesLength > 0 && !isSearchingMessages) {
                event.preventDefault()
                moveSearchResult('previous').catch(() => undefined)
                return
              }
              if (event.key === 'ArrowDown' && searchMatchesLength > 0 && !isSearchingMessages) {
                event.preventDefault()
                moveSearchResult('next').catch(() => undefined)
                return
              }
              if (event.key === 'Enter' && hasSearchFilters) {
                event.preventDefault()
                if (!hasPendingSearch && hasCompletedSearch && searchMatchesLength > 0 && !isSearchingMessages) {
                  moveSearchResult(event.shiftKey ? 'next' : 'previous').catch(() => undefined)
                } else if (!isSearchingMessages) {
                  runAdvancedSearch().catch(() => undefined)
                }
              }
            }}
            placeholder={t('messageSearchPlaceholder')}
            type="search"
            value={messageSearch}
          />
        </label>
        <div className="message-search-capsule-tools">
          <span className="message-search-filter-wrap" ref={filterWrapRef}>
            <button
              aria-label={t('filterTitle')}
              aria-expanded={isSearchFilterOpen}
              aria-haspopup="dialog"
              className={`message-search-button message-search-filter-btn${isSearchFilterOpen ? ' is-active' : ''}${hasAdvancedFilterValues ? ' has-dot' : ''}`}
              onClick={() => setIsSearchFilterOpen((current) => !current)}
              title={t('filterTitle')}
              type="button"
            >
              <Filter size={15} />
            </button>
            {isSearchFilterOpen ? (
              <span className="message-search-filter-popover" role="dialog" aria-label={t('filterTitle')} data-chat-dropdown-scroll="true">
                <div className="message-search-filter-header">
                  <span>{t('filterTitle')}</span>
                  {hasAdvancedFilterValues ? (
                    <button
                      className="message-search-filter-reset"
                      onClick={() => {
                        setSearchDateFrom('')
                        setSearchDateTo('')
                        setSearchSenderId('')
                        setSearchType('all')
                      }}
                      type="button"
                    >
                      {t('clearSearchTitle')}
                    </button>
                  ) : null}
                </div>
                <div className="message-search-filter-grid">
                  <label className="message-search-filter-field">
                    <span>{t('dateFromAria')}</span>
                    <input
                      aria-label={t('dateFromAria')}
                      className="message-search-date"
                      onChange={(event) => setSearchDateFrom(event.target.value)}
                      type="date"
                      value={searchDateFrom}
                    />
                  </label>
                  <label className="message-search-filter-field">
                    <span>{t('dateToAria')}</span>
                    <input
                      aria-label={t('dateToAria')}
                      className="message-search-date"
                      onChange={(event) => setSearchDateTo(event.target.value)}
                      type="date"
                      value={searchDateTo}
                    />
                  </label>
                  <div className="message-search-filter-field">
                    <span>{t('senderAria')}</span>
                    <AdminSelect
                      ariaLabel={t('senderAria')}
                      className="message-search-select-picker"
                      value={searchSenderId}
                      onChange={(val) => setSearchSenderId(val)}
                      options={[
                        { value: '', label: t('everyoneOption') },
                        ...members.map((member) => ({
                          value: String(member.userId),
                          label: member.nickname || member.fullName,
                        })),
                      ]}
                    />
                  </div>
                  <div className="message-search-filter-field">
                    <span>{t('messageTypeAria')}</span>
                    <AdminSelect
                      ariaLabel={t('messageTypeAria')}
                      className="message-search-select-picker"
                      value={searchType}
                      onChange={(val) => setSearchType(val as MessageSearchType)}
                      options={[
                        { value: 'all', label: t('typeAll') },
                        { value: 'text', label: t('typeText') },
                        { value: 'image', label: t('typeImage') },
                        { value: 'audio', label: t('typeAudio') },
                        { value: 'attachment', label: t('typeAttachment') },
                      ]}
                    />
                  </div>
                </div>
              </span>
            ) : null}
          </span>
          <button
            aria-label={t('searchTitle')}
            className={`message-search-button message-search-go-btn${hasSearchFilters ? ' is-ready' : ''}`}
            disabled={!hasSearchFilters || isSearchingMessages}
            onClick={() => runAdvancedSearch().catch(() => undefined)}
            title={t('searchTitle')}
            type="button"
          >
            <Search size={15} />
          </button>
        </div>
      </div>
      {hasSearchFilters ? (
        <div className="message-search-nav-tray" aria-live="polite">
          <span
            className={`message-search-count${showSearchingState ? ' is-loading' : ''}${searchMatchesLength === 0 && hasCompletedSearch && !showSearchingState ? ' is-empty' : ''}`}
            title={
              searchTotalCount && searchTotalCount > searchMatchesLength
                ? `${searchMatchesLength}/${searchTotalCount}`
                : undefined
            }
          >
            {showSearchingState ? (
              <Loader2 size={13} className="spin" aria-label={t('searchTitle')} />
            ) : (
              counterLabel
            )}
          </span>
          <button
            className="message-search-button"
            disabled={searchMatchesLength === 0 || isSearchingMessages}
            onClick={() => moveSearchResult('previous').catch(() => undefined)}
            title={t('prevResultTitle')}
            aria-label={t('prevResultTitle')}
            type="button"
          >
            <ChevronUp size={15} />
          </button>
          <button
            className="message-search-button"
            disabled={searchMatchesLength === 0 || isSearchingMessages}
            onClick={() => moveSearchResult('next').catch(() => undefined)}
            title={t('nextResultTitle')}
            aria-label={t('nextResultTitle')}
            type="button"
          >
            <ChevronDown size={15} />
          </button>
          <button
            className="message-search-button"
            onClick={clearSearch}
            title={t('clearSearchTitle')}
            aria-label={t('clearSearchTitle')}
            type="button"
          >
            <X size={15} />
          </button>
        </div>
      ) : null}
    </div>
  )
}
