import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, Loader2, RotateCw, X } from 'lucide-react'
import type { TFunction } from 'i18next'
import { timelineApi } from '../../services/api/timelineApi'
import type { PostReaction, PostReactionSummary, PostReactionType } from '../../types/timeline'
import {
  filterReactionsByType,
  getSortedSummaryEntries,
  normalizePostReactionType,
} from '../../utils/postReactions'
import { AvatarFallback } from '../ui/AvatarFallback'
import { VerifiedBadge } from '../ui/VerifiedBadge'
import { POST_REACTION_META_MAP, POST_REACTION_OPTIONS } from './PostReactionButton'

type ReactionFilterTab = 'all' | PostReactionType

type CachedTabData = {
  items: PostReaction[]
  hasMore: boolean
}

type PostReactionsModalProps = {
  isOpen: boolean
  postId: string
  initialSummary: PostReactionSummary
  initialTotalCount: number
  currentUserId?: string | number | null
  onClose: () => void
  t: TFunction<'profile'>
}

const PAGE_SIZE = 30
const EXIT_TIMEOUT_MS = 280

let supportsDisplayTransitionCache: boolean | undefined

function canTransitionDisplay(): boolean {
  if (supportsDisplayTransitionCache !== undefined) return supportsDisplayTransitionCache
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false
  }
  const probe = document.createElement('div')
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;'
  document.body.appendChild(probe)
  getComputedStyle(probe).display
  probe.style.display = 'none'
  supportsDisplayTransitionCache = getComputedStyle(probe).display === 'block'
  probe.remove()
  return supportsDisplayTransitionCache
}

function supportsTopLayerExit(): boolean {
  return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay()
}

function getTabAccentColor(tab: ReactionFilterTab): string {
  switch (tab) {
    case 'like':
      return 'var(--pr-color-like)'
    case 'love':
      return 'var(--pr-color-love)'
    case 'haha':
    case 'wow':
    case 'sad':
      return 'var(--pr-color-warm)'
    case 'angry':
      return 'var(--pr-color-angry)'
    default:
      return 'var(--pr-color-all)'
  }
}

export function PostReactionsModal({
  isOpen,
  postId,
  initialSummary,
  initialTotalCount,
  currentUserId,
  onClose,
  t,
}: PostReactionsModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const titleId = useId()
  const activeTabId = useId()
  const pressedOutsideRef = useRef(false)
  const isClosingRef = useRef(false)
  const requestIdRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const tabCacheRef = useRef<Map<ReactionFilterTab, CachedTabData>>(new Map())
  const initialSummaryRef = useRef<PostReactionSummary>(initialSummary)
  const initialTotalCountRef = useRef<number>(initialTotalCount)

  useEffect(() => {
    initialSummaryRef.current = initialSummary
    initialTotalCountRef.current = initialTotalCount
  }, [initialSummary, initialTotalCount])

  const [activeTab, setActiveTab] = useState<ReactionFilterTab>('all')
  const [summary, setSummary] = useState<PostReactionSummary>(initialSummary)
  const [totalCount, setTotalCount] = useState(initialTotalCount)
  const [reactions, setReactions] = useState<PostReaction[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [isRefreshingTab, setIsRefreshingTab] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [lockedMinRows, setLockedMinRows] = useState(() => Math.min(Math.max(initialTotalCount, 1), 6))

  const requestAnimatedClose = useCallback(async () => {
    const dialog = dialogRef.current
    if (!dialog || !dialog.open || isClosingRef.current) return
    abortRef.current?.abort()
    isClosingRef.current = true

    if (!supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '')
      const animations = dialog.getAnimations({ subtree: true })
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((resolve) => window.setTimeout(resolve, EXIT_TIMEOUT_MS)),
        ])
      }
      if (!dialog.hasAttribute('data-closing')) {
        isClosingRef.current = false
        return
      }
      dialog.removeAttribute('data-closing')
    }

    if (dialog.open) {
      dialog.close()
    }
    isClosingRef.current = false
  }, [])

  const loadPage = useCallback(
    async (
      filter: ReactionFilterTab,
      offset: number,
      append: boolean,
      options: { keepExisting?: boolean } = {},
    ) => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      const currentReqId = ++requestIdRef.current

      if (append) {
        setLoadingMore(true)
      } else if (options.keepExisting) {
        setIsRefreshingTab(true)
        setErrorMsg('')
      } else {
        setLoading(true)
        setErrorMsg('')
      }

      try {
        const res = await timelineApi.fetchPostReactions(postId, {
          type: filter,
          limit: PAGE_SIZE,
          offset,
          signal: controller.signal,
        })
        if (controller.signal.aborted || currentReqId !== requestIdRef.current) return
        const nextItems = res.reactions || []
        const nextHasMore = Boolean(res.hasMore)
        setSummary(res.summary || {})
        setTotalCount(Number(res.totalCount || 0))
        setHasMore(nextHasMore)
        setReactions((prev) => {
          const merged = append ? [...prev, ...nextItems] : nextItems
          tabCacheRef.current.set(filter, { items: merged, hasMore: nextHasMore })
          if (filter === 'all' && merged.length > 0) {
            setLockedMinRows((current) => Math.max(current, Math.min(merged.length, 6)))
          }
          return merged
        })
      } catch (err) {
        if (controller.signal.aborted || currentReqId !== requestIdRef.current) return
        if (!append && !options.keepExisting) setReactions([])
        setErrorMsg(
          err instanceof Error
            ? err.message
            : t('reactions.loadError', { defaultValue: 'Không thể tải danh sách cảm xúc' }),
        )
      } finally {
        if (currentReqId === requestIdRef.current) {
          setLoading(false)
          setIsRefreshingTab(false)
          setLoadingMore(false)
        }
      }
    },
    [postId, t],
  )

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (isOpen) {
      isClosingRef.current = false
      dialog.removeAttribute('data-closing')
      tabCacheRef.current.clear()
      const nextSummary = initialSummaryRef.current
      const nextTotal = initialTotalCountRef.current
      setActiveTab('all')
      setSummary(nextSummary)
      setTotalCount(nextTotal)
      setLockedMinRows(Math.min(Math.max(nextTotal, 1), 6))
      setReactions([])
      setHasMore(false)
      setIsRefreshingTab(false)
      setErrorMsg('')
      if (!dialog.open) {
        dialog.showModal()
      }
      void loadPage('all', 0, false)
    } else if (dialog.open) {
      void requestAnimatedClose()
    }
  }, [isOpen, postId, loadPage, requestAnimatedClose])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const handleCancel = (event: Event) => {
      event.preventDefault()
      void requestAnimatedClose()
    }
    const handleClose = () => {
      dialog.returnValue = ''
      dialog.removeAttribute('data-closing')
      isClosingRef.current = false
      abortRef.current?.abort()
      onClose()
    }
    dialog.addEventListener('cancel', handleCancel)
    dialog.addEventListener('close', handleClose)
    return () => {
      dialog.removeEventListener('cancel', handleCancel)
      dialog.removeEventListener('close', handleClose)
    }
  }, [onClose, requestAnimatedClose])

  const tabs = useMemo(() => {
    const entries = getSortedSummaryEntries(summary)
    return [
      { key: 'all' as ReactionFilterTab, count: totalCount },
      ...entries.map(([type, count]) => ({ key: type as ReactionFilterTab, count })),
    ]
  }, [summary, totalCount])

  useEffect(() => {
    if (activeTab !== 'all' && !summary[activeTab]) {
      setActiveTab('all')
      const cachedAll = tabCacheRef.current.get('all')
      if (cachedAll) {
        setReactions(cachedAll.items)
        setHasMore(cachedAll.hasMore)
        setErrorMsg('')
      } else if (isOpen) {
        void loadPage('all', 0, false)
      }
    }
  }, [activeTab, isOpen, loadPage, summary])

  const selectTab = (key: ReactionFilterTab, index: number) => {
    if (key === activeTab) return
    setActiveTab(key)
    setErrorMsg('')
    tabRefs.current[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })

    // Serve immediately from in-session cache to eliminate skeleton flicker and layout jank.
    const cached = tabCacheRef.current.get(key)
    if (cached) {
      abortRef.current?.abort()
      setLoading(false)
      setIsRefreshingTab(false)
      setReactions(cached.items)
      setHasMore(cached.hasMore)
      return
    }

    const cachedAll = tabCacheRef.current.get('all')
    if (cachedAll) {
      const derived = filterReactionsByType(cachedAll.items, key)
      if (!cachedAll.hasMore) {
        abortRef.current?.abort()
        tabCacheRef.current.set(key, { items: derived, hasMore: false })
        setLoading(false)
        setIsRefreshingTab(false)
        setReactions(derived)
        setHasMore(false)
        return
      }
      // Large posts: show matching already-loaded reactors while fetching the full filtered page.
      setReactions(derived)
      setHasMore(true)
      setLoading(false)
      void loadPage(key, 0, false, { keepExisting: true })
      return
    }

    void loadPage(key, 0, false)
  }

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = tabs.length
    if (count === 0) return
    let nextIndex = -1
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % count
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + count) % count
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = count - 1
    if (nextIndex === -1) return
    event.preventDefault()
    tabRefs.current[nextIndex]?.focus()
    selectTab(tabs[nextIndex].key, nextIndex)
  }

  const isOutsideDialog = (event: React.PointerEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (!dialog) return false
    const rect = dialog.getBoundingClientRect()
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
  }

  const handleNavigateProfile = (user: PostReaction) => {
    const target = (user.userHandle || user.userId || '').trim()
    if (!target) return
    void requestAnimatedClose()
    const path = `/profile/${encodeURIComponent(target)}`
    window.history.pushState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }

  const panelLabel =
    activeTab === 'all'
      ? t('reactions.allTab', { defaultValue: 'Tất cả' })
      : (() => {
          const meta = POST_REACTION_META_MAP.get(activeTab) ?? POST_REACTION_OPTIONS[0]
          return t(meta.labelKey, { defaultValue: meta.defaultLabel })
        })()

  if (typeof document === 'undefined') return null

  const tablistStyle = { '--pr-active-color': getTabAccentColor(activeTab) } as CSSProperties
  const panelStyle = { '--pr-min-rows': lockedMinRows } as CSSProperties

  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="post-reactions-dialog"
      {...({ closedby: 'any' } as Record<string, string>)}
      onPointerDown={(event) => {
        if (!('closedBy' in HTMLDialogElement.prototype)) {
          pressedOutsideRef.current = isOutsideDialog(event)
        }
      }}
      onPointerUp={(event) => {
        if (!('closedBy' in HTMLDialogElement.prototype)) {
          const shouldClose = pressedOutsideRef.current && isOutsideDialog(event)
          pressedOutsideRef.current = false
          if (shouldClose) void requestAnimatedClose()
        }
      }}
    >
      <div className="post-reactions-modal-shell">
        <header className="post-reactions-modal-header">
          <div className="post-reactions-modal-title-group">
            <h1 id={titleId} className="post-reactions-modal-title">
              {t('reactions.modalTitle', { defaultValue: 'Cảm xúc bài viết' })}
            </h1>
            <span className="post-reactions-modal-total">{totalCount}</span>
          </div>
          <button
            aria-label={t('reactions.closeModal', { defaultValue: 'Đóng hộp thoại cảm xúc' })}
            autoFocus
            className="post-reactions-modal-close"
            onClick={() => void requestAnimatedClose()}
            type="button"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div
          aria-label={t('reactions.modalTitle', { defaultValue: 'Cảm xúc bài viết' })}
          className="post-reactions-tablist"
          role="tablist"
          style={tablistStyle}
        >
          {tabs.map((tab, index) => {
            const isSelected = activeTab === tab.key
            const meta = tab.key === 'all' ? null : POST_REACTION_META_MAP.get(tab.key)
            const tabLabel = meta
              ? t(meta.labelKey, { defaultValue: meta.defaultLabel })
              : t('reactions.allTab', { defaultValue: 'Tất cả' })
            return (
              <button
                key={tab.key}
                ref={(el) => {
                  tabRefs.current[index] = el
                }}
                aria-label={`${tabLabel} (${tab.count})`}
                aria-selected={isSelected}
                className={`post-reactions-tab${meta ? ` ${meta.colorClass}` : ''}`}
                id={isSelected ? activeTabId : undefined}
                role="tab"
                tabIndex={isSelected ? 0 : -1}
                type="button"
                onClick={() => selectTab(tab.key, index)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
              >
                {meta ? (
                  <span className="post-reactions-tab-emoji" aria-hidden="true">
                    {meta.emoji}
                  </span>
                ) : (
                  <span className="post-reactions-tab-text">{tabLabel}</span>
                )}
                <span className="post-reactions-tab-count">{tab.count}</span>
              </button>
            )
          })}
        </div>

        <div
          aria-busy={loading || isRefreshingTab}
          aria-label={panelLabel}
          className={`post-reactions-tabpanel${isRefreshingTab ? ' is-refreshing' : ''}`}
          role="tabpanel"
          style={panelStyle}
          tabIndex={0}
        >
          {loading ? (
            <div className="post-reactions-skeleton-list">
              {Array.from({ length: Math.min(Math.max(initialTotalCount, 1), 4) }).map((_, idx) => (
                <div className="post-reactions-skeleton-row" key={idx}>
                  <span className="post-reactions-skeleton-avatar" />
                  <div className="post-reactions-skeleton-lines">
                    <span className="post-reactions-skeleton-line is-name" />
                    <span className="post-reactions-skeleton-line is-sub" />
                  </div>
                </div>
              ))}
            </div>
          ) : errorMsg && reactions.length === 0 ? (
            <div className="post-reactions-state">
              <AlertCircle size={20} aria-hidden="true" />
              <p>{errorMsg}</p>
              <button
                className="post-reactions-retry-btn"
                onClick={() => void loadPage(activeTab, 0, false)}
                type="button"
              >
                <RotateCw size={14} aria-hidden="true" />
                <span>{t('reactions.retryBtn', { defaultValue: 'Thử lại' })}</span>
              </button>
            </div>
          ) : reactions.length === 0 ? (
            <div className="post-reactions-state">
              <p>{t('reactions.emptyList', { defaultValue: 'Chưa có lượt bày tỏ cảm xúc nào trong mục này' })}</p>
            </div>
          ) : (
            <ul className="post-reactions-user-list" key={activeTab}>
              {reactions.map((user) => {
                const reactionType = normalizePostReactionType(user.type)
                const meta = POST_REACTION_META_MAP.get(reactionType) ?? POST_REACTION_OPTIONS[0]
                const isSelf =
                  currentUserId !== undefined &&
                  currentUserId !== null &&
                  String(user.userId) === String(currentUserId)
                return (
                  <li key={`${user.userId}-${reactionType}`} className="post-reactions-user-item">
                    <button
                      aria-label={t('reactions.viewProfile', {
                        name: user.userName,
                        defaultValue: `Xem trang cá nhân của ${user.userName}`,
                      })}
                      className="post-reactions-user-btn"
                      onClick={() => handleNavigateProfile(user)}
                      type="button"
                    >
                      <span className="post-reactions-avatar-wrap">
                        <AvatarFallback
                          className="post-reactions-avatar"
                          name={user.userName}
                          src={user.userAvatar || null}
                        />
                        <span
                          className={`post-reactions-corner-badge ${meta.colorClass}`}
                          title={t(meta.labelKey, { defaultValue: meta.defaultLabel })}
                          aria-hidden="true"
                        >
                          {meta.emoji}
                        </span>
                      </span>
                      <span className="post-reactions-user-meta">
                        <span className="post-reactions-user-name-row">
                          <span className="post-reactions-user-name">{user.userName}</span>
                          <VerifiedBadge
                            verified={user.userVerifiedBadge}
                            role={user.userRole || undefined}
                            size="sm"
                          />
                          {isSelf && (
                            <span className="post-reactions-self-badge">
                              {t('reactions.youBadge', { defaultValue: 'Bạn' })}
                            </span>
                          )}
                        </span>
                        {user.userHandle && (
                          <span className="post-reactions-user-handle">@{user.userHandle}</span>
                        )}
                      </span>
                      <span className="post-reactions-row-label">
                        {t(meta.labelKey, { defaultValue: meta.defaultLabel })}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          {hasMore && !loading && (
            <div className="post-reactions-more-wrap">
              <button
                className="post-reactions-more-btn"
                disabled={loadingMore}
                onClick={() => void loadPage(activeTab, reactions.length, true)}
                type="button"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="spin" size={14} aria-hidden="true" />
                    <span>{t('reactions.loadingMore', { defaultValue: 'Đang tải' })}</span>
                  </>
                ) : (
                  t('reactions.loadMoreBtn', { defaultValue: 'Xem thêm' })
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
