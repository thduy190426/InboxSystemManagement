import { useTranslation } from 'react-i18next'
import type { ChangeEvent, FormEvent } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { EmojiClickData } from 'emoji-picker-react'

import {
  AttachmentDownloadLink,
  AttachmentGallery,
  AttachmentPreviewItem,
  MessageAttachments,
  isPdfAttachment,
  isVideoAttachment,
} from '../../components/chat/AttachmentRenderer'
import { CallMessageCard } from '../../components/chat/CallMessageCard'
import { isCallSystemText } from '../../utils/callFormatters'
import { ReactionBar } from '../../components/chat/ReactionBar'
import { ReplyPreview } from '../../components/chat/ReplyPreview'
import { splitTextWithUrls } from '../../utils/urlExtract'
import { splitTextByFoldedQuery } from '../../utils/messageSearchHighlight'
import { foldVietnamese } from '../../utils/searchUtils'
import { translateSystemMessageText } from '../../utils/systemMessageFormatters'
import {
  collapseConsecutiveSystemMessages,
  shouldGroupConsecutiveMessages,
} from '../../utils/messageGrouping'
import { formatRecalledMessagePlaceholder, isMessageRecalled } from '../../utils/messageRecall'
import type { Message, MessageAttachment } from '../../types'
import { useModerationSettings } from '../useModerationSettings'
import { useAttachmentDrafts } from './useAttachmentDrafts'
import { useMessageSearch } from './useMessageSearch'
import { fetchGifs, type GifSearchResult } from '../../services/api/gifApi'
import { getCachedE2eePlaintextSync } from '../../lib/e2ee/e2eePlaintextCache'
import type { LocationShareState } from '../../components/panels/LocationShareBar'
import {
  LOCATION_GEOCODE_TIMEOUT_MS,
  LOCATION_IDEAL_ACCURACY_M,
  LOCATION_MAX_ACCEPTABLE_ACCURACY_M,
  LOCATION_WATCH_TIMEOUT_MS,
  buildReverseGeocodeUrl,
  extractReadableAddress,
  formatLocationShareMessage,
  isValidLocationSample,
  pickBetterLocationSample,
  type LocationSample,
} from '../../utils/geolocation'



import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'
import type { MessageReportPayload } from '../../utils/messageReportValidation'


const INITIAL_FIRST_ITEM_INDEX = 100000

import { type VirtuosoHandle } from 'react-virtuoso'
import {
  formatDateHeader,
  isSameLocalDay,
  parseMessageDate,
} from '../../utils/messageDateFormatters'

export { isSameLocalDay, parseMessageDate }



import {
  computeAutoScrollSettleWindowMs,
  computeSmoothScrollStep,
  detectOutboundMessageAppend,
  isNearScrollBottom,
  resolveScrollBehavior,
  type ChatAutoScrollBehavior,
  type MessagesScrollSnapshot,
} from '../../utils/chatAutoScroll'
import type { ChatPanelProps } from '../../components/panels/ChatPanel'

export function useChatPanelController(props: ChatPanelProps) {
  const {
    activeConversation,
    busyMessageId = '',
    draft,
    autoScrollRequest = null,
    shouldAutoScrollToLatest = false,
    focusedMessageId = '',
    messages,
    conversations,
    members = [],
    onDeleteMessage,
    onRecallMessage,
    onDraftChange,
    onEditMessage,
    onForwardMessage,
    onReportMessage,
    onReplyMessage,
    onRemoveReaction,
    onSendGif,
    onSendQuickMessage,
    onAutoScrollComplete,
    onToggleMessagePin,
    onToggleReaction,
    onUploadAttachment,
    onSearchMessages,
    onJumpToMessage,
    onStartCall,
    currentUserId,
    showReadReceipts = true  } = props

  const { t, i18n } = useTranslation('panels')
  const { settings: moderationSettings, isFileBlocked } = useModerationSettings()
  const maxAttachmentBytes = Math.min(100, Math.max(1, moderationSettings.maxAttachmentSizeMB || 10)) * 1024 * 1024
  const {
    addFilesToPendingAttachments,
    attachmentError,
    clearPendingAttachments,
    handleAttachmentChange,
    handleRemovePendingAttachment,
    handleSendPendingAttachments,
    handleUpdatePendingAttachment,
    isSupportedAttachment,
    pendingAttachments,
    rotateImageFile,
    setAttachmentError,
    setPendingAttachments,
  } = useAttachmentDrafts({
    conversationId: activeConversation.id,
    conversationType: activeConversation.type,
    maxAttachmentBytes,
    isFileBlocked,
    onUploadAttachment,
    t,
  })
  const {
    activeSearchIndex,
    activeSearchMessageId,
    hasCompletedSearch,
    hasPendingSearch,
    hasSearchFilters,
    isSearchFilterOpen,
    isSearchingMessages,
    jumpToSearchResult,
    messageSearch,
    moveSearchResult,
    normalizedSearch,
    resetSearchState,
    runAdvancedSearch,
    searchDateFrom,
    searchDateTo,
    searchMatches,
    searchResults,
    searchSenderId,
    searchTotal,
    searchType,
    setActiveSearchIndex,
    setIsSearchFilterOpen,
    setIsSearchingMessages,
    setMessageSearch,
    setSearchDateFrom,
    setSearchDateTo,
    setSearchResults,
    setSearchSenderId,
    setSearchType,
  } = useMessageSearch({
    conversationId: activeConversation.id,
    onSearchMessages,
    onJumpToMessage,
  })
  const [editingMessageId, setEditingMessageId] = useState('')
  const [editingText, setEditingText] = useState('')
  const [openActionMenuId, setOpenActionMenuId] = useState('')
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null)
  const [isPinnedModalOpen, setIsPinnedModalOpen] = useState(false)
  const [pinnedSearchQuery, setPinnedSearchQuery] = useState('')
  const [isComposerEmojiOpen, setIsComposerEmojiOpen] = useState(false)
  const [isGifPickerOpen, setIsGifPickerOpen] = useState(false)
  const [gifQuery, setGifQuery] = useState('')
  const [gifResults, setGifResults] = useState<GifSearchResult[]>([])
  const [isLoadingGifs, setIsLoadingGifs] = useState(false)
  const [gifError, setGifError] = useState('')
  const [openReactionPickerId, setOpenReactionPickerId] = useState('')
  const [forwardingMessages, setForwardingMessages] = useState<Message[]>([])
  const forwardingMessage = forwardingMessages[0] ?? null
  const setForwardingMessage = useCallback((message: Message | null) => {
    setForwardingMessages(message ? [message] : [])
  }, [])
  const [isForwardDialogClosing, setIsForwardDialogClosing] = useState(false)
  const [forwardQuery, setForwardQuery] = useState('')
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [isConfirming, setIsConfirming] = useState(false)
  const [optimisticHiddenMessageIds, setOptimisticHiddenMessageIds] = useState<Set<string>>(new Set())
  const [isSharingLocation, setIsSharingLocation] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [locationState, setLocationState] = useState<LocationShareState>({
    status: 'idle',
    sample: null,
    address: null,
    isGeocoding: false,
  })
  const locationWatchIdRef = useRef<number | null>(null)
  const locationTimerRef = useRef<number | null>(null)
  const locationGeocodeAbortRef = useRef<AbortController | null>(null)
  const locationTargetConvIdRef = useRef<string>('')
  const locationBestSampleRef = useRef<LocationSample | null>(null)
  const activeConvIdRef = useRef<string>(activeConversation.id)
  activeConvIdRef.current = activeConversation.id
  const activeConvTypeRef = useRef<string>(activeConversation.type)
  activeConvTypeRef.current = activeConversation.type
  const [galleryImage, setGalleryImage] = useState<MessageAttachment | null>(null)
  const [isPollModalOpen, setIsPollModalOpen] = useState(false)
  const onAtBottomChangeRef = useRef(props.onAtBottomChange)
  onAtBottomChangeRef.current = props.onAtBottomChange
  const handleAtBottomStateChange = useCallback((atBottom: boolean) => {
    onAtBottomChangeRef.current?.(atBottom)
  }, [])
  const [firstItemIndex, setFirstItemIndex] = useState(INITIAL_FIRST_ITEM_INDEX)
  const [isDraggingFiles, setIsDraggingFiles] = useState(false)
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false)
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(new Set())
  const [reactionDetailsMessage, setReactionDetailsMessage] = useState<Message | null>(null)
  const [reportingMessage, setReportingMessage] = useState<Message | null>(null)
  const [removingMessage, setRemovingMessage] = useState<Message | null>(null)

  useEffect(() => {
    setReportingMessage(null)
    setRemovingMessage(null)
  }, [activeConversation.id])
  const [floatingReactions, setFloatingReactions] = useState<{ id: string; emoji: string; x: number; rotation: number }[]>([])
  const prevFirstMessageIdRef = useRef<string | null>(null)
  const prevMessageCountRef = useRef<number>(0)
  const prevMessagesSnapshotRef = useRef<MessagesScrollSnapshot | null>(null)
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const virtuosoRef = useRef<VirtuosoHandle>(null)
  const virtuosoScrollerRef = useRef<HTMLElement | null>(null)
  const autoScrollCleanupRef = useRef<(() => void) | null>(null)
  const lastHandledAutoScrollSeqRef = useRef<number>(0)
  const pendingInitialScrollConvRef = useRef<string>('')
  const dragDepthRef = useRef(0)

  const handleVirtuosoScrollerRef = useCallback((element: HTMLElement | Window | null) => {
    virtuosoScrollerRef.current = element instanceof HTMLElement ? element : null
  }, [])

  const cancelPendingAutoScroll = useCallback(() => {
    autoScrollCleanupRef.current?.()
    autoScrollCleanupRef.current = null
  }, [])

  const mentionQuery = useMemo(() => {
    const match = draft.match(/(?:^|\s)@([\p{L}\p{N}\s._-]{0,40})$/u)

    return match ? foldVietnamese(match[1]) : null
  }, [draft])
  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null || activeConversation.type !== 'group') {
      return []
    }

    const memberMatches = members
      .filter((member) => {
        if (!mentionQuery) return true
        const searchable = foldVietnamese(
          [member.handle, member.nickname, member.fullName].filter(Boolean).join(' '),
        )
        return searchable.includes(mentionQuery)
      })
      .slice(0, 5)

    const matchesAll =
      !mentionQuery ||
      'all'.includes(mentionQuery) ||
      'everyone'.includes(mentionQuery) ||
      'moi nguoi'.includes(mentionQuery)

    if (matchesAll) {
      return [
        {
          id: '__all__',
          userId: 0,
          fullName: t('mentionAllLabel', { defaultValue: 'Mọi người (@all)' }),
          handle: 'all',
          nickname: null,
          avatarUrl: null,
        },
        ...memberMatches.slice(0, 4),
      ]
    }

    return memberMatches
  }, [activeConversation.type, members, mentionQuery, t])
  const forwardTargets = useMemo(() => {
    const normalizedForwardQuery = forwardQuery.trim().toLocaleLowerCase('vi-VN')

    return conversations
      .filter((conversation) => conversation.id !== activeConversation.id && !conversation.blocked && conversation.type !== 'secret')
      .filter((conversation) =>
        normalizedForwardQuery
          ? conversation.name.toLocaleLowerCase('vi-VN').includes(normalizedForwardQuery)
          : true,
      )
  }, [activeConversation.id, conversations, forwardQuery])

  const scrollToLatestMessage = useCallback(
    (requestedBehavior: ChatAutoScrollBehavior = 'smooth') => {
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const effectiveBehavior = resolveScrollBehavior(requestedBehavior, prefersReducedMotion)

      cancelPendingAutoScroll()

      let cancelled = false
      let startRafId: number | null = null
      let glideRafId: number | null = null
      let mediaWakeRafId: number | null = null
      let maxWindowTimerId: number | null = null
      let resizeObserver: ResizeObserver | null = null
      let observedScroller: HTMLElement | null = null
      let observedItemList: Element | null = null
      let observedLastItem: Element | null = null
      let isGliding = false
      let glideStartTs = 0
      let lastFrameTs = 0
      let settledScrollHeight = 0

      const cleanup = () => {
        if (cancelled) return
        cancelled = true
        isGliding = false
        if (startRafId !== null) window.cancelAnimationFrame(startRafId)
        if (glideRafId !== null) window.cancelAnimationFrame(glideRafId)
        if (mediaWakeRafId !== null) window.cancelAnimationFrame(mediaWakeRafId)
        if (maxWindowTimerId !== null) window.clearTimeout(maxWindowTimerId)
        resizeObserver?.disconnect()
        if (observedScroller) {
          observedScroller.removeEventListener('wheel', onUserScrollIntent)
          observedScroller.removeEventListener('touchstart', onUserScrollIntent)
          observedScroller.removeEventListener('pointerdown', onUserScrollIntent)
          observedScroller.removeEventListener('load', onMediaLoaded, true)
          observedScroller.removeEventListener('loadedmetadata', onMediaLoaded, true)
        }
        if (autoScrollCleanupRef.current === cleanup) {
          autoScrollCleanupRef.current = null
        }
      }

      const onUserScrollIntent = () => {
        cleanup()
      }

      const getVirtuosoItemList = (scroller: HTMLElement): HTMLElement | null => {
        return (
          scroller.querySelector<HTMLElement>('[data-testid="virtuoso-item-list"]') ||
          (scroller.firstElementChild?.firstElementChild as HTMLElement | null)
        )
      }

      // Observe the entire rendered item list (plus last item) so late-measuring
      // bubbles or images above the final row never leave the thread stuck mid-way.
      const syncItemListResizeWatch = (scroller: HTMLElement) => {
        if (cancelled || !resizeObserver) return
        const itemList = getVirtuosoItemList(scroller)
        if (itemList && itemList !== observedItemList) {
          if (observedItemList) resizeObserver.unobserve(observedItemList)
          observedItemList = itemList
          resizeObserver.observe(itemList)
        }
        const nextLast = itemList?.lastElementChild ?? null
        if (nextLast && nextLast !== observedLastItem) {
          if (observedLastItem) resizeObserver.unobserve(observedLastItem)
          observedLastItem = nextLast
          resizeObserver.observe(nextLast)
        }
      }

      const hasPendingImagesInScroller = (scroller: HTMLElement): boolean => {
        const imgs = scroller.querySelectorAll('img')
        for (let i = 0; i < imgs.length; i += 1) {
          if (!imgs[i].complete || imgs[i].naturalHeight === 0) {
            return true
          }
        }
        return false
      }

      const pinToBottomInstant = (scroller: HTMLElement) => {
        if (cancelled) return
        if (
          displayMessagesRef.current.length > 0 &&
          !isNearScrollBottom(scroller.scrollTop, scroller.clientHeight, scroller.scrollHeight, 1.5)
        ) {
          virtuosoRef.current?.scrollToIndex({
            index: 'LAST',
            align: 'end',
            behavior: 'auto',
          })
        }
        const target = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
        scroller.scrollTop = target
        settledScrollHeight = scroller.scrollHeight
        syncItemListResizeWatch(scroller)
      }

      const startGlide = () => {
        if (cancelled || isGliding) return
        const scroller = virtuosoScrollerRef.current
        if (!scroller) return

        if (effectiveBehavior === 'auto') {
          pinToBottomInstant(scroller)
          return
        }

        const initialTarget = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
        if (isNearScrollBottom(scroller.scrollTop, scroller.clientHeight, scroller.scrollHeight, 1.5)) {
          scroller.scrollTop = initialTarget
          settledScrollHeight = scroller.scrollHeight
          syncItemListResizeWatch(scroller)
          return
        }

        isGliding = true
        glideStartTs = performance.now()
        lastFrameTs = glideStartTs

        const stepFrame = (now: number) => {
          if (cancelled || !isGliding) return
          const s = virtuosoScrollerRef.current
          if (!s) {
            cleanup()
            return
          }

          const targetScrollTop = Math.max(0, s.scrollHeight - s.clientHeight)
          const { nextScrollTop, done } = computeSmoothScrollStep({
            currentScrollTop: s.scrollTop,
            targetScrollTop,
            deltaMs: now - lastFrameTs,
            elapsedMs: now - glideStartTs,
          })
          lastFrameTs = now
          s.scrollTop = nextScrollTop

          if (done || now - glideStartTs > 1400) {
            s.scrollTop = Math.max(0, s.scrollHeight - s.clientHeight)
            isGliding = false
            glideRafId = null
            settledScrollHeight = s.scrollHeight
            syncItemListResizeWatch(s)
            return
          }

          glideRafId = window.requestAnimationFrame(stepFrame)
        }

        glideRafId = window.requestAnimationFrame(stepFrame)
      }

      const wakeOnHeightGrowth = () => {
        if (cancelled || isGliding) return
        if (effectiveBehavior === 'auto') {
          const s = virtuosoScrollerRef.current
          if (!s) return
          syncItemListResizeWatch(s)
          const target = Math.max(0, s.scrollHeight - s.clientHeight)
          if (
            s.scrollHeight > settledScrollHeight + 1 ||
            !isNearScrollBottom(s.scrollTop, s.clientHeight, s.scrollHeight, 2)
          ) {
            s.scrollTop = target
            settledScrollHeight = s.scrollHeight
          }
          return
        }
        if (mediaWakeRafId !== null) window.cancelAnimationFrame(mediaWakeRafId)
        mediaWakeRafId = window.requestAnimationFrame(() => {
          mediaWakeRafId = null
          if (cancelled || isGliding) return
          const s = virtuosoScrollerRef.current
          if (!s) return
          syncItemListResizeWatch(s)
          if (
            s.scrollHeight > settledScrollHeight + 3 &&
            !isNearScrollBottom(s.scrollTop, s.clientHeight, s.scrollHeight, 4)
          ) {
            startGlide()
          }
        })
      }

      const onMediaLoaded = (event: Event) => {
        if (cancelled) return
        const target = event.target
        if (!(target instanceof HTMLImageElement || target instanceof HTMLVideoElement || target instanceof HTMLAudioElement)) {
          return
        }
        wakeOnHeightGrowth()
      }

      const attachAndRun = (scroller: HTMLElement) => {
        if (observedScroller !== scroller) {
          observedScroller = scroller
          scroller.addEventListener('wheel', onUserScrollIntent, { passive: true })
          scroller.addEventListener('touchstart', onUserScrollIntent, { passive: true })
          scroller.addEventListener('pointerdown', onUserScrollIntent, { passive: true })
          scroller.addEventListener('load', onMediaLoaded, true)
          scroller.addEventListener('loadedmetadata', onMediaLoaded, true)

          if (typeof ResizeObserver !== 'undefined') {
            resizeObserver = new ResizeObserver(() => {
              wakeOnHeightGrowth()
            })
            syncItemListResizeWatch(scroller)
          }
        }

        if (effectiveBehavior === 'auto') {
          pinToBottomInstant(scroller)
        } else {
          startGlide()
        }

        if (maxWindowTimerId === null) {
          const windowMs = computeAutoScrollSettleWindowMs(hasPendingImagesInScroller(scroller))
          maxWindowTimerId = window.setTimeout(() => {
            cleanup()
          }, windowMs)
        }
      }

      autoScrollCleanupRef.current = cleanup

      // On conversation open ('auto'), snap synchronously so there is no mid-way jump;
      // also run one rAF safety pass to absorb Virtuoso's initial measurement commit.
      if (effectiveBehavior === 'auto' && virtuosoScrollerRef.current) {
        attachAndRun(virtuosoScrollerRef.current)
      }

      startRafId = window.requestAnimationFrame(() => {
        startRafId = null
        if (cancelled) return
        const scroller = virtuosoScrollerRef.current
        if (!scroller) {
          virtuosoRef.current?.scrollToIndex({
            index: 'LAST',
            align: 'end',
            behavior: effectiveBehavior,
          })
          cleanup()
          return
        }

        if (effectiveBehavior === 'auto' && observedScroller === scroller) {
          pinToBottomInstant(scroller)
        } else {
          attachAndRun(scroller)
        }
      })
    },
    [cancelPendingAutoScroll],
  )

  useEffect(() => {
    return () => {
      cancelPendingAutoScroll()
    }
  }, [cancelPendingAutoScroll])

  function isSameMessageGroup(message: Message, sibling?: Message) {
    return shouldGroupConsecutiveMessages(message, sibling)
  }

  function getDateDividerLabel(message: Message, previousMessage?: Message) {
    const messageDate = parseMessageDate(message)
    const previousDate = parseMessageDate(previousMessage)

    if (!messageDate || isSameLocalDay(messageDate, previousDate)) {
      return ''
    }

    return formatDateHeader(
      messageDate,
      t,
      (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en') ? 'en-US' : 'vi-VN',
    )
  }

  useEffect(() => {
    setOptimisticHiddenMessageIds(new Set())
    setEditingMessageId('')
    setEditingText('')
    setOpenActionMenuId('')
    setOpenReactionPickerId('')
    setIsComposerEmojiOpen(false)
    setIsGifPickerOpen(false)
    setLocationError('')
    cleanupLocationCapture()
    locationTargetConvIdRef.current = ''
    setLocationState({ status: 'idle', sample: null, address: null, isGeocoding: false })
    setIsSharingLocation(false)
    setIsMultiSelectMode(false)
    setSelectedMessageIds(new Set())
    setReactionDetailsMessage(null)
    if (activeAudioElRef.current) {
      activeAudioElRef.current.pause()
      activeAudioElRef.current = null
    }
    setPlayingAudioId(null)
    setFirstItemIndex(INITIAL_FIRST_ITEM_INDEX)
    prevFirstMessageIdRef.current = null
    prevMessageCountRef.current = 0
    prevMessagesSnapshotRef.current = null
    pendingInitialScrollConvRef.current = activeConversation.id
    cancelPendingAutoScroll()
  }, [activeConversation.id, cancelPendingAutoScroll])

  const {
    messages: displayMessages,
    groupCountById: systemGroupCountById,
    collapsedToLeaderId,
  } = useMemo(() => {
    const filtered =
      optimisticHiddenMessageIds.size === 0
        ? messages
        : messages.filter((m) => !optimisticHiddenMessageIds.has(m.id))
    return collapseConsecutiveSystemMessages(filtered)
  }, [messages, optimisticHiddenMessageIds])

  const displayMessagesRef = useRef(displayMessages)
  const collapsedToLeaderIdRef = useRef(collapsedToLeaderId)
  displayMessagesRef.current = displayMessages
  collapsedToLeaderIdRef.current = collapsedToLeaderId

  useEffect(() => {
    const currentFirstId = displayMessages[0]?.id ?? null
    const currentLast = displayMessages[displayMessages.length - 1]
    const currentLastId = currentLast?.id ?? null
    const currentCount = displayMessages.length
    const prevFirstId = prevFirstMessageIdRef.current
    const prevCount = prevMessageCountRef.current

    if (prevFirstId && currentFirstId && currentFirstId !== prevFirstId && currentCount > prevCount) {
      const prevIndexInNew = displayMessages.findIndex((m) => m.id === prevFirstId)
      if (prevIndexInNew > 0) {
        setFirstItemIndex((idx) => Math.max(0, idx - prevIndexInNew))
      }
    }

    const nextSnapshot: MessagesScrollSnapshot = {
      conversationId: activeConversation.id,
      firstId: currentFirstId,
      lastId: currentLastId,
      count: currentCount,
      lastAuthor: currentLast?.author ?? null,
    }
    const outboundScrollBehavior = detectOutboundMessageAppend(
      prevMessagesSnapshotRef.current,
      nextSnapshot,
    )
    if (outboundScrollBehavior) {
      pendingInitialScrollConvRef.current = ''
      scrollToLatestMessage(outboundScrollBehavior)
    } else if (
      pendingInitialScrollConvRef.current === activeConversation.id &&
      currentCount > 0
    ) {
      pendingInitialScrollConvRef.current = ''
      if (!focusedMessageId && !activeSearchMessageId) {
        scrollToLatestMessage('auto')
      }
    }

    prevFirstMessageIdRef.current = currentFirstId
    prevMessageCountRef.current = currentCount
    prevMessagesSnapshotRef.current = nextSnapshot
  }, [activeConversation.id, activeSearchMessageId, displayMessages, focusedMessageId, scrollToLatestMessage])

  const scrollToMessageById = useCallback((targetId: string) => {
    const resolvedId = collapsedToLeaderIdRef.current[targetId] ?? targetId
    const index = displayMessagesRef.current.findIndex((m) => m.id === resolvedId)
    if (index >= 0 && virtuosoRef.current) {
      virtuosoRef.current.scrollToIndex({
        index,
        align: 'center',
        behavior: 'smooth',
      })
      return true
    }
    if (messageRefs.current[resolvedId]) {
      messageRefs.current[resolvedId]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      })
      return true
    }
    return false
  }, [])

  useEffect(() => {
    if (!activeSearchMessageId) {
      return undefined
    }

    pendingInitialScrollConvRef.current = ''
    cancelPendingAutoScroll()

    if (scrollToMessageById(activeSearchMessageId)) {
      return undefined
    }

    const rafId = window.requestAnimationFrame(() => {
      scrollToMessageById(activeSearchMessageId)
    })
    return () => window.cancelAnimationFrame(rafId)
  }, [activeSearchMessageId, cancelPendingAutoScroll, displayMessages.length, scrollToMessageById])

  useEffect(() => {
    if (!focusedMessageId) {
      return
    }

    pendingInitialScrollConvRef.current = ''
    cancelPendingAutoScroll()
    scrollToMessageById(focusedMessageId)
  }, [cancelPendingAutoScroll, focusedMessageId, scrollToMessageById])

  useEffect(() => {
    if (autoScrollRequest) {
      if (autoScrollRequest.seq !== lastHandledAutoScrollSeqRef.current) {
        lastHandledAutoScrollSeqRef.current = autoScrollRequest.seq
        if (autoScrollRequest.behavior === 'auto' && displayMessagesRef.current.length === 0) {
          // Messages are still fetching; keep pendingInitialScrollConvRef armed so
          // the thread jumps straight to the bottom once the initial page lands.
          pendingInitialScrollConvRef.current = activeConversation.id
        } else {
          pendingInitialScrollConvRef.current = ''
          scrollToLatestMessage(autoScrollRequest.behavior)
        }
      }
      onAutoScrollComplete()
      return
    }

    if (!shouldAutoScrollToLatest) {
      return
    }

    scrollToLatestMessage('auto')
    onAutoScrollComplete()
  }, [activeConversation.id, autoScrollRequest, onAutoScrollComplete, scrollToLatestMessage, shouldAutoScrollToLatest])

  useEffect(() => {
    if (!isGifPickerOpen) {
      return
    }

    let isMounted = true
    const timer = window.setTimeout(() => {
      setIsLoadingGifs(true)
      setGifError('')

      fetchGifs(gifQuery)
        .then((results) => {
          if (isMounted) {
            setGifResults(results)
          }
        })
        .catch((error) => {
          if (isMounted) {
            setGifResults([])
            setGifError(error instanceof Error ? error.message : t('gifLoadErr'))
          }
        })
        .finally(() => {
          if (isMounted) {
            setIsLoadingGifs(false)
          }
        })
    }, 320)

    return () => {
      isMounted = false
      window.clearTimeout(timer)
    }
  }, [gifQuery, isGifPickerOpen])



  function handleDraftChange(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    onDraftChange(event.target.value)
  }

  function insertMention(label: string) {
    const nextDraft = draft.replace(/(?:^|\s)@([\p{L}\p{N}\s._-]{0,40})$/u, (match) => {
      const prefix = match.startsWith(' ') ? ' ' : ''

      return `${prefix}@${label} `
    })

    onDraftChange(nextDraft)
  }

  const handleSpawnReaction = useCallback((emoji: string) => {
    const newReaction = {
      id: Math.random().toString(36).substring(7),
      emoji,
      x: (Math.random() - 0.5) * 100, 
      rotation: (Math.random() - 0.5) * 45
    }
    setFloatingReactions(current => [...current, newReaction])
    
    setTimeout(() => {
      setFloatingReactions(current => current.filter(r => r.id !== newReaction.id))
    }, 1500)
  }, [])

  const handleSendQuickEmoji = useCallback((emoji: string) => {
    onSendQuickMessage(emoji)
  }, [onSendQuickMessage])







  const cleanupLocationCapture = useCallback(() => {
    if (locationWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(locationWatchIdRef.current)
      locationWatchIdRef.current = null
    }
    if (locationTimerRef.current !== null) {
      window.clearTimeout(locationTimerRef.current)
      locationTimerRef.current = null
    }
    if (locationGeocodeAbortRef.current) {
      locationGeocodeAbortRef.current.abort()
      locationGeocodeAbortRef.current = null
    }
    locationBestSampleRef.current = null
  }, [])

  useEffect(() => {
    return () => {
      cleanupLocationCapture()
    }
  }, [cleanupLocationCapture])

  const handleCancelLocationShare = useCallback(() => {
    cleanupLocationCapture()
    locationTargetConvIdRef.current = ''
    setIsSharingLocation(false)
    setLocationError('')
    setLocationState({ status: 'idle', sample: null, address: null, isGeocoding: false })
  }, [cleanupLocationCapture])

  const resolvePreviewAddress = useCallback(
    (sample: LocationSample, targetConvId: string) => {
      if (locationGeocodeAbortRef.current) {
        locationGeocodeAbortRef.current.abort()
      }
      const lang = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en') ? 'en' : 'vi'
      const geocodeUrl = buildReverseGeocodeUrl(sample.latitude, sample.longitude, lang)
      if (!geocodeUrl) return

      const controller = new AbortController()
      locationGeocodeAbortRef.current = controller
      const timeoutId = window.setTimeout(() => controller.abort(), LOCATION_GEOCODE_TIMEOUT_MS)

      setLocationState((prev) =>
        prev.status === 'preview' ? { ...prev, isGeocoding: true } : prev,
      )

      fetch(geocodeUrl, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((payload) => {
          if (controller.signal.aborted || activeConvIdRef.current !== targetConvId) return
          const readable = extractReadableAddress(payload)
          setLocationState((prev) =>
            prev.status === 'preview'
              ? { ...prev, address: readable, isGeocoding: false }
              : prev,
          )
        })
        .catch(() => {
          if (controller.signal.aborted || activeConvIdRef.current !== targetConvId) return
          setLocationState((prev) =>
            prev.status === 'preview' ? { ...prev, isGeocoding: false } : prev,
          )
        })
        .finally(() => {
          window.clearTimeout(timeoutId)
          if (locationGeocodeAbortRef.current === controller) {
            locationGeocodeAbortRef.current = null
          }
        })
    },
    [i18n.language, i18n.resolvedLanguage],
  )

  const handleShareLocation = () => {
    if (activeConversation.type === 'secret') {
      setLocationError(
        t('secretChatTextOnly', { defaultValue: 'Trò chuyện bí mật hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối.' }),
      )
      return
    }
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setLocationError(
        t('geoInsecureContext', {
          defaultValue: 'Trình duyệt yêu cầu kết nối HTTPS hoặc localhost để lấy vị trí thực chính xác',
        }),
      )
      return
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationError(t('geoNotSupported'))
      return
    }

    cleanupLocationCapture()
    const targetConvId = activeConversation.id
    locationTargetConvIdRef.current = targetConvId
    locationBestSampleRef.current = null
    setLocationError('')
    setIsSharingLocation(true)
    setLocationState({ status: 'locating', sample: null, address: null, isGeocoding: false })

    let settled = false
    let lastErrorCode: number | undefined

    const finalizeBestSample = (fallbackErrorCode?: number) => {
      if (settled) return
      settled = true

      const best = locationBestSampleRef.current
      if (locationWatchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(locationWatchIdRef.current)
        locationWatchIdRef.current = null
      }
      if (locationTimerRef.current !== null) {
        window.clearTimeout(locationTimerRef.current)
        locationTimerRef.current = null
      }

      if (activeConvIdRef.current !== targetConvId || activeConvTypeRef.current === 'secret') {
        setIsSharingLocation(false)
        setLocationState({ status: 'idle', sample: null, address: null, isGeocoding: false })
        return
      }

      setIsSharingLocation(false)

      if (!best) {
        setLocationState({ status: 'idle', sample: null, address: null, isGeocoding: false })
        if (fallbackErrorCode === 1) {
          setLocationError(t('geoDeniedErr'))
        } else if (fallbackErrorCode === 3) {
          setLocationError(
            t('geoTimeoutErr', {
              defaultValue: 'Hết thời gian định vị. Hãy bật GPS/Wi-Fi hoặc di chuyển ra nơi thoáng hơn rồi thử lại.',
            }),
          )
        } else {
          setLocationError(
            t('geoUnavailableErr', {
              defaultValue: 'Không thể xác định vị trí thực của thiết bị. Hãy kiểm tra dịch vụ định vị (GPS/Wi-Fi) rồi thử lại.',
            }),
          )
        }
        return
      }

      if (best.accuracy > LOCATION_MAX_ACCEPTABLE_ACCURACY_M) {
        setLocationState({ status: 'idle', sample: null, address: null, isGeocoding: false })
        setLocationError(
          t('geoAccuracyTooLow', {
            accuracy: `${(best.accuracy / 1000).toFixed(1)} km`,
            defaultValue: `Tín hiệu vị trí hiện tại sai số quá lớn (±${(best.accuracy / 1000).toFixed(1)} km) nên không thể gửi. Hãy bật GPS/Wi-Fi để lấy vị trí thực chính xác hơn.`,
          }),
        )
        return
      }

      setLocationState({
        status: 'preview',
        sample: best,
        address: null,
        isGeocoding: false,
      })
      resolvePreviewAddress(best, targetConvId)
    }

    locationTimerRef.current = window.setTimeout(() => {
      finalizeBestSample(lastErrorCode ?? 3)
    }, LOCATION_WATCH_TIMEOUT_MS)

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (settled) return
        if (activeConvIdRef.current !== targetConvId || activeConvTypeRef.current === 'secret') {
          finalizeBestSample()
          return
        }
        const candidate: LocationSample = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          timestamp: position.timestamp || Date.now(),
        }
        const nextBest = pickBetterLocationSample(locationBestSampleRef.current, candidate)
        if (!nextBest) return
        locationBestSampleRef.current = nextBest

        if (nextBest.accuracy <= LOCATION_IDEAL_ACCURACY_M) {
          finalizeBestSample()
          return
        }

        setLocationState((prev) =>
          prev.status === 'locating' ? { ...prev, sample: nextBest } : prev,
        )
      },
      (error) => {
        if (settled) return
        lastErrorCode = error.code
        if (error.code === error.PERMISSION_DENIED) {
          locationBestSampleRef.current = null
          finalizeBestSample(error.code)
          return
        }
        // Keep watching until timeout if we may still get a GPS lock.
        if (error.code === error.TIMEOUT && locationBestSampleRef.current) {
          finalizeBestSample(error.code)
        }
      },
      {
        enableHighAccuracy: true,
        timeout: LOCATION_WATCH_TIMEOUT_MS,
        maximumAge: 0,
      },
    )
    if (settled) {
      navigator.geolocation.clearWatch(watchId)
    } else {
      locationWatchIdRef.current = watchId
    }
  }

  const handleConfirmSendLocation = useCallback(() => {
    const sample = locationState.sample
    const targetConvId = locationTargetConvIdRef.current
    if (
      locationState.status !== 'preview' ||
      !sample ||
      !isValidLocationSample(sample) ||
      activeConvIdRef.current !== targetConvId ||
      activeConvTypeRef.current === 'secret'
    ) {
      handleCancelLocationShare()
      return
    }

    const message = formatLocationShareMessage({
      sample,
      address: locationState.address,
      prefixLabel: t('geoExactLabel', { defaultValue: 'Vị trí hiện tại' }),
      accuracyLabel: t('geoAccuracyLabel', { defaultValue: 'Độ chính xác' }),
    })
    if (!message) {
      setLocationError(t('geoFetchErr'))
      handleCancelLocationShare()
      return
    }

    handleCancelLocationShare()
    void onSendQuickMessage(message)
  }, [handleCancelLocationShare, locationState, onSendQuickMessage, t])




  function startEditing(message: Message) {
    setEditingMessageId(message.id)
    setEditingText(message.text)
    setOpenActionMenuId('')
    setOpenReactionPickerId('')
  }

  function startReplying(message: Message) {
    onReplyMessage(message)
    setOpenActionMenuId('')
    setOpenReactionPickerId('')
  }

  function startForwarding(messageOrList: Message | Message[]) {
    const list = Array.isArray(messageOrList) ? messageOrList : [messageOrList]
    if (list.length === 0) return
    setIsForwardDialogClosing(false)
    setForwardingMessages(list)
    setForwardQuery('')
    setOpenActionMenuId('')
    setOpenReactionPickerId('')
  }

  function closeForwardDialog() {
    setIsForwardDialogClosing(true)
    window.setTimeout(() => {
      setForwardingMessages([])
      setForwardQuery('')
      setIsForwardDialogClosing(false)
    }, 140)
  }

  function cancelEditing() {
    setEditingMessageId('')
    setEditingText('')
  }

  async function handleConfirmDialog() {
    if (!confirmDialog || isConfirming) {
      return
    }

    try {
      setIsConfirming(true)
      await confirmDialog.onConfirm()
      setConfirmDialog(null)
    } finally {
      setIsConfirming(false)
    }
  }

  function handleEditSubmit(event: FormEvent<HTMLFormElement>, message: Message) {
    event.preventDefault()

    const text = editingText.trim()

    if (!text || text === message.text) {
      cancelEditing()
      return
    }

    setConfirmDialog({
      title: t('editMsgConfirmTitle'),
      description: t('editMsgConfirmDesc'),
      confirmLabel: t('editMsgConfirmBtn'),
      onConfirm: () => {
        Promise.resolve(onEditMessage(message.id, text)).catch(console.error)
        cancelEditing()
      },
    })
  }

  function performDeleteForMe(message: Message) {
    if (editingMessageId === message.id) {
      cancelEditing()
    }

    setOpenActionMenuId('')
    setOptimisticHiddenMessageIds((prev) => new Set(prev).add(message.id))

    return Promise.resolve(onDeleteMessage(message.id)).catch(() => {
      setOptimisticHiddenMessageIds((prev) => {
        const next = new Set(prev)
        next.delete(message.id)
        return next
      })
    })
  }

  async function performBulkDeleteForMe(targetMessages: Message[]) {
    if (!targetMessages.length) return
    if (targetMessages.some((m) => editingMessageId === m.id)) {
      cancelEditing()
    }
    setOpenActionMenuId('')
    const targetIds = targetMessages.map((m) => m.id)
    setOptimisticHiddenMessageIds((prev) => {
      const next = new Set(prev)
      for (const id of targetIds) next.add(id)
      return next
    })

    for (let i = 0; i < targetMessages.length; i += 1) {
      const msg = targetMessages[i]
      const isLast = i === targetMessages.length - 1
      try {
        await onDeleteMessage(msg.id, { skipBusyGuard: true, skipRefresh: !isLast })
      } catch {
        setOptimisticHiddenMessageIds((prev) => {
          const next = new Set(prev)
          next.delete(msg.id)
          return next
        })
      }
    }
  }

  function handleDeleteForMe(message: Message) {
    if (isCallSystemText(message.text || '')) {
      setConfirmDialog({
        title: t('deleteCallConfirmTitle'),
        description: t('deleteCallConfirmDesc'),
        confirmLabel: t('deleteCallConfirmBtn'),
        cancelLabel: t('cancelBtn'),
        tone: 'danger',
        onConfirm: async () => {
          await performDeleteForMe(message)
        },
      })
      return
    }

    void performDeleteForMe(message)
  }

  function openRemoveMessageModal(message: Message) {
    setOpenActionMenuId('')
    setOpenReactionPickerId('')
    setRemovingMessage(message)
  }

  function handleRecall(message: Message) {
    if (editingMessageId === message.id) {
      cancelEditing()
    }

    setOpenActionMenuId('')
    setOpenReactionPickerId('')

    Promise.resolve(onRecallMessage(message.id)).catch(() => {
      // Optimistic rollback and error toast are handled by useChatMessageActions
    })
  }

  async function handleTogglePin(messageId: string) {
    setOpenActionMenuId('')
    const updatedMessage = await onToggleMessagePin(messageId)
    if (updatedMessage && typeof updatedMessage.isPinned === 'boolean') {
      void onSendQuickMessage(updatedMessage.isPinned ? t('msgPinned') : t('msgUnpinned'))
    }
  }

  function handleReport(message: Message) {
    setOpenActionMenuId('')
    if (message.reportedByMe) {
      return
    }
    setReportingMessage(message)
  }

  async function handleSubmitReport(messageId: string, payload: MessageReportPayload) {
    await onReportMessage(messageId, payload)
  }

  async function handleForward(targetConversationId: string) {
    const batch =
      forwardingMessages.length > 0
        ? forwardingMessages
        : isMultiSelectMode && selectedMessageIds.size > 0
          ? displayMessages.filter((m) => selectedMessageIds.has(m.id))
          : []
    if (batch.length === 0) {
      return
    }

    for (const msg of batch) {
      await onForwardMessage(msg.id, targetConversationId, { skipBusyGuard: true })
    }
    if (isMultiSelectMode) {
      setSelectedMessageIds(new Set())
      setIsMultiSelectMode(false)
    }
    closeForwardDialog()
  }

  async function handleToggleReaction(messageId: string, emoji: string) {
    setOpenReactionPickerId('')
    await onToggleReaction(messageId, emoji)
  }

  async function handleReactionBadgeClick(message: Message, emoji: string, reactedByMe: boolean) {
    if (reactedByMe) {
      await onRemoveReaction(message.id, emoji)
      return
    }

    await onToggleReaction(message.id, emoji)
  }

  function handleSendComposerEmoji(emojiData: EmojiClickData, selectionStart?: number | null, selectionEnd?: number | null) {
    const emoji = emojiData.emoji
    if (typeof selectionStart === 'number' && typeof selectionEnd === 'number') {
      const nextDraft = `${draft.slice(0, selectionStart)}${emoji}${draft.slice(selectionEnd)}`
      onDraftChange(nextDraft)
    } else {
      onDraftChange(`${draft}${emoji}`)
    }
  }

  async function handleSendGif(gif: GifSearchResult) {
    await onSendGif(gif)
    setIsGifPickerOpen(false)
    setGifQuery('')
  }

  function getMessageStateLabel(message: Message) {
    if (message.state === 'sending') {
      return t('sending')
    }

    if (message.state === 'failed') {
      return t('sendError', { defaultValue: 'Gửi lỗi' })
    }

    if (message.state === 'seen') {
      if (!showReadReceipts || activeConversation.restricted) {
        return t('statusReceived')
      }
      
      const timeToParse = message.readAt || message.seenAt
      if (timeToParse) {
        const readDate = new Date(timeToParse)
        if (!Number.isNaN(readDate.getTime())) {
          const locale = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en') ? 'en-US' : 'vi-VN'
          const formattedTime = readDate.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
          return t('statusSeenTime', { time: formattedTime })
        }
      }
      
      return message.seenAt ? t('statusSeenTime', { time: message.seenAt }) : t('statusSeen')
    }

    if (message.state === 'delivered') {
      return t('statusReceived')
    }

    return t('statusSent')
  }

  function linkifyText(text: string) {
    if (!text) return text
    const segments = splitTextWithUrls(text)
    if (segments.length === 0 || (segments.length === 1 && segments[0].type === 'text')) {
      return text
    }
    return segments.map((segment, index) => {
      if (segment.type === 'url') {
        return (
          <a key={index} href={segment.href} target="_blank" rel="noopener noreferrer" className="message-link">
            {segment.value}
          </a>
        )
      }
      return segment.value
    })
  }

  function getDisplayMessageText(text: string, systemActorName?: string | null) {
    const withoutLeadingIcon = text.replace(/^\s*(📍|📌)\s*/, '')
    const normalized = withoutLeadingIcon.replace(/\s+/g, ' ').trim()

    const ipLocationMatch = normalized.match(/^Vị trí \(ước tính qua IP\):\s*(https?:\/\/\S+)$/i)
    if (ipLocationMatch) {
      return t('geoIpLocation', { url: ipLocationMatch[1] })
    }

    const currentLocationMatch = normalized.match(/^Vị trí hiện tại:\s*(https?:\/\/\S+)$/i)
    if (currentLocationMatch) {
      return t('geoCurrentLocation', { url: currentLocationMatch[1] })
    }

    const exactLocationMatch = normalized.match(/^Vị trí chính xác:\s*(https?:\/\/\S+)$/i)
    if (exactLocationMatch) {
      return t('geoExactLocation', { url: exactLocationMatch[1] })
    }

    if (normalized === 'Đã ghim một tin nhắn' || normalized === 'Pinned a message') {
      return t('msgPinned')
    }
    if (normalized === 'Đã bỏ ghim một tin nhắn' || normalized === 'Unpinned a message') {
      return t('msgUnpinned')
    }
    if (/^Đã từ chối!?$/i.test(normalized) || /^Declined!?$/i.test(normalized)) {
      return t('inboxDeclined')
    }

    const translatedSystem = translateSystemMessageText(normalized, t, systemActorName)
    if (translatedSystem) {
      return translatedSystem
    }

    return text.replace(/^\s*📍\s*/, '')
  }

  function renderHighlightedText(message: Message) {
    const displayText = getDisplayMessageText(
      message.text,
      message.author === 'system' ? message.senderName : undefined,
    )

    if (!normalizedSearch) {
      const mentionNames = message.mentions?.flatMap((mention) => [
        mention.fullName,
        mention.handle ? mention.handle : '',
      ]).filter(Boolean) ?? []
      const pattern = mentionNames.length
        ? new RegExp(
          `(@(?:${mentionNames
            .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .join('|')}))`,
          'giu',
        )
        : null

      if (!pattern) {
        return linkifyText(displayText)
      }

      return displayText.split(pattern).map((part, index) => {
        pattern.lastIndex = 0

        if (!pattern.test(part)) {
          return linkifyText(part)
        }

        const matchedMention = message.mentions?.find((m) => {
          const cleanPart = part.replace(/^@/, '').trim().toLowerCase()
          return (
            m.fullName?.toLowerCase() === cleanPart ||
            m.handle?.toLowerCase() === cleanPart
          )
        })

        if (matchedMention && props.onOpenMemberProfile) {
          return (
            <button
              type="button"
              className="mention-highlight is-clickable"
              key={`${part}-${index}`}
              onClick={(e) => {
                e.stopPropagation()
                props.onOpenMemberProfile?.(matchedMention)
              }}
            >
              {part}
            </button>
          )
        }

        return (
          <mark className="mention-highlight" key={`${part}-${index}`}>
            {part}
          </mark>
        )
      })
    }

    const segments = splitTextByFoldedQuery(displayText, messageSearch)
    if (!segments.some((seg) => seg.matched)) {
      return linkifyText(displayText)
    }

    const isActiveMatch = activeSearchMessageId === message.id
    return segments.map((segment, index) =>
      segment.matched ? (
        <mark
          className={`chat-search-mark${isActiveMatch ? ' is-active' : ''}`}
          key={`search-${message.id}-${index}`}
        >
          {segment.text}
        </mark>
      ) : (
        <span key={`plain-${message.id}-${index}`}>{linkifyText(segment.text)}</span>
      ),
    )
  }

  function getReplyAuthorLabel(message: Message | NonNullable<Message['replyTo']>) {
    if (message.author === 'me') {
      return t('senderYou')
    }

    return message.senderName || activeConversation.name
  }

  function getReplyText(message: Message | NonNullable<Message['replyTo']>) {
    if (isMessageRecalled(message)) {
      return formatRecalledMessagePlaceholder(
        {
          isOwnMessage: message.author === 'me',
          senderName: message.senderName || activeConversation.name,
        },
        (key, opts) => t(key, opts),
      )
    }

    const isEncryptedMessage = ('isE2ee' in message && Boolean(message.isE2ee)) || activeConversation.type === 'secret'
    if (isEncryptedMessage) {
      const cached = getCachedE2eePlaintextSync(currentUserId, message.id)
      if (cached) {
        return cached
      }
      if (message.text && message.text.length >= 8 && !message.text.includes(' ')) {
        return t('e2eeEncryptedPreview', { defaultValue: 'Tin nhắn được mã hóa đầu cuối' })
      }
    }

    if (message.text) {
      return getDisplayMessageText(
        message.text,
        message.author === 'system' ? message.senderName : undefined,
      )
    }

    if (message.type === 'image') {
      return t('typeImage')
    }

    if (message.type === 'audio') {
      return t('typeVoice')
    }

    if (message.type === 'file') {
      return t('typeAttachment')
    }

    return t('typeMessage')
  }

  function scrollToMessage(messageId: string) {
    const found = scrollToMessageById(messageId)
    if (!found) {
      void onJumpToMessage(messageId)
    }
  }

  function renderReplyPreview(message: NonNullable<Message['replyTo']>) {
    return (
      <ReplyPreview
        replyTo={message}
        authorLabel={getReplyAuthorLabel(message)}
        previewText={getReplyText(message)}
        title={t('openOriginal')}
        onScrollToMessage={scrollToMessage}
      />
    )
  }

  function renderDownloadLink(attachment: MessageAttachment) {
    return <AttachmentDownloadLink attachment={attachment} label={t('downloadBtn')} />
  }

  function renderCallMessage(message: Message) {
    const isEnglish = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en')
    const canCallback =
      !props.isBlocked &&
      !props.activeConversation.restricted &&
      props.activeConversation.messageRequestStatus !== 'pending' &&
      (props.socketStatus ?? 'connected') === 'connected' &&
      !props.hasActiveCall

    return (
      <CallMessageCard
        message={message}
        t={t}
        isEnglish={isEnglish}
        canCallback={canCallback}
        onStartCall={onStartCall}
      />
    )
  }

  const activeAudioElRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    return () => {
      if (activeAudioElRef.current) {
        activeAudioElRef.current.pause()
        activeAudioElRef.current = null
      }
    }
  }, [])

  function renderAttachmentPreview(attachment: MessageAttachment, messageId?: string) {
    return (
      <AttachmentPreviewItem
        attachment={attachment}
        messageId={messageId}
        t={t}
        activeAudioElRef={activeAudioElRef}
        playingAudioId={playingAudioId}
        onPlayAudioInstance={setPlayingAudioId}
        onSelectGalleryImage={setGalleryImage}
        onMarkAttachmentViewedOnce={props.onMarkAttachmentViewedOnce}
      />
    )
  }

  function shouldRenderMessageText(message: Message) {
    if (!message.text) {
      return false
    }

    return !message.attachments?.some((attachment) => attachment.name === message.text)
  }

  function renderImageGallery(images: MessageAttachment[], messageId?: string) {
    return (
      <AttachmentGallery
        images={images}
        messageId={messageId}
        t={t}
        activeAudioElRef={activeAudioElRef}
        playingAudioId={playingAudioId}
        onPlayAudioInstance={setPlayingAudioId}
        onSelectGalleryImage={setGalleryImage}
        onMarkAttachmentViewedOnce={props.onMarkAttachmentViewedOnce}
      />
    )
  }

  function renderAttachments(message: Message) {
    return (
      <MessageAttachments
        message={message}
        t={t}
        activeAudioElRef={activeAudioElRef}
        playingAudioId={playingAudioId}
        onPlayAudioInstance={setPlayingAudioId}
        onSelectGalleryImage={setGalleryImage}
        onMarkAttachmentViewedOnce={props.onMarkAttachmentViewedOnce}
      />
    )
  }

  const allConversationImages = useMemo(() => {
    const imgs: MessageAttachment[] = []
    for (const msg of displayMessages) {
      for (const att of msg.attachments || []) {
        if (att.type === 'image' && att.url && !att.viewOnce) {
          imgs.push(att)
        }
      }
    }
    return imgs
  }, [displayMessages])

  function renderReactions(message: Message) {
    return (
      <ReactionBar
        message={message}
        busyMessageId={busyMessageId}
        t={t}
        onBadgeClick={handleReactionBadgeClick}
        onOpenReactionDetails={setReactionDetailsMessage}
      />
    )
  }

  return {
    addFilesToPendingAttachments,
    allConversationImages,
    clearPendingAttachments,
    dragDepthRef,
    firstItemIndex,
    isDraggingFiles,
    setIsDraggingFiles,
    isMultiSelectMode,
    setIsMultiSelectMode,
    selectedMessageIds,
    setSelectedMessageIds,
    reactionDetailsMessage,
    setReactionDetailsMessage,
    reportingMessage,
    setReportingMessage,
    handleSubmitReport,
    removingMessage,
    setRemovingMessage,
    openRemoveMessageModal,
    activeSearchIndex,
    activeSearchMessageId,
    attachmentError,
    cancelEditing,
    closeForwardDialog,
    confirmDialog,
    collapsedToLeaderId,
    displayMessages,
    systemGroupCountById,
    editingMessageId,
    editingText,
    floatingReactions,
    forwardQuery,
    forwardTargets,
    forwardingMessage,
    forwardingMessages,
    performBulkDeleteForMe,
    galleryImage,
    getDateDividerLabel,
    getDisplayMessageText,
    getMessageStateLabel,
    getReplyAuthorLabel,
    getReplyText,
    gifError,
    gifQuery,
    gifResults,
    handleAttachmentChange,
    handleConfirmDialog,
    handleDeleteForMe,
    handleDraftChange,
    handleEditSubmit,
    handleForward,
    handleReactionBadgeClick,
    handleRecall,
    handleRemovePendingAttachment,
    handleReport,
    handleSendComposerEmoji,
    handleSendGif,
    handleSendPendingAttachments,
    handleSendQuickEmoji,
    handleShareLocation,
    handleCancelLocationShare,
    handleConfirmSendLocation,
    handleSpawnReaction,
    handleTogglePin,
    handleToggleReaction,
    handleUpdatePendingAttachment,
    hasSearchFilters,
    insertMention,
    isComposerEmojiOpen,
    isConfirming,
    isForwardDialogClosing,
    isGifPickerOpen,
    isLoadingGifs,
    isPdfAttachment,
    isPinnedModalOpen,
    isPollModalOpen,
    isSameMessageGroup,
    hasCompletedSearch,
    hasPendingSearch,
    isSearchFilterOpen,
    isSearchingMessages,
    isSharingLocation,
    isSupportedAttachment,
    isVideoAttachment,
    jumpToSearchResult,
    linkifyText,
    locationError,
    locationState,
    mentionQuery,
    mentionSuggestions,
    messageRefs,
    messageSearch,
    moveSearchResult,
    normalizedSearch,
    openActionMenuId,
    openReactionPickerId,
    optimisticHiddenMessageIds,
    pendingAttachments,
    pinnedSearchQuery,
    playingAudioId,
    renderAttachmentPreview,
    renderAttachments,
    renderCallMessage,
    renderDownloadLink,
    renderHighlightedText,
    renderImageGallery,
    renderReactions,
    renderReplyPreview,
    resetSearchState,
    rotateImageFile,
    runAdvancedSearch,
    scrollToMessage,
    searchDateFrom,
    searchDateTo,
    searchMatches,
    searchResults,
    searchSenderId,
    searchTotal,
    searchType,
    setActiveSearchIndex,
    setAttachmentError,
    setConfirmDialog,
    setEditingMessageId,
    setEditingText,
    setFloatingReactions,
    setForwardQuery,
    setForwardingMessage,
    setGalleryImage,
    setGifError,
    setGifQuery,
    setGifResults,
    handleAtBottomStateChange,
    setIsComposerEmojiOpen,
    setIsConfirming,
    setIsForwardDialogClosing,
    setIsGifPickerOpen,
    setIsLoadingGifs,
    setIsPinnedModalOpen,
    setIsPollModalOpen,
    setIsSearchFilterOpen,
    setIsSearchingMessages,
    setIsSharingLocation,
    setLocationError,
    setMessageSearch,
    setOpenActionMenuId,
    setOpenReactionPickerId,
    setOptimisticHiddenMessageIds,
    setPendingAttachments,
    setPinnedSearchQuery,
    setPlayingAudioId,
    setSearchDateFrom,
    setSearchDateTo,
    setSearchResults,
    setSearchSenderId,
    setSearchType,
    shouldRenderMessageText,
    startEditing,
    startForwarding,
    startReplying,
    i18n,
    t,
    virtuosoRef,
    handleVirtuosoScrollerRef
  }
}
