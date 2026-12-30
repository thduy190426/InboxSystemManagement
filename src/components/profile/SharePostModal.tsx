import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageSquare,
  PenLine,
  Search,
  SendHorizontal,
  Share2,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Conversation } from '../../types'
import type { TimelinePost } from '../../types/timeline'
import { fetchConversations, sendMessage } from '../../services/api/chatApi'
import {
  canUseWebShare,
  copyTextWithFallback,
  filterShareableConversations,
  formatSharedPostMessage,
} from '../../utils/postShare'
import { AvatarFallback } from '../ui/AvatarFallback'
import { OnlineDurationBadge } from '../ui/OnlineDurationBadge'
import { VerifiedBadge } from '../ui/VerifiedBadge'

export type SharePostModalProps = {
  isOpen: boolean
  post: TimelinePost | null
  shareUrl: string
  isAuthenticated: boolean
  onClose: () => void
  onShared?: (postId: string) => void
  pushToast: (text: string, tone?: 'info' | 'error') => void
}

const MODAL_EXIT_MS = 220

export function SharePostModal({
  isOpen,
  post,
  shareUrl,
  isAuthenticated,
  onClose,
  onShared,
  pushToast,
}: SharePostModalProps) {
  const { t } = useTranslation('profile')
  const [renderedPost, setRenderedPost] = useState<TimelinePost | null>(isOpen ? post : null)
  const [renderedShareUrl, setRenderedShareUrl] = useState<string>(isOpen ? shareUrl : '')
  const [isClosing, setIsClosing] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [note, setNote] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [isLoadingChats, setIsLoadingChats] = useState(false)
  const [loadChatsError, setLoadChatsError] = useState(false)
  const [sendingIds, setSendingIds] = useState<Record<string, boolean>>({})
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({})

  const closeTimerRef = useRef<number | null>(null)
  const copyTimerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const renderedPostRef = useRef<TimelinePost | null>(isOpen ? post : null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current)
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
    }
  }, [])

  const loadConversationsList = useCallback(async () => {
    if (!isAuthenticated) return
    setIsLoadingChats(true)
    setLoadChatsError(false)
    try {
      const list = await fetchConversations()
      if (!mountedRef.current) return
      setConversations(list)
    } catch {
      if (!mountedRef.current) return
      setLoadChatsError(true)
    } finally {
      if (mountedRef.current) {
        setIsLoadingChats(false)
      }
    }
  }, [isAuthenticated])

  useEffect(() => {
    if (isOpen && post) {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
      renderedPostRef.current = post
      setRenderedPost(post)
      setRenderedShareUrl(shareUrl)
      setIsClosing(false)
      setCopiedLink(false)
      setNote('')
      setSearchQuery('')
      setSendingIds({})
      setSentIds({})
      void loadConversationsList()
      return
    }

    if (renderedPostRef.current) {
      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      if (reducedMotion) {
        renderedPostRef.current = null
        setRenderedPost(null)
        setRenderedShareUrl('')
        setIsClosing(false)
        return
      }
      setIsClosing(true)
      closeTimerRef.current = window.setTimeout(() => {
        if (!mountedRef.current) return
        renderedPostRef.current = null
        setRenderedPost(null)
        setRenderedShareUrl('')
        setIsClosing(false)
      }, MODAL_EXIT_MS)
    }
  }, [isOpen, post, shareUrl, loadConversationsList])

  const requestClose = useCallback(() => {
    if (isClosing) return
    onClose()
  }, [isClosing, onClose])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        requestClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, requestClose])

  const filteredTargets = useMemo(
    () => filterShareableConversations(conversations, searchQuery),
    [conversations, searchQuery],
  )

  const activePost = post ?? renderedPost
  const activeShareUrl = shareUrl || renderedShareUrl

  if (!activePost || typeof document === 'undefined') {
    return null
  }

  async function handleCopyLink() {
    if (!activePost) return
    const ok = await copyTextWithFallback(activeShareUrl)
    if (ok) {
      setCopiedLink(true)
      onShared?.(activePost.id)
      pushToast(t('postLinkCopied', { defaultValue: 'Đã sao chép liên kết bài viết' }), 'info')
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setCopiedLink(false)
      }, 1800)
    } else {
      pushToast(t('copyLinkFailed', { defaultValue: 'Không thể sao chép liên kết' }), 'error')
    }
  }

  async function handleSendToConversation(conversation: Conversation) {
    if (!activePost || sendingIds[conversation.id] || sentIds[conversation.id]) return

    setSendingIds((prev) => ({ ...prev, [conversation.id]: true }))
    try {
      const mediaFallback =
        activePost.mediaUrls.length > 0
          ? t('sharePostMediaSummary', {
              count: activePost.mediaUrls.length,
              defaultValue: `Đã đính kèm ${activePost.mediaUrls.length} ảnh/video`,
            })
          : undefined
      const messageText = formatSharedPostMessage(activePost, activeShareUrl, note, mediaFallback)
      await sendMessage(conversation.id, messageText)
      if (!mountedRef.current) return
      setSentIds((prev) => ({ ...prev, [conversation.id]: true }))
      onShared?.(activePost.id)
      pushToast(
        t('sharePostSentToast', {
          name: conversation.name,
          defaultValue: `Đã chia sẻ bài viết tới ${conversation.name}`,
        }),
        'info',
      )
    } catch (err) {
      if (!mountedRef.current) return
      pushToast(
        err instanceof Error
          ? err.message
          : t('sharePostSendFailed', {
              defaultValue: 'Không thể gửi bài viết tới cuộc trò chuyện này',
            }),
        'error',
      )
    } finally {
      if (mountedRef.current) {
        setSendingIds((prev) => ({ ...prev, [conversation.id]: false }))
      }
    }
  }

  async function handleSystemShare() {
    if (!activePost || !canUseWebShare()) return
    try {
      await navigator.share({
        title: activePost.authorName,
        text: activePost.content ? activePost.content.slice(0, 140) : activePost.authorName,
        url: activeShareUrl,
      })
      onShared?.(activePost.id)
      requestClose()
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return
      }
      const copied = await copyTextWithFallback(activeShareUrl)
      if (copied) {
        setCopiedLink(true)
        onShared?.(activePost.id)
        pushToast(
          t('shareSystemFallbackCopied', {
            defaultValue: 'Thiết bị không hỗ trợ hộp thoại chia sẻ, đã sao chép liên kết bài viết',
          }),
          'info',
        )
      } else {
        pushToast(t('copyLinkFailed', { defaultValue: 'Không thể sao chép liên kết' }), 'error')
      }
    }
  }

  const trimmedPreview = (activePost.content || '').trim()
  const showDeviceShare = canUseWebShare()

  return createPortal(
    <div
      className={
        isClosing
          ? 'forward-dialog-backdrop share-post-backdrop is-exiting'
          : 'forward-dialog-backdrop share-post-backdrop'
      }
      role="presentation"
      onClick={requestClose}
    >
      <section
        aria-modal="true"
        aria-labelledby="share-post-dialog-title"
        className="forward-dialog edit-post-dialog share-post-dialog"
        role="dialog"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="edit-post-dialog__header">
          <div className="edit-post-dialog__title-group">
            <span className="edit-post-dialog__icon" aria-hidden="true">
              <Share2 size={18} />
            </span>
            <div>
              <strong id="share-post-dialog-title">
                {t('shareModalTitle', { defaultValue: 'Chia sẻ bài viết' })}
              </strong>
              <span>
                {t('shareModalSubtitle', {
                  defaultValue: 'Sao chép liên kết hoặc gửi nhanh tới cuộc trò chuyện',
                })}
              </span>
            </div>
          </div>
          <button
            aria-label={t('lightboxClose', { defaultValue: 'Đóng' })}
            onClick={requestClose}
            title={t('lightboxClose', { defaultValue: 'Đóng' })}
            type="button"
          >
            <X size={20} />
          </button>
        </header>

        <div className="edit-post-dialog__body share-post-dialog__body">
          <div className="share-post-preview">
            <div className="share-post-preview__author">
              <AvatarFallback
                className="share-post-preview__avatar"
                name={activePost.authorName}
                src={activePost.authorAvatar}
              />
              <div className="share-post-preview__meta">
                <div className="share-post-preview__name-row">
                  <strong>{activePost.authorName}</strong>
                  <VerifiedBadge
                    verified={activePost.authorVerifiedBadge}
                    role={activePost.authorRole || undefined}
                    size="sm"
                  />
                </div>
                {trimmedPreview ? (
                  <p>{trimmedPreview}</p>
                ) : activePost.mediaUrls.length > 0 ? (
                  <p className="share-post-preview__media-label">
                    <ImageIcon size={13} />
                    <span>
                      {t('sharePostMediaSummary', {
                        count: activePost.mediaUrls.length,
                        defaultValue: `Đã đính kèm ${activePost.mediaUrls.length} ảnh/video`,
                      })}
                    </span>
                  </p>
                ) : null}
              </div>
            </div>

            <div className="share-post-link-row">
              <div className="share-post-link-field">
                <Link2 aria-hidden="true" className="share-post-field-icon" size={15} />
                <input
                  aria-label={t('shareLinkSectionLabel', { defaultValue: 'Liên kết bài viết' })}
                  className="share-post-link-input"
                  readOnly
                  type="text"
                  value={activeShareUrl}
                  onFocus={(event) => event.currentTarget.select()}
                />
              </div>
              <button
                className={`share-post-copy-btn${copiedLink ? ' is-copied' : ''}`}
                onClick={() => void handleCopyLink()}
                type="button"
              >
                {copiedLink ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                <span>
                  {copiedLink
                    ? t('postCopiedBtn', { defaultValue: 'Đã sao chép' })
                    : t('copyPostLinkBtn', { defaultValue: 'Sao chép liên kết' })}
                </span>
              </button>
            </div>
          </div>

          {isAuthenticated && (
            <div className="share-post-chat-section">
              <div className="share-post-section-title">
                <MessageSquare size={14} aria-hidden="true" />
                <span>{t('shareSendToChatLabel', { defaultValue: 'Gửi qua tin nhắn' })}</span>
              </div>

              <div className="share-post-note-box">
                <PenLine aria-hidden="true" className="share-post-field-icon" size={15} />
                <input
                  maxLength={300}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder={t('shareNotePlaceholder', {
                    defaultValue: 'Thêm lời nhắn kèm theo (không bắt buộc)',
                  })}
                  type="text"
                  value={note}
                />
              </div>

              <label className="forward-search share-post-search">
                <Search aria-hidden="true" className="share-post-field-icon" size={15} />
                <input
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder={t('shareSearchChatsPlaceholder', {
                    defaultValue: 'Tìm cuộc trò chuyện hoặc nhóm',
                  })}
                  value={searchQuery}
                />
                {searchQuery.length > 0 && (
                  <button
                    aria-label={t('shareClearSearch', { defaultValue: 'Xóa tìm kiếm' })}
                    className="share-post-search-clear"
                    onClick={() => setSearchQuery('')}
                    type="button"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </label>

              <div className="share-post-targets">
                {isLoadingChats ? (
                  <div className="share-post-state">
                    <Loader2 className="animate-spin" size={18} />
                    <span>
                      {t('shareLoadingChats', {
                        defaultValue: 'Đang tải danh sách cuộc trò chuyện',
                      })}
                    </span>
                  </div>
                ) : loadChatsError ? (
                  <div className="share-post-state">
                    <span>
                      {t('shareLoadChatsFailed', {
                        defaultValue: 'Không thể tải danh sách cuộc trò chuyện.',
                      })}
                    </span>
                    <button
                      className="profile-btn profile-btn--ghost"
                      onClick={() => void loadConversationsList()}
                      type="button"
                    >
                      {t('shareRetryBtn', { defaultValue: 'Thử lại' })}
                    </button>
                  </div>
                ) : filteredTargets.length === 0 ? (
                  <div className="share-post-state">
                    <span>
                      {t('shareNoMatchingChats', {
                        defaultValue: 'Không tìm thấy cuộc trò chuyện phù hợp.',
                      })}
                    </span>
                  </div>
                ) : (
                  filteredTargets.map((conversation) => {
                    const isSending = Boolean(sendingIds[conversation.id])
                    const isSent = Boolean(sentIds[conversation.id])
                    return (
                      <div key={conversation.id} className="share-post-target-row">
                        <div className="share-post-target-main">
                          <div className="share-post-target-avatar">
                            {conversation.avatar ? (
                              <img
                                alt={conversation.name}
                                className="share-post-target-avatar-img"
                                decoding="async"
                                loading="lazy"
                                src={conversation.avatar}
                              />
                            ) : (
                              <AvatarFallback
                                className="share-post-target-avatar-fallback"
                                name={conversation.name}
                              />
                            )}
                            <OnlineDurationBadge
                              compact
                              onlineSince={conversation.onlineSince}
                              presence={conversation.presence}
                            />
                          </div>
                          <div className="share-post-target-info">
                            <strong>{conversation.name}</strong>
                            <span>
                              {conversation.type === 'group' ? (
                                <>
                                  <Users size={12} aria-hidden="true" />
                                  {t('shareGroupLabel', { defaultValue: 'Nhóm trò chuyện' })}
                                </>
                              ) : (
                                <>
                                  <UserRound size={12} aria-hidden="true" />
                                  {t('shareDirectLabel', { defaultValue: 'Trò chuyện trực tiếp' })}
                                </>
                              )}
                            </span>
                          </div>
                        </div>

                        <button
                          className={`share-post-send-btn${isSent ? ' is-sent' : ''}`}
                          disabled={isSending || isSent}
                          onClick={() => void handleSendToConversation(conversation)}
                          type="button"
                        >
                          {isSending ? (
                            <Loader2 className="animate-spin" size={14} />
                          ) : isSent ? (
                            <Check size={14} />
                          ) : (
                            <SendHorizontal size={14} />
                          )}
                          <span>
                            {isSending
                              ? t('shareSendingBtn', { defaultValue: 'Đang gửi' })
                              : isSent
                                ? t('shareSentBtn', { defaultValue: 'Đã gửi' })
                                : t('shareSendBtn', { defaultValue: 'Gửi' })}
                          </span>
                        </button>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          )}
        </div>

        <footer className="edit-post-dialog__footer share-post-dialog__footer">
          {showDeviceShare ? (
            <button
              className="profile-btn profile-btn--ghost"
              onClick={() => void handleSystemShare()}
              type="button"
            >
              <ExternalLink size={15} />
              <span>{t('shareSystemOptionBtn', { defaultValue: 'Chia sẻ qua thiết bị' })}</span>
            </button>
          ) : (
            <span />
          )}
          <button className="profile-btn profile-btn--primary" onClick={requestClose} type="button">
            <Check size={15} aria-hidden="true" />
            <span>{t('doneBtn', { defaultValue: 'Xong' })}</span>
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  )
}
