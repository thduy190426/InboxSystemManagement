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
import { ReactionBar } from '../../components/chat/ReactionBar'
import { ReplyPreview } from '../../components/chat/ReplyPreview'
import { splitTextWithUrls } from '../../utils/urlExtract'
import { translateSystemMessageText } from '../../utils/systemMessageFormatters'
import { collapseConsecutiveSystemMessages } from '../../utils/messageGrouping'
import type { Message, MessageAttachment } from '../../types'
import { useModerationSettings } from '../useModerationSettings'
import { useAttachmentDrafts } from './useAttachmentDrafts'
import { useMessageSearch } from './useMessageSearch'
import { fetchGifs, type GifSearchResult } from '../../services/api/gifApi'
import { getCachedE2eePlaintextSync } from '../../lib/e2ee/e2eePlaintextCache'



import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'


const INITIAL_FIRST_ITEM_INDEX = 100000

import { type VirtuosoHandle } from 'react-virtuoso'
import {
  formatDateHeader,
  isSameLocalDay,
  parseMessageDate,
} from '../../utils/messageDateFormatters'

export { isSameLocalDay, parseMessageDate }



import type { ChatPanelProps } from '../../components/panels/ChatPanel'

export function useChatPanelController(props: ChatPanelProps) {
  const {
    activeConversation,
    busyMessageId = '',
    draft,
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
    hasSearchFilters,
    isSearchFilterOpen,
    isSearchingMessages,
    jumpToSearchResult,
    messageSearch,
    moveSearchResult,
    normalizedSearch,
    runAdvancedSearch,
    searchDateFrom,
    searchDateTo,
    searchMatches,
    searchResults,
    searchSenderId,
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
  const [forwardingMessage, setForwardingMessage] = useState<Message | null>(null)
  const [isForwardDialogClosing, setIsForwardDialogClosing] = useState(false)
  const [forwardQuery, setForwardQuery] = useState('')
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null)
  const [isConfirming, setIsConfirming] = useState(false)
  const [optimisticHiddenMessageIds, setOptimisticHiddenMessageIds] = useState<Set<string>>(new Set())
  const [isSharingLocation, setIsSharingLocation] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [galleryImage, setGalleryImage] = useState<MessageAttachment | null>(null)
  const [isPollModalOpen, setIsPollModalOpen] = useState(false)
  const [isAtFirstMessage, setIsAtFirstMessage] = useState(false)
  const [isAtLatestMessage, setIsAtLatestMessage] = useState(true)
  const [unreadBelowCount, setUnreadBelowCount] = useState(0)
  const [firstItemIndex, setFirstItemIndex] = useState(INITIAL_FIRST_ITEM_INDEX)
  const [isDraggingFiles, setIsDraggingFiles] = useState(false)
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false)
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(new Set())
  const [reactionDetailsMessage, setReactionDetailsMessage] = useState<Message | null>(null)
  const [floatingReactions, setFloatingReactions] = useState<{ id: string; emoji: string; x: number; rotation: number }[]>([])
  const isAtLatestMessageRef = useRef(isAtLatestMessage)
  const prevFirstMessageIdRef = useRef<string | null>(null)
  const prevMessageCountRef = useRef<number>(0)
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const virtuosoRef = useRef<VirtuosoHandle>(null)
  const dragDepthRef = useRef(0)

  const mentionQuery = useMemo(() => {
    const match = draft.match(/(?:^|\s)@([\p{L}\p{N}\s._-]{0,40})$/u)

    return match ? match[1].trim().toLocaleLowerCase('vi-VN') : null
  }, [draft])
  const mentionSuggestions = useMemo(() => {
    if (mentionQuery === null || activeConversation.type !== 'group') {
      return []
    }

    const memberMatches = members
      .filter((member) => {
        const searchable = [member.handle, member.nickname, member.fullName].filter(Boolean).join(' ')

        return !mentionQuery || searchable.toLocaleLowerCase('vi-VN').includes(mentionQuery)
      })
      .slice(0, 5)

    const matchesAll =
      !mentionQuery ||
      'all'.includes(mentionQuery) ||
      'everyone'.includes(mentionQuery) ||
      'mọi người'.includes(mentionQuery)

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

  const scrollToFirstMessage = useCallback(
    (behavior?: 'auto' | 'smooth') => {
      const resolvedBehavior = behavior ?? (props.messages.length > 80 ? 'auto' : 'smooth')
      virtuosoRef.current?.scrollToIndex({
        index: 0,
        align: 'start',
        behavior: resolvedBehavior,
      })
    },
    [props.messages.length],
  )

  const scrollToLatestMessage = useCallback((behavior: 'auto' | 'smooth' = 'smooth') => {
    virtuosoRef.current?.scrollToIndex({
      index: 'LAST',
      align: 'end',
      behavior,
    })
  }, [])

  function isSameMessageGroup(message: Message, sibling?: Message) {
    if (!sibling || message.author === 'system' || sibling.author === 'system') {
      return false
    }

    const sameAuthor =
      message.author === sibling.author &&
      (message.author === 'me' || (message.senderName || '') === (sibling.senderName || ''))

    if (!sameAuthor) return false

    const date1 = parseMessageDate(message)
    const date2 = parseMessageDate(sibling)

    if (!date1 || !date2) return false

    const timeDiffMs = Math.abs(date1.getTime() - date2.getTime())
    const isWithinTimeWindow = timeDiffMs <= 5 * 60 * 1000 

    return isSameLocalDay(date1, date2) && isWithinTimeWindow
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
    setUnreadBelowCount(0)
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
  }, [activeConversation.id])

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

  useEffect(() => {
    const currentFirstId = displayMessages[0]?.id ?? null
    const currentCount = displayMessages.length
    const prevFirstId = prevFirstMessageIdRef.current
    const prevCount = prevMessageCountRef.current

    if (prevFirstId && currentFirstId && currentFirstId !== prevFirstId && currentCount > prevCount) {
      const prevIndexInNew = displayMessages.findIndex((m) => m.id === prevFirstId)
      if (prevIndexInNew > 0) {
        setFirstItemIndex((idx) => Math.max(0, idx - prevIndexInNew))
      }
    } else if (prevCount > 0 && currentCount > prevCount && !isAtLatestMessageRef.current) {
      const addedAtEnd = displayMessages.slice(prevCount).filter((m) => m.author === 'them').length
      if (addedAtEnd > 0) {
        setUnreadBelowCount((c) => c + addedAtEnd)
      }
    }

    prevFirstMessageIdRef.current = currentFirstId
    prevMessageCountRef.current = currentCount
  }, [displayMessages])

  const scrollToMessageById = useCallback(
    (targetId: string) => {
      const resolvedId = collapsedToLeaderId[targetId] ?? targetId
      const index = displayMessages.findIndex((m) => m.id === resolvedId)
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
    },
    [collapsedToLeaderId, displayMessages],
  )

  useEffect(() => {
    if (!activeSearchMessageId) {
      return
    }

    scrollToMessageById(activeSearchMessageId)
  }, [activeSearchMessageId, scrollToMessageById])

  useEffect(() => {
    if (!focusedMessageId) {
      return
    }

    scrollToMessageById(focusedMessageId)
  }, [focusedMessageId, scrollToMessageById])

  useEffect(() => {
    if (!shouldAutoScrollToLatest) {
      return
    }

    scrollToLatestMessage('auto')
    setUnreadBelowCount(0)
    onAutoScrollComplete()
  }, [onAutoScrollComplete, scrollToLatestMessage, shouldAutoScrollToLatest])

  useEffect(() => {
    isAtLatestMessageRef.current = isAtLatestMessage
    if (isAtLatestMessage) {
      setUnreadBelowCount(0)
    }
    props.onAtBottomChange?.(isAtLatestMessage)
  }, [isAtLatestMessage, props.onAtBottomChange])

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







  const handleShareLocation = () => {
    if (activeConversation.type === 'secret') {
      setLocationError(
        t('secretChatTextOnly', { defaultValue: 'Trò chuyện bí mật hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối.' }),
      )
      return
    }
    if (!navigator.geolocation) {
      setLocationError(t('geoNotSupported'))
      return
    }

    setIsSharingLocation(true)
    setLocationError('')

    const fetchIpLocation = async () => {
      try {
        const response = await fetch('https://get.geojs.io/v1/ip/geo.json')
        const data = await response.json()
        if (data.latitude && data.longitude) {
          const mapsUrl = `https://www.google.com/maps?q=${data.latitude},${data.longitude}`
          void onSendQuickMessage(t('geoIpLocation', { url: mapsUrl }))
          setIsSharingLocation(false)
        } else {
          throw new Error('No location data')
        }
      } catch (err) {
        setIsSharingLocation(false)
        setLocationError(t('geoDeviceErr'))
      }
    }

    const tryLowAccuracy = () => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setIsSharingLocation(false)
          const { latitude, longitude } = position.coords
          const mapsUrl = `https://www.google.com/maps?q=${latitude},${longitude}`
          void onSendQuickMessage(t('geoCurrentLocation', { url: mapsUrl }))
        },
        (error) => {
          if (error.code === error.TIMEOUT || error.code === error.POSITION_UNAVAILABLE) {
            void fetchIpLocation()
          } else {
            setIsSharingLocation(false)
            let errMsg = t('geoFetchErr')
            if (error.code === error.PERMISSION_DENIED) errMsg = t('geoDeniedErr')
            setLocationError(errMsg)
          }
        },
        { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 }
      )
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setIsSharingLocation(false)
        const { latitude, longitude } = position.coords
        const mapsUrl = `https://www.google.com/maps?q=${latitude},${longitude}`
        void onSendQuickMessage(t('geoExactLocation', { url: mapsUrl }))
      },
      (error) => {
        if (error.code === error.TIMEOUT || error.code === error.POSITION_UNAVAILABLE) {
          tryLowAccuracy()
        } else {
          setIsSharingLocation(false)
          let errMsg = t('geoFetchErr')
          if (error.code === error.PERMISSION_DENIED) errMsg = t('geoDeniedErr')
          setLocationError(errMsg)
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    )
  }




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

  function startForwarding(message: Message) {
    setIsForwardDialogClosing(false)
    setForwardingMessage(message)
    setForwardQuery('')
    setOpenActionMenuId('')
    setOpenReactionPickerId('')
  }

  function closeForwardDialog() {
    setIsForwardDialogClosing(true)
    window.setTimeout(() => {
      setForwardingMessage(null)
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

  function handleDeleteForMe(message: Message) {
    if (editingMessageId === message.id) {
      cancelEditing()
    }

    setOpenActionMenuId('')
    setOptimisticHiddenMessageIds((prev) => new Set(prev).add(message.id))

    Promise.resolve(onDeleteMessage(message.id)).catch(() => {
      setOptimisticHiddenMessageIds((prev) => {
        const next = new Set(prev)
        next.delete(message.id)
        return next
      })
    })
  }

  function handleRecall(message: Message) {
    if (editingMessageId === message.id) {
      cancelEditing()
    }

    setOpenActionMenuId('')
    setOptimisticHiddenMessageIds((prev) => new Set(prev).add(message.id))

    Promise.resolve(onRecallMessage(message.id)).catch(() => {
      setOptimisticHiddenMessageIds((prev) => {
        const next = new Set(prev)
        next.delete(message.id)
        return next
      })
    })
  }

  async function handleTogglePin(messageId: string) {
    setOpenActionMenuId('')
    const message = messages.find((m) => m.id === messageId)
    await onToggleMessagePin(messageId)
    if (message) {
      if (message.isPinned) {
        void onSendQuickMessage(t('msgUnpinned'))
      } else {
        void onSendQuickMessage(t('msgPinned'))
      }
    }
  }

  function handleReport(message: Message) {
    setConfirmDialog({
      title: t('reportMsgConfirmTitle'),
      description: t('reportMsgConfirmDesc'),
      confirmLabel: t('reportMsgConfirmBtn'),
      tone: 'danger',
      onConfirm: () => {
        setOpenActionMenuId('')
        Promise.resolve(onReportMessage(message.id)).catch(console.error)
      },
    })
  }

  async function handleForward(targetConversationId: string) {
    if (!forwardingMessage) {
      return
    }

    if (isMultiSelectMode && selectedMessageIds.size > 0) {
      const selectedOrdered = displayMessages.filter((m) => selectedMessageIds.has(m.id))
      for (const msg of selectedOrdered) {
        await onForwardMessage(msg.id, targetConversationId)
      }
      setSelectedMessageIds(new Set())
      setIsMultiSelectMode(false)
      closeForwardDialog()
      return
    }

    await onForwardMessage(forwardingMessage.id, targetConversationId)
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
      return t('sendError', { defaultValue: 'Gửi lỗi!' })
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

    const ipLocationMatch = normalized.match(/^Vị trí \(ước tính qua IP\):\s*(.+)$/i)
    if (ipLocationMatch) {
      return t('geoIpLocation', { url: ipLocationMatch[1] })
    }

    const currentLocationMatch = normalized.match(/^Vị trí hiện tại:\s*(.+)$/i)
    if (currentLocationMatch) {
      return t('geoCurrentLocation', { url: currentLocationMatch[1] })
    }

    const exactLocationMatch = normalized.match(/^Vị trí chính xác:\s*(.+)$/i)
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

    const lowerText = displayText.toLocaleLowerCase('vi-VN')
    const matchIndex = lowerText.indexOf(normalizedSearch)

    if (matchIndex === -1) {
      return linkifyText(displayText)
    }

    const before = displayText.slice(0, matchIndex)
    const match = displayText.slice(matchIndex, matchIndex + normalizedSearch.length)
    const after = displayText.slice(matchIndex + normalizedSearch.length)

    return (
      <>
        {linkifyText(before)}
        <mark>{match}</mark>
        {linkifyText(after)}
      </>
    )
  }

  function getReplyAuthorLabel(message: Message | NonNullable<Message['replyTo']>) {
    if (message.author === 'me') {
      return t('senderYou')
    }

    return message.senderName || activeConversation.name
  }

  function getReplyText(message: Message | NonNullable<Message['replyTo']>) {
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
    unreadBelowCount,
    setUnreadBelowCount,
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
    handleSpawnReaction,
    handleTogglePin,
    handleToggleReaction,
    handleUpdatePendingAttachment,
    hasSearchFilters,
    insertMention,
    isAtFirstMessage,
    isAtLatestMessage,
    isAtLatestMessageRef,
    isComposerEmojiOpen,
    isConfirming,
    isForwardDialogClosing,
    isGifPickerOpen,
    isLoadingGifs,
    isPdfAttachment,
    isPinnedModalOpen,
    isPollModalOpen,
    isSameMessageGroup,
    isSearchFilterOpen,
    isSearchingMessages,
    isSharingLocation,
    isSupportedAttachment,
    isVideoAttachment,
    jumpToSearchResult,
    linkifyText,
    locationError,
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
    rotateImageFile,
    runAdvancedSearch,
    scrollToFirstMessage,
    scrollToLatestMessage,
    scrollToMessage,
    searchDateFrom,
    searchDateTo,
    searchMatches,
    searchResults,
    searchSenderId,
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
    setIsAtFirstMessage,
    setIsAtLatestMessage,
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
    virtuosoRef
  }
}
