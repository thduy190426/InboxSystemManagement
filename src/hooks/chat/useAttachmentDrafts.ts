import type { ChangeEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import type { TFunction } from 'i18next'
import type { PendingAttachment } from '../../components/panels/AttachmentPreviewOverlay'
import {
  validateAttachmentFileStrict,
  validateAttachmentMetadata,
  type AttachmentPickerMode,
  type AttachmentValidationErrorCode,
} from '../../utils/attachmentValidation'

function getAttachmentErrorMessage(code: AttachmentValidationErrorCode, maxMb: number, t: TFunction): string {
  switch (code) {
    case 'empty':
      return t('fileEmptyErr', { defaultValue: 'Không thể gửi tệp rỗng!' })
    case 'too_large':
      return t('fileSizeErr', { defaultValue: `Tệp vượt quá giới hạn dung lượng (${maxMb}MB)!` })
    case 'image_only':
      return t('fileImageOnlyErr', {
        defaultValue: 'Nút này chỉ hỗ trợ tệp hình ảnh (JPG, PNG, GIF, WEBP, AVIF)!',
      })
    case 'file_mode_no_image':
      return t('fileNoImageInFileBtnErr', {
        defaultValue: 'Vui lòng dùng nút ảnh để gửi hình ảnh!',
      })
    case 'dangerous_name':
    case 'dangerous_ext':
    case 'dangerous_content':
    case 'blocked_policy':
      return t('fileDangerousErr', {
        defaultValue: 'Đã chặn vì lý do bảo mật: phát hiện tệp thực thi, mã độc hoặc định dạng nguy hiểm!',
      })
    case 'dangerous_archive_entry':
      return t('fileDangerousArchiveErr', {
        defaultValue: 'Đã chặn vì lý do bảo mật: tệp nén ZIP chứa tệp thực thi hoặc định dạng nguy hiểm!',
      })
    case 'mime_mismatch':
    case 'invalid_signature':
      return t('fileSignatureMismatchErr', {
        defaultValue: 'Nội dung tệp không khớp với định dạng khai báo!',
      })
    case 'unsupported_type':
      return t('fileUnsupportedErr', {
        defaultValue:
          'Định dạng tệp không được hỗ trợ! Chỉ chấp nhận: PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, TXT, CSV, ZIP, RAR, âm thanh, video hoặc ảnh.',
      })
  }
}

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

  function isSupportedAttachment(file: File, mode: AttachmentPickerMode = 'any') {
    return validateAttachmentMetadata(file, {
      mode,
      maxBytes: maxAttachmentBytes,
      isFileBlocked,
    }).ok
  }

  async function addFilesToPendingAttachments(
    files: FileList | File[],
    mode: AttachmentPickerMode = 'any',
  ) {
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

    const maxMb = Math.max(1, Math.round(maxAttachmentBytes / (1024 * 1024)))
    const validEntries: Array<{ file: File; kind: 'image' | 'video' | 'audio' | 'file' }> = []
    let firstErrorCode: AttachmentValidationErrorCode | null = null

    for (const file of fileArray) {
      const result = await validateAttachmentFileStrict(file, {
        mode,
        maxBytes: maxAttachmentBytes,
        isFileBlocked,
      })
      if (result.ok) {
        validEntries.push({ file, kind: result.kind })
      } else if (!firstErrorCode) {
        firstErrorCode = result.code
      }
    }

    if (validEntries.length === 0) {
      setAttachmentError(
        firstErrorCode
          ? getAttachmentErrorMessage(firstErrorCode, maxMb, t)
          : t('fileTypeErr'),
      )
      return
    }

    if (firstErrorCode) {
      setAttachmentError(getAttachmentErrorMessage(firstErrorCode, maxMb, t))
    } else {
      setAttachmentError('')
    }

    const newAttachments = validEntries.map(({ file, kind }) => {
      return {
        id: `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
        file,
        url: URL.createObjectURL(file),
        type: kind,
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
      void addFilesToPendingAttachments(files, 'any')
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
