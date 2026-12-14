import type { ChangeEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { TFunction } from 'i18next'
import type { PendingAttachment } from '../../components/panels/AttachmentPreviewOverlay'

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

interface UseAttachmentDraftsProps {
  conversationId: string
  conversationType?: string
  maxAttachmentBytes: number
  isFileBlocked: (fileName: string) => boolean
  onUploadAttachment: (
    file: File,
    options?: {
      caption?: string
      viewOnce?: boolean
      signal?: AbortSignal
      onProgress?: (percent: number) => void
    },
  ) => Promise<void> | void
  t: TFunction
}

export function rotateImageFile(file: File, rotation: number): Promise<File> {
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

export function useAttachmentDrafts({
  conversationId,
  conversationType,
  maxAttachmentBytes,
  isFileBlocked,
  onUploadAttachment,
  t,
}: UseAttachmentDraftsProps) {
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([])
  const [attachmentError, setAttachmentError] = useState('')
  const pendingAttachmentsRef = useRef<PendingAttachment[]>(pendingAttachments)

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

  useEffect(() => {
    setAttachmentError('')
    setPendingAttachments((prev) => {
      prev.forEach((att) => {
        if (att.url?.startsWith('blob:')) URL.revokeObjectURL(att.url)
      })
      return []
    })
  }, [conversationId])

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

  function addFilesToPendingAttachments(files: FileList | File[]) {
    if (conversationType === 'secret') {
      setAttachmentError(
        t('secretChatTextOnly', { defaultValue: 'Trò chuyện bí mật hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối.' }),
      )
      return
    }

    const fileArray = Array.from(files)
    if (fileArray.length === 0) {
      return
    }

    const validFiles: File[] = []
    let hasInvalidFiles = false

    for (const file of fileArray) {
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

    const newAttachments = validFiles.map((file) => {
      const type = file.type.startsWith('image/')
        ? 'image'
        : file.type.startsWith('video/')
          ? 'video'
          : file.type.startsWith('audio/')
            ? 'audio'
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

    setPendingAttachments((current) => [...current, ...newAttachments])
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

  async function handleSendPendingAttachments(options?: {
    caption?: string
    signal?: AbortSignal
    onProgress?: (index: number, percent: number) => void
  }) {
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
      const captionToUse =
        attachment.caption?.trim() || (index === 0 ? options?.caption?.trim() : '') || undefined
      await onUploadAttachment(fileToUpload, {
        caption: captionToUse,
        viewOnce: attachment.viewOnce,
        signal: options?.signal,
        onProgress: (percent) => options?.onProgress?.(index, percent),
      })
    }
    clearPendingAttachments()
  }

  function handleUpdatePendingAttachment(id: string, updates: Partial<PendingAttachment>) {
    setPendingAttachments((current) =>
      current.map((att) => {
        if (att.id !== id) return att
        if (updates.url && att.url && updates.url !== att.url && att.url.startsWith('blob:')) {
          URL.revokeObjectURL(att.url)
        }
        return { ...att, ...updates }
      }),
    )
  }

  function handleRemovePendingAttachment(id: string) {
    setPendingAttachments((current) => {
      const removed = current.find((att) => att.id === id)
      if (removed?.url?.startsWith('blob:')) {
        URL.revokeObjectURL(removed.url)
      }
      return current.filter((att) => att.id !== id)
    })
  }

  return {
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
  }
}
