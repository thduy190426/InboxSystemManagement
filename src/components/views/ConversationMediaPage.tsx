import '../../styles/core/new-pages-redesign.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  FileAudio,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Video,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { handlePreventAssetDragStart } from '../../utils/preventAssetDrag'
import {
  fetchConversationLinks,
  fetchConversationMedia,
  type ConversationMediaItem,
} from '../../services/api/chat/messagesApi'
import type { ConversationLink, MessageAttachment } from '../../types'
import { toSafeUrl } from '../../utils/urlExtract'
import { useInfiniteScroll } from '../../hooks/useInfiniteScroll'
import { GalleryViewer } from '../panels/GalleryViewer'
import { FileExtensionIconBadge, TextFilePreviewModal } from '../chat/TextFilePreviewModal'
import { isTextPreviewableFile } from '../../utils/textFilePreview'
import { recordAttachmentLocal } from '../../hooks/chat/useLocalAttachmentStatus'
import { CHAT_MEDIA_CHANGED_EVENT, type ChatMediaChangedDetail } from '../../utils/chatEvents'

export type ConversationMediaTab = 'image' | 'file' | 'link'

type ConversationMediaPageProps = {
  conversationId: string
  conversationName?: string
  initialTab?: ConversationMediaTab
  onBack: () => void
  onTabChange?: (tab: ConversationMediaTab) => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
}

const MEDIA_PAGE_SIZE = 30

function formatBytes(bytes?: number, fallbackMeta?: string): string {
  if (!Number.isFinite(bytes) || !bytes || bytes <= 0) {
    return fallbackMeta || ''
  }
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatDateDdMmYyyy(value?: string | null): string {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

function getMonthGroupKey(value?: string | null): string {
  if (!value) return 'unknown'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return 'unknown'
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function formatMonthGroupLabel(key: string, isEnglish: boolean): string {
  if (key === 'unknown') return isEnglish ? 'Other' : 'Khác'
  const [year, month] = key.split('-')
  if (!year || !month) return key
  if (isEnglish) {
    const d = new Date(Number(year), Number(month) - 1, 1)
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    }
  }
  return `Tháng ${Number(month)}/${year}`
}

function FileTypeIcon({ name, type }: { name: string; type: ConversationMediaItem['type'] }) {
  const lower = name.toLowerCase()
  if (type === 'audio' || /\.(mp3|m4a|wav|ogg|aac|flac)$/.test(lower)) {
    return <FileAudio size={20} />
  }
  if (/\.(zip|rar|7z|tar|gz)$/.test(lower)) {
    return <FileArchive size={20} />
  }
  if (/\.(xls|xlsx|csv)$/.test(lower)) {
    return <FileSpreadsheet size={20} />
  }
  return <FileText size={20} />
}

function LinkRowThumb({ link }: { link: ConversationLink }) {
  const safeThumb = toSafeUrl(link.thumbnailUrl)
  const safeFavicon = toSafeUrl(link.faviconUrl)
  const [thumbFailed, setThumbFailed] = useState(false)
  const [faviconFailed, setFaviconFailed] = useState(false)

  useEffect(() => {
    setThumbFailed(false)
    setFaviconFailed(false)
  }, [safeThumb, safeFavicon])

  if (safeThumb && !thumbFailed) {
    return (
      <span className="conv-media-row-icon is-link is-thumb">
        <img
          src={safeThumb}
          alt={link.title || link.hostname || ''}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setThumbFailed(true)}
        />
      </span>
    )
  }
  if (safeFavicon && !faviconFailed) {
    return (
      <span className="conv-media-row-icon is-link">
        <img
          src={safeFavicon}
          alt=""
          className="conv-media-link-favicon"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFaviconFailed(true)}
        />
      </span>
    )
  }
  return (
    <span className="conv-media-row-icon is-link">
      <Link2 size={20} />
    </span>
  )
}

export function ConversationMediaPage({
  conversationId,
  conversationName,
  initialTab = 'image',
  onBack,
  onTabChange,
  pushToast,
}: ConversationMediaPageProps) {
  const { t, i18n } = useTranslation('common')
  const isEnglish = String(i18n.language || '').startsWith('en')

  const [activeTab, setActiveTab] = useState<ConversationMediaTab>(initialTab)
  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const [items, setItems] = useState<ConversationMediaItem[]>([])
  const [counts, setCounts] = useState<{ image: number; file: number; link: number }>({
    image: 0,
    file: 0,
    link: 0,
  })
  const [, setTotal] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [links, setLinks] = useState<ConversationLink[]>([])

  const [isLoading, setIsLoading] = useState(true)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null)
  const [galleryImage, setGalleryImage] = useState<MessageAttachment | null>(null)
  const [previewAttachment, setPreviewAttachment] = useState<MessageAttachment | null>(null)

  const scrollRef = useRef<HTMLElement | null>(null)
  const seqRef = useRef(0)
  const itemsRef = useRef<ConversationMediaItem[]>([])
  const loadingMoreRef = useRef(false)

  useEffect(() => {
    setActiveTab(initialTab)
  }, [initialTab])

  useEffect(() => {
    setPreviewAttachment(null)
  }, [conversationId, activeTab])

  useEffect(() => {
    itemsRef.current = items
  }, [items])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchInput.trim()), 260)
    return () => window.clearTimeout(timer)
  }, [searchInput])

  const loadLinksCount = useCallback(async () => {
    try {
      const nextLinks = await fetchConversationLinks(conversationId)
      setLinks(Array.isArray(nextLinks) ? nextLinks : [])
      setCounts((prev) => ({ ...prev, link: Array.isArray(nextLinks) ? nextLinks.length : 0 }))
    } catch {
      // Keep previous count if links endpoint fails transiently
    }
  }, [conversationId])

  const loadData = useCallback(async () => {
    const seq = ++seqRef.current
    loadingMoreRef.current = false
    setIsLoading(true)
    setIsLoadingMore(false)
    setLoadError(null)
    try {
      if (activeTab === 'link') {
        const [nextLinks, mediaMeta] = await Promise.all([
          fetchConversationLinks(conversationId),
          fetchConversationMedia(conversationId, { type: 'image', limit: 1, offset: 0 }),
        ])
        if (seqRef.current !== seq) return
        const safeLinks = Array.isArray(nextLinks) ? nextLinks : []
        setLinks(safeLinks)
        setCounts({
          image: mediaMeta.counts?.image ?? 0,
          file: mediaMeta.counts?.file ?? 0,
          link: safeLinks.length,
        })
        setTotal(safeLinks.length)
        setHasMore(false)
      } else {
        const res = await fetchConversationMedia(conversationId, {
          type: activeTab,
          q: debouncedSearch,
          limit: MEDIA_PAGE_SIZE,
          offset: 0,
        })
        if (seqRef.current !== seq) return
        const nextItems = Array.isArray(res.items) ? res.items : []
        itemsRef.current = nextItems
        setItems(nextItems)
        setCounts((prev) => ({
          ...prev,
          image: res.counts?.image ?? prev.image,
          file: res.counts?.file ?? prev.file,
        }))
        setTotal(Number(res.total || 0))
        setHasMore(Boolean(res.hasMore))
      }
    } catch (err) {
      if (seqRef.current !== seq) return
      setLoadError(
        err instanceof Error && err.message
          ? err.message
          : t('mediaPage.loadError', { defaultValue: 'Không thể tải danh sách tệp phương tiện' }),
      )
      setItems([])
      setHasMore(false)
    } finally {
      if (seqRef.current === seq) {
        setIsLoading(false)
      }
    }
  }, [activeTab, conversationId, debouncedSearch, t])

  useEffect(() => {
    void loadData()
  }, [loadData])

  useEffect(() => {
    if (activeTab !== 'link') {
      void loadLinksCount()
    }
  }, [activeTab, loadLinksCount])

  useEffect(() => {
    let timer: number | null = null
    const handleMediaChanged = (event: Event) => {
      const detail = (event as CustomEvent<ChatMediaChangedDetail>).detail
      if (detail?.conversationId && String(detail.conversationId) !== String(conversationId)) {
        return
      }
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = null
        void loadData()
      }, 200)
    }
    window.addEventListener(CHAT_MEDIA_CHANGED_EVENT, handleMediaChanged)
    return () => {
      if (timer !== null) window.clearTimeout(timer)
      window.removeEventListener(CHAT_MEDIA_CHANGED_EVENT, handleMediaChanged)
    }
  }, [conversationId, loadData])

  const handleLoadMore = useCallback(async () => {
    if (activeTab === 'link' || isLoading || loadingMoreRef.current || !hasMore) return
    const seq = seqRef.current
    loadingMoreRef.current = true
    setIsLoadingMore(true)
    try {
      const res = await fetchConversationMedia(conversationId, {
        type: activeTab,
        q: debouncedSearch,
        limit: MEDIA_PAGE_SIZE,
        offset: itemsRef.current.length,
      })
      if (seqRef.current !== seq) return
      const incoming = Array.isArray(res.items) ? res.items : []
      const seen = new Set(itemsRef.current.map((i) => i.id))
      const unique = incoming.filter((i) => !seen.has(i.id))
      if (unique.length > 0) {
        const merged = [...itemsRef.current, ...unique]
        itemsRef.current = merged
        setItems(merged)
      }
      setHasMore(Boolean(res.hasMore) && unique.length > 0)
      if (typeof res.total === 'number') setTotal(res.total)
    } catch (err) {
      if (seqRef.current !== seq) return
      pushToast(
        err instanceof Error && err.message
          ? err.message
          : t('mediaPage.loadMoreError', { defaultValue: 'Không thể tải thêm tệp' }),
        'error',
      )
    } finally {
      if (seqRef.current === seq) {
        loadingMoreRef.current = false
        setIsLoadingMore(false)
      }
    }
  }, [activeTab, conversationId, debouncedSearch, hasMore, isLoading, pushToast, t])

  const sentinelRef = useInfiniteScroll<HTMLDivElement>({
    rootRef: scrollRef,
    enabled: activeTab !== 'link' && !isLoading && items.length > 0,
    hasMore,
    isLoading: isLoadingMore,
    hasError: Boolean(loadError),
    itemCount: items.length,
    rootMargin: '280px 0px',
    onLoadMore: handleLoadMore,
  })

  const filteredLinks = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase()
    if (!q) return links
    return links.filter((item) =>
      `${item.hostname || ''} ${item.url || ''} ${item.senderName || ''}`
        .toLowerCase()
        .includes(q),
    )
  }, [debouncedSearch, links])

  const groupedMedia = useMemo(() => {
    const groups: Array<{ key: string; label: string; items: ConversationMediaItem[] }> = []
    const byKey = new Map<string, number>()
    for (const item of items) {
      const key = getMonthGroupKey(item.createdAt)
      let idx = byKey.get(key)
      if (idx === undefined) {
        idx = groups.length
        byKey.set(key, idx)
        groups.push({ key, label: formatMonthGroupLabel(key, isEnglish), items: [] })
      }
      groups[idx].items.push(item)
    }
    return groups
  }, [isEnglish, items])

  const viewerImages = useMemo<MessageAttachment[]>(
    () =>
      items.flatMap((item) => {
        if (item.type !== 'image') return []
        const safeUrl = toSafeUrl(item.url, { allowRelativeUploads: true })
        if (!safeUrl) return []
        return [
          {
            name: item.name,
            meta: formatBytes(item.sizeBytes, item.meta),
            type: 'image' as const,
            url: safeUrl,
            mimeType: item.mimeType || 'image/*',
            sizeBytes: item.sizeBytes || 0,
          },
        ]
      }),
    [items],
  )

  const handleSelectTab = (nextTab: ConversationMediaTab) => {
    setActiveTab(nextTab)
    onTabChange?.(nextTab)
  }

  const handleCopyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedUrl(url)
      pushToast(t('mediaPage.copySuccess', { defaultValue: 'Đã sao chép liên kết' }), 'info')
      window.setTimeout(() => setCopiedUrl((curr) => (curr === url ? null : curr)), 1800)
    } catch {
      pushToast(t('mediaPage.copyError', { defaultValue: 'Không thể sao chép liên kết' }), 'error')
    }
  }

  const totalAll = counts.image + counts.file + counts.link

  return (
    <section
      ref={scrollRef}
      className="calls-page-viewport conv-media-page-viewport ui-view-enter"
      onDragStartCapture={handlePreventAssetDragStart}
      aria-label={t('mediaPage.title', { defaultValue: 'Kho tệp & phương tiện' })}
    >
      <div className="calls-page-shell conv-media-shell">
        <div className="calls-sticky-header">
          <header className="calls-page-header">
            <div className="feed-page-header__title">
              <button
                type="button"
                className="conv-media-back-btn"
                onClick={onBack}
                title={t('mediaPage.backToChat', { defaultValue: 'Quay lại hội thoại' })}
                aria-label={t('mediaPage.backToChat', { defaultValue: 'Quay lại hội thoại' })}
              >
                <ArrowLeft size={18} />
              </button>
              <span className="feed-page-header__icon" aria-hidden="true">
                <FolderOpen size={21} />
              </span>
              <div className="feed-page-header__copy">
                <h1>
                  <span>{t('mediaPage.title', { defaultValue: 'Tệp, ảnh & liên kết' })}</span>
                  {totalAll > 0 ? <span className="calls-page-count">{totalAll}</span> : null}
                </h1>
                <p>
                  {conversationName
                    ? t('mediaPage.subtitleNamed', {
                        name: conversationName,
                        defaultValue: `Toàn bộ nội dung đã chia sẻ trong ${conversationName}`,
                      })
                    : t('mediaPage.subtitle', {
                        defaultValue: 'Toàn bộ hình ảnh, video, tệp đính kèm và đường dẫn đã chia sẻ.',
                      })}
                </p>
              </div>
            </div>

            <button
              type="button"
              className="feed-refresh-btn feed-header-refresh-btn"
              disabled={isLoading}
              onClick={() => void loadData()}
              title={t('feed.refreshShort', { defaultValue: 'Làm mới' })}
              aria-label={t('feed.refreshShort', { defaultValue: 'Làm mới' })}
            >
              <RefreshCw size={15} className={isLoading ? 'animate-spin' : undefined} />
              <span className="feed-refresh-label">{t('feed.refreshShort', { defaultValue: 'Làm mới' })}</span>
            </button>
          </header>

          <div className="calls-toolbar-row">
            <label className="calls-search-box">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={
                  activeTab === 'link'
                    ? t('mediaPage.searchLinksPlaceholder', { defaultValue: 'Tìm theo tên miền, đường dẫn hoặc người gửi' })
                    : t('mediaPage.searchPlaceholder', { defaultValue: 'Tìm theo tên tệp hoặc người gửi' })
                }
                aria-label={t('mediaPage.searchPlaceholder', { defaultValue: 'Tìm theo tên tệp hoặc người gửi' })}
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

          <div
            className="feed-filter-bar"
            role="tablist"
            aria-label={t('mediaPage.tabsAria', { defaultValue: 'Phân loại nội dung chia sẻ' })}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'image'}
              className={`timeline-filter-pill feed-filter-pill${activeTab === 'image' ? ' is-active' : ''}`}
              onClick={() => handleSelectTab('image')}
            >
              <ImageIcon size={14} aria-hidden="true" />
              <span>
                {t('mediaPage.tabMedia', { defaultValue: 'Ảnh & Video' })} ({counts.image})
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'file'}
              className={`timeline-filter-pill feed-filter-pill${activeTab === 'file' ? ' is-active' : ''}`}
              onClick={() => handleSelectTab('file')}
            >
              <FileText size={14} aria-hidden="true" />
              <span>
                {t('mediaPage.tabFiles', { defaultValue: 'Tệp & Âm thanh' })} ({counts.file})
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'link'}
              className={`timeline-filter-pill feed-filter-pill${activeTab === 'link' ? ' is-active' : ''}`}
              onClick={() => handleSelectTab('link')}
            >
              <Link2 size={14} aria-hidden="true" />
              <span>
                {t('mediaPage.tabLinks', { defaultValue: 'Liên kết' })} ({counts.link})
              </span>
            </button>
          </div>
        </div>

        <div className="conv-media-body">
          {isLoading ? (
            activeTab === 'image' ? (
              <div className="conv-media-grid" aria-busy="true">
                {Array.from({ length: 8 }).map((_, idx) => (
                  <div className="skeleton-loader conv-media-tile-skeleton" key={idx} />
                ))}
              </div>
            ) : (
              <div className="conv-media-list" aria-busy="true">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div className="calls-skeleton-row" key={idx}>
                    <span className="skeleton-loader calls-skeleton-avatar" />
                    <div className="calls-skeleton-copy">
                      <span className="skeleton-loader calls-skeleton-line" />
                      <span className="skeleton-loader calls-skeleton-line is-short" />
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : loadError ? (
            <div className="feed-state-card" role="alert">
              <FolderOpen size={28} strokeWidth={1.5} />
              <h2>{t('callsPage.loadErrorTitle', { defaultValue: 'Không thể tải dữ liệu' })}</h2>
              <p>{loadError}</p>
              <button type="button" className="profile-btn profile-btn--primary" onClick={() => void loadData()}>
                <RefreshCw size={15} />
                <span>{t('feed.retry', { defaultValue: 'Thử lại' })}</span>
              </button>
            </div>
          ) : activeTab === 'image' ? (
            items.length === 0 ? (
              <div className="feed-state-card">
                <ImageIcon size={28} strokeWidth={1.5} />
                <h2>{t('mediaPage.emptyMediaTitle', { defaultValue: 'Chưa có ảnh hoặc video' })}</h2>
                <p>
                  {debouncedSearch
                    ? t('mediaPage.emptySearchDesc', { defaultValue: 'Không tìm thấy mục nào khớp từ khóa.' })
                    : t('mediaPage.emptyMediaDesc', { defaultValue: 'Hình ảnh và video được gửi trong hội thoại sẽ hiển thị tại đây.' })}
                </p>
              </div>
            ) : (
              <div className="conv-media-groups">
                {groupedMedia.map((group) => (
                  <section className="conv-media-group" key={group.key}>
                    <div className="calls-day-header">
                      <span>{group.label}</span>
                      <small>{group.items.length}</small>
                    </div>
                    <div className="conv-media-grid">
                      {group.items.map((item) => {
                        const safeUrl = toSafeUrl(item.url, { allowRelativeUploads: true })
                        const isVideo = item.type === 'video'
                        const sizeLabel = formatBytes(item.sizeBytes, item.meta)
                        if (isVideo) {
                          return (
                            <a
                              key={item.id}
                              href={safeUrl || '#'}
                              target={safeUrl ? '_blank' : undefined}
                              rel="noopener noreferrer"
                              className="conv-media-tile is-video"
                              title={item.name}
                            >
                              {safeUrl ? (
                                <video src={safeUrl} preload="metadata" muted playsInline />
                              ) : (
                                <Video size={26} />
                              )}
                              <span className="conv-media-video-badge" aria-hidden="true">
                                <Play size={16} fill="currentColor" />
                              </span>
                              <span className="conv-media-tile-caption">
                                <strong>{item.name}</strong>
                                <small>{sizeLabel || formatDateDdMmYyyy(item.createdAt)}</small>
                              </span>
                            </a>
                          )
                        }
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className="conv-media-tile"
                            onClick={() => {
                              if (safeUrl) {
                                setGalleryImage({
                                  name: item.name,
                                  meta: sizeLabel,
                                  type: 'image',
                                  url: safeUrl,
                                  mimeType: item.mimeType || 'image/*',
                                  sizeBytes: item.sizeBytes || 0,
                                })
                              }
                            }}
                            title={item.name}
                          >
                            {safeUrl ? (
                              <img src={safeUrl} alt={item.name} loading="lazy" decoding="async" />
                            ) : (
                              <ImageIcon size={26} />
                            )}
                            <span className="conv-media-tile-caption">
                              <strong>{item.name}</strong>
                              <small>{sizeLabel || formatDateDdMmYyyy(item.createdAt)}</small>
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )
          ) : activeTab === 'file' ? (
            items.length === 0 ? (
              <div className="feed-state-card">
                <FileText size={28} strokeWidth={1.5} />
                <h2>{t('mediaPage.emptyFilesTitle', { defaultValue: 'Chưa có tệp đính kèm' })}</h2>
                <p>
                  {debouncedSearch
                    ? t('mediaPage.emptySearchDesc', { defaultValue: 'Không tìm thấy mục nào khớp từ khóa.' })
                    : t('mediaPage.emptyFilesDesc', { defaultValue: 'Tài liệu, tệp nén và tin nhắn thoại sẽ hiển thị tại đây.' })}
                </p>
              </div>
            ) : (
              <div className="conv-media-list">
                {items.map((item) => {
                  const safeUrl = toSafeUrl(item.url, { allowRelativeUploads: true })
                  const sizeLabel = formatBytes(item.sizeBytes, item.meta)
                  const metaLine = [sizeLabel, item.senderName, formatDateDdMmYyyy(item.createdAt)]
                    .filter(Boolean)
                    .join(' · ')
                  const attachment: MessageAttachment = {
                    id: item.id,
                    messageId: item.messageId,
                    name: item.name,
                    meta: metaLine || sizeLabel,
                    type: item.type,
                    url: safeUrl || '',
                    mimeType: item.mimeType || '',
                    sizeBytes: item.sizeBytes || 0,
                  }
                  const canPreviewText = Boolean(safeUrl) && isTextPreviewableFile(item.name, item.mimeType)
                  const isPdfFile =
                    Boolean(safeUrl) &&
                    (item.mimeType?.split(';')[0].trim().toLowerCase() === 'application/pdf' ||
                      /\.pdf$/i.test(item.name))
                  const previewLabel = t('previewFileBtn', { ns: 'panels', defaultValue: 'Xem trước' })
                  const downloadLabel = t('mediaPage.downloadBtn', { defaultValue: 'Tải xuống' })
                  const rowIcon = canPreviewText ? (
                    <FileExtensionIconBadge fileName={item.name} mimeType={item.mimeType} />
                  ) : (
                    <span className={`conv-media-row-icon${item.type === 'audio' ? ' is-audio' : ''}`}>
                      <FileTypeIcon name={item.name} type={item.type} />
                    </span>
                  )
                  const rowMain = (
                    <div className="conv-media-row-main">
                      <strong title={item.name}>{item.name}</strong>
                      <small>{metaLine}</small>
                    </div>
                  )

                  return (
                    <article
                      className={`conv-media-row${canPreviewText ? ' is-previewable' : ''}`}
                      key={item.id}
                    >
                      {canPreviewText ? (
                        <button
                          type="button"
                          className="conv-media-row-trigger is-previewable"
                          onClick={() => setPreviewAttachment(attachment)}
                          aria-label={`${item.name} · ${previewLabel}`}
                          title={`${item.name} · ${previewLabel}`}
                        >
                          {rowIcon}
                          {rowMain}
                        </button>
                      ) : safeUrl && isPdfFile ? (
                        <a
                          className="conv-media-row-trigger"
                          href={safeUrl}
                          rel="noopener noreferrer"
                          target="_blank"
                          aria-label={item.name}
                          title={item.name}
                        >
                          {rowIcon}
                          {rowMain}
                        </a>
                      ) : safeUrl ? (
                        <a
                          className="conv-media-row-trigger"
                          href={safeUrl}
                          download={item.name}
                          onClick={() => recordAttachmentLocal(attachment, 'downloaded')}
                          rel="noopener noreferrer"
                          target="_blank"
                          aria-label={`${item.name} · ${downloadLabel}`}
                          title={`${item.name} · ${downloadLabel}`}
                        >
                          {rowIcon}
                          {rowMain}
                        </a>
                      ) : (
                        <div className="conv-media-row-trigger is-disabled">
                          {rowIcon}
                          {rowMain}
                        </div>
                      )}
                      {safeUrl ? (
                        <a
                          className="conv-media-row-action"
                          href={safeUrl}
                          download={item.name}
                          onClick={() => recordAttachmentLocal(attachment, 'downloaded')}
                          rel="noopener noreferrer"
                          target="_blank"
                          title={downloadLabel}
                          aria-label={downloadLabel}
                        >
                          <Download size={16} />
                        </a>
                      ) : null}
                    </article>
                  )
                })}
              </div>
            )
          ) : filteredLinks.length === 0 ? (
            <div className="feed-state-card">
              <Link2 size={28} strokeWidth={1.5} />
              <h2>{t('mediaPage.emptyLinksTitle', { defaultValue: 'Chưa có liên kết' })}</h2>
              <p>
                {debouncedSearch
                  ? t('mediaPage.emptySearchDesc', { defaultValue: 'Không tìm thấy mục nào khớp từ khóa.' })
                  : t('mediaPage.emptyLinksDesc', { defaultValue: 'Các đường dẫn được chia sẻ trong hội thoại sẽ hiển thị tại đây.' })}
              </p>
            </div>
          ) : (
            <div className="conv-media-list">
              {filteredLinks.map((link) => {
                const safeUrl = toSafeUrl(link.url)
                const isCopied = copiedUrl === link.url
                return (
                  <article className="conv-media-row" key={link.id}>
                    <LinkRowThumb link={link} />
                    <div className="conv-media-row-main">
                      <a
                        className="conv-media-link-title"
                        href={safeUrl || '#'}
                        target={safeUrl ? '_blank' : undefined}
                        rel="noopener noreferrer"
                        title={link.title || link.url}
                      >
                        {link.title || link.siteName || link.hostname || link.url}
                      </a>
                      <span className="conv-media-link-url" title={link.url}>
                        {link.hostname || link.url}
                      </span>
                      <small>
                        {[link.senderName, link.time || formatDateDdMmYyyy(link.createdAt)]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </div>
                    <div className="conv-media-row-actions">
                      <button
                        type="button"
                        className={`conv-media-row-action${isCopied ? ' is-copied' : ''}`}
                        onClick={() => void handleCopyLink(link.url)}
                        title={t('mediaPage.copyLink', { defaultValue: 'Sao chép liên kết' })}
                        aria-label={t('mediaPage.copyLink', { defaultValue: 'Sao chép liên kết' })}
                      >
                        {isCopied ? <Check size={16} /> : <Copy size={16} />}
                      </button>
                      {safeUrl ? (
                        <a
                          className="conv-media-row-action"
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={t('mediaPage.openLink', { defaultValue: 'Mở liên kết' })}
                          aria-label={t('mediaPage.openLink', { defaultValue: 'Mở liên kết' })}
                        >
                          <ExternalLink size={16} />
                        </a>
                      ) : null}
                    </div>
                  </article>
                )
              })}
            </div>
          )}

          {activeTab !== 'link' && !isLoading && !loadError && hasMore && items.length > 0 ? (
            <div ref={sentinelRef} className="search-load-more-wrap" aria-live="polite">
              <button
                type="button"
                className="search-load-more-btn"
                disabled={isLoadingMore}
                onClick={() => void handleLoadMore()}
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                    <span>{t('search.loadingMore', { defaultValue: 'Đang tải thêm' })}</span>
                  </>
                ) : (
                  <span>{t('search.loadMore', { defaultValue: 'Xem thêm' })}</span>
                )}
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <GalleryViewer
        galleryImage={galleryImage}
        images={viewerImages}
        setGalleryImage={setGalleryImage}
        renderDownloadLink={(attachment) => {
          const safeUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true })
          return (
            <a
              className="attachment-download-button"
              download={attachment.name}
              href={safeUrl || '#'}
              rel="noopener noreferrer"
              target={safeUrl ? '_blank' : undefined}
              aria-label={t('mediaPage.downloadBtn', { defaultValue: 'Tải xuống' })}
              title={t('mediaPage.downloadBtn', { defaultValue: 'Tải xuống' })}
            >
              <Download size={15} aria-hidden="true" />
              <span>{t('mediaPage.downloadBtn', { defaultValue: 'Tải xuống' })}</span>
            </a>
          )
        }}
      />
      {previewAttachment ? (
        <TextFilePreviewModal
          attachment={previewAttachment}
          onClose={() => setPreviewAttachment(null)}
        />
      ) : null}
    </section>
  )
}
