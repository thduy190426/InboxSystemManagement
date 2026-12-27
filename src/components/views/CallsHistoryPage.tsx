import '../../styles/core/new-pages-redesign.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Clock,
  Loader2,
  MessageCircle,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  RefreshCw,
  Search,
  Trash2,
  Video,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  clearAllCallHistory,
  deleteCallHistoryEntry,
  fetchAllCallHistory,
  type GlobalCallHistoryItem,
} from '../../services/api/chat/callsApi'
import { ConfirmDialog, type ConfirmDialogState } from '../ui/ConfirmDialog'
import { useInfiniteScroll } from '../../hooks/useInfiniteScroll'
import { localizeServerMessage } from '../../utils/localizeServerMessage'
import { formatLocalizedCallDuration } from '../../utils/callFormatters'
import { AvatarFallback } from '../ui/AvatarFallback'
import type { CallType } from '../../types'

type CallsFilter = 'all' | 'missed' | 'incoming' | 'outgoing' | 'video' | 'audio'

type CallsHistoryPageProps = {
  onOpenConversation: (conversationId: string) => void
  onStartCall?: (conversationId: string, type: CallType) => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
}

const CALLS_PAGE_SIZE = 25

function formatTimeHm(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function getDayGroupKey(value?: string | null): string {
  if (!value) return 'unknown'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return 'unknown'
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatDayGroupLabel(
  key: string,
  t: (k: string, opts?: Record<string, unknown>) => string,
): string {
  if (key === 'unknown') return '—'
  const parts = key.split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return key
  const target = new Date(parts[0], parts[1] - 1, parts[2])
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)

  if (target.getTime() === today.getTime()) {
    return t('callsPage.groupToday', { defaultValue: 'Hôm nay' })
  }
  if (target.getTime() === yesterday.getTime()) {
    return t('callsPage.groupYesterday', { defaultValue: 'Hôm qua' })
  }
  return `${String(parts[2]).padStart(2, '0')}/${String(parts[1]).padStart(2, '0')}/${parts[0]}`
}

function formatTotalDuration(seconds: number, isEnglish: boolean): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return isEnglish ? '0s' : '0 giây'
  }
  const hrs = Math.floor(seconds / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  const secs = Math.floor(seconds % 60)
  if (hrs > 0) {
    return isEnglish ? `${hrs}h ${mins}m` : `${hrs} giờ ${mins} phút`
  }
  if (mins > 0) {
    return isEnglish ? `${mins}m ${secs}s` : `${mins} phút ${secs} giây`
  }
  return isEnglish ? `${secs}s` : `${secs} giây`
}

function resolveCallStatusText(
  item: GlobalCallHistoryItem,
  t: (k: string, opts?: Record<string, unknown>) => string,
  isEnglish: boolean,
): string {
  if (item.isMissed) {
    return t('callsPage.statusMissed', { defaultValue: 'Cuộc gọi nhỡ' })
  }
  if (item.status === 'missed') {
    return item.direction === 'outgoing'
      ? t('callsPage.statusNoAnswer', { defaultValue: 'Không trả lời' })
      : t('callsPage.statusMissed', { defaultValue: 'Cuộc gọi nhỡ' })
  }
  if (item.status === 'declined') {
    return t('callsPage.statusDeclined', { defaultValue: 'Đã từ chối' })
  }
  if (item.status === 'cancelled') {
    return t('callsPage.statusCancelled', { defaultValue: 'Đã hủy' })
  }
  if (item.status === 'ongoing') {
    return t('callsPage.statusOngoing', { defaultValue: 'Đang diễn ra' })
  }
  if (item.status === 'ringing') {
    return t('callsPage.statusRinging', { defaultValue: 'Đang đổ chuông' })
  }
  const endedLabel =
    item.type === 'video'
      ? t('callsPage.videoCallEnded', {
          defaultValue: isEnglish ? 'Video Call Ended' : 'Cuộc gọi video đã kết thúc',
        })
      : t('callsPage.voiceCallEnded', {
          defaultValue: isEnglish ? 'Voice Call Ended' : 'Cuộc gọi thoại đã kết thúc',
        })
  if (item.durationSeconds > 0) {
    const durationText = item.durationLabel
      ? formatLocalizedCallDuration(item.durationLabel, isEnglish)
      : formatTotalDuration(item.durationSeconds, isEnglish)
    return `${endedLabel} · ${durationText}`
  }
  return endedLabel
}

export function CallsHistoryPage({
  onOpenConversation,
  onStartCall,
  pushToast,
}: CallsHistoryPageProps) {
  const { t, i18n } = useTranslation('common')
  const isEnglish = String(i18n.language || '').startsWith('en')

  const [filter, setFilter] = useState<CallsFilter>('all')
  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [calls, setCalls] = useState<GlobalCallHistoryItem[]>([])
  const [total, setTotal] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null)
  const [deletingCallId, setDeletingCallId] = useState<string | null>(null)
  const [isClearingAll, setIsClearingAll] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const scrollContainerRef = useRef<HTMLElement | null>(null)
  const requestSeqRef = useRef(0)
  const isLoadingMoreRef = useRef(false)
  const callsRef = useRef<GlobalCallHistoryItem[]>([])

  useEffect(() => {
    callsRef.current = calls
  }, [calls])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 260)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  const loadCalls = useCallback(async () => {
    requestSeqRef.current += 1
    const seq = requestSeqRef.current
    isLoadingMoreRef.current = false
    setIsLoading(true)
    setIsLoadingMore(false)
    setLoadError(null)
    setLoadMoreError(null)
    try {
      const res = await fetchAllCallHistory({
        filter,
        q: debouncedSearch,
        limit: CALLS_PAGE_SIZE,
        offset: 0,
      })
      if (requestSeqRef.current !== seq) return
      const nextCalls = Array.isArray(res.calls) ? res.calls : []
      callsRef.current = nextCalls
      setCalls(nextCalls)
      setTotal(Number(res.total || 0))
      setHasMore(Boolean(res.hasMore))
    } catch (err) {
      if (requestSeqRef.current !== seq) return
      callsRef.current = []
      setCalls([])
      setTotal(0)
      setHasMore(false)
      setLoadError(
        err instanceof Error && err.message ? err.message : '__default__',
      )
    } finally {
      if (requestSeqRef.current === seq) {
        setIsLoading(false)
      }
    }
  }, [debouncedSearch, filter, t])

  useEffect(() => {
    void loadCalls()
  }, [loadCalls])

  const handleLoadMore = useCallback(async () => {
    if (isLoading || isLoadingMoreRef.current || !hasMore) return
    const seq = requestSeqRef.current
    isLoadingMoreRef.current = true
    setIsLoadingMore(true)
    setLoadMoreError(null)
    try {
      const res = await fetchAllCallHistory({
        filter,
        q: debouncedSearch,
        limit: CALLS_PAGE_SIZE,
        offset: callsRef.current.length,
      })
      if (requestSeqRef.current !== seq) return
      const incoming = Array.isArray(res.calls) ? res.calls : []
      const existingIds = new Set(callsRef.current.map((item) => item.id))
      const uniqueIncoming = incoming.filter((item) => !existingIds.has(item.id))
      if (uniqueIncoming.length > 0) {
        const merged = [...callsRef.current, ...uniqueIncoming]
        callsRef.current = merged
        setCalls(merged)
      }
      // Prevent observer retry loops if server reports hasMore with 0 new rows.
      setHasMore(Boolean(res.hasMore) && uniqueIncoming.length > 0)
      if (typeof res.total === 'number' && Number.isFinite(res.total)) {
        setTotal(res.total)
      }
    } catch (err) {
      if (requestSeqRef.current !== seq) return
      const rawMessage = err instanceof Error && err.message ? err.message : '__default__'
      setLoadMoreError(rawMessage)
      const localized =
        rawMessage === '__default__'
          ? t('callsPage.loadMoreError', { defaultValue: 'Không thể tải thêm cuộc gọi. Nhấn để thử lại!' })
          : localizeServerMessage(rawMessage, i18n.language)
      pushToast(localized, 'error')
    } finally {
      if (requestSeqRef.current === seq) {
        isLoadingMoreRef.current = false
        setIsLoadingMore(false)
      }
    }
  }, [debouncedSearch, filter, hasMore, i18n.language, isLoading, pushToast, t])

  const loadMoreSentinelRef = useInfiniteScroll<HTMLDivElement>({
    rootRef: scrollContainerRef,
    enabled: !isLoading && calls.length > 0,
    hasMore,
    isLoading: isLoadingMore,
    hasError: Boolean(loadError || loadMoreError),
    itemCount: calls.length,
    rootMargin: '280px 0px',
    onLoadMore: handleLoadMore,
  })

  const stats = useMemo(() => {
    let missedCount = 0
    let totalSeconds = 0
    for (const c of calls) {
      if (c.isMissed || c.status === 'declined' || c.status === 'cancelled') {
        missedCount += 1
      }
      if (c.durationSeconds > 0) {
        totalSeconds += c.durationSeconds
      }
    }
    return { missedCount, totalSeconds }
  }, [calls])

  const groupedCalls = useMemo(() => {
    const groups: Array<{ key: string; label: string; items: GlobalCallHistoryItem[] }> = []
    const indexByKey = new Map<string, number>()
    for (const item of calls) {
      const key = getDayGroupKey(item.startedAt)
      let idx = indexByKey.get(key)
      if (idx === undefined) {
        idx = groups.length
        indexByKey.set(key, idx)
        groups.push({ key, label: formatDayGroupLabel(key, t), items: [] })
      }
      groups[idx].items.push(item)
    }
    return groups
  }, [calls, t])

  const handleDeleteCall = useCallback(async (callId: string) => {
    if (deletingCallId) return
    setDeletingCallId(callId)
    try {
      await deleteCallHistoryEntry(callId)
      setCalls((prev) => {
        const next = prev.filter((item) => item.id !== callId)
        callsRef.current = next
        return next
      })
      setTotal((prev) => Math.max(0, prev - 1))
      pushToast(t('callsPage.deleteOneSuccess', { defaultValue: 'Đã xóa bản ghi cuộc gọi!' }), 'info')
    } catch (err) {
      pushToast(
        err instanceof Error && err.message
          ? localizeServerMessage(err.message, i18n.language)
          : t('callsPage.deleteOneError', { defaultValue: 'Không thể xóa bản ghi cuộc gọi!' }),
        'error',
      )
    } finally {
      setDeletingCallId(null)
    }
  }, [deletingCallId, i18n.language, pushToast, t])

  const handleConfirmClearAll = useCallback(async () => {
    if (isClearingAll) return
    setIsClearingAll(true)
    try {
      await clearAllCallHistory()
      callsRef.current = []
      setCalls([])
      setTotal(0)
      setHasMore(false)
      setConfirmDialog(null)
      pushToast(t('callsPage.clearAllSuccess', { defaultValue: 'Đã xóa toàn bộ lịch sử cuộc gọi!' }), 'info')
    } catch (err) {
      pushToast(
        err instanceof Error && err.message
          ? localizeServerMessage(err.message, i18n.language)
          : t('callsPage.clearAllError', { defaultValue: 'Không thể xóa lịch sử cuộc gọi!' }),
        'error',
      )
    } finally {
      setIsClearingAll(false)
    }
  }, [i18n.language, isClearingAll, pushToast, t])

  const hasActiveFilters = filter !== 'all' || Boolean(debouncedSearch)

  const filterTabs: Array<{ id: CallsFilter; label: string; icon: typeof PhoneCall }> = [
    { id: 'all', label: t('callsPage.filterAll', { defaultValue: 'Tất cả' }), icon: PhoneCall },
    { id: 'missed', label: t('callsPage.filterMissed', { defaultValue: 'Cuộc gọi nhỡ' }), icon: PhoneMissed },
    { id: 'incoming', label: t('callsPage.filterIncoming', { defaultValue: 'Cuộc gọi đến' }), icon: PhoneIncoming },
    { id: 'outgoing', label: t('callsPage.filterOutgoing', { defaultValue: 'Cuộc gọi đi' }), icon: PhoneOutgoing },
    { id: 'video', label: t('callsPage.filterVideo', { defaultValue: 'Video' }), icon: Video },
    { id: 'audio', label: t('callsPage.filterAudio', { defaultValue: 'Thoại' }), icon: Phone },
  ]

  return (
    <section
      ref={scrollContainerRef}
      className="calls-page-viewport ui-view-enter"
      aria-label={t('callsPage.title', { defaultValue: 'Lịch sử cuộc gọi' })}
    >
      <div className="calls-page-shell">
        <div className="calls-sticky-header">
          <header className="calls-page-header">
            <div className="feed-page-header__title">
              <span className="feed-page-header__icon" aria-hidden="true">
                <PhoneCall size={22} />
              </span>
              <div className="feed-page-header__copy">
                <h1>
                  <span>{t('callsPage.title', { defaultValue: 'Lịch sử cuộc gọi' })}</span>
                  {total > 0 ? <span className="calls-page-count">{total}</span> : null}
                </h1>
                <p>
                  {t('callsPage.subtitle', {
                    defaultValue: 'Theo dõi tất cả cuộc gọi thoại và video trên mọi cuộc trò chuyện.',
                  })}
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {total > 0 ? (
                <button
                  type="button"
                  className="feed-refresh-btn is-danger"
                  disabled={isLoading || isClearingAll}
                  onClick={() =>
                    setConfirmDialog({
                      title: t('callsPage.clearAllConfirmTitle', { defaultValue: 'Xóa toàn bộ lịch sử cuộc gọi?' }),
                      description: t('callsPage.clearAllConfirmDesc', {
                        defaultValue: 'Thao tác này chỉ ẩn lịch sử cuộc gọi ở phía bạn và không ảnh hưởng tới người khác.',
                      }),
                      confirmLabel: t('callsPage.clearAllBtn', { defaultValue: 'Xóa tất cả' }),
                      cancelLabel: t('cancel', { defaultValue: 'Hủy' }),
                      tone: 'danger',
                      onConfirm: handleConfirmClearAll,
                    })
                  }
                >
                  <Trash2 size={15} aria-hidden="true" />
                  <span className="feed-refresh-label">{t('callsPage.clearAllBtn', { defaultValue: 'Xóa tất cả' })}</span>
                </button>
              ) : null}
              <button
                type="button"
                className="feed-refresh-btn feed-header-refresh-btn"
                disabled={isLoading}
                onClick={() => void loadCalls()}
                title={t('feed.refreshShort', { defaultValue: 'Làm mới' })}
                aria-label={t('feed.refreshShort', { defaultValue: 'Làm mới' })}
              >
                <RefreshCw size={15} className={isLoading ? 'animate-spin' : undefined} />
                <span className="feed-refresh-label">{t('feed.refreshShort', { defaultValue: 'Làm mới' })}</span>
              </button>
            </div>
          </header>

          <div className="calls-toolbar-row">
            <label className="calls-search-box">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t('callsPage.searchPlaceholder', { defaultValue: 'Tìm theo tên hoặc nhóm...' })}
                aria-label={t('callsPage.searchPlaceholder', { defaultValue: 'Tìm theo tên hoặc nhóm...' })}
              />
              {searchInput ? (
                <button
                  type="button"
                  className="calls-search-clear"
                  onClick={() => setSearchInput('')}
                  aria-label={t('callsPage.clearSearch', { defaultValue: 'Xóa tìm kiếm' })}
                >
                  <X size={14} />
                </button>
              ) : null}
            </label>
          </div>

          <div className="feed-filter-bar" role="tablist" aria-label={t('callsPage.filterAria', { defaultValue: 'Lọc cuộc gọi' })}>
            {filterTabs.map((item) => {
              const Icon = item.icon
              const active = filter === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`timeline-filter-pill feed-filter-pill${active ? ' is-active' : ''}`}
                  onClick={() => setFilter(item.id)}
                >
                  <Icon size={14} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        {!isLoading && !loadError && calls.length > 0 ? (
          <div className="calls-summary-strip">
            <span className="calls-summary-chip">
              <PhoneCall size={13} aria-hidden="true" />
              <span>
                {t('callsPage.summaryShown', {
                  count: calls.length,
                  defaultValue: `Đang hiện ${calls.length} cuộc gọi`,
                })}
              </span>
            </span>
            {stats.missedCount > 0 ? (
              <span className="calls-summary-chip is-danger">
                <PhoneMissed size={13} aria-hidden="true" />
                <span>
                  {t('callsPage.summaryMissed', {
                    count: stats.missedCount,
                    defaultValue: `${stats.missedCount} nhỡ/hủy`,
                  })}
                </span>
              </span>
            ) : null}
            {stats.totalSeconds > 0 ? (
              <span className="calls-summary-chip is-accent">
                <Clock size={13} aria-hidden="true" />
                <span>
                  {formatTotalDuration(stats.totalSeconds, isEnglish)}
                </span>
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="calls-list-card">
          {isLoading ? (
            <div className="calls-skeleton-list" aria-busy="true">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div className="calls-skeleton-row" key={idx}>
                  <span className="skeleton-loader calls-skeleton-avatar" />
                  <div className="calls-skeleton-copy">
                    <span className="skeleton-loader calls-skeleton-line" />
                    <span className="skeleton-loader calls-skeleton-line is-short" />
                  </div>
                  <span className="skeleton-loader calls-skeleton-btn" />
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="feed-state-card" role="alert">
              <PhoneMissed size={28} strokeWidth={1.5} />
              <h2>{t('callsPage.loadErrorTitle', { defaultValue: 'Không thể tải dữ liệu' })}</h2>
              <p>
                {loadError === '__default__'
                  ? t('callsPage.loadError', { defaultValue: 'Không thể tải lịch sử cuộc gọi!' })
                  : localizeServerMessage(loadError, i18n.language)}
              </p>
              <button type="button" className="profile-btn profile-btn--primary" onClick={() => void loadCalls()}>
                <RefreshCw size={15} />
                <span>{t('feed.retry', { defaultValue: 'Thử lại' })}</span>
              </button>
            </div>
          ) : calls.length === 0 ? (
            <div className="feed-state-card">
              <PhoneCall size={28} strokeWidth={1.5} />
              <h2>
                {hasActiveFilters
                  ? t('callsPage.emptyFilteredTitle', { defaultValue: 'Không tìm thấy cuộc gọi phù hợp' })
                  : t('callsPage.emptyTitle', { defaultValue: 'Chưa có cuộc gọi nào' })}
              </h2>
              <p>
                {hasActiveFilters
                  ? t('callsPage.emptyFilteredDesc', {
                      defaultValue: 'Thử đổi bộ lọc hoặc từ khóa tìm kiếm khác.',
                    })
                  : t('callsPage.emptyDesc', {
                      defaultValue: 'Các cuộc gọi thoại và video của bạn sẽ hiển thị tại đây.',
                    })}
              </p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  className="feed-refresh-btn"
                  onClick={() => {
                    setFilter('all')
                    setSearchInput('')
                    setDebouncedSearch('')
                  }}
                >
                  <X size={14} />
                  <span>{t('callsPage.clearFilters', { defaultValue: 'Xóa bộ lọc' })}</span>
                </button>
              ) : null}
            </div>
          ) : (
            <div className="calls-groups-stack">
              {groupedCalls.map((group) => (
                <div className="calls-day-group" key={group.key}>
                  <div className="calls-day-header">
                    <span>{group.label}</span>
                    <small>{group.items.length}</small>
                  </div>
                  <div className="calls-rows-list">
                    {group.items.map((item) => {
                      const isVideo = item.type === 'video'
                      const isGroup = item.conversationType === 'group'
                      const isMissedOrFailed =
                        item.isMissed || item.status === 'declined' || item.status === 'cancelled'
                      const statusText = resolveCallStatusText(item, t, isEnglish)

                      return (
                        <article className={`calls-row${isMissedOrFailed ? ' is-missed' : ''}`} key={item.id}>
                          <button
                            type="button"
                            className="calls-row__clickable"
                            onClick={() => onOpenConversation(item.conversationId)}
                          >
                            <AvatarFallback
                              className="calls-row__avatar"
                              name={item.conversationName}
                              src={item.conversationAvatar}
                            />
                            <div className="calls-row__main">
                              <div className="calls-row__title-line">
                                <strong>{item.conversationName}</strong>
                                <span className={`calls-row__type-badge${isVideo ? ' is-video' : ''}`}>
                                  {isVideo ? <Video size={11} /> : <Phone size={11} />}
                                  <span>
                                    {isVideo
                                      ? t('callsPage.filterVideo', { defaultValue: 'Video' })
                                      : t('callsPage.filterAudio', { defaultValue: 'Thoại' })}
                                  </span>
                                </span>
                              </div>
                              <div className="calls-row__meta-line">
                                <span className={`calls-row__dir-icon${isMissedOrFailed ? ' is-danger' : ''}`}>
                                  {isMissedOrFailed ? (
                                    <PhoneMissed size={13} />
                                  ) : item.direction === 'outgoing' ? (
                                    <PhoneOutgoing size={13} />
                                  ) : (
                                    <PhoneIncoming size={13} />
                                  )}
                                </span>
                                <span className={`calls-row__status${isMissedOrFailed ? ' is-danger-text' : ''}`}>{statusText}</span>
                                {isGroup && item.caller?.fullName ? (
                                  <span className="calls-row__caller-wrap" title={item.caller.fullName}>
                                    <span className="calls-row__dot" aria-hidden="true">·</span>
                                    <span className="calls-row__caller">{item.caller.fullName}</span>
                                  </span>
                                ) : null}
                                <span className="calls-row__time-wrap">
                                  <span className="calls-row__dot" aria-hidden="true">·</span>
                                  <span className="calls-row__time">{formatTimeHm(item.startedAt)}</span>
                                </span>
                              </div>
                            </div>
                          </button>

                          <div className="calls-row__actions">
                            <button
                              type="button"
                              className="calls-row__action-btn"
                              disabled={deletingCallId === item.id}
                              onClick={() => void handleDeleteCall(item.id)}
                              title={t('callsPage.deleteCall', { defaultValue: 'Xóa khỏi lịch sử' })}
                              aria-label={t('callsPage.deleteCall', { defaultValue: 'Xóa khỏi lịch sử' })}
                            >
                              {deletingCallId === item.id ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                            </button>
                            <button
                              type="button"
                              className="calls-row__action-btn"
                              onClick={() => onOpenConversation(item.conversationId)}
                              title={t('callsPage.openChat', { defaultValue: 'Mở cuộc trò chuyện' })}
                              aria-label={t('callsPage.openChat', { defaultValue: 'Mở cuộc trò chuyện' })}
                            >
                              <MessageCircle size={16} />
                            </button>
                            {onStartCall ? (
                              <button
                                type="button"
                                className="calls-row__action-btn is-primary"
                                onClick={() => onStartCall(item.conversationId, item.type)}
                                title={t('callsPage.callAgain', { defaultValue: 'Gọi lại' })}
                                aria-label={t('callsPage.callAgain', { defaultValue: 'Gọi lại' })}
                              >
                                {isVideo ? <Video size={16} /> : <Phone size={16} />}
                              </button>
                            ) : null}
                          </div>
                        </article>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {!isLoading && !loadError && hasMore && calls.length > 0 ? (
            <div
              ref={loadMoreSentinelRef}
              className="search-load-more-wrap calls-load-more-sentinel"
              aria-live="polite"
            >
              {loadMoreError ? (
                <p className="calls-load-more-error" role="alert">
                  {loadMoreError === '__default__'
                    ? t('callsPage.loadMoreError', { defaultValue: 'Không thể tải thêm cuộc gọi. Nhấn để thử lại!' })
                    : localizeServerMessage(loadMoreError, i18n.language)}
                </p>
              ) : null}
              <button
                type="button"
                className={`search-load-more-btn${loadMoreError ? ' is-retry' : ''}`}
                disabled={isLoadingMore}
                onClick={() => void handleLoadMore()}
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                    <span>{t('search.loadingMore', { defaultValue: 'Đang tải thêm...' })}</span>
                  </>
                ) : loadMoreError ? (
                  <>
                    <RefreshCw size={15} aria-hidden="true" />
                    <span>{t('feed.retry', { defaultValue: 'Thử lại' })}</span>
                  </>
                ) : (
                  <span>{t('search.loadMore', { defaultValue: 'Xem thêm' })}</span>
                )}
              </button>
            </div>
          ) : !isLoading && !loadError && calls.length > CALLS_PAGE_SIZE ? (
            <p className="calls-end-note" aria-live="polite">
              {t('callsPage.allLoaded', {
                count: calls.length,
                defaultValue: `Đã hiển thị tất cả ${calls.length} cuộc gọi`,
              })}
            </p>
          ) : null}
        </div>
      </div>
      <ConfirmDialog
        dialog={confirmDialog}
        isWorking={isClearingAll}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={() => void handleConfirmClearAll()}
      />
    </section>
  )
}
