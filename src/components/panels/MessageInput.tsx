import { Suspense, lazy, useCallback, useRef, useState, useEffect, type ChangeEvent } from 'react'
import { flushSync } from 'react-dom'
import { AlertCircle, Film, Image, Loader2, Lock, MapPin, Mic, MoreHorizontal, Paperclip, PieChart, Reply, Search, Send, Smile, Square, Video, X } from 'lucide-react'
import { FILE_ACCEPT_ATTR, IMAGE_ACCEPT_ATTR } from '../../utils/attachmentValidation'
import { useMediaRecording } from '../../hooks/chat/useMediaRecording'
import { useSmoothCaret } from '../../hooks/chat/useSmoothCaret'
import { useChatDropdownScrollLock } from '../../hooks/chat/useChatDropdownScrollLock'
import type { EmojiStyle, Theme } from 'emoji-picker-react'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../providers/ThemeProvider'

const EmojiPicker = lazy(() => import('emoji-picker-react'))

import { useChatInput } from './ChatContexts'
import { LocationShareBar } from './LocationShareBar'
import { LikeIcon, isDefaultLikeEmoji } from '../ui/LikeIcon'
import { LinkPreview } from '../ui/LinkPreview'

const MAX_MESSAGE_LENGTH = 4000

export type MessageInputProps = {
}

export function MessageInput({}: MessageInputProps) {
  const { t } = useTranslation('panels')
  const { theme: appTheme } = useTheme()
  const {
    onSubmit, replyingTo, getReplyAuthorLabel, getReplyText, onCancelReply,
    isUploadingAttachment, locationError, attachmentError, isBlocked, isSendRestrictedByGroup, mentionSuggestions,
    insertMention, handleAttachmentChange, addFilesToPendingAttachments, handleDraftChange, activeConversation, draft,
    isComposerEmojiOpen, setIsGifPickerOpen, setIsComposerEmojiOpen, handleSendComposerEmoji,
    isGifPickerOpen, gifQuery, setGifQuery, gifError, isLoadingGifs, gifResults, handleSendGif,
    isSharingLocation, locationState, handleShareLocation, handleCancelLocationShare, handleConfirmSendLocation, setIsPollModalOpen, onUploadAttachment,
    onSpawnReaction, onSendQuickEmoji, onSendSticker, composerLinkPreview
  } = useChatInput()
  const isComposerDisabled = Boolean(isBlocked || isSendRestrictedByGroup)
  const isSecretConversation = activeConversation?.type === 'secret'
  const isMediaDisabled = Boolean(isComposerDisabled || isUploadingAttachment || isSecretConversation)
  const secretRestrictionHint = isSecretConversation
    ? t('secretChatTextOnly', { defaultValue: 'Trò chuyện bí mật hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối.' })
    : undefined
  const [isStickerPickerOpen, setIsStickerPickerOpen] = useState(false)
  const [isMoreActionsOpen, setIsMoreActionsOpen] = useState(false)
  useChatDropdownScrollLock(
    Boolean(isComposerEmojiOpen || isMoreActionsOpen || isGifPickerOpen || isStickerPickerOpen),
  )
  const [stickerPacks, setStickerPacks] = useState<import('../../services/api/stickerApi').StickerPack[]>([])
  const [localDraft, setLocalDraft] = useState(draft)
  const localDraftRef = useRef(draft)
  const lastSyncedDraftRef = useRef(draft)
  const draftSyncTimerRef = useRef<number | null>(null)
  const emojiWrapRef = useRef<HTMLSpanElement>(null)
  const moreWrapRef = useRef<HTMLSpanElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const syncDraftToParent = useCallback(
    (nextValue: string) => {
      if (draftSyncTimerRef.current !== null) {
        window.clearTimeout(draftSyncTimerRef.current)
        draftSyncTimerRef.current = null
      }
      if (lastSyncedDraftRef.current === nextValue) return
      lastSyncedDraftRef.current = nextValue
      handleDraftChange({
        target: { value: nextValue },
        currentTarget: { value: nextValue },
      } as ChangeEvent<HTMLTextAreaElement>)
    },
    [handleDraftChange],
  )

  useEffect(() => {
    if (draft !== lastSyncedDraftRef.current) {
      if (draftSyncTimerRef.current !== null) {
        window.clearTimeout(draftSyncTimerRef.current)
        draftSyncTimerRef.current = null
      }
      lastSyncedDraftRef.current = draft
      localDraftRef.current = draft
      setLocalDraft(draft)
    }
  }, [draft, activeConversation?.id])

  useEffect(() => {
    return () => {
      if (draftSyncTimerRef.current !== null) {
        window.clearTimeout(draftSyncTimerRef.current)
        draftSyncTimerRef.current = null
      }
    }
  }, [])

  const {
    caretCoords,
    isTyping,
    useCustomCaret,
    hasPlacedOnce,
    scheduleMeasure,
  } = useSmoothCaret(textareaRef, localDraft, isComposerDisabled)

  useEffect(() => {
    if (!localDraft && textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
  }, [localDraft])

  useEffect(() => {
    if (!isComposerEmojiOpen) return

    function handlePointerDownOutside(event: MouseEvent | TouchEvent) {
      if (emojiWrapRef.current && !emojiWrapRef.current.contains(event.target as Node)) {
        setIsComposerEmojiOpen(false)
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsComposerEmojiOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDownOutside)
    document.addEventListener('touchstart', handlePointerDownOutside)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('mousedown', handlePointerDownOutside)
      document.removeEventListener('touchstart', handlePointerDownOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isComposerEmojiOpen, setIsComposerEmojiOpen])

  useEffect(() => {
    if (!isMoreActionsOpen) return

    function handlePointerDownOutside(event: MouseEvent | TouchEvent) {
      if (moreWrapRef.current && !moreWrapRef.current.contains(event.target as Node)) {
        setIsMoreActionsOpen(false)
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsMoreActionsOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDownOutside)
    document.addEventListener('touchstart', handlePointerDownOutside)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('mousedown', handlePointerDownOutside)
      document.removeEventListener('touchstart', handlePointerDownOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isMoreActionsOpen])

  useEffect(() => {
    import('../../services/api/stickerApi').then(api => {
      api.fetchStickerPacks().then(setStickerPacks).catch(() => {})
    })
  }, [])
  const {
    recordingKind,
    recordingDuration,
    recordingError,
    recordedMediaUrl,
    recordedMediaFile,
    recordedMediaKind,
    videoPreviewRef,
    startMediaRecording,
    stopMediaRecording,
    cancelMediaRecording,
    clearRecordedMedia,
    formatRecordingDuration,
    setRecordingError
  } = useMediaRecording()

  const quickEmoji = activeConversation.quickEmoji || '👍'
  const holdIntervalRef = useRef<number | null>(null)
  const resizeRafRef = useRef<number | null>(null)
  const [isHoldingEmoji, setIsHoldingEmoji] = useState(false)

  useEffect(() => {
    return () => {
      if (holdIntervalRef.current !== null) {
        clearInterval(holdIntervalRef.current)
        holdIntervalRef.current = null
      }
      if (resizeRafRef.current !== null) {
        window.cancelAnimationFrame(resizeRafRef.current)
        resizeRafRef.current = null
      }
    }
  }, [])

  function handleQuickEmojiPointerDown(e: React.PointerEvent) {
    if (isBlocked || isUploadingAttachment) return
    e.preventDefault()
    setIsHoldingEmoji(true)
    onSpawnReaction?.(quickEmoji)
    holdIntervalRef.current = window.setInterval(() => {
      onSpawnReaction?.(quickEmoji)
    }, 150)
  }

  function handleQuickEmojiPointerUp(e: React.PointerEvent) {
    e.preventDefault()
    if (holdIntervalRef.current !== null) {
      clearInterval(holdIntervalRef.current)
      holdIntervalRef.current = null
      setIsHoldingEmoji(false)
      onSendQuickEmoji?.(quickEmoji)
    }
  }

  function handleQuickEmojiPointerCancel() {
    if (holdIntervalRef.current !== null) {
      clearInterval(holdIntervalRef.current)
      holdIntervalRef.current = null
      setIsHoldingEmoji(false)
    }
  }

  function closeSecondaryPickers() {
    setIsGifPickerOpen(false)
    setIsStickerPickerOpen(false)
  }

  async function sendRecordedMedia() {
    if (!recordedMediaFile) return
    if (recordedMediaFile.size === 0) {
      setRecordingError(t('zeroByteRecordingErr'))
      clearRecordedMedia()
      return
    }
    try {
      await onUploadAttachment(recordedMediaFile)
      clearRecordedMedia()
    } catch {
      // Keep recorded media so user can retry sending
    }
  }

  const isMessageTooLong = localDraft.length > MAX_MESSAGE_LENGTH
  const messageLengthError = isMessageTooLong
    ? t('messageTooLongErr', {
        max: MAX_MESSAGE_LENGTH,
        current: localDraft.length,
        defaultValue: `Tin nhắn vượt quá giới hạn ${MAX_MESSAGE_LENGTH} ký tự (${localDraft.length}/${MAX_MESSAGE_LENGTH}).`,
      })
    : ''
  const showComposerLinkPreview = Boolean(
    !isSecretConversation &&
      !isBlocked &&
      composerLinkPreview &&
      composerLinkPreview.firstUrl &&
      !composerLinkPreview.isDismissed &&
      (composerLinkPreview.isLoading || composerLinkPreview.preview),
  )
  const hasComposerHead = Boolean(
    replyingTo ||
      showComposerLinkPreview ||
      recordedMediaUrl ||
      recordingKind ||
      recordingError ||
      locationError ||
      locationState.status !== 'idle' ||
      attachmentError ||
      isMessageTooLong ||
      isBlocked ||
      isSendRestrictedByGroup ||
      mentionSuggestions.length > 0,
  )
  const composerStatusError =
    messageLengthError ||
    recordingError ||
    locationError ||
    attachmentError ||
    (isBlocked
      ? t('blockedUser')
      : isSendRestrictedByGroup
        ? t('onlyAdminsCanSendNotice', { defaultValue: 'Nhóm này chỉ cho phép Quản trị viên gửi tin nhắn.' })
        : '')

  return (
      <form
        className={`composer${isComposerDisabled ? ' is-disabled' : ''}${isSecretConversation ? ' is-secret' : ''}${isMessageTooLong ? ' is-over-limit' : ''}`}
        data-tour="chat-message-input"
        onSubmit={(event) => {
          if (isMessageTooLong) {
            event.preventDefault()
            return
          }
          if (localDraftRef.current !== lastSyncedDraftRef.current) {
            flushSync(() => {
              syncDraftToParent(localDraftRef.current)
            })
          }
          onSubmit(event)
        }}
      >
        {hasComposerHead ? (
          <div className="composer-head">
            {showComposerLinkPreview && composerLinkPreview?.firstUrl ? (
              <LinkPreview
                url={composerLinkPreview.firstUrl}
                initialData={composerLinkPreview.preview}
                forceLoading={composerLinkPreview.isLoading && !composerLinkPreview.preview}
                variant="composer"
                onDismiss={composerLinkPreview.dismiss}
              />
            ) : null}
            {replyingTo ? (
              <div className="composer-reply-preview">
                <Reply size={16} />
                <span>
                  <strong>{t('replyingTo', { name: getReplyAuthorLabel(replyingTo) })}</strong>
                  <small>{getReplyText(replyingTo)}</small>
                </span>
                <button aria-label={t('cancelReplyTitle')} onClick={onCancelReply} title={t('cancelReplyTitle')} type="button">
                  <X size={16} />
                </button>
              </div>
            ) : null}
            <LocationShareBar
              state={locationState}
              onRetry={handleShareLocation}
              onCancel={handleCancelLocationShare}
              onConfirmSend={handleConfirmSendLocation}
            />
            {recordedMediaUrl ? (
              <div className="voice-preview">
                {recordedMediaKind === 'video' ? <Video size={16} /> : <Mic size={16} />}
                {recordedMediaKind === 'video' ? (
                  <video controls src={recordedMediaUrl} />
                ) : (
                  <audio controls src={recordedMediaUrl} />
                )}
                <button aria-label={t('cancelRecordingTitle')} onClick={clearRecordedMedia} title={t('cancelRecordingTitle')} type="button">
                  <X size={16} />
                </button>
                <button
                  aria-label={t('sendVoiceTitle')}
                  disabled={isUploadingAttachment}
                  onClick={sendRecordedMedia}
                  title={t('sendVoiceTitle')}
                  type="button"
                >
                  <Send size={16} />
                </button>
              </div>
            ) : null}
            {recordingKind ? (
              <div className={`recording-status${recordingKind === 'video' ? ' is-video' : ''}`}>
                <div className="recording-status__info">
                  {recordingKind === 'video' ? (
                    <video
                      ref={videoPreviewRef}
                      autoPlay
                      muted
                      playsInline
                      className="recording-live-video-preview"
                    />
                  ) : null}
                  <div className="recording-status__meta">
                    <span className="recording-status__dot" aria-hidden="true" />
                    <div className="recording-status__text">
                      <strong>
                        {recordingKind === 'video'
                          ? t('recordingVideoLabel', { defaultValue: 'Đang quay video' })
                          : t('recordingAudioLabel', { defaultValue: 'Đang ghi âm' })}
                      </strong>
                      <span className="recording-status__timer">
                        {formatRecordingDuration(recordingDuration)}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="recording-status__actions">
                  <button
                    className="recording-status__stop-btn"
                    onClick={stopMediaRecording}
                    title={t('stopRecordingTitle')}
                    type="button"
                  >
                    <Square size={14} />
                    <span>{t('stopRecordingBtn', { defaultValue: 'Dừng' })}</span>
                  </button>
                  <button
                    aria-label={t('recordingCancelTitle')}
                    className="recording-status__cancel-btn"
                    onClick={cancelMediaRecording}
                    title={t('recordingCancelTitle')}
                    type="button"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
            ) : null}
            {composerStatusError ? (
              <div className="composer-error" role="status">
                <AlertCircle size={14} aria-hidden="true" />
                <span>{composerStatusError}</span>
              </div>
            ) : null}
            {mentionSuggestions.length > 0 ? (
              <div className="mention-suggestions">
                {mentionSuggestions.map((member) => (
                  <button
                    key={member.id}
                    onClick={() => insertMention(member.handle || member.nickname || member.fullName)}
                    type="button"
                  >
                    {member.avatarUrl ? <img alt="" src={member.avatarUrl} loading="lazy" decoding="async" /> : <span />}
                    <strong>{member.handle ? `@${member.handle}` : member.nickname || member.fullName}</strong>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="composer-body">
          <div className={`composer-dock${isTyping ? ' is-typing' : ''}`}>
            <label
              className={isSecretConversation ? 'icon-button attachment-picker is-disabled' : 'icon-button attachment-picker'}
              title={secretRestrictionHint || t('sendImageTitle')}
            >
              <Image size={19} aria-hidden="true" />
              <input
                aria-label={t('attachImageAria', { defaultValue: 'Đính kèm ảnh' })}
                accept={IMAGE_ACCEPT_ATTR}
                disabled={isMediaDisabled}
                multiple
                onChange={(event) => {
                  const files = event.target.files
                  if (files && files.length > 0) {
                    if (addFilesToPendingAttachments) {
                      void addFilesToPendingAttachments(files, 'image')
                    } else {
                      handleAttachmentChange(event)
                    }
                  }
                  event.target.value = ''
                }}
                type="file"
              />
            </label>
            <label
              className={isSecretConversation ? 'icon-button attachment-picker is-disabled' : 'icon-button attachment-picker'}
              title={secretRestrictionHint || t('sendFileTitle', { defaultValue: 'Đính kèm tệp (PDF, Office, TXT, ZIP, âm thanh, video)' })}
            >
              <Paperclip size={18} aria-hidden="true" />
              <input
                aria-label={t('attachFileAria')}
                accept={FILE_ACCEPT_ATTR}
                disabled={isMediaDisabled}
                multiple
                onChange={(event) => {
                  const files = event.target.files
                  if (files && files.length > 0) {
                    if (addFilesToPendingAttachments) {
                      void addFilesToPendingAttachments(files, 'file')
                    } else {
                      handleAttachmentChange(event)
                    }
                  }
                  event.target.value = ''
                }}
                type="file"
              />
            </label>
            <label className={`composer-input${useCustomCaret ? ' has-smooth-caret' : ''}`}>
              <textarea
                ref={textareaRef}
                aria-label={t('messageInputAria')}
                disabled={isComposerDisabled}
                onChange={(event) => {
                  const nextVal = event.target.value
                  localDraftRef.current = nextVal
                  setLocalDraft(nextVal)
                  const shouldSyncImmediately =
                    nextVal.length === 0 ||
                    lastSyncedDraftRef.current.length === 0 ||
                    nextVal.includes('@') ||
                    /https?:\/\//i.test(nextVal)
                  if (shouldSyncImmediately) {
                    syncDraftToParent(nextVal)
                  } else {
                    if (draftSyncTimerRef.current !== null) {
                      window.clearTimeout(draftSyncTimerRef.current)
                    }
                    draftSyncTimerRef.current = window.setTimeout(() => {
                      syncDraftToParent(localDraftRef.current)
                    }, 180)
                  }
                  const el = event.target
                  if (resizeRafRef.current !== null) {
                    window.cancelAnimationFrame(resizeRafRef.current)
                  }
                  resizeRafRef.current = window.requestAnimationFrame(() => {
                    resizeRafRef.current = null
                    el.style.height = 'auto'
                    el.style.height = `${Math.min(el.scrollHeight, 128)}px`
                    scheduleMeasure()
                  })
                }}
                onBlur={() => {
                  syncDraftToParent(localDraftRef.current)
                }}
                onPaste={(event) => {
                  if (isComposerDisabled || isUploadingAttachment) return
                  const items = event.clipboardData?.items
                  if (!items) return
                  const pastedFiles: File[] = []
                  for (let i = 0; i < items.length; i += 1) {
                    const item = items[i]
                    if (item.kind === 'file') {
                      const file = item.getAsFile()
                      if (file) pastedFiles.push(file)
                    }
                  }
                  if (pastedFiles.length > 0 && addFilesToPendingAttachments) {
                    event.preventDefault()
                    addFilesToPendingAttachments(pastedFiles)
                  }
                }}
                onFocus={() => {
                  setIsComposerEmojiOpen(false)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    if (localDraftRef.current.trim() && !isComposerDisabled && !isUploadingAttachment && !isMessageTooLong) {
                      if (localDraftRef.current !== lastSyncedDraftRef.current) {
                        flushSync(() => {
                          syncDraftToParent(localDraftRef.current)
                        })
                      }
                      event.currentTarget.form?.requestSubmit()
                      event.currentTarget.style.height = 'auto'
                    }
                  }
                  if (event.key === 'Escape') {
                    setIsComposerEmojiOpen(false)
                    setIsStickerPickerOpen(false)
                    setIsMoreActionsOpen(false)
                  }
                }}
                placeholder={
                  isBlocked
                    ? t('blockedPlaceholder')
                    : isSendRestrictedByGroup
                      ? t('onlyAdminsCanSendPlaceholder', { defaultValue: 'Chỉ Quản trị viên mới có thể nhắn tin...' })
                      : t('messagePlaceholder', { name: activeConversation.name })
                }
                rows={1}
                value={localDraft}
              />
              {useCustomCaret ? (
                <span
                  aria-hidden="true"
                  className={`composer-smooth-caret${isTyping ? ' is-typing' : ''}${hasPlacedOnce ? ' is-animated' : ''}`}
                  style={{
                    height: `${caretCoords.height}px`,
                    transform: `translate3d(${caretCoords.x}px, ${caretCoords.y}px, 0)`,
                  }}
                />
              ) : null}
            </label>
            <div className="composer-dock-tools">
              <span
                className="composer-emoji-wrap"
                ref={emojiWrapRef}
                onBlur={(e) => {
                  if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) {
                    setIsComposerEmojiOpen(false)
                  }
                }}
              >
                <button
                  className={isComposerEmojiOpen ? 'icon-button composer-extra is-active' : 'icon-button composer-extra'}
                  disabled={isComposerDisabled || isUploadingAttachment}
                  onClick={() => {
                    closeSecondaryPickers()
                    setIsMoreActionsOpen(false)
                    setIsComposerEmojiOpen((current) => !current)
                  }}
                  aria-label={t('emojiTitle')}
                  title={t('emojiTitle')}
                  type="button"
                >
                  <Smile size={19} />
                </button>
                {isComposerEmojiOpen ? (
                  <span className="composer-emoji-picker" data-chat-dropdown-scroll="true">
                    <Suspense fallback={<span className="composer-emoji-loading">{t('loadingTxtShort')}</span>}>
                      <EmojiPicker
                        emojiStyle={'native' as EmojiStyle}
                        height={360}
                        lazyLoadEmojis
                        onEmojiClick={(emojiData) => {
                          const el = textareaRef.current
                          const start = el?.selectionStart ?? draft.length
                          const end = el?.selectionEnd ?? draft.length
                          handleSendComposerEmoji(emojiData, start, end)
                          window.requestAnimationFrame(() => {
                            if (el) {
                              el.focus()
                              const nextPos = start + emojiData.emoji.length
                              el.setSelectionRange(nextPos, nextPos)
                            }
                          })
                        }}
                        previewConfig={{ showPreview: false }}
                        searchPlaceHolder={t('emojiSearchPlaceholder')}
                        skinTonesDisabled
                        theme={appTheme as Theme}
                        width={typeof window !== 'undefined' ? Math.min(320, window.innerWidth - 24) : 320}
                      />
                    </Suspense>
                  </span>
                ) : null}
              </span>
              {recordingKind ? (
                <button
                  aria-label={t('stopRecordingTitle')}
                  className="icon-button composer-extra voice-record-button is-recording"
                  onClick={stopMediaRecording}
                  title={t('stopRecordingTitle')}
                  type="button"
                >
                  <Square size={17} />
                </button>
              ) : (
                <button
                  aria-label={secretRestrictionHint || t('recordAudioTitle')}
                  className="icon-button composer-extra voice-record-button composer-primary-audio"
                  disabled={isMediaDisabled}
                  onClick={() => startMediaRecording('audio')}
                  title={secretRestrictionHint || t('recordAudioTitle')}
                  type="button"
                >
                  <Mic size={19} />
                </button>
              )}
              {!recordingKind ? (
                <span className="composer-more-wrap" ref={moreWrapRef}>
                  <button
                    aria-label={t('moreActionsTitle')}
                    className={isMoreActionsOpen ? 'icon-button composer-extra is-active' : 'icon-button composer-extra'}
                    disabled={isBlocked || isUploadingAttachment}
                    onClick={() => {
                      setIsComposerEmojiOpen(false)
                      setIsMoreActionsOpen((current) => !current)
                    }}
                    title={t('moreActionsTitle')}
                    type="button"
                  >
                    <MoreHorizontal size={19} />
                  </button>
                  {isMoreActionsOpen ? (
                    <span className="composer-more-menu" data-chat-dropdown-scroll="true">
                      <span className="composer-more-actions">
                        <button
                          className={isGifPickerOpen ? 'is-active' : ''}
                          disabled={isMediaDisabled}
                          onClick={() => {
                            setIsStickerPickerOpen(false)
                            setIsGifPickerOpen((current) => !current)
                          }}
                          title={secretRestrictionHint}
                          type="button"
                        >
                          <Film size={17} />
                          <span>GIF</span>
                        </button>
                        <button
                          className={isStickerPickerOpen ? 'is-active' : ''}
                          disabled={isMediaDisabled}
                          onClick={() => {
                            setIsGifPickerOpen(false)
                            setIsStickerPickerOpen((current) => !current)
                          }}
                          title={secretRestrictionHint}
                          type="button"
                        >
                          <Smile size={17} />
                          <span>{t('stickerTitle')}</span>
                        </button>
                        <button
                          className={isSharingLocation ? 'is-active' : ''}
                          disabled={isMediaDisabled || isSharingLocation}
                          onClick={() => {
                            closeSecondaryPickers()
                            setIsMoreActionsOpen(false)
                            handleShareLocation()
                          }}
                          title={secretRestrictionHint}
                          type="button"
                        >
                          {isSharingLocation ? <Loader2 size={17} className="spin" /> : <MapPin size={17} />}
                          <span>{t('shareLocationTitle')}</span>
                        </button>
                        <button
                          disabled={isMediaDisabled}
                          onClick={() => {
                            closeSecondaryPickers()
                            setIsMoreActionsOpen(false)
                            startMediaRecording('audio')
                          }}
                          title={secretRestrictionHint}
                          type="button"
                        >
                          <Mic size={17} />
                          <span>{t('recordAudioTitle')}</span>
                        </button>
                        <button
                          disabled={isMediaDisabled}
                          onClick={() => {
                            closeSecondaryPickers()
                            setIsMoreActionsOpen(false)
                            startMediaRecording('video')
                          }}
                          title={secretRestrictionHint}
                          type="button"
                        >
                          <Video size={17} />
                          <span>{t('recordVideoTitle')}</span>
                        </button>
                        <button
                          disabled={isMediaDisabled}
                          onClick={() => {
                            closeSecondaryPickers()
                            setIsMoreActionsOpen(false)
                            setIsPollModalOpen(true)
                          }}
                          title={secretRestrictionHint}
                          type="button"
                        >
                          <PieChart size={17} />
                          <span>{t('createPollTitle')}</span>
                        </button>
                      </span>

                      {isGifPickerOpen ? (
                        <span className="composer-gif-picker" data-chat-dropdown-scroll="true">
                          <label className="gif-search-field">
                            <Search size={16} />
                            <input
                              aria-label={t('gifSearchAria')}
                              onChange={(event) => setGifQuery(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault()
                                }
                              }}
                              placeholder={t('gifSearchPlaceholder')}
                              type="search"
                              value={gifQuery}
                            />
                          </label>
                          {gifError ? <span className="gif-picker-message">{gifError}</span> : null}
                          {isLoadingGifs ? (
                            <span className="gif-picker-message">
                              <Loader2 size={16} />
                              {t('gifLoading')}
                            </span>
                          ) : null}
                          {!isLoadingGifs && !gifError && gifResults.length === 0 ? (
                            <span className="gif-picker-message">{t('gifNoResults')}</span>
                          ) : null}
                          <span className="gif-result-grid">
                            {gifResults.map((gif) => (
                              <button
                                disabled={isUploadingAttachment}
                                key={gif.id}
                                onClick={() => {
                                  void handleSendGif(gif)
                                  setIsMoreActionsOpen(false)
                                }}
                                title={gif.title}
                                type="button"
                              >
                                <img alt={gif.title} decoding="async" loading="lazy" src={gif.previewUrl} />
                              </button>
                            ))}
                          </span>
                        </span>
                      ) : null}

                      {isStickerPickerOpen ? (
                        <span className="composer-sticker-picker" data-chat-dropdown-scroll="true">
                          <div className="sticker-packs-header">
                            {stickerPacks.map(pack => (
                              <img key={pack.id} src={pack.icon} alt={pack.name} className="sticker-pack-icon" title={pack.name} loading="lazy" decoding="async" />
                            ))}
                          </div>
                          <div className="sticker-packs-body">
                            {stickerPacks.map(pack => (
                              <div key={pack.id} className="sticker-pack-group">
                                <div className="sticker-pack-title">{pack.name}</div>
                                <div className="sticker-grid">
                                  {pack.stickers.map(sticker => (
                                    <button
                                      key={sticker.id}
                                      type="button"
                                      aria-label={pack.name}
                                      style={{ background: 'transparent', border: 'none', padding: 0, cursor: 'pointer' }}
                                      onClick={() => {
                                        if (onSendSticker) onSendSticker(sticker.url)
                                        setIsStickerPickerOpen(false)
                                        setIsMoreActionsOpen(false)
                                      }}
                                    >
                                      <img
                                        src={sticker.url}
                                        alt=""
                                        className="sticker-item"
                                        loading="lazy"
                                        decoding="async"
                                      />
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </div>
          </div>

          {!localDraft.trim() ? (
            <button
              aria-label={t('quickSendTitle')}
              className={`quick-emoji-button composer-cta-btn ${isHoldingEmoji ? 'is-holding' : ''}`}
              disabled={isBlocked || isUploadingAttachment}
              type="button"
              title={t('quickSendTitle')}
              onPointerDown={handleQuickEmojiPointerDown}
              onPointerUp={handleQuickEmojiPointerUp}
              onPointerCancel={handleQuickEmojiPointerCancel}
              onPointerLeave={handleQuickEmojiPointerCancel}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSendQuickEmoji?.(quickEmoji)
                }
              }}
              onContextMenu={e => e.preventDefault()}
            >
              <span className="quick-emoji-icon">
                {isDefaultLikeEmoji(quickEmoji) ? (
                  <LikeIcon size={22} variant="composer" />
                ) : (
                  quickEmoji
                )}
              </span>
            </button>
          ) : (
            <button
              className="send-button composer-cta-btn"
              disabled={isBlocked || isUploadingAttachment || isMessageTooLong}
              title={isMessageTooLong ? messageLengthError : t('sendTitle')}
              type="submit"
            >
              <Send size={18} />
            </button>
          )}
        </div>

        {isSecretConversation ? (
          <div className="composer-tail">
            <span className="composer-tail-hint">
              <Lock size={11} aria-hidden="true" />
              <span>{t('detailFooterSecretHint', { defaultValue: 'Mã hóa đầu cuối trên thiết bị' })}</span>
            </span>
          </div>
        ) : null}
      </form>
  )
}
