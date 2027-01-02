import '../../styles/story/studio-creator.css'
import { useState, useEffect, useCallback, useId, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  AtSign,
  Check,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  ShieldCheck,
  Star,
  Users,
  X,
} from 'lucide-react'
import { fetchFriends } from '../../services/api/contactApi'
import { storyApi } from '../../services/api/storyApi'
import { AvatarFallback } from '../ui/AvatarFallback'
import { VerifiedBadge } from '../ui/VerifiedBadge'
import { useFocusTrap } from '../../hooks/ui/useFocusTrap'
import { useTranslation } from 'react-i18next'
import { foldVietnamese } from '../../utils/searchUtils'
import type { ContactUser } from '../../types'

type CloseFriendsModalProps = {
  onClose: () => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

type CloseFriendsFilter = 'all' | 'selected'

export function CloseFriendsModal({ onClose, pushToast }: CloseFriendsModalProps) {
  const { t } = useTranslation('story')
  const titleId = useId()
  const descId = useId()
  const modalRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const closeTimerRef = useRef<number | null>(null)

  const [friends, setFriends] = useState<ContactUser[]>([])
  const [closeFriendIds, setCloseFriendIds] = useState<Set<number>>(new Set())
  const [searchTerm, setSearchTerm] = useState('')
  const [filterMode, setFilterMode] = useState<CloseFriendsFilter>('all')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [pendingIds, setPendingIds] = useState<Set<number>>(new Set())
  const [mounted, setMounted] = useState(false)
  const [isClosing, setIsClosing] = useState(false)

  const requestClose = useCallback(() => {
    if (isClosing) return
    setIsClosing(true)
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const delay = prefersReducedMotion ? 0 : 190
    if (delay === 0) {
      onClose()
      return
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      onClose()
    }, delay)
  }, [isClosing, onClose])

  useFocusTrap(modalRef, mounted && !isClosing, {
    initialFocusRef: searchInputRef,
    onEscape: requestClose,
  })

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  const loadData = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const [friendsList, closeFriendsRes] = await Promise.all([
        fetchFriends(),
        storyApi.getCloseFriends(),
      ])
      setFriends(friendsList || [])
      if (closeFriendsRes?.success && Array.isArray(closeFriendsRes.data)) {
        setCloseFriendIds(new Set(closeFriendsRes.data.map((f) => Number(f.id))))
      }
    } catch (err: any) {
      console.error('Failed to load close friends data:', err)
      const msg = err?.message || t('loadCloseFriendsError', { defaultValue: 'Không thể tải danh sách Bạn thân' })
      setLoadError(msg)
      if (pushToast) pushToast(msg, 'error')
    } finally {
      setLoading(false)
    }
  }, [pushToast, t])

  useEffect(() => {
    setMounted(true)
    void loadData()
    return () => setMounted(false)
  }, [loadData])

  const handleToggle = async (friendId: number) => {
    if (pendingIds.has(friendId)) return
    setPendingIds((prev) => {
      const next = new Set(prev)
      next.add(friendId)
      return next
    })
    const wasCloseFriend = closeFriendIds.has(friendId)
    setCloseFriendIds((prev) => {
      const next = new Set(prev)
      if (wasCloseFriend) {
        next.delete(friendId)
      } else {
        next.add(friendId)
      }
      return next
    })

    try {
      const res = await storyApi.toggleCloseFriend(friendId)
      if (res?.success) {
        if (pushToast) {
          pushToast(res.isCloseFriend ? t('addedCloseFriend') : t('removedCloseFriend'), 'info')
        }
      }
    } catch (err) {
      console.error('Failed to toggle close friend:', err)
      setCloseFriendIds((prev) => {
        const next = new Set(prev)
        if (wasCloseFriend) next.add(friendId)
        else next.delete(friendId)
        return next
      })
      if (pushToast) pushToast(t('toggleCloseFriendErr'), 'error')
    } finally {
      setPendingIds((prev) => {
        const next = new Set(prev)
        next.delete(friendId)
        return next
      })
    }
  }

  const selectedCount = useMemo(() => {
    let count = 0
    for (const friend of friends) {
      const numId = Number(friend.userId || friend.id)
      if (closeFriendIds.has(numId)) count += 1
    }
    return count
  }, [friends, closeFriendIds])

  const filteredFriends = useMemo(() => {
    const normalizedQuery = foldVietnamese(searchTerm)
    return friends
      .filter((friend) => {
        if (filterMode === 'selected') {
          const numId = Number(friend.userId || friend.id)
          if (!closeFriendIds.has(numId)) return false
        }
        if (!normalizedQuery) return true
        const haystack = foldVietnamese(
          [friend.nickname, friend.displayName, friend.fullName, friend.handle, friend.email]
            .filter(Boolean)
            .join(' '),
        )
        return haystack.includes(normalizedQuery)
      })
      .sort((a, b) => {
        const aSelected = closeFriendIds.has(Number(a.userId || a.id)) ? 0 : 1
        const bSelected = closeFriendIds.has(Number(b.userId || b.id)) ? 0 : 1
        if (aSelected !== bSelected) return aSelected - bSelected
        const nameA = (a.nickname || a.displayName || a.fullName || '').trim()
        const nameB = (b.nickname || b.displayName || b.fullName || '').trim()
        return nameA.localeCompare(nameB, 'vi')
      })
  }, [friends, searchTerm, filterMode, closeFriendIds])

  const hasActiveSearch = searchTerm.trim().length > 0

  if (!mounted || typeof document === 'undefined') return null

  return createPortal(
    <div
      className={`close-friends-overlay${isClosing ? ' is-closing' : ''}`}
      onClick={requestClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
    >
      <div
        ref={modalRef}
        className={`close-friends-modal${isClosing ? ' is-closing' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="close-friends-sheet-handle" aria-hidden="true" />

        <header className="close-friends-header">
          <div className="close-friends-header-main">
            <span className="close-friends-header-icon" aria-hidden="true">
              <Star size={19} fill="currentColor" strokeWidth={1.75} />
            </span>
            <div className="close-friends-header-copy">
              <h2 id={titleId}>{t('manageCloseFriends')}</h2>
              <span className="close-friends-header-subtitle">
                {loading
                  ? t('loadingList', { defaultValue: 'Đang tải danh sách' })
                  : t('closeFriendsSummary', {
                      selected: selectedCount,
                      total: friends.length,
                      defaultValue: `${selectedCount} / ${friends.length} bạn bè đã chọn`,
                    })}
              </span>
            </div>
          </div>
          <button
            className="close-friends-close-btn"
            data-modal-close="true"
            onClick={requestClose}
            type="button"
            aria-label={t('close', { defaultValue: 'Đóng' })}
            title={t('close', { defaultValue: 'Đóng' })}
          >
            <X size={18} />
          </button>
        </header>

        <div className="close-friends-controls">
          <p id={descId} className="close-friends-desc">
            <span className="close-friends-desc-icon" aria-hidden="true">
              <ShieldCheck size={16} />
            </span>
            <span>{t('closeFriendsDesc')}</span>
          </p>

          <div className="close-friends-search-box">
            <Search size={17} className="close-friends-search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              className="close-friends-search-input"
              placeholder={t('searchFriendsPlaceholder')}
              aria-label={t('searchFriends', { defaultValue: 'Tìm kiếm bạn bè' })}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {hasActiveSearch && (
              <button
                type="button"
                className="close-friends-search-clear"
                onClick={() => {
                  setSearchTerm('')
                  searchInputRef.current?.focus()
                }}
                aria-label={t('clearSearch', { defaultValue: 'Xóa từ khóa' })}
                title={t('clearSearch', { defaultValue: 'Xóa từ khóa' })}
              >
                <X size={14} />
              </button>
            )}
          </div>

          {!loading && !loadError && friends.length > 0 && (
            <div
              className="close-friends-filter-tabs"
              role="tablist"
              aria-label={t('closeFriendsFilterAria', { defaultValue: 'Lọc danh sách bạn thân' })}
            >
              <button
                type="button"
                role="tab"
                aria-selected={filterMode === 'all'}
                className={`close-friends-filter-tab${filterMode === 'all' ? ' is-active' : ''}`}
                onClick={() => setFilterMode('all')}
              >
                <Users size={14} aria-hidden="true" />
                <span>{t('allTab', { defaultValue: 'Tất cả' })}</span>
                <span className="close-friends-filter-count">{friends.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filterMode === 'selected'}
                className={`close-friends-filter-tab${filterMode === 'selected' ? ' is-active' : ''}`}
                onClick={() => setFilterMode('selected')}
              >
                <Star
                  size={14}
                  aria-hidden="true"
                  fill={filterMode === 'selected' ? 'currentColor' : 'none'}
                />
                <span>{t('closeFriends')}</span>
                <span className="close-friends-filter-count">{selectedCount}</span>
              </button>
            </div>
          )}
        </div>

        <div className="close-friends-list" role="list">
          {loading ? (
            <div className="close-friends-state" role="status" aria-live="polite">
              <span className="close-friends-state-icon">
                <Loader2 size={22} className="animate-spin" aria-hidden="true" />
              </span>
              <p>{t('loadingList', { defaultValue: 'Đang tải danh sách' })}</p>
            </div>
          ) : loadError ? (
            <div className="close-friends-state is-error" role="alert">
              <span className="close-friends-state-icon">
                <AlertCircle size={22} aria-hidden="true" />
              </span>
              <p>{loadError}</p>
              <button
                type="button"
                className="close-friends-state-btn"
                onClick={() => void loadData()}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>{t('retry', { defaultValue: 'Thử lại' })}</span>
              </button>
            </div>
          ) : filteredFriends.length === 0 ? (
            <div className="close-friends-state" role="status">
              <span className="close-friends-state-icon">
                {hasActiveSearch ? (
                  <SearchX size={22} aria-hidden="true" />
                ) : filterMode === 'selected' ? (
                  <Star size={22} aria-hidden="true" />
                ) : (
                  <Users size={22} aria-hidden="true" />
                )}
              </span>
              <p>
                {hasActiveSearch
                  ? t('noFriendsFound')
                  : filterMode === 'selected'
                    ? t('noCloseFriendsSelected', {
                        defaultValue: 'Bạn chưa thêm ai vào danh sách Bạn thân',
                      })
                    : t('noFriendsToChoose', {
                        defaultValue: 'Chưa có bạn bè nào để thêm vào danh sách',
                      })}
              </p>
              {(hasActiveSearch || filterMode === 'selected') && (
                <button
                  type="button"
                  className="close-friends-state-btn"
                  onClick={() => {
                    setSearchTerm('')
                    setFilterMode('all')
                  }}
                >
                  <Users size={14} aria-hidden="true" />
                  <span>{t('showAllFriends', { defaultValue: 'Xem tất cả bạn bè' })}</span>
                </button>
              )}
            </div>
          ) : (
            filteredFriends.map((friend) => {
              const numId = Number(friend.userId || friend.id)
              const isCloseFriend = closeFriendIds.has(numId)
              const isToggling = pendingIds.has(numId)
              const displayName = friend.nickname || friend.displayName || friend.fullName
              const hasHandle = Boolean(friend.handle && friend.handle.trim())
              const subText = hasHandle ? friend.handle!.trim().replace(/^@/, '') : friend.email

              return (
                <div
                  key={friend.id}
                  role="listitem"
                  className={`close-friends-row${isCloseFriend ? ' is-selected' : ''}${isToggling ? ' is-pending' : ''}`}
                  onClick={() => !isToggling && void handleToggle(numId)}
                >
                  <div className="close-friend-user-info">
                    <span className={`close-friend-avatar-wrap${isCloseFriend ? ' is-selected' : ''}`}>
                      <AvatarFallback
                        className="close-friend-avatar"
                        name={displayName}
                        src={friend.avatarUrl || ''}
                      />
                      {isCloseFriend && (
                        <span className="close-friend-avatar-badge" aria-hidden="true">
                          <Star size={10} fill="currentColor" strokeWidth={2} />
                        </span>
                      )}
                    </span>

                    <div className="close-friend-name">
                      <span className="close-friend-name-line">
                        <strong title={displayName}>{displayName}</strong>
                        <VerifiedBadge
                          verified={friend.isVerifiedBadge}
                          role={friend.role}
                          size="xs"
                        />
                      </span>
                      {subText && (
                        <small className="close-friend-subline" title={hasHandle ? `@${subText}` : subText}>
                          {hasHandle ? (
                            <AtSign size={12} aria-hidden="true" />
                          ) : (
                            <Mail size={12} aria-hidden="true" />
                          )}
                          <span>{subText}</span>
                        </small>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-pressed={isCloseFriend}
                    aria-label={
                      isCloseFriend
                        ? t('removeCloseFriendAria', {
                            name: displayName,
                            defaultValue: `Gỡ ${displayName} khỏi Bạn thân`,
                          })
                        : t('addCloseFriendAria', {
                            name: displayName,
                            defaultValue: `Thêm ${displayName} vào Bạn thân`,
                          })
                    }
                    className={`close-friend-toggle-btn ${isCloseFriend ? 'is-active' : 'is-inactive'}`}
                    disabled={isToggling}
                    onClick={(e) => {
                      e.stopPropagation()
                      void handleToggle(numId)
                    }}
                  >
                    {isToggling ? (
                      <Loader2 size={14} className="animate-spin" aria-hidden="true" />
                    ) : isCloseFriend ? (
                      <>
                        <Check size={14} strokeWidth={2.4} aria-hidden="true" />
                        <span>{t('closeFriends')}</span>
                      </>
                    ) : (
                      <>
                        <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
                        <span>{t('addAction', { defaultValue: 'Thêm' })}</span>
                      </>
                    )}
                  </button>
                </div>
              )
            })
          )}
        </div>

        <footer className="close-friends-footer">
          <div className="close-friends-footer-count">
            <Star size={14} fill="currentColor" aria-hidden="true" />
            <span>
              {t('closeFriendsSelectedBadge', {
                count: selectedCount,
                defaultValue: `${selectedCount} bạn thân`,
              })}
            </span>
          </div>
          <button
            type="button"
            className="close-friends-done-btn"
            data-modal-confirm="true"
            onClick={requestClose}
          >
            <Check size={15} strokeWidth={2.4} aria-hidden="true" />
            <span>{t('done', { defaultValue: 'Xong' })}</span>
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}
