import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { X, Search, Users, MessageCircle, IdCard, Loader2, AlertCircle, RotateCw } from 'lucide-react'
import { fetchMutualFriends } from '../../services/api/contactApi'
import type { ContactUser, MutualFriendDetail } from '../../types'
import { AvatarFallback } from './AvatarFallback'
import { foldVietnamese } from '../../utils/searchUtils'

type MutualFriendsModalProps = {
  targetUserId: string | null
  targetName: string
  isOpen: boolean
  onClose: () => void
  onMessage?: (user: ContactUser) => void
  onProfile?: (user: ContactUser) => void
}

const mutualCache = new Map<string, { data: MutualFriendDetail[]; timestamp: number }>()
const CACHE_TTL = 2 * 60 * 1000

export function clearMutualFriendsCache() {
  mutualCache.clear()
}

export function MutualFriendsModal({
  targetUserId,
  targetName,
  isOpen,
  onClose,
  onMessage,
  onProfile,
}: MutualFriendsModalProps) {
  const { t } = useTranslation('panels')
  const [friends, setFriends] = useState<MutualFriendDetail[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [query, setQuery] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  const handleRetry = useCallback(() => {
    if (targetUserId) {
      mutualCache.delete(targetUserId)
    }
    setReloadToken((n) => n + 1)
  }, [targetUserId])

  useEffect(() => {
    if (!isOpen || !targetUserId) {
      setQuery('')
      setLoadError('')
      return
    }

    const cached = mutualCache.get(targetUserId)
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      setFriends(cached.data)
      setLoadError('')
      setLoading(false)
      return
    }

    let isMounted = true
    setLoading(true)
    setLoadError('')

    fetchMutualFriends(targetUserId)
      .then((res) => {
        if (isMounted) {
          const list = res?.mutualFriends || []
          setFriends(list)
          setLoadError('')
          mutualCache.set(targetUserId, { data: list, timestamp: Date.now() })
        }
      })
      .catch((err) => {
        if (isMounted) {
          setFriends([])
          setLoadError(
            err instanceof Error
              ? err.message
              : t('mutualFriendsLoadErr', { defaultValue: 'Không thể tải danh sách bạn chung!' }),
          )
        }
      })
      .finally(() => {
        if (isMounted) setLoading(false)
      })

    return () => {
      isMounted = false
    }
  }, [isOpen, targetUserId, reloadToken, t])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  const filteredFriends = useMemo(() => {
    const q = foldVietnamese(query)
    if (!q) return friends
    return friends.filter(
      (f) =>
        foldVietnamese(f.fullName).includes(q) ||
        (f.handle && foldVietnamese(f.handle).includes(q)),
    )
  }, [friends, query])

  if (!isOpen) return null

  const toContactUser = (friend: MutualFriendDetail): ContactUser => ({
    id: friend.id,
    userId: friend.userId,
    fullName: friend.fullName,
    handle: friend.handle,
    email: '',
    phone: null,
    avatarUrl: friend.avatarUrl,
    bio: friend.bio || null,
    statusMessage: friend.statusMessage || null,
    presence: friend.presence,
    friendshipStatus: 'accepted',
    requestDirection: null,
    contactId: null,
    createdAt: friend.createdAt,
    contactCreatedAt: friend.friendSince,
  })

  const handleUserMessage = (friend: MutualFriendDetail) => {
    if (onMessage) {
      onClose()
      onMessage(toContactUser(friend))
    }
  }

  const handleUserProfile = (friend: MutualFriendDetail) => {
    if (onProfile) {
      onClose()
      onProfile(toContactUser(friend))
    }
  }

  return (
    <div
      className="mf-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <section
        aria-modal="true"
        aria-labelledby="mf-dialog-title"
        className="mf-dialog"
        role="dialog"
      >
        <header className="mf-dialog-header">
          <div className="mf-dialog-title-wrap">
            <span className="mf-dialog-icon">
              <Users size={18} />
            </span>
            <div>
              <h2 id="mf-dialog-title" className="mf-dialog-title">
                {t('mutualFriendsModalTitle', {
                  name: targetName,
                  defaultValue: `Bạn chung với ${targetName}`,
                })}
              </h2>
              <span className="mf-dialog-count">
                {t('mutualFriendsTotal', {
                  count: friends.length,
                  defaultValue: `${friends.length} người bạn chung`,
                })}
              </span>
            </div>
          </div>
          <button
            aria-label={t('closeBtn', { defaultValue: 'Đóng' })}
            className="mf-close-btn"
            onClick={onClose}
            title={t('closeBtn', { defaultValue: 'Đóng' })}
            type="button"
          >
            <X size={18} />
          </button>
        </header>

        {friends.length > 5 && (
          <div className="mf-search-bar">
            <Search size={15} className="mf-search-icon" />
            <input
              aria-label={t('searchMutualFriendsPlaceholder', {
                defaultValue: 'Tìm kiếm bạn chung...',
              })}
              type="text"
              className="mf-search-input"
              placeholder={t('searchMutualFriendsPlaceholder', {
                defaultValue: 'Tìm kiếm bạn chung...',
              })}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                aria-label={t('clearSearchBtn', { defaultValue: 'Xóa tìm kiếm' })}
                type="button"
                className="mf-search-clear"
                onClick={() => setQuery('')}
              >
                <X size={14} />
              </button>
            )}
          </div>
        )}

        <div className="mf-dialog-body">
          {loading ? (
            <div className="mf-loading-state">
              <Loader2 size={24} className="mf-spinner" />
              <span>{t('loadingMutualFriends', { defaultValue: 'Đang tải danh sách bạn chung...' })}</span>
            </div>
          ) : loadError ? (
            <div className="mf-empty-state" role="alert">
              <AlertCircle size={32} className="mf-empty-icon" />
              <span>{loadError}</span>
              <button
                className="mf-action-btn mf-action-btn--primary"
                onClick={handleRetry}
                type="button"
              >
                <RotateCw size={14} />
                <span>{t('retryBtn', { defaultValue: 'Thử lại' })}</span>
              </button>
            </div>
          ) : filteredFriends.length === 0 ? (
            <div className="mf-empty-state">
              <Users size={36} className="mf-empty-icon" />
              <span>
                {query
                  ? t('noMutualFriendsFound', { defaultValue: 'Không tìm thấy bạn chung nào' })
                  : t('noMutualFriends', { defaultValue: 'Không có bạn chung nào' })}
              </span>
            </div>
          ) : (
            <ul className="mf-list">
              {filteredFriends.map((friend) => {
                const presenceClass = `cp-presence--${friend.presence || 'offline'}`
                return (
                  <li key={friend.id || friend.userId} className="mf-item">
                    <div className="mf-item-avatar-wrap">
                      <AvatarFallback
                        className="mf-item-avatar"
                        name={friend.fullName}
                        src={friend.avatarUrl}
                      />
                      <span className={`cp-presence-dot ${presenceClass}`} />
                    </div>

                    <div className="mf-item-info">
                      <strong className="mf-item-name">{friend.fullName}</strong>
                      {friend.handle && (
                        <span className="mf-item-handle">@{friend.handle}</span>
                      )}
                    </div>

                    <div className="mf-item-actions">
                      {onProfile && (
                        <button
                          aria-label={`${t('profileBtn', { defaultValue: 'Hồ sơ' })}: ${friend.fullName}`}
                          type="button"
                          className="mf-action-btn mf-action-btn--ghost"
                          onClick={() => handleUserProfile(friend)}
                          title={t('profileBtn', { defaultValue: 'Hồ sơ' })}
                        >
                          <IdCard size={15} />
                        </button>
                      )}
                      {onMessage && (
                        <button
                          aria-label={`${t('messageBtn', { defaultValue: 'Nhắn tin' })}: ${friend.fullName}`}
                          type="button"
                          className="mf-action-btn mf-action-btn--primary"
                          onClick={() => handleUserMessage(friend)}
                          title={t('messageBtn', { defaultValue: 'Nhắn tin' })}
                        >
                          <MessageCircle size={15} />
                          <span>{t('messageBtn', { defaultValue: 'Nhắn tin' })}</span>
                        </button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  )
}
