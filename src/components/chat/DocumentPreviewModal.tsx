import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  AlertTriangle,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FileWarning,
  ImageOff,
  Info,
  Loader2,
  Lock,
  MonitorOff,
  Presentation,
  RefreshCw,
  Sheet,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { MessageAttachment } from '../../types'
import {
  DocumentPreviewError,
  columnIndexToLabel,
  detectDocumentPreviewSupport,
  fetchBoundedDocumentBytes,
  getDocumentMaxPreviewBytes,
  getDocumentPreviewMeta,
  hasPdfMagicHeader,
  isOle2CompoundHeader,
  parseDocxPreview,
  parsePptxPreview,
  parseXlsxPreview,
  type DocumentLoadErrorCode,
  type DocumentPreviewMeta,
  type DocumentSupportReason,
  type DocxBlock,
  type DocxPreviewData,
  type DocxRun,
  type PptxPreviewData,
  type XlsxPreviewData,
} from '../../utils/documentPreview'
import { toSafeUrl } from '../../utils/urlExtract'
import { handlePreventAssetDragStart } from '../../utils/preventAssetDrag'
import { recordAttachmentLocal } from '../../hooks/chat/useLocalAttachmentStatus'
import { getAccessToken } from '../../services/storage/authStorage'

type ParsedDocumentState =
  | { kind: 'pdf'; blobUrl: string }
  | DocxPreviewData
  | XlsxPreviewData
  | PptxPreviewData

type DocumentPreviewBodyProps = {
  meta: DocumentPreviewMeta
  fileName: string
  file?: File
  safeUrl?: string | null
  sizeBytes?: number
  surface: 'modal' | 'overlay'
  onDownload?: () => void
  attachmentForTracking?: MessageAttachment
}

export function DocumentFormatIcon({ kind, size = 14 }: { kind: DocumentPreviewMeta['kind']; size?: number }) {
  if (kind === 'xlsx') return <FileSpreadsheet size={size} aria-hidden="true" />
  if (kind === 'pptx') return <Presentation size={size} aria-hidden="true" />
  if (kind === 'legacy-office') return <FileWarning size={size} aria-hidden="true" />
  return <FileText size={size} aria-hidden="true" />
}

function renderDocxRuns(runs: DocxRun[], keyPrefix: string) {
  return runs.map((run, idx) => {
    const key = `${keyPrefix}-${idx}`
    let node: React.ReactNode = run.text
    if (run.bold) node = <strong>{node}</strong>
    if (run.italic) node = <em>{node}</em>
    if (run.underline) node = <u>{node}</u>
    return <span key={key}>{node}</span>
  })
}

function renderDocxBlock(block: DocxBlock, index: number) {
  if (block.type === 'heading') {
    const content = renderDocxRuns(block.runs, `dh-${index}`)
    if (block.level === 1) return <h1 key={`db-${index}`}>{content}</h1>
    if (block.level === 2) return <h2 key={`db-${index}`}>{content}</h2>
    if (block.level === 3) return <h3 key={`db-${index}`}>{content}</h3>
    return <h4 key={`db-${index}`}>{content}</h4>
  }

  if (block.type === 'table') {
    return (
      <div className="doc-preview-table-wrap" key={`db-${index}`}>
        <table className="doc-preview-table">
          <tbody>
            {block.rows.map((row, rIdx) => (
              <tr key={`dr-${index}-${rIdx}`}>
                {row.map((cell, cIdx) => {
                  const CellTag = rIdx === 0 ? 'th' : 'td'
                  return <CellTag key={`dc-${index}-${rIdx}-${cIdx}`}>{cell}</CellTag>
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <p
      key={`db-${index}`}
      className={block.isListItem ? 'doc-preview-list-item' : undefined}
    >
      {renderDocxRuns(block.runs, `dp-${index}`)}
    </p>
  )
}

function getUnsupportedReasonCopy(
  reason: DocumentSupportReason | undefined,
  t: ReturnType<typeof useTranslation>['t'],
) {
  switch (reason) {
    case 'mobile_pdf_limited':
      return t('previewPdfMobileUnsupportedDesc', {
        defaultValue:
          'Trình duyệt trên thiết bị di động này chưa hỗ trợ xem PDF nhiều trang trực tiếp trong khung. Vui lòng tải xuống hoặc mở bằng ứng dụng đọc PDF trên máy.',
      })
    case 'no_pdf_viewer':
      return t('previewPdfUnsupportedDesc', {
        defaultValue:
          'Trình duyệt hiện tại không tích hợp trình xem PDF trực tiếp. Vui lòng tải xuống tệp để xem đầy đủ nội dung.',
      })
    case 'no_ooxml_support':
      return t('previewOfficeUnsupportedDesc', {
        defaultValue:
          'Thiết bị hoặc trình duyệt này chưa hỗ trợ giải nén xem trước tài liệu Office trực tiếp. Vui lòng tải xuống tệp để mở bằng ứng dụng tương thích.',
      })
    default:
      return t('previewLegacyUnsupportedDesc', {
        defaultValue:
          'Định dạng Office đời cũ (.doc / .xls / .ppt) không hỗ trợ xem trước an toàn trên trình duyệt. Vui lòng tải xuống để mở trên thiết bị.',
      })
  }
}

export function DocumentPreviewBody({
  meta,
  fileName,
  file,
  safeUrl,
  sizeBytes,
  surface,
  onDownload,
  attachmentForTracking,
}: DocumentPreviewBodyProps) {
  const { t } = useTranslation('panels')
  const support = useMemo(() => detectDocumentPreviewSupport(meta.kind), [meta.kind])
  const maxBytes = getDocumentMaxPreviewBytes(meta.kind)

  const [loading, setLoading] = useState(true)
  const [errorCode, setErrorCode] = useState<DocumentLoadErrorCode | null>(null)
  const [parsed, setParsed] = useState<ParsedDocumentState | null>(null)
  const [activeSheetIndex, setActiveSheetIndex] = useState(0)
  const [retrySeq, setRetrySeq] = useState(0)
  const blobUrlRef = useRef<string | null>(null)

  const revokeBlobUrl = useCallback(() => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current)
      blobUrlRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => revokeBlobUrl()
  }, [revokeBlobUrl])

  useEffect(() => {
    setActiveSheetIndex(0)
  }, [fileName, file, safeUrl])

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    revokeBlobUrl()
    setParsed(null)
    setErrorCode(null)

    if (!support.supported) {
      setLoading(false)
      return () => {
        cancelled = true
        controller.abort()
      }
    }

    const declaredSize = file ? file.size : Number(sizeBytes || 0)
    if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
      setErrorCode('too_large')
      setLoading(false)
      return () => {
        cancelled = true
        controller.abort()
      }
    }

    async function run() {
      setLoading(true)
      try {
        let bytes: Uint8Array
        if (file) {
          const buf = await file.arrayBuffer()
          if (buf.byteLength > maxBytes) {
            throw new DocumentPreviewError('too_large')
          }
          bytes = new Uint8Array(buf)
        } else if (safeUrl) {
          let extraHeaders: Record<string, string> | undefined
          if (safeUrl.startsWith('/api/')) {
            const token = getAccessToken()
            if (token) {
              extraHeaders = { Authorization: `Bearer ${token}` }
            }
          }
          bytes = await fetchBoundedDocumentBytes(safeUrl, maxBytes, controller.signal, extraHeaders)
        } else {
          throw new DocumentPreviewError('invalid_url')
        }

        if (cancelled) return

        if (meta.kind === 'pdf') {
          if (!hasPdfMagicHeader(bytes)) {
            throw new DocumentPreviewError('corrupt')
          }
          const copy = new Uint8Array(bytes.byteLength)
          copy.set(bytes)
          const blob = new Blob([copy], { type: 'application/pdf' })
          const objectUrl = URL.createObjectURL(blob)
          blobUrlRef.current = objectUrl
          setParsed({ kind: 'pdf', blobUrl: objectUrl })
          return
        }

        if (isOle2CompoundHeader(bytes)) {
          throw new DocumentPreviewError('encrypted')
        }

        if (meta.kind === 'docx') {
          const data = await parseDocxPreview(bytes)
          if (!cancelled) setParsed(data)
        } else if (meta.kind === 'xlsx') {
          const data = await parseXlsxPreview(bytes)
          if (!cancelled) setParsed(data)
        } else if (meta.kind === 'pptx') {
          const data = await parsePptxPreview(bytes)
          if (!cancelled) setParsed(data)
        }
      } catch (err) {
        if (cancelled || controller.signal.aborted) return
        if (err instanceof DocumentPreviewError) {
          setErrorCode(err.code)
        } else {
          setErrorCode('corrupt')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void run()

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [file, maxBytes, meta.kind, retrySeq, revokeBlobUrl, safeUrl, sizeBytes, support.supported])

  const handleDownloadClick = () => {
    if (attachmentForTracking) {
      recordAttachmentLocal(attachmentForTracking, 'downloaded')
    }
    onDownload?.()
  }

  const downloadCta = safeUrl ? (
    <a
      className="doc-preview-primary-btn"
      href={safeUrl}
      download={fileName}
      onClick={handleDownloadClick}
      target="_blank"
      rel="noopener noreferrer"
    >
      <Download size={16} />
      <span>
        {t('previewDownloadToView', { defaultValue: 'Tải xuống để xem' })}
      </span>
    </a>
  ) : null

  const openTabCta =
    safeUrl && meta.kind === 'pdf' ? (
      <a
        className="doc-preview-secondary-btn"
        href={safeUrl}
        target="_blank"
        rel="noopener noreferrer"
      >
        <ExternalLink size={15} />
        <span>{t('previewOpenNewTab', { defaultValue: 'Mở trong tab mới' })}</span>
      </a>
    ) : null

  if (!support.supported) {
    return (
      <div className={`doc-preview-fallback is-${surface}`}>
        <div className="doc-preview-fallback-icon">
          <MonitorOff size={28} />
        </div>
        <h3>
          {t('previewDeviceUnsupportedTitle', {
            defaultValue: 'Không thể xem trước trực tiếp trên thiết bị này',
          })}
        </h3>
        <p>{getUnsupportedReasonCopy(support.reason, t)}</p>
        <div className="doc-preview-fallback-actions">
          {downloadCta}
          {openTabCta}
        </div>
      </div>
    )
  }

  if (loading) {
    return (
      <div className={`doc-preview-state is-${surface}`} role="status" aria-live="polite">
        <Loader2 size={24} className="spin" aria-hidden="true" />
        <span>
          {t('previewPreparingDocument', { defaultValue: 'Đang chuẩn bị bản xem trước tài liệu' })}
        </span>
      </div>
    )
  }

  if (errorCode) {
    const isEncrypted = errorCode === 'encrypted'
    const isTooLarge = errorCode === 'too_large'
    const isNetwork = errorCode === 'network'

    const title = isEncrypted
      ? t('previewEncryptedTitle', { defaultValue: 'Tệp được bảo vệ bằng mật khẩu' })
      : isTooLarge
        ? t('previewTooLargeTitle', { defaultValue: 'Tệp vượt quá giới hạn xem trước nhanh' })
        : t('previewUnavailableTitle', { defaultValue: 'Không thể mở bản xem trước' })

    const maxMb = Math.round(maxBytes / (1024 * 1024))
    const description = isEncrypted
      ? t('previewEncryptedDesc', {
          defaultValue:
            'Tệp này có mã hóa hoặc đặt mật khẩu bảo vệ. Vui lòng tải xuống và mở bằng ứng dụng tương thích để xem nội dung.',
        })
      : isTooLarge
        ? t('previewTooLargeDesc', {
            maxMb,
            defaultValue: `Hệ thống chỉ xem trước nhanh tệp tối đa ${maxMb} MB để đảm bảo hiệu năng. Vui lòng tải xuống để xem toàn bộ.`,
          })
        : isNetwork
          ? t('previewLoadError', { defaultValue: 'Không thể tải nội dung tệp để xem trước.' })
          : t('previewCorruptDesc', {
              defaultValue:
                'Cấu trúc tệp không hợp lệ hoặc không thể đọc trực tiếp trên trình duyệt. Vui lòng tải xuống để mở bằng ứng dụng trên thiết bị.',
            })

    return (
      <div className={`doc-preview-fallback is-${surface} is-error`}>
        <div className="doc-preview-fallback-icon">
          {isEncrypted ? <Lock size={26} /> : isTooLarge ? <FileWarning size={26} /> : <AlertCircle size={26} />}
        </div>
        <h3>{title}</h3>
        <p>{description}</p>
        <div className="doc-preview-fallback-actions">
          {isNetwork ? (
            <button
              type="button"
              className="doc-preview-secondary-btn"
              onClick={() => setRetrySeq((seq) => seq + 1)}
            >
              <RefreshCw size={15} />
              <span>{t('previewRetryBtn', { defaultValue: 'Thử lại' })}</span>
            </button>
          ) : null}
          {downloadCta}
          {openTabCta}
        </div>
      </div>
    )
  }

  if (!parsed) return null

  if (parsed.kind === 'pdf') {
    return (
      <div className={`doc-preview-pdf-shell is-${surface}`}>
        <iframe
          className="doc-preview-pdf-frame"
          src={parsed.blobUrl}
          title={fileName}
        />
      </div>
    )
  }

  if (parsed.kind === 'docx') {
    return (
      <div className={`doc-preview-scroll is-${surface}`}>
        <div className="doc-preview-note" role="note">
          <Info size={15} aria-hidden="true" />
          <span>
            {t('previewQuickDocxNote', {
              defaultValue: 'Bản xem trước nhanh cấu trúc văn bản — tải xuống để giữ nguyên định dạng gốc.',
            })}
          </span>
        </div>
        {parsed.blocks.length === 0 ? (
          <div className="doc-preview-empty">
            <FileText size={26} aria-hidden="true" />
            <span>
              {t('previewEmptyDocument', { defaultValue: 'Tài liệu không có nội dung văn bản để hiển thị.' })}
            </span>
          </div>
        ) : (
          <article className="doc-preview-paper">
            {parsed.blocks.map((block, index) => renderDocxBlock(block, index))}
          </article>
        )}
        {parsed.truncated ? (
          <div className="doc-preview-truncated" role="note">
            <AlertTriangle size={15} aria-hidden="true" />
            <span>
              {t('previewDocxTruncated', {
                defaultValue: 'Đã giới hạn số đoạn/dòng xem trước nhanh — tải xuống để xem đầy đủ tài liệu.',
              })}
            </span>
          </div>
        ) : null}
      </div>
    )
  }

  if (parsed.kind === 'xlsx') {
    const safeIdx = Math.min(activeSheetIndex, Math.max(0, parsed.sheets.length - 1))
    const activeSheet = parsed.sheets[safeIdx]
    return (
      <div className={`doc-preview-xlsx-shell is-${surface}`}>
        {parsed.sheets.length > 0 ? (
          <div className="doc-preview-sheet-tabs" role="tablist" aria-label={fileName}>
            {parsed.sheets.map((sheet, idx) => (
              <button
                key={`${sheet.name}-${idx}`}
                type="button"
                role="tab"
                aria-selected={idx === safeIdx}
                className={`doc-preview-sheet-tab${idx === safeIdx ? ' is-active' : ''}`}
                onClick={() => setActiveSheetIndex(idx)}
              >
                <Sheet size={13} aria-hidden="true" />
                <span>{sheet.name || t('previewSheetLabel', { index: idx + 1, defaultValue: `Trang ${idx + 1}` })}</span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="doc-preview-xlsx-body">
          {!activeSheet || activeSheet.rows.length === 0 ? (
            <div className="doc-preview-empty">
              <FileText size={26} aria-hidden="true" />
              <span>
                {t('previewEmptyDocument', { defaultValue: 'Tài liệu không có nội dung văn bản để hiển thị.' })}
              </span>
            </div>
          ) : (
            <div className="doc-preview-sheet-scroll">
              <table className="doc-preview-sheet-table">
                <thead>
                  <tr>
                    <th className="doc-preview-row-num">#</th>
                    {Array.from({ length: activeSheet.columnCount }, (_, colIdx) => (
                      <th key={`col-${colIdx}`}>{columnIndexToLabel(colIdx)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {activeSheet.rows.map((row, rowIdx) => (
                    <tr key={`row-${rowIdx}`}>
                      <th className="doc-preview-row-num">{rowIdx + 1}</th>
                      {row.map((cell, colIdx) => (
                        <td key={`cell-${rowIdx}-${colIdx}`}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {activeSheet?.truncated || parsed.truncatedSheets ? (
          <div className="doc-preview-truncated" role="note">
            <AlertTriangle size={15} aria-hidden="true" />
            <span>
              {t('previewXlsxTruncated', {
                defaultValue: 'Đang hiển thị bản xem trước giới hạn dòng/cột/sheet — tải xuống để xem toàn bộ bảng tính.',
              })}
            </span>
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className={`doc-preview-scroll is-${surface}`}>
      <div className="doc-preview-note" role="note">
        <Info size={15} aria-hidden="true" />
        <span>
          {t('previewQuickPptxNote', {
            defaultValue: 'Bản xem trước nhanh nội dung từng trang chiếu — tải xuống để xem đầy đủ bố cục, hình ảnh và hiệu ứng.',
          })}
        </span>
      </div>
      <div className="doc-preview-slides">
        {parsed.slides.map((slide) => (
          <section className="doc-preview-slide-card" key={`slide-${slide.slideNumber}`}>
            <header className="doc-preview-slide-head">
              <span className="doc-preview-slide-badge">
                <Presentation size={13} aria-hidden="true" />
                <span>
                  {t('previewSlideLabel', {
                    index: slide.slideNumber,
                    defaultValue: `Slide ${slide.slideNumber}`,
                  })}
                </span>
              </span>
            </header>
            {slide.title ? <h3>{slide.title}</h3> : null}
            {slide.paragraphs.length > 0 ? (
              <ul className="doc-preview-slide-list">
                {slide.paragraphs.map((line, idx) => (
                  <li key={`sl-${slide.slideNumber}-${idx}`}>{line}</li>
                ))}
              </ul>
            ) : null}
            {slide.tables.map((rows, tIdx) => (
              <div className="doc-preview-table-wrap" key={`st-${slide.slideNumber}-${tIdx}`}>
                <table className="doc-preview-table">
                  <tbody>
                    {rows.map((row, rIdx) => (
                      <tr key={`sr-${slide.slideNumber}-${tIdx}-${rIdx}`}>
                        {row.map((cell, cIdx) => (
                          <td key={`sc-${slide.slideNumber}-${tIdx}-${rIdx}-${cIdx}`}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            {!slide.title && slide.paragraphs.length === 0 && slide.tables.length === 0 ? (
              <p className="doc-preview-slide-empty">
                <ImageOff size={16} aria-hidden="true" />
                <span>
                  {t('previewEmptySlide', { defaultValue: 'Trang chiếu không có văn bản (có thể chỉ chứa hình ảnh hoặc biểu đồ).' })}
                </span>
              </p>
            ) : null}
          </section>
        ))}
      </div>
      {parsed.truncated ? (
        <div className="doc-preview-truncated" role="note">
          <AlertTriangle size={15} aria-hidden="true" />
          <span>
            {t('previewPptxTruncated', {
              defaultValue: 'Đã giới hạn số slide xem trước nhanh — tải xuống để xem toàn bộ bài trình chiếu.',
            })}
          </span>
        </div>
      ) : null}
    </div>
  )
}

type DocumentPreviewModalProps = {
  attachment: MessageAttachment
  onClose: () => void
}

export function DocumentPreviewModal({ attachment, onClose }: DocumentPreviewModalProps) {
  const { t } = useTranslation('panels')
  const meta = getDocumentPreviewMeta(attachment.name, attachment.mimeType)
  const safeUrl = toSafeUrl(attachment.url, { allowRelativeUploads: true })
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

  if (typeof document === 'undefined' || !meta) {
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
        className={`text-preview-modal-card doc-preview-modal-card${isClosing ? ' is-closing' : ''}`}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="text-preview-modal-header">
          <div className="text-preview-modal-title-group">
            <span className={`text-file-ext-badge is-with-icon is-${meta.kind}`}>
              <DocumentFormatIcon kind={meta.kind} size={13} />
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
            {safeUrl && meta.isPdf ? (
              <a
                className="text-preview-open-tab-btn"
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t('previewOpenNewTab', { defaultValue: 'Mở trong tab mới' })}
                title={t('previewOpenNewTab', { defaultValue: 'Mở trong tab mới' })}
              >
                <ExternalLink size={16} aria-hidden="true" />
              </a>
            ) : null}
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
          <DocumentPreviewBody
            meta={meta}
            fileName={attachment.name}
            safeUrl={safeUrl}
            sizeBytes={attachment.sizeBytes}
            surface="modal"
            attachmentForTracking={attachment}
          />
        </div>
      </div>
    </div>,
    document.body,
  )
}
