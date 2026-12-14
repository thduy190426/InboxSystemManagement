import { useEffect, useRef } from 'react'
import type { ConversationMember } from '../../types'
import type { MessageSearchType } from '../../services/api/chatApi'
import { Search, Filter, ChevronUp, ChevronDown, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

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
  runAdvancedSearch: () => Promise<void>
  searchMatchesLength: number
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
  runAdvancedSearch,
  searchMatchesLength,
  activeSearchIndex,
  moveSearchResult,
  clearSearch
}: MessageSearchUiProps) {
  const { t } = useTranslation('panels')
  const filterWrapRef = useRef<HTMLSpanElement>(null)
  const hasAdvancedFilterValues = Boolean(
    searchDateFrom || searchDateTo || searchSenderId || searchType !== 'all',
  )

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
              if (event.key === 'Enter' && hasSearchFilters && !isSearchingMessages) {
                event.preventDefault()
                runAdvancedSearch().catch(() => undefined)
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
              <span className="message-search-filter-popover" role="dialog" aria-label={t('filterTitle')}>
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
                  <label className="message-search-filter-field">
                    <span>{t('senderAria')}</span>
                    <select
                      aria-label={t('senderAria')}
                      className="message-search-select"
                      onChange={(event) => setSearchSenderId(event.target.value)}
                      value={searchSenderId}
                    >
                      <option value="">{t('everyoneOption')}</option>
                      {members.map((member) => (
                        <option key={member.id} value={String(member.userId)}>
                          {member.nickname || member.fullName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="message-search-filter-field">
                    <span>{t('messageTypeAria')}</span>
                    <select
                      aria-label={t('messageTypeAria')}
                      className="message-search-select"
                      onChange={(event) => setSearchType(event.target.value as MessageSearchType)}
                      value={searchType}
                    >
                      <option value="all">{t('typeAll')}</option>
                      <option value="text">{t('typeText')}</option>
                      <option value="image">{t('typeImage')}</option>
                      <option value="audio">{t('typeAudio')}</option>
                      <option value="attachment">{t('typeAttachment')}</option>
                    </select>
                  </label>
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
        <div className="message-search-nav-tray">
          <span className="message-search-count">
            {searchMatchesLength
              ? `${activeSearchIndex + 1}/${searchMatchesLength}`
              : t('noSearchResultCount')}
          </span>
          <button
            className="message-search-button"
            disabled={searchMatchesLength === 0 || isSearchingMessages}
            onClick={() => moveSearchResult('previous').catch(() => undefined)}
            title={t('prevResultTitle')}
            type="button"
          >
            <ChevronUp size={15} />
          </button>
          <button
            className="message-search-button"
            disabled={searchMatchesLength === 0 || isSearchingMessages}
            onClick={() => moveSearchResult('next').catch(() => undefined)}
            title={t('nextResultTitle')}
            type="button"
          >
            <ChevronDown size={15} />
          </button>
          <button
            className="message-search-button"
            onClick={clearSearch}
            title={t('clearSearchTitle')}
            type="button"
          >
            <X size={15} />
          </button>
        </div>
      ) : null}
    </div>
  )
}
