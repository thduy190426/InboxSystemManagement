import { useTranslation } from 'react-i18next'
import type { ChangeEvent, FormEvent, PointerEvent as ReactPointerEvent } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { ConversationLink, ConversationMember, Message } from '../../types'
import { fetchConversationLinks } from '../../services/api/chatApi'
import { fetchConversationMedia, type ConversationMediaItem } from '../../services/api/chat/messagesApi'
import { CHAT_MEDIA_CHANGED_EVENT, type ChatMediaChangedDetail } from '../../utils/chatEvents'
import { getCachedE2eePlaintextSync } from '../../lib/e2ee/e2eePlaintextCache'
import {
  computeDetailDragProgress,
  isWithinLeftDragEdge,
  shouldDismissDetailPanel,
} from '../../utils/detailPanelDrag'



import type { DetailPanelProps } from '../../components/panels/DetailPanel'

export function useDetailPanelController(props: DetailPanelProps) {
  const {
    activeConversation,
    currentUserId = '',
    friends,
    members,
    onAddMember,
    onUpdateContactNickname,
    onUpdateGroup,
    onUpdateMemberNickname,
    onClose
  } = props

  const { t } = useTranslation('panels')
  const [groupTitle, setGroupTitle] = useState(activeConversation.name)
  const [groupAvatar, setGroupAvatar] = useState<File | null>(null)

  const panelRef = useRef<HTMLElement | null>(null)
  const dragSessionRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    currentX: number
    startTime: number
    panelWidth: number
    active: boolean
  } | null>(null)
  const [dragOffset, setDragOffset] = useState(0)
  const [isSwiping, setIsSwiping] = useState(false)

  const clearExternalDragStyles = useCallback(() => {
    if (typeof document === 'undefined') return
    const appShell = document.querySelector('.app-shell') as HTMLElement | null
    if (appShell) {
      appShell.classList.remove('is-detail-dragging')
      appShell.style.removeProperty('--detail-width')
    }
    const backdrop = document.querySelector('.detail-backdrop') as HTMLElement | null
    if (backdrop) {
      backdrop.style.removeProperty('opacity')
      backdrop.style.removeProperty('transition')
    }
  }, [])

  const resetDragState = useCallback(() => {
    dragSessionRef.current = null
    setDragOffset(0)
    setIsSwiping(false)
    clearExternalDragStyles()
  }, [clearExternalDragStyles])

  useEffect(() => {
    if (!props.isOpen) {
      resetDragState()
    }
  }, [props.isOpen, resetDragState])

  useEffect(() => {
    return () => {
      clearExternalDragStyles()
    }
  }, [clearExternalDragStyles])

  function handlePointerDown(e: ReactPointerEvent<HTMLElement>) {
    if (!props.isOpen || !onClose) return
    if (e.pointerType === 'mouse' && e.button !== 0) return

    const panel = panelRef.current
    if (!panel) return
    const rect = panel.getBoundingClientRect()
    const targetEl = e.target as HTMLElement | null
    const isFromEdgeHandle = Boolean(targetEl?.closest('.detail-drag-edge'))
    const inEdgeZone = isFromEdgeHandle || isWithinLeftDragEdge(e.clientX, rect.left)

    // Preserve text selection and interactive controls inside the panel body unless dragging from the left edge or touch-swiping in overlay mode
    if (!inEdgeZone) {
      if (e.pointerType !== 'touch' || window.innerWidth > 1180) return
      if (targetEl?.closest('input, textarea, select, button, a, [role="button"]')) return
    }

    dragSessionRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      startTime: performance.now(),
      panelWidth: rect.width || 400,
      active: false,
    }
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLElement>) {
    const session = dragSessionRef.current
    if (!session || session.pointerId !== e.pointerId) return

    const diffX = e.clientX - session.startX
    const diffY = e.clientY - session.startY

    if (!session.active) {
      if (Math.abs(diffY) > 10 && Math.abs(diffY) > Math.abs(diffX)) {
        dragSessionRef.current = null
        return
      }
      if (diffX > 6 && Math.abs(diffX) >= Math.abs(diffY)) {
        session.active = true
        setIsSwiping(true)
        try {
          if (panelRef.current && !panelRef.current.hasPointerCapture(e.pointerId)) {
            panelRef.current.setPointerCapture(e.pointerId)
          }
        } catch {
          // Ignore pointer capture errors on synthetic events
        }
      } else {
        return
      }
    }

    session.currentX = e.clientX
    const { clampedOffset, progress } = computeDetailDragProgress(diffX, session.panelWidth)
    setDragOffset(clampedOffset)

    if (window.innerWidth > 1180) {
      const appShell = document.querySelector('.app-shell') as HTMLElement | null
      if (appShell) {
        appShell.classList.add('is-detail-dragging')
        appShell.style.setProperty(
          '--detail-width',
          `${Math.max(0, Math.round(session.panelWidth - clampedOffset))}px`,
        )
      }
    } else {
      const backdrop = document.querySelector('.detail-backdrop') as HTMLElement | null
      if (backdrop) {
        backdrop.style.transition = 'none'
        backdrop.style.opacity = String(Math.max(0, 1 - progress * 0.95))
      }
    }
  }

  function finishPointerDrag(e?: ReactPointerEvent<HTMLElement>) {
    const session = dragSessionRef.current
    if (!session) return
    if (e && session.pointerId !== e.pointerId) return

    try {
      if (e && panelRef.current?.hasPointerCapture(e.pointerId)) {
        panelRef.current.releasePointerCapture(e.pointerId)
      }
    } catch {
      // Ignore release errors
    }

    const wasActive = session.active
    const finalX = e ? e.clientX : session.currentX
    const diffX = finalX - session.startX
    const elapsedMs = performance.now() - session.startTime
    const panelWidth = session.panelWidth

    resetDragState()

    if (wasActive && shouldDismissDetailPanel(diffX, panelWidth, elapsedMs)) {
      onClose?.()
    }
  }

  const swipeStyle = useMemo(() => {
    if (!isSwiping) return undefined
    const panelWidth = dragSessionRef.current?.panelWidth || panelRef.current?.getBoundingClientRect().width || 400
    const { clampedOffset, progress } = computeDetailDragProgress(dragOffset, panelWidth)
    if (typeof window !== 'undefined' && window.innerWidth <= 1180) {
      return {
        transform: `translateX(${clampedOffset}px)`,
        opacity: Math.max(0.32, 1 - progress * 0.65),
        transition: 'none',
      }
    }
    return {
      transform: `translateX(${Math.min(clampedOffset * 0.22, 44)}px)`,
      opacity: Math.max(0.28, 1 - progress * 0.72),
      transition: 'none',
    }
  }, [dragOffset, isSwiping])
  const [directNickname, setDirectNickname] = useState(activeConversation.nickname || '')
  const [memberNicknames, setMemberNicknames] = useState<Record<string, string>>({})
  const [selectedFriendId, setSelectedFriendId] = useState('')
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>([])
  const [addMemberQuery, setAddMemberQuery] = useState('')
  const [memberSearchQuery, setMemberSearchQuery] = useState('')
  const [isMuteMenuOpen, setIsMuteMenuOpen] = useState(false)
  const [sharedLinks, setSharedLinks] = useState<ConversationLink[]>([])
  const [sharedImages, setSharedImages] = useState<ConversationMediaItem[]>([])
  const [sharedFiles, setSharedFiles] = useState<ConversationMediaItem[]>([])
  const [sharedCounts, setSharedCounts] = useState<{ image: number; file: number; link: number } | null>(null)
  const [isLoadingLinks, setIsLoadingLinks] = useState(false)
  const mediaFetchSeqRef = useRef(0)
  const [isMembersModalOpen, setIsMembersModalOpen] = useState(false)
  const [isMembersModalClosing, setIsMembersModalClosing] = useState(false)
  const [actionMenuMemberId, setActionMenuMemberId] = useState<string | null>(null)
  const [editingNicknameId, setEditingNicknameId] = useState<string | null>(null)
  
  const [isRestrictedModalOpen, setIsRestrictedModalOpen] = useState(false)
  const [isRestrictedModalClosing, setIsRestrictedModalClosing] = useState(false)

  const [isEditGroupModalOpen, setIsEditGroupModalOpen] = useState(false)
  const [isEditGroupModalClosing, setIsEditGroupModalClosing] = useState(false)

  const [isAddMemberModalOpen, setIsAddMemberModalOpen] = useState(false)
  const [isAddMemberModalClosing, setIsAddMemberModalClosing] = useState(false)
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false)
  const [attachmentTab, setAttachmentTab] = useState<'image' | 'file' | 'link'>('image')

  const MEMBER_PREVIEW_COUNT = 0

  function openMembersModal() {
    setIsMembersModalClosing(false)
    setIsMembersModalOpen(true)
  }

  function closeMembersModal() {
    setIsMembersModalClosing(true)
    setTimeout(() => {
      setIsMembersModalOpen(false)
      setIsMembersModalClosing(false)
    }, 140)
  }

  function openEditGroupModal() {
    setGroupTitle(activeConversation.name)
    setGroupAvatar(null)
    setIsEditGroupModalClosing(false)
    setIsEditGroupModalOpen(true)
  }

  function closeEditGroupModal() {
    setIsEditGroupModalClosing(true)
    setTimeout(() => {
      setIsEditGroupModalOpen(false)
      setIsEditGroupModalClosing(false)
    }, 140)
  }

  function openAddMemberModal() {
    setSelectedFriendId('')
    setSelectedFriendIds([])
    setAddMemberQuery('')
    setIsAddMemberModalClosing(false)
    setIsAddMemberModalOpen(true)
  }

  function closeAddMemberModal() {
    setIsAddMemberModalClosing(true)
    setTimeout(() => {
      setIsAddMemberModalOpen(false)
      setIsAddMemberModalClosing(false)
    }, 140)
  }

  function openRestrictedModal() {
    setIsRestrictedModalClosing(false)
    setIsRestrictedModalOpen(true)
  }

  function closeRestrictedModal() {
    setIsRestrictedModalClosing(true)
    setTimeout(() => {
      setIsRestrictedModalOpen(false)
      setIsRestrictedModalClosing(false)
    }, 140)
  }

  const isGroup = activeConversation.type === 'group'
  const currentMember = members.find((member) => member.id === currentUserId)
  const currentMemberRole = currentMember?.role
  const isGroupOwner = currentMemberRole === 'owner'
  const canManageGroup =
    currentMemberRole === 'owner' || currentMemberRole === 'admin' || currentMemberRole === 'moderator'
  const memberIds = useMemo(() => new Set(members.map((member) => member.id)), [members])
  const addableFriends = friends.filter((friend) => !memberIds.has(friend.id))

  const validAttachments = useMemo(() => {
    return (activeConversation.attachments || []).filter((attachment) => {
      const nameLower = attachment.name.toLowerCase()
      return !nameLower.includes('gif') && !nameLower.includes('emoji') && !nameLower.includes('sticker')
    })
  }, [activeConversation.attachments])

  const imageAttachments = useMemo(() => {
    if (sharedCounts !== null) {
      return sharedImages.map((item) => ({
        name: item.name,
        meta: item.meta,
        type: item.type,
        url: item.url || undefined,
      }))
    }
    return validAttachments.filter(a => a.type === 'image' || a.type === 'video')
  }, [sharedCounts, sharedImages, validAttachments])

  const fileAttachments = useMemo(() => {
    if (sharedCounts !== null) {
      return sharedFiles.map((item) => ({
        name: item.name,
        meta: item.meta,
        type: item.type,
        url: item.url || undefined,
      }))
    }
    return validAttachments.filter(a => a.type === 'file' || a.type === 'audio')
  }, [sharedCounts, sharedFiles, validAttachments])

  const linkAttachments = useMemo(() => {
    if (sharedCounts !== null || sharedLinks.length > 0) {
      return sharedLinks.map((item) => {
        const displayTitle = item.title || item.siteName || item.hostname || item.url
        const metaParts = [
          item.title ? item.hostname : '',
          item.senderName,
          item.time || '',
        ].filter(Boolean)
        return {
          name: displayTitle,
          meta: metaParts.join(' · '),
          type: 'link' as const,
          url: item.url,
          thumbnailUrl: item.thumbnailUrl || null,
          faviconUrl: item.faviconUrl || null,
        }
      })
    }
    return validAttachments.filter(a => a.type === 'link')
  }, [sharedCounts, sharedLinks, validAttachments])

  const imageCount = sharedCounts !== null ? sharedCounts.image : imageAttachments.length
  const fileCount = sharedCounts !== null ? sharedCounts.file : fileAttachments.length
  const linkCount = sharedCounts !== null ? sharedCounts.link : linkAttachments.length

  const filteredMembers = useMemo(() => {
    const kw = memberSearchQuery.trim().toLocaleLowerCase('vi-VN')
    if (!kw) return members
    return members.filter((m) =>
      `${m.fullName} ${m.nickname || ''} ${m.email || ''} ${m.handle || ''}`
        .toLocaleLowerCase('vi-VN')
        .includes(kw),
    )
  }, [members, memberSearchQuery])

  const filteredAddableFriends = useMemo(() => {
    const kw = addMemberQuery.trim().toLocaleLowerCase('vi-VN')
    if (!kw) return addableFriends
    return addableFriends.filter((f) =>
      `${f.fullName} ${f.email || ''} ${f.handle || ''}`
        .toLocaleLowerCase('vi-VN')
        .includes(kw),
    )
  }, [addableFriends, addMemberQuery])

  const currentTabAttachments = useMemo(() => {
    if (attachmentTab === 'image') return imageAttachments
    if (attachmentTab === 'file') return fileAttachments
    return linkAttachments
  }, [attachmentTab, imageAttachments, fileAttachments, linkAttachments])

  const refreshSharedMediaPreview = useCallback(
    async (convId: string, showInitialLoading = false) => {
      if (!convId) return
      const seq = ++mediaFetchSeqRef.current
      if (showInitialLoading) {
        setIsLoadingLinks(true)
      }
      try {
        const [imgRes, fileRes, links] = await Promise.all([
          fetchConversationMedia(convId, { type: 'image', limit: 3, offset: 0 }),
          fetchConversationMedia(convId, { type: 'file', limit: 3, offset: 0 }),
          fetchConversationLinks(convId),
        ])
        if (mediaFetchSeqRef.current !== seq) return
        const safeLinks = Array.isArray(links) ? links : []
        setSharedImages(Array.isArray(imgRes.items) ? imgRes.items : [])
        setSharedFiles(Array.isArray(fileRes.items) ? fileRes.items : [])
        setSharedLinks(safeLinks)
        setSharedCounts({
          image: Number(imgRes.counts?.image ?? 0),
          file: Number(fileRes.counts?.file ?? 0),
          link: safeLinks.length,
        })
      } catch {
        // Keep existing preview state on transient errors
      } finally {
        if (mediaFetchSeqRef.current === seq) {
          setIsLoadingLinks(false)
        }
      }
    },
    [],
  )

  useEffect(() => {
    setSharedImages([])
    setSharedFiles([])
    setSharedLinks([])
    setSharedCounts(null)
  }, [activeConversation.id])

  useEffect(() => {
    if (!props.isOpen || !activeConversation.id) return undefined
    void refreshSharedMediaPreview(activeConversation.id, sharedCounts === null)
    return undefined
  }, [props.isOpen, activeConversation.id, refreshSharedMediaPreview])

  useEffect(() => {
    if (!props.isOpen || !activeConversation.id) return undefined
    let debounceTimer: number | null = null

    const scheduleRefresh = () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer)
      }
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null
        void refreshSharedMediaPreview(activeConversation.id, false)
      }, 120)
    }

    const handleMediaChanged = (event: Event) => {
      const detail = (event as CustomEvent<ChatMediaChangedDetail>).detail
      if (!detail || String(detail.conversationId) === String(activeConversation.id)) {
        scheduleRefresh()
      }
    }

    const handleRecalled = (event: Event) => {
      const detail = (event as CustomEvent<{ conversationId?: string }>).detail
      if (!detail?.conversationId || String(detail.conversationId) === String(activeConversation.id)) {
        scheduleRefresh()
      }
    }

    window.addEventListener(CHAT_MEDIA_CHANGED_EVENT, handleMediaChanged)
    window.addEventListener('chat:message-recalled', handleRecalled)
    return () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer)
      }
      window.removeEventListener(CHAT_MEDIA_CHANGED_EVENT, handleMediaChanged)
      window.removeEventListener('chat:message-recalled', handleRecalled)
    }
  }, [props.isOpen, activeConversation.id, refreshSharedMediaPreview])

  useEffect(() => {
    setGroupTitle(activeConversation.name)
    setGroupAvatar(null)
    setDirectNickname(activeConversation.nickname || '')
    setSelectedFriendId('')
    setSelectedFriendIds([])
    setAddMemberQuery('')
    setMemberSearchQuery('')
    setIsMuteMenuOpen(false)
    setSharedLinks([])
  }, [activeConversation.id, activeConversation.name, activeConversation.nickname])

  useEffect(() => {
    setMemberNicknames(
      members.reduce<Record<string, string>>((result, member) => {
        result[member.id] = member.nickname || ''
        return result
      }, {}),
    )
  }, [members])

  function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    setGroupAvatar(event.target.files?.[0] ?? null)
  }

  async function handleGroupSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const title = groupTitle.trim()
    const isTitleChanged = title !== activeConversation.name.trim()
    const isTitleValid = title.length >= 2 && title.length <= 60

    if (!isTitleValid || (!isTitleChanged && !groupAvatar)) {
      return
    }

    await onUpdateGroup({
      title: isTitleChanged ? title : undefined,
      avatar: groupAvatar,
    })
    closeEditGroupModal()
  }

  function toggleSelectFriendId(friendId: string) {
    setSelectedFriendIds((prev) =>
      prev.includes(friendId) ? prev.filter((id) => id !== friendId) : [...prev, friendId],
    )
  }

  async function handleAddMember() {
    const idsToAdd = selectedFriendIds.length > 0 ? selectedFriendIds : selectedFriendId ? [selectedFriendId] : []
    if (idsToAdd.length === 0) {
      return
    }

    for (const id of idsToAdd) {
      await onAddMember(id)
    }
    setSelectedFriendIds([])
    setSelectedFriendId('')
    closeAddMemberModal()
  }

  async function handleDirectNicknameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    await onUpdateContactNickname(directNickname)
  }

  async function handleMemberNicknameSubmit(
    event: FormEvent<HTMLFormElement>,
    memberId: string,
  ) {
    event.preventDefault()

    await onUpdateMemberNickname(memberId, memberNicknames[memberId] || '')
  }

  async function handleClearMemberNickname(memberId: string) {
    setMemberNicknames((current) => ({
      ...current,
      [memberId]: '',
    }))
    await onUpdateMemberNickname(memberId, '')
  }

  function getDisplayMessageText(text: string) {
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
      return `📌 ${t('msgPinned')}`
    }
    if (normalized === 'Đã bỏ ghim một tin nhắn' || normalized === 'Unpinned a message') {
      return `📌 ${t('msgUnpinned')}`
    }
    if (/^Đã từ chối!?$/i.test(normalized) || /^Declined!?$/i.test(normalized)) {
      return t('inboxDeclined')
    }

    return text.replace(/^\s*📍\s*/, '')
  }

  function getPinnedMessageText(message: Message) {
    if (message.isE2ee || activeConversation.type === 'secret') {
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

  function getPinnedMessageAuthor(message: Message) {
    if (message.author === 'me') {
      return t('senderYou')
    }

    if (message.author === 'system') {
      return t('callTitle')
    }

    return message.senderName || activeConversation.name
  }

  function getRoleLabel(role: ConversationMember['role']) {
    if (role === 'owner') {
      return t('roleOwner')
    }

    if (role === 'admin') {
      return t('roleAdmin')
    }

    if (role === 'moderator') {
      return t('roleModerator')
    }

    return t('roleMember')
  }

  function getConversationRoleLabel(role: string | null | undefined) {
    const rawRole = String(role || '').trim()
    const normalizedRole = rawRole.toLocaleLowerCase('vi-VN')

    const memberCountMatch = normalizedRole.match(/^(\d+)\s+(?:thành viên|members?)$/i)
    if (memberCountMatch) {
      return t('membersCount', { count: Number(memberCountMatch[1]) })
    }

    if (['owner', 'chủ sở hữu', 'người sáng lập'].includes(normalizedRole)) {
      return t('roleOwner')
    }

    if (['admin', 'administrator', 'quản trị', 'quản trị viên'].includes(normalizedRole)) {
      return t('roleAdmin')
    }

    if (['moderator', 'phó nhóm', 'deputy', 'người kiểm duyệt', 'kiểm duyệt viên'].includes(normalizedRole)) {
      return t('roleModerator')
    }

    if (['member', 'user', 'thành viên', 'người dùng'].includes(normalizedRole)) {
      return t('roleMember')
    }

    return rawRole || t('roleMember')
  }

  return {
    addMemberQuery,
    setAddMemberQuery,
    filteredAddableFriends,
    filteredMembers,
    isLoadingLinks,
    isMuteMenuOpen,
    setIsMuteMenuOpen,
    memberSearchQuery,
    setMemberSearchQuery,
    selectedFriendIds,
    toggleSelectFriendId,
    MEMBER_PREVIEW_COUNT,
    actionMenuMemberId,
    addableFriends,
    attachmentTab,
    canManageGroup,
    closeAddMemberModal,
    closeEditGroupModal,
    closeMembersModal,
    closeRestrictedModal,
    currentMember,
    currentMemberRole,
    currentTabAttachments,
    directNickname,
    editingNicknameId,
    fileAttachments,
    getConversationRoleLabel,
    getDisplayMessageText,
    getPinnedMessageAuthor,
    getPinnedMessageText,
    getRoleLabel,
    groupAvatar,
    groupTitle,
    handleAddMember,
    handleAvatarChange,
    handleClearMemberNickname,
    handleDirectNicknameSubmit,
    handleGroupSubmit,
    handleMemberNicknameSubmit,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp: finishPointerDrag,
    handlePointerCancel: finishPointerDrag,
    imageAttachments,
    imageCount,
    fileCount,
    linkCount,
    isAddMemberModalClosing,
    isAddMemberModalOpen,
    isEditGroupModalClosing,
    isEditGroupModalOpen,
    isEmojiPickerOpen,
    isGroup,
    isGroupOwner,
    isMembersModalClosing,
    isMembersModalOpen,
    isRestrictedModalClosing,
    isRestrictedModalOpen,
    isSwiping,
    linkAttachments,
    memberIds,
    memberNicknames,
    openAddMemberModal,
    openEditGroupModal,
    openMembersModal,
    openRestrictedModal,
    panelRef,
    selectedFriendId,
    setActionMenuMemberId,
    setAttachmentTab,
    setDirectNickname,
    setEditingNicknameId,
    setGroupAvatar,
    setGroupTitle,
    setIsAddMemberModalClosing,
    setIsAddMemberModalOpen,
    setIsEditGroupModalClosing,
    setIsEditGroupModalOpen,
    setIsEmojiPickerOpen,
    setIsMembersModalClosing,
    setIsMembersModalOpen,
    setIsRestrictedModalClosing,
    setIsRestrictedModalOpen,
    setMemberNicknames,
    setSelectedFriendId,
    swipeStyle,
    t,
    validAttachments
  }
}
