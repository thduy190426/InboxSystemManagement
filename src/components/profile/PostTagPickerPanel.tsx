import { useEffect, useMemo, useState } from 'react'
import type { TFunction } from 'i18next'
import { Check, Film, Image as ImageIcon, Loader2, Search, ShieldCheck, UserPlus, X } from 'lucide-react'
import { timelineApi } from '../../services/api/timelineApi'
import { isTimelineVideo } from '../../services/api/timelineMediaClient'
import type { PostTagDraft, TaggableUser } from '../../types/timeline'
import type { PendingMediaItem } from '../../hooks/views/useTimelineTabController'
import { MAX_POST_TAGS } from '../../utils/postTagsAndLocation'
import { AvatarFallback } from '../ui/AvatarFallback'
import { VerifiedBadge } from '../ui/VerifiedBadge'

type PostTagPickerPanelProps = {
  tags: PostTagDraft[]
  onChange: (next: PostTagDraft[]) => void
  existingMediaUrls?: string[]
  newMediaItems?: PendingMediaItem[]
  disabled?: boolean
  onClose: () => void
  t: TFunction<'profile'>
}

export function PostTagPickerPanel({
  tags,
  onChange,
  existingMediaUrls = [],
  newMediaItems = [],
  disabled = false,
  onClose,
  t,
}: PostTagPickerPanelProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<TaggableUser[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const mediaChoices = useMemo(() => {
    const items: Array<{ key: string; label: string; isVideo: boolean; mediaUrl: string | null; mediaIndex: number | null }> = []
    existingMediaUrls.forEach((url, idx) => {
      const isVideo = isTimelineVideo(url)
      items.push({
        key: `existing:${url}`,
        label: isVideo
          ? t('tagMediaVideoItem', { index: idx + 1, defaultValue: `Video #${idx + 1}` })
          : t('tagMediaPhotoItem', { index: idx + 1, defaultValue: `Ảnh #${idx + 1}` }),
        isVideo,
        mediaUrl: url,
        mediaIndex: null,
      })
    })
    newMediaItems.forEach((item, idx) => {
      const displayIdx = existingMediaUrls.length + idx + 1
      items.push({
        key: `new:${idx}`,
        label: item.isVideo
          ? t('tagMediaVideoItem', { index: displayIdx, defaultValue: `Video #${displayIdx}` })
          : t('tagMediaPhotoItem', { index: displayIdx, defaultValue: `Ảnh #${displayIdx}` }),
        isVideo: item.isVideo,
        mediaUrl: null,
        mediaIndex: idx,
      })
    })
    return items
  }, [existingMediaUrls, newMediaItems, t])

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setIsLoading(true)
      setErrorMsg(null)
      timelineApi
        .searchTaggableUsers(query, { limit: 15, signal: controller.signal })
        .then((list) => {
          if (!controller.signal.aborted) setResults(list)
        })
        .catch((err) => {
          if (controller.signal.aborted) return
          setResults([])
          setErrorMsg(
            err instanceof Error
              ? err.message
              : t('tagLoadUsersError', { defaultValue: 'Không thể tải danh sách người dùng để gắn thẻ' }),
          )
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsLoading(false)
        })
    }, query.trim() ? 220 : 0)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, t])

  const selectedIds = useMemo(() => new Set(tags.map((item) => item.userId)), [tags])
  const isAtLimit = tags.length >= MAX_POST_TAGS

  function handleToggleUser(user: TaggableUser) {
    if (disabled) return
    if (selectedIds.has(user.userId)) {
      onChange(tags.filter((item) => item.userId !== user.userId))
      return
    }
    if (isAtLimit) return
    onChange([
      ...tags,
      {
        userId: user.userId,
        userName: user.userName,
        userHandle: user.userHandle ?? null,
        userAvatar: user.userAvatar ?? null,
        userRole: user.userRole ?? 'user',
        userVerifiedBadge: user.userVerifiedBadge,
        mediaId: null,
        mediaUrl: null,
        mediaIndex: null,
      },
    ])
  }

  function handleChangeTagTarget(userId: string, targetKey: string) {
    if (disabled) return
    if (!targetKey) {
      onChange(
        tags.map((tag) =>
          tag.userId === userId ? { ...tag, mediaId: null, mediaUrl: null, mediaIndex: null } : tag,
        ),
      )
      return
    }
    const matched = mediaChoices.find((choice) => choice.key === targetKey)
    if (!matched) return
    onChange(
      tags.map((tag) =>
        tag.userId === userId
          ? {
              ...tag,
              mediaId: null,
              mediaUrl: matched.mediaUrl,
              mediaIndex: matched.mediaIndex,
            }
          : tag,
      ),
    )
  }

  function getSelectedMediaKey(tag: PostTagDraft): string {
    if (tag.mediaUrl) return `existing:${tag.mediaUrl}`
    if (typeof tag.mediaIndex === 'number' && tag.mediaIndex >= 0) return `new:${tag.mediaIndex}`
    return ''
  }

  return (
    <div className="post-composer-subpanel post-tag-picker-panel">
      <div className="post-composer-subpanel__header">
        <span>
          {t('tagPanelTitle', { defaultValue: 'Gắn thẻ bạn bè hoặc người khác' })}
          {tags.length > 0 ? ` (${tags.length}/${MAX_POST_TAGS})` : ''}
        </span>
        <button
          aria-label={t('close', { defaultValue: 'Đóng' })}
          className="post-composer-subpanel__close"
          onClick={onClose}
          type="button"
        >
          <X size={15} />
        </button>
      </div>

      {tags.length > 0 && (
        <div className="post-tag-selected-list">
          {tags.map((tag) => (
            <div className="post-tag-selected-chip" key={tag.userId}>
              <AvatarFallback
                className="post-tag-selected-chip__avatar"
                name={tag.userName}
                src={tag.userAvatar}
              />
              <span className="post-tag-selected-chip__name">{tag.userName}</span>
              {tag.status === 'pending' && (
                <span className="post-tag-status-pill is-pending">
                  {t('tagStatusPending', { defaultValue: 'Chờ duyệt' })}
                </span>
              )}
              {mediaChoices.length > 0 && (
                <select
                  aria-label={t('tagMediaTargetLabel', { defaultValue: 'Gắn vào media' })}
                  className="post-tag-media-select"
                  disabled={disabled}
                  onChange={(e) => handleChangeTagTarget(tag.userId, e.target.value)}
                  value={getSelectedMediaKey(tag)}
                >
                  <option value="">{t('tagTargetWholePost', { defaultValue: 'Toàn bài' })}</option>
                  {mediaChoices.map((choice) => (
                    <option key={choice.key} value={choice.key}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              )}
              <button
                aria-label={t('tagRemoveUser', { name: tag.userName, defaultValue: `Gỡ ${tag.userName}` })}
                className="post-tag-selected-chip__remove"
                disabled={disabled}
                onClick={() => onChange(tags.filter((item) => item.userId !== tag.userId))}
                type="button"
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="post-composer-feeling-search">
        <Search size={14} />
        <input
          aria-label={t('tagSearchPlaceholder', { defaultValue: 'Tìm tên hoặc @username' })}
          disabled={disabled}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('tagSearchPlaceholder', { defaultValue: 'Tìm tên hoặc @username' })}
          type="search"
          value={query}
        />
        {query && (
          <button
            aria-label={t('close', { defaultValue: 'Xóa' })}
            className="post-subpanel-clear-btn"
            onClick={() => setQuery('')}
            type="button"
          >
            <X size={13} />
          </button>
        )}
      </div>

      {mediaChoices.length > 0 && (
        <p className="post-meta-helper-note">
          <ImageIcon size={12} />
          <Film size={12} />
          <span>
            {t('tagMediaHint', {
              defaultValue: 'Bạn có thể chọn gắn từng người vào toàn bài viết hoặc một ảnh/video cụ thể ở danh sách trên.',
            })}
          </span>
        </p>
      )}

      {errorMsg && (
        <div className="post-subpanel-inline-msg is-error" role="alert">
          {errorMsg}
        </div>
      )}

      {isLoading ? (
        <div className="post-composer-emoji-loading">
          <Loader2 className="spin" size={16} />
          <span>{t('tagLoadingUsers', { defaultValue: 'Đang tìm người dùng' })}</span>
        </div>
      ) : results.length === 0 ? (
        <p className="post-subpanel-inline-msg">
          {t('tagNoUsersFound', { defaultValue: 'Không tìm thấy người dùng phù hợp để gắn thẻ.' })}
        </p>
      ) : (
        <div className="post-tag-results-list">
          {results.map((user) => {
            const isSelected = selectedIds.has(user.userId)
            const isDisabledRow = disabled || (!isSelected && isAtLimit)
            return (
              <button
                aria-pressed={isSelected}
                className={`post-tag-result-row${isSelected ? ' is-selected' : ''}`}
                disabled={isDisabledRow}
                key={user.userId}
                onClick={() => handleToggleUser(user)}
                type="button"
              >
                <AvatarFallback
                  className="post-tag-result-row__avatar"
                  name={user.userName}
                  src={user.userAvatar}
                />
                <div className="post-tag-result-row__info">
                  <div className="post-tag-result-row__name-line">
                    <strong>{user.userName}</strong>
                    <VerifiedBadge role={user.userRole} size="sm" verified={user.userVerifiedBadge} />
                    {user.isFriend && (
                      <span className="post-tag-friend-pill">
                        {t('tagFriendBadge', { defaultValue: 'Bạn bè' })}
                      </span>
                    )}
                  </div>
                  <div className="post-tag-result-row__meta">
                    {user.userHandle ? <span>@{user.userHandle}</span> : null}
                    {user.requiresReview && (
                      <span className="post-tag-review-hint">
                        <ShieldCheck size={11} />
                        {t('tagRequiresReviewHint', { defaultValue: 'Cần xét duyệt thẻ' })}
                      </span>
                    )}
                  </div>
                </div>
                <span className={`post-tag-result-row__action${isSelected ? ' is-checked' : ''}`}>
                  {isSelected ? <Check size={15} /> : <UserPlus size={15} />}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
