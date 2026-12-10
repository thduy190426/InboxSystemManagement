import { useTranslation } from 'react-i18next'
import type { ChangeEvent, FormEvent } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { EmojiClickData } from 'emoji-picker-react'

import {
  Download,
  Eye,
  EyeOff,
  FileText,
  Phone,
  PhoneMissed,
  PhoneOff,
  Play,
  Pause,
  Users,
  Video,
} from 'lucide-react'
import { formatLocalizedCallDuration, parseCallSummaryText } from '../../utils/callFormatters'
import { splitTextWithUrls } from '../../utils/urlExtract'
import { translateSystemMessageText } from '../../utils/systemMessageFormatters'
import type { Message, MessageAttachment } from '../../types'
import { useModerationSettings } from '../useModerationSettings'
import type { MessageSearchType } from '../../services/api/chatApi'
import { fetchGifs, type GifSearchResult } from '../../services/api/gifApi'
import { type PendingAttachment } from '../../components/panels/AttachmentPreviewOverlay'
import { getCachedE2eePlaintextSync } from '../../lib/e2ee/e2eePlaintextCache'



import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'


const ALLOWED_ATTACHMENT_TYPE_PREFIXES = ['image/', 'audio/', 'video/']
const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'application/x-zip-compressed',
  'application/x-rar-compressed',
  'application/octet-stream',
])
const ALLOWED_DOCUMENT_EXTENSIONS = /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|txt|csv|zip|rar)$/i
const INITIAL_FIRST_ITEM_INDEX = 100000

import { type VirtuosoHandle } from 'react-virtuoso'

export function parseMessageDate(message?: Message) {
  const value = message?.createdAt || message?.updatedAt

  if (!value) {
    return null
  }

  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? null : date
}

export function isSameLocalDay(left: Date | null, right: Date | null) {
  if (!left || !right) {
    return false
  }

  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  )
}

function formatDateHeader(date: Date | null, t: any, locale = 'vi-VN', now = new Date()) {
  if (!date) {
    return ''
  }

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const targetDay = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const dayDistance = Math.round((today.getTime() - targetDay.getTime()) / 86400000)

  if (dayDistance === 0) {
    return t('today')
  }

  if (dayDistance === 1) {
    return t('yesterday')
  }

  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}

function formatMessageTime(message: Message, t: any, locale = 'vi-VN') {
  if (message.time === t('now') || message.time === t('sending')) {
    return message.time
  }

  const date = parseMessageDate(message)
  
  if (date) {
    return date.toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  return message.time
}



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
  const [messageSearch, setMessageSearch] = useState('')
  const [searchDateFrom, setSearchDateFrom] = useState('')
  const [searchDateTo, setSearchDateTo] = useState('')
  const [searchSenderId, setSearchSenderId] = useState('')
  const [searchType, setSearchType] = useState<MessageSearchType>('all')
  const [searchResults, setSearchResults] = useState<Message[]>([])
  const [isSearchingMessages, setIsSearchingMessages] = useState(false)
  const [isSearchFilterOpen, setIsSearchFilterOpen] = useState(false)
  const [activeSearchIndex, setActiveSearchIndex] = useState(0)
  const [optimisticHiddenMessageIds, setOptimisticHiddenMessageIds] = useState<Set<string>>(new Set())
  const [isSharingLocation, setIsSharingLocation] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([])
  const [attachmentError, setAttachmentError] = useState('')
  const [galleryImage, setGalleryImage] = useState<MessageAttachment | null>(null)
  const [isPollModalOpen, setIsPollModalOpen] = useState(false)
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
  const pendingAttachmentsRef = useRef<PendingAttachment[]>(pendingAttachments)
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const virtuosoRef = useRef<VirtuosoHandle>(null)
  const dragDepthRef = useRef(0)

  useEffect(() => {
    pendingAttachmentsRef.current = pendingAttachments
  }, [pendingAttachments])

  useEffect(() => {
    return () => {
      pendingAttachmentsRef.current.forEach((att) => {
        if (att.url?.startsWith('blob:')) {
          URL.revokeObjectURL(att.url)
        }
      })
    }
  }, [])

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
  const normalizedSearch = messageSearch.trim().toLocaleLowerCase('vi-VN')
  const hasSearchFilters = Boolean(
    normalizedSearch || searchDateFrom || searchDateTo || searchSenderId || searchType !== 'all',
  )
  const searchMatches = searchResults
  const activeSearchMessageId = searchMatches[activeSearchIndex]?.id ?? ''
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
    setActiveSearchIndex(0)
  }, [normalizedSearch, searchDateFrom, searchDateTo, searchSenderId, searchType])

  useEffect(() => {
    if (activeSearchIndex >= searchMatches.length) {
      setActiveSearchIndex(0)
    }
  }, [activeSearchIndex, searchMatches.length])

  useEffect(() => {
    setOptimisticHiddenMessageIds(new Set())
    setMessageSearch('')
    setSearchResults([])
    setSearchDateFrom('')
    setSearchDateTo('')
    setSearchSenderId('')
    setSearchType('all')
    setIsSearchFilterOpen(false)
    setActiveSearchIndex(0)
    setEditingMessageId('')
    setEditingText('')
    setOpenActionMenuId('')
    setOpenReactionPickerId('')
    setIsComposerEmojiOpen(false)
    setIsGifPickerOpen(false)
    setAttachmentError('')
    setLocationError('')
    setUnreadBelowCount(0)
    setIsMultiSelectMode(false)
    setSelectedMessageIds(new Set())
    setReactionDetailsMessage(null)
    setFirstItemIndex(INITIAL_FIRST_ITEM_INDEX)
    prevFirstMessageIdRef.current = null
    prevMessageCountRef.current = 0
    setPendingAttachments((prev) => {
      prev.forEach((att) => {
        if (att.url?.startsWith('blob:')) URL.revokeObjectURL(att.url)
      })
      return []
    })
  }, [activeConversation.id])

  const displayMessages = useMemo(() => {
    if (optimisticHiddenMessageIds.size === 0) {
      return messages
    }
    return messages.filter((m) => !optimisticHiddenMessageIds.has(m.id))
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
      const index = displayMessages.findIndex((m) => m.id === targetId)
      if (index >= 0 && virtuosoRef.current) {
        virtuosoRef.current.scrollToIndex({
          index,
          align: 'center',
          behavior: 'smooth',
        })
        return true
      }
      if (messageRefs.current[targetId]) {
        messageRefs.current[targetId]?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        })
        return true
      }
      return false
    },
    [displayMessages],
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

  function addFilesToPendingAttachments(fileList: FileList | File[]) {
    if (activeConversation.type === 'secret') {
      setAttachmentError(
        t('secretChatTextOnly', { defaultValue: 'Trò chuyện bí mật hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối.' }),
      )
      return
    }

    const files = Array.from(fileList)
    if (files.length === 0) {
      return
    }

    const validFiles: File[] = []
    let hasInvalidFiles = false

    for (const file of files) {
      if (isSupportedAttachment(file)) {
        validFiles.push(file)
      } else {
        hasInvalidFiles = true
      }
    }

    if (validFiles.length === 0) {
      setAttachmentError(t('fileSizeErr'))
      return
    }

    if (hasInvalidFiles) {
      setAttachmentError(t('fileTypeErr'))
    } else {
      setAttachmentError('')
    }

    const newAttachments = validFiles.map(file => {
      const type = file.type.startsWith('image/') ? 'image' 
        : file.type.startsWith('video/') ? 'video' 
        : file.type.startsWith('audio/') ? 'audio' 
        : 'file'
      return {
        id: `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
        file,
        url: URL.createObjectURL(file),
        type,
        size: file.size,
        viewOnce: false,
        rotation: 0,
        caption: '',
      } as PendingAttachment
    })

    setPendingAttachments(current => [...current, ...newAttachments])
  }

  async function handleAttachmentChange(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files
    if (files && files.length > 0) {
      addFilesToPendingAttachments(files)
    }
    event.target.value = ''
  }

  function clearPendingAttachments() {
    setPendingAttachments((current) => {
      current.forEach((att) => {
        if (att.url?.startsWith('blob:')) URL.revokeObjectURL(att.url)
      })
      return []
    })
  }

  async function handleSendPendingAttachments(
    options?: {
      caption?: string
      signal?: AbortSignal
      onProgress?: (index: number, percent: number) => void
    },
  ) {
    const list = [...pendingAttachments]
    const total = list.length
    for (let index = 0; index < total; index += 1) {
      const attachment = list[index]
      if (options?.signal?.aborted) break
      let fileToUpload = attachment.file
      if (attachment.type === 'image' && attachment.rotation) {
        try {
          fileToUpload = await rotateImageFile(attachment.file, attachment.rotation)
        } catch {
          fileToUpload = attachment.file
        }
      }
      const captionToUse = attachment.caption?.trim() || (index === 0 ? options?.caption?.trim() : '') || undefined
      await onUploadAttachment(fileToUpload, {
        caption: captionToUse,
        viewOnce: attachment.viewOnce,
        signal: options?.signal,
        onProgress: (percent) => options?.onProgress?.(index, percent),
      })
    }
    clearPendingAttachments()
  }

  function rotateImageFile(file: File, rotation: number): Promise<File> {
    return new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file)
      const img = new globalThis.Image()
      img.onload = () => {
        URL.revokeObjectURL(objectUrl)
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d')
        if (!ctx) return reject('No context')
        
        if (rotation === 90 || rotation === 270) {
          canvas.width = img.height
          canvas.height = img.width
        } else {
          canvas.width = img.width
          canvas.height = img.height
        }
        
        ctx.translate(canvas.width / 2, canvas.height / 2)
        ctx.rotate((rotation * Math.PI) / 180)
        ctx.drawImage(img, -img.width / 2, -img.height / 2)
        
        canvas.toBlob((blob) => {
          if (blob) {
            resolve(new File([blob], file.name, { type: file.type }))
          } else {
            reject('Canvas toBlob failed')
          }
        }, file.type)
      }
      img.onerror = (err) => {
        URL.revokeObjectURL(objectUrl)
        reject(err)
      }
      img.src = objectUrl
    })
  }

  function handleUpdatePendingAttachment(id: string, updates: Partial<PendingAttachment>) {
    setPendingAttachments(current => current.map(att => {
      if (att.id !== id) return att
      if (updates.url && att.url && updates.url !== att.url && att.url.startsWith('blob:')) {
        URL.revokeObjectURL(att.url)
      }
      return { ...att, ...updates }
    }))
  }

  function handleRemovePendingAttachment(id: string) {
    setPendingAttachments(current => {
      const removed = current.find(att => att.id === id)
      if (removed?.url?.startsWith('blob:')) {
        URL.revokeObjectURL(removed.url)
      }
      return current.filter(att => att.id !== id)
    })
  }

  function isSupportedAttachment(file: File) {
    if (file.size === 0 || file.size > maxAttachmentBytes || isFileBlocked(file.name)) {
      return false
    }

    if (ALLOWED_ATTACHMENT_TYPE_PREFIXES.some((typePrefix) => file.type.startsWith(typePrefix))) {
      return true
    }

    if (file.type && ALLOWED_DOCUMENT_MIME_TYPES.has(file.type)) {
      return true
    }

    return ALLOWED_DOCUMENT_EXTENSIONS.test(file.name)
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

  async function moveSearchResult(direction: 'next' | 'previous') {
    if (searchMatches.length === 0) {
      return
    }

    const nextIndex =
      direction === 'next'
        ? (activeSearchIndex + 1) % searchMatches.length
        : (activeSearchIndex - 1 + searchMatches.length) % searchMatches.length

    await jumpToSearchResult(nextIndex)
  }

  async function runAdvancedSearch() {
    if (!hasSearchFilters || isSearchingMessages) {
      setSearchResults([])
      return
    }

    setIsSearchingMessages(true)

    try {
      const results = await onSearchMessages({
        query: messageSearch,
        dateFrom: searchDateFrom,
        dateTo: searchDateTo,
        senderId: searchSenderId,
        type: searchType,
        limit: 50,
      })

      setSearchResults(results)
      setActiveSearchIndex(0)

      if (results[0]) {
        await onJumpToMessage(results[0].id)
      }
    } finally {
      setIsSearchingMessages(false)
    }
  }

  async function jumpToSearchResult(index: number) {
    const result = searchMatches[index]

    if (!result) {
      return
    }

    setActiveSearchIndex(index)
    await onJumpToMessage(result.id)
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

  function getDisplayMessageText(text: string) {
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
      return `📌 ${t('msgPinned')}`
    }
    if (normalized === 'Đã bỏ ghim một tin nhắn' || normalized === 'Unpinned a message') {
      return `📌 ${t('msgUnpinned')}`
    }
    if (/^Đã từ chối!?$/i.test(normalized) || /^Declined!?$/i.test(normalized)) {
      return t('inboxDeclined')
    }

    const translatedSystem = translateSystemMessageText(normalized, t)
    if (translatedSystem) {
      return translatedSystem
    }

    return text.replace(/^\s*📍\s*/, '')
  }

  function renderHighlightedText(message: Message) {
    const displayText = getDisplayMessageText(message.text)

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
      return getDisplayMessageText(message.text)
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
      <button
        className="message-reply-preview"
        onClick={() => scrollToMessage(message.id)}
        title={t('openOriginal')}
        type="button"
      >
        <strong>{getReplyAuthorLabel(message)}</strong>
        <span>{getReplyText(message)}</span>
      </button>
    )
  }

  function isPdfAttachment(attachment: MessageAttachment) {
    return attachment.mimeType === 'application/pdf'
  }

  function isVideoAttachment(attachment: MessageAttachment) {
    return attachment.mimeType.startsWith('video/')
  }

  function renderDownloadLink(attachment: MessageAttachment) {
    return (
      <a
        className="attachment-download-button"
        download={attachment.name}
        href={attachment.url}
        rel="noreferrer"
        target="_blank"
        title={t('downloadBtn')}
      >
        <Download size={15} />
        <span>{t('downloadBtn')}</span>
      </a>
    )
  }

  function renderCallMessage(message: Message) {
    const parsed = parseCallSummaryText(message.text)
    if (!parsed) return null

    const isEnglish = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('en')
    const isVideo = parsed.isVideo
    const typeLabel = isVideo ? t('callTypeVideo') : t('callTypeVoice')
    const isMissed = parsed.status === 'missed'
    const isCanceled = parsed.status === 'canceled'
    const isDeclined = parsed.status === 'declined'

    let title = t('callTitle')
    let subtitle = formatMessageTime(message, t, isEnglish ? 'en-US' : 'vi-VN')

    if (isMissed) {
      title = t('missedCall', { type: typeLabel })
    } else if (isDeclined) {
      title = t('declinedCallTitle', {
        type: typeLabel,
        defaultValue: isEnglish ? `Declined ${typeLabel} call` : `Cuộc gọi ${typeLabel} bị từ chối`,
      })
    } else if (isCanceled) {
      title = t('canceledCall', { type: typeLabel })
    } else if (parsed.status === 'ongoing') {
      title = t('callDurationTitle', { type: typeLabel })
      if (parsed.durationRaw) {
        subtitle = formatLocalizedCallDuration(parsed.durationRaw, isEnglish)
      }
    } else if (parsed.status === 'ended') {
      title = t('callDurationTitle', { type: typeLabel })
      if (parsed.durationRaw) {
        subtitle = formatLocalizedCallDuration(parsed.durationRaw, isEnglish)
      }
    }

    const isFailed = isMissed || isCanceled || isDeclined
    const canCallback =
      !props.isBlocked &&
      !props.activeConversation.restricted &&
      props.activeConversation.messageRequestStatus !== 'pending' &&
      (props.socketStatus ?? 'connected') === 'connected' &&
      !props.hasActiveCall

    return (
      <div className={`message-call-card ${isMissed ? 'is-missed' : ''} ${isCanceled ? 'is-canceled' : ''} ${isDeclined ? 'is-declined' : ''} ${isFailed ? 'is-failed' : ''}`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div className={`call-icon ${isFailed ? 'is-danger' : ''}`}>
            {isMissed ? (
              <PhoneMissed size={20} />
            ) : isDeclined ? (
              <PhoneOff size={20} />
            ) : isVideo ? (
              <Video size={20} />
            ) : (
              <Phone size={20} />
            )}
          </div>
          <div className="call-info">
            <strong>{title}</strong>
            <small>{subtitle}</small>
          </div>
        </div>
        <button
          className="call-action-btn"
          disabled={!canCallback}
          onClick={() => onStartCall(isVideo ? 'video' : 'audio')}
          type="button"
        >
          {t('callAgain')}
        </button>
      </div>
    )
  }

  const [audioProgressMap, setAudioProgressMap] = useState<Record<string, { current: number; duration: number }>>({})
  const [audioSpeedMap, setAudioSpeedMap] = useState<Record<string, number>>({})
  const activeAudioElRef = useRef<HTMLAudioElement | null>(null)

  function formatAudioTime(seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
    const mins = Math.floor(seconds / 60)
    const secs = Math.floor(seconds % 60)
    return `${mins}:${String(secs).padStart(2, '0')}`
  }

  function renderAttachmentPreview(attachment: MessageAttachment, messageId?: string) {
    if (attachment.viewOnce) {
      const isOpened = Boolean(attachment.viewedAt)
      return (
        <div className={`message-view-once-card ${isOpened ? 'is-opened' : ''}`} key={attachment.id || `${messageId}-view-once`}>
          <button
            type="button"
            disabled={isOpened || !messageId || !props.onMarkAttachmentViewedOnce}
            onClick={async () => {
              if (!messageId || !props.onMarkAttachmentViewedOnce) return
              const revealedUrl = await props.onMarkAttachmentViewedOnce(messageId)
              if (revealedUrl) {
                setGalleryImage({
                  ...attachment,
                  url: revealedUrl,
                  viewOnce: true,
                })
              }
            }}
          >
            {isOpened ? <EyeOff size={18} /> : <Eye size={18} />}
            <span>
              <strong>
                {isOpened
                  ? t('viewOnceOpened', { defaultValue: 'Đã xem nội dung một lần' })
                  : t('viewOnceTapToOpen', { defaultValue: 'Ảnh xem một lần · Nhấn để mở' })}
              </strong>
              <small>{attachment.meta}</small>
            </span>
          </button>
        </div>
      )
    }

    if (attachment.type === 'image') {
      return (
        <div className="message-image-attachment" key={attachment.url}>
          <button
            className="message-image-link"
            onClick={() => setGalleryImage(attachment)}
            title={attachment.name}
            type="button"
          >
            <img alt={attachment.name} src={attachment.url} loading="lazy" />
          </button>
        </div>
      )
    }

    if (attachment.type === 'audio') {
      const heights = [25, 45, 70, 35, 85, 55, 95, 75, 45, 65, 35, 85, 55, 92, 70, 45, 65, 35, 25, 40]
      const safeId = `audio-${attachment.url.replace(/[^a-zA-Z0-9]/g, '')}`
      const progressState = audioProgressMap[attachment.url]
      const duration = progressState?.duration || 0
      const current = progressState?.current || 0
      const progressRatio = duration > 0 ? Math.min(1, current / duration) : 0
      const playbackSpeed = audioSpeedMap[attachment.url] || 1
      const isPlayingThis = playingAudioId === attachment.url

      return (
        <div className="message-audio-attachment custom-audio-player" key={attachment.url}>
          <button 
            className="audio-play-btn"
            onClick={() => {
               const audio = document.getElementById(safeId) as HTMLAudioElement | null
               if (!audio) return
               if (audio.paused) {
                 if (activeAudioElRef.current && activeAudioElRef.current !== audio) {
                   activeAudioElRef.current.pause()
                 }
                 audio.playbackRate = playbackSpeed
                 activeAudioElRef.current = audio
                 void audio.play()
                 setPlayingAudioId(attachment.url)
               } else {
                 audio.pause()
                 setPlayingAudioId(null)
               }
            }}
            type="button"
            aria-label={isPlayingThis ? t('pauseAudio', { defaultValue: 'Tạm dừng' }) : t('playAudio', { defaultValue: 'Phát âm thanh' })}
          >
            {isPlayingThis ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </button>
          <div
            className="audio-waveform is-seekable"
            role="slider"
            aria-label={t('audioSeek', { defaultValue: 'Tua tin nhắn thoại' })}
            aria-valuemin={0}
            aria-valuemax={Math.round(duration || 100)}
            aria-valuenow={Math.round(current)}
            tabIndex={0}
            onClick={(e) => {
              const audio = document.getElementById(safeId) as HTMLAudioElement | null
              if (!audio || !audio.duration || !Number.isFinite(audio.duration)) return
              const rect = e.currentTarget.getBoundingClientRect()
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
              audio.currentTime = ratio * audio.duration
              setAudioProgressMap((prev) => ({
                ...prev,
                [attachment.url]: { current: audio.currentTime, duration: audio.duration },
              }))
            }}
          >
             {heights.map((h, i) => {
               const barProgress = (i + 1) / heights.length
               const isPlayed = barProgress <= progressRatio
               return (
                 <div
                   key={i}
                   className={`waveform-bar ${isPlayed ? 'is-played' : ''}`}
                   style={{ height: `${h}%` }}
                 />
               )
             })}
          </div>
          <span className="audio-duration">
            {duration > 0 ? `${formatAudioTime(current)} / ${formatAudioTime(duration)}` : attachment.meta || '0:00'}
          </span>
          <button
            type="button"
            className="audio-speed-btn"
            onClick={() => {
              const nextSpeed = playbackSpeed === 1 ? 1.5 : playbackSpeed === 1.5 ? 2 : 1
              setAudioSpeedMap((prev) => ({ ...prev, [attachment.url]: nextSpeed }))
              const audio = document.getElementById(safeId) as HTMLAudioElement | null
              if (audio) audio.playbackRate = nextSpeed
            }}
            title={t('playbackSpeed', { defaultValue: 'Tốc độ phát' })}
          >
            {playbackSpeed}x
          </button>
          <audio 
            id={safeId} 
            src={attachment.url} 
            preload="metadata"
            style={{ display: 'none' }} 
            onLoadedMetadata={(e) => {
              const el = e.currentTarget
              if (Number.isFinite(el.duration)) {
                setAudioProgressMap((prev) => ({
                  ...prev,
                  [attachment.url]: { current: el.currentTime, duration: el.duration },
                }))
              }
            }}
            onTimeUpdate={(e) => {
              const el = e.currentTarget
              setAudioProgressMap((prev) => ({
                ...prev,
                [attachment.url]: {
                  current: el.currentTime,
                  duration: Number.isFinite(el.duration) ? el.duration : prev[attachment.url]?.duration || 0,
                },
              }))
            }}
            onEnded={() => {
              setPlayingAudioId((prev) => (prev === attachment.url ? null : prev))
              setAudioProgressMap((prev) => ({
                ...prev,
                [attachment.url]: { current: 0, duration: prev[attachment.url]?.duration || 0 },
              }))
            }}
          />
        </div>
      )
    }

    if (isVideoAttachment(attachment)) {
      return (
        <div className="message-video-attachment" key={attachment.url}>
          <video controls preload="metadata" src={attachment.url} />
          <div className="attachment-toolbar">
            <span>{attachment.name}</span>
            {renderDownloadLink(attachment)}
          </div>
        </div>
      )
    }

    if (isPdfAttachment(attachment)) {
      const safeUrl = /^https?:\/\//i.test(attachment.url || '') || (attachment.url || '').startsWith('/uploads/') ? attachment.url : ''
      return (
        <div className="message-pdf-attachment" key={attachment.url}>
          {safeUrl ? (
            <iframe
              sandbox="allow-same-origin allow-scripts"
              src={safeUrl}
              title={attachment.name}
            />
          ) : null}
          <div className="attachment-toolbar">
            <span>{attachment.name}</span>
            {safeUrl ? (
              <a href={safeUrl} rel="noopener noreferrer" target="_blank">
                Xem PDF
              </a>
            ) : null}
            {renderDownloadLink(attachment)}
          </div>
        </div>
      )
    }

    return (
      <div className="message-file-link" key={attachment.url}>
        <FileText size={17} />
        <span>
          <strong>{attachment.name}</strong>
          <small>{attachment.meta}</small>
        </span>
        {renderDownloadLink(attachment)}
      </div>
    )
  }

  function shouldRenderMessageText(message: Message) {
    if (!message.text) {
      return false
    }

    return !message.attachments?.some((attachment) => attachment.name === message.text)
  }

  function renderImageGallery(images: MessageAttachment[], messageId?: string) {
    if (images.length === 1) {
      return renderAttachmentPreview(images[0], messageId)
    }

    const gridClass = `message-image-gallery gallery-count-${images.length > 4 ? 'many' : images.length}`

    return (
      <div className={gridClass}>
        {images.map((img) => (
          <button
            key={img.url}
            className="gallery-image-link"
            onClick={() => setGalleryImage(img)}
            title={img.name}
            type="button"
          >
            <img alt={img.name} src={img.url} loading="lazy" />
          </button>
        ))}
      </div>
    )
  }

  function renderAttachments(message: Message) {
    if (!message.attachments?.length) {
      return null
    }
    
    const isGif = (a: MessageAttachment) => a.mimeType === 'image/gif' || a.name.toLowerCase().endsWith('.gif') || a.url.toLowerCase().includes('.gif')

    const imageAttachments = message.attachments.filter((a) => a.type === 'image' && !isGif(a) && !a.viewOnce)
    const otherAttachments = message.attachments.filter((a) => !(a.type === 'image' && !isGif(a) && !a.viewOnce))

    return (
      <div className="message-attachments">
        {imageAttachments.length > 0 && renderImageGallery(imageAttachments, message.id)}
        {otherAttachments.map((attachment) => renderAttachmentPreview(attachment, message.id))}
      </div>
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
    if (!message.reactions?.length) {
      return null
    }

    const totalReactorNames = message.reactions
      .flatMap((r) => (r.reactors || []).map((u) => u.fullName))
      .filter(Boolean)

    return (
      <div className="message-reactions">
        {message.reactions.map((reaction) => {
          const namesTitle = reaction.reactors?.length
            ? `${reaction.emoji} ${reaction.reactors.map((r) => r.fullName).join(', ')}`
            : reaction.reactedByMe
              ? t('revokeReaction')
              : t('reactionTitle')
          return (
            <button
              className={reaction.reactedByMe ? 'message-reaction is-mine' : 'message-reaction'}
              disabled={busyMessageId === message.id}
              key={reaction.emoji}
              onClick={() =>
                handleReactionBadgeClick(message, reaction.emoji, reaction.reactedByMe)
              }
              title={namesTitle}
              type="button"
            >
              <span>{reaction.emoji}</span>
              <strong>{reaction.count}</strong>
            </button>
          )
        })}
        {totalReactorNames.length > 0 ? (
          <button
            type="button"
            className="message-reaction message-reaction-info-btn"
            onClick={() => setReactionDetailsMessage(message)}
            title={t('whoReactedTitle', { defaultValue: 'Xem ai đã thả cảm xúc' })}
          >
            <Users size={12} />
          </button>
        ) : null}
      </div>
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
    displayMessages,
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
