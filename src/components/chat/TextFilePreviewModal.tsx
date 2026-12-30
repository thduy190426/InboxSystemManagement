import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, Download, FileCode2, FileSpreadsheet, FileText, Loader2, RefreshCw, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MessageAttachment } from '../../types'
import {
  MAX_TEXT_PREVIEW_BYTES,
  getTextPreviewMeta,
} from '../../utils/textFilePreview'
import { getDocumentPreviewMeta } from '../../utils/documentPreview'
import { toSafeUrl } from '../../utils/urlExtract'
import { handlePreventAssetDragStart } from '../../utils/preventAssetDrag'
import { recordAttachmentLocal } from '../../hooks/chat/useLocalAttachmentStatus'
import { TextPreviewContent } from './TextPreviewContent'

type TextFilePreviewModalProps = {
  attachment: MessageAttachment
  onClose: () => void
}

async function fetchTextSnippet(
  url: string,
  signal: AbortSignal,
): Promise<{ text: string; truncated: boolean }> {
  const response = await fetch(url, { signal })
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }

  const contentLength = Number(response.headers.get('content-length') || '0')
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let totalBytes = 0
    let truncated = false

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue

        const remaining = MAX_TEXT_PREVIEW_BYTES - totalBytes
        if (value.byteLength > remaining) {
          chunks.push(value.subarray(0, remaining))
          totalBytes += remaining
          truncated = true
          await reader.cancel().catch(() => undefined)
          break
        }
        chunks.push(value)
        totalBytes += value.byteLength
      }
    } finally {
      reader.releaseLock()
    }

    const merged = new Uint8Array(totalBytes)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }
    const decoder = new TextDecoder('utf-8', { fatal: false })
    return {
      text: decoder.decode(merged),
      truncated: truncated || (contentLength > MAX_TEXT_PREVIEW_BYTES),
    }
  }

  const fullText = await response.text()
  if (fullText.length > MAX_TEXT_PREVIEW_BYTES) {
    return {
      text: fullText.slice(0, MAX_TEXT_PREVIEW_BYTES),
      truncated: true,
    }
  }
  return { text: fullText, truncated: false }
}

function TextFormatIcon({ kind }: { kind: 'markdown' | 'json' | 'csv' | 'text' }) {
  if (kind === 'csv') return <FileSpreadsheet size={13} aria-hidden="true" />
  if (kind === 'json' || kind === 'markdown') return <FileCode2 size={13} aria-hidden="true" />
  return <FileText size={13} aria-hidden="true" />
}

export function TextFilePreviewModal({ attachment, onClose }: TextFilePreviewModalProps) {
  const { t } = useTranslation('panels')
  const meta = getTextPreviewMeta(attachment.name, attachment.mimeType) ?? {
    kind: 'text' as const,
    badge: 'TXT',
  }
  const safeUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true })
  const [content, setContent] = useState('')
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [retrySeq, setRetrySeq] = useState(0)
  const [isClosing, setIsClosing] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

  const handleRequestClose = useCallback(() => {
    if (isClosing) return
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReducedMotion) {
      onClose()
      return
    }
    setIsClosing(true)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      onClose()
    }, 150)
  }, [isClosing, onClose])

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [])

  const loadContent = useCallback((signal: AbortSignal) => {
    if (!safeUrl) {
      setErrorMessage(t('previewLoadError', { defaultValue: 'Không thể tải nội dung tệp để xem trước.' }))
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorMessage('')
    fetchTextSnippet(safeUrl, signal)
      .then((result) => {
        if (signal.aborted) return
        setContent(result.text)
        setTruncated(result.truncated)
      })
      .catch(() => {
        if (signal.aborted) return
        setErrorMessage(t('previewLoadError', { defaultValue: 'Không thể tải nội dung tệp để xem trước.' }))
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false)
      })
  }, [safeUrl, t])

  useEffect(() => {
    const controller = new AbortController()
    loadContent(controller.signal)
    return () => controller.abort()
  }, [loadContent, retrySeq])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        handleRequestClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleRequestClose])

  if (typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <div
      className={`text-preview-modal-backdrop${isClosing ? ' is-closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={attachment.name}
      onDragStartCapture={handlePreventAssetDragStart}
      onClick={handleRequestClose}
    >
      <div
        className={`text-preview-modal-card${isClosing ? ' is-closing' : ''}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="text-preview-modal-header">
          <div className="text-preview-modal-title-group">
            <span className={`text-file-ext-badge is-with-icon is-${meta.kind}`}>
              <TextFormatIcon kind={meta.kind} />
              <span>{meta.badge}</span>
            </span>
            <div className="text-preview-modal-copy">
              <strong title={attachment.name}>{attachment.name}</strong>
              <small title={attachment.meta || attachment.mimeType}>
                {attachment.meta || attachment.mimeType}
              </small>
            </div>
          </div>

          <div className="text-preview-modal-actions">
            {safeUrl ? (
              <a
                className="text-preview-download-btn"
                href={safeUrl}
                download={attachment.name}
                onClick={() => recordAttachmentLocal(attachment, 'downloaded')}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t('downloadBtn')}
                title={t('downloadBtn')}
              >
                <Download size={15} aria-hidden="true" />
                <span>{t('downloadBtn')}</span>
              </a>
            ) : null}
            <button
              type="button"
              className="text-preview-close-btn"
              onClick={handleRequestClose}
              aria-label={t('closePreviewBtn', { defaultValue: 'Đóng xem trước' })}
              title={t('closePreviewBtn', { defaultValue: 'Đóng xem trước' })}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="text-preview-modal-content">
          {loading ? (
            <div className="text-preview-state" role="status" aria-live="polite">
              <Loader2 size={24} className="spin" aria-hidden="true" />
              <span>{t('previewLoading', { defaultValue: 'Đang tải nội dung tệp' })}</span>
            </div>
          ) : errorMessage ? (
            <div className="text-preview-state is-error">
              <AlertCircle size={24} aria-hidden="true" />
              <span>{errorMessage}</span>
              <div className="text-preview-state-actions">
                <button
                  type="button"
                  className="text-preview-retry-btn"
                  onClick={() => setRetrySeq((s) => s + 1)}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>{t('previewRetryBtn', { defaultValue: 'Thử lại' })}</span>
                </button>
                {safeUrl ? (
                  <a
                    className="doc-preview-primary-btn"
                    href={safeUrl}
                    download={attachment.name}
                    onClick={() => recordAttachmentLocal(attachment, 'downloaded')}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Download size={15} aria-hidden="true" />
                    <span>{t('previewDownloadToView', { defaultValue: 'Tải xuống để xem' })}</span>
                  </a>
                ) : null}
              </div>
            </div>
          ) : (
            <TextPreviewContent
              text={content}
              kind={meta.kind}
              truncated={truncated}
              surface="modal"
            />
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function FileExtensionIconBadge({
  fileName,
  mimeType,
}: {
  fileName?: string
  mimeType?: string
}) {
  const textMeta = getTextPreviewMeta(fileName, mimeType)
  if (textMeta) {
    return <span className={`text-file-ext-badge is-compact is-${textMeta.kind}`}>{textMeta.badge}</span>
  }
  const docMeta = getDocumentPreviewMeta(fileName, mimeType)
  if (docMeta) {
    return <span className={`text-file-ext-badge is-compact is-${docMeta.kind}`}>{docMeta.badge}</span>
  }
  return <FileText size={17} />
}
