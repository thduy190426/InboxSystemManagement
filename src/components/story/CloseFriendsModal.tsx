import '../../styles/story/studio-creator.css'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X, Star, Search, Check, Plus, Loader2, RefreshCw } from 'lucide-react'
import { fetchFriends } from '../../services/api/contactApi'
import { storyApi } from '../../services/api/storyApi'
import { AvatarFallback } from '../ui/AvatarFallback'
import { useTranslation } from 'react-i18next'
import { foldVietnamese } from '../../utils/searchUtils'
import type { ContactUser } from '../../types'

type CloseFriendsModalProps = {
  onClose: () => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

export function CloseFriendsModal({ onClose, pushToast }: CloseFriendsModalProps) {
  const { t } = useTranslation('story')
  const [friends, setFriends] = useState<ContactUser[]>([])
  const [closeFriendIds, setCloseFriendIds] = useState<Set<number>>(new Set())
  const [searchTerm, setSearchTerm] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [pendingIds, setPendingIds] = useState<Set<number>>(new Set())
  const [mounted, setMounted] = useState(false)
  const [isClosing, setIsClosing] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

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
        setCloseFriendIds(new Set(closeFriendsRes.data.map(f => Number(f.id))))
      }
    } catch (err: any) {
      console.error('Failed to load close friends data:', err)
      const msg = err?.message || t('loadCloseFriendsError', { defaultValue: 'Không thể tải danh sách Bạn thân.' })
      setLoadError(msg)
      if (pushToast) pushToast(msg, 'error')
    } finally {
      setLoading(false)
    }
  }, [pushToast, t])

  useEffect(() => {
    setMounted(true)
    loadData()
    return () => setMounted(false)
  }, [loadData])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [requestClose])

  const handleToggle = async (friendId: number) => {
    if (pendingIds.has(friendId)) return
    setPendingIds(prev => {
      const next = new Set(prev)
      next.add(friendId)
      return next
    })
    const wasCloseFriend = closeFriendIds.has(friendId)
    setCloseFriendIds(prev => {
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
      setCloseFriendIds(prev => {
        const next = new Set(prev)
        if (wasCloseFriend) next.add(friendId)
        else next.delete(friendId)
        return next
      })
      if (pushToast) pushToast(t('toggleCloseFriendErr'), 'error')
    } finally {
      setPendingIds(prev => {
        const next = new Set(prev)
        next.delete(friendId)
        return next
      })
    }
  }

  const filteredFriends = useMemo(() => {
    const normalizedQuery = foldVietnamese(searchTerm)
    if (!normalizedQuery) return friends
    return friends.filter((friend) => {
      const haystack = foldVietnamese(
        [friend.nickname, friend.displayName, friend.fullName, friend.handle, friend.email]
          .filter(Boolean)
          .join(' '),
      )
      return haystack.includes(normalizedQuery)
    })
  }, [friends, searchTerm])

  if (!mounted || typeof document === 'undefined') return null

  return createPortal(
    <div
      className={`close-friends-overlay${isClosing ? ' is-closing' : ''}`}
      onClick={requestClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('manageCloseFriends')}
    >
      <div
        className={`close-friends-modal${isClosing ? ' is-closing' : ''}`}
        onClick={e => e.stopPropagation()}
      >
        <header className="close-friends-header">
          <h3>
            <Star size={20} fill="#10b981" color="#10b981" />
            {t('manageCloseFriends')}
          </h3>
          <button
            className="story-action-icon-btn"
            onClick={requestClose}
            type="button"
            aria-label={t('close', { defaultValue: 'Đóng' })}
          >
            <X size={20} />
          </button>
        </header>

        <p className="close-friends-desc">
          {t('closeFriendsDesc')}
        </p>

        <div className="close-friends-search-wrap" style={{ position: 'relative' }}>
          <Search
            size={18}
            style={{
              position: 'absolute',
              left: '30px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: '#94a3b8',
              pointerEvents: 'none',
            }}
          />
          <input
            type="text"
            className="close-friends-search-input"
            placeholder={t('searchFriendsPlaceholder')}
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
          />
        </div>

        <div className="close-friends-list">
          {loading ? (
            <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-secondary)' }}>
              <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px' }} />
              <span>{t('loadingList', { defaultValue: 'Đang tải danh sách...' })}</span>
            </div>
          ) : loadError ? (
            <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
              <span>{loadError}</span>
              <button
                type="button"
                className="cp-btn cp-btn--secondary"
                onClick={loadData}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <RefreshCw size={14} />
                <span>{t('retry', { defaultValue: 'Thử lại' })}</span>
              </button>
            </div>
          ) : filteredFriends.length === 0 ? (
            <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-secondary)' }}>
              {t('noFriendsFound')}
            </div>
          ) : (
            filteredFriends.map(friend => {
              const numId = Number(friend.userId || friend.id)
              const isCloseFriend = closeFriendIds.has(numId)
              const isToggling = pendingIds.has(numId)

              return (
                <div
                  key={friend.id}
                  role="button"
                  tabIndex={0}
                  className="close-friends-row"
                  onClick={() => !isToggling && handleToggle(numId)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      if (!isToggling) handleToggle(numId)
                    }
                  }}
                >
                  <div className="close-friend-user-info">
                    <AvatarFallback name={friend.fullName} src={friend.avatarUrl || ''} />
                    <div className="close-friend-name">
                      <strong>{friend.nickname || friend.fullName}</strong>
                      <small>@{friend.handle || friend.email}</small>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={`close-friend-toggle-btn ${isCloseFriend ? 'is-active' : 'is-inactive'}`}
                    disabled={isToggling}
                    onClick={e => {
                      e.stopPropagation()
                      handleToggle(numId)
                    }}
                  >
                    {isToggling ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : isCloseFriend ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Check size={14} /> {t('closeFriends')}
                      </span>
                    ) : (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Plus size={14} /> {t('addAction', { defaultValue: 'Thêm' })}
                      </span>
                    )}
                  </button>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
