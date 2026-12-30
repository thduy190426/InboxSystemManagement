import { useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, AlignLeft, Check, Code2, Copy, Eye, FileText, Table2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  formatTextPreviewContent,
  parseCsvPreviewRows,
  parseMarkdownBlocks,
  type MarkdownInlineToken,
  type TextPreviewKind,
} from '../../utils/textFilePreview'

type TextPreviewContentProps = {
  text: string
  kind: TextPreviewKind
  truncated?: boolean
  surface?: 'modal' | 'overlay'
  showCopyButton?: boolean
}

function renderInlineTokens(tokens: MarkdownInlineToken[], keyPrefix: string): ReactNode[] {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`
    switch (token.type) {
      case 'bold':
        return <strong key={key}>{token.text}</strong>
      case 'italic':
        return <em key={key}>{token.text}</em>
      case 'code':
        return <code key={key}>{token.text}</code>
      case 'link':
        return (
          <a key={key} href={token.href} target="_blank" rel="noopener noreferrer">
            {token.text}
          </a>
        )
      default:
        return <span key={key}>{token.text}</span>
    }
  })
}

export function TextPreviewContent({
  text,
  kind,
  truncated = false,
  surface = 'modal',
  showCopyButton = true,
}: TextPreviewContentProps) {
  const { t } = useTranslation('panels')
  const [viewMode, setViewMode] = useState<'formatted' | 'raw'>(
    kind === 'markdown' || kind === 'csv' ? 'formatted' : 'raw',
  )
  const [copied, setCopied] = useState(false)

  const { displayText, lineCount } = useMemo(
    () => formatTextPreviewContent(text, kind),
    [text, kind],
  )
  const lines = useMemo(() => displayText.split('\n'), [displayText])
  const markdownBlocks = useMemo(
    () => (kind === 'markdown' ? parseMarkdownBlocks(displayText) : []),
    [displayText, kind],
  )
  const csvData = useMemo(
    () => (kind === 'csv' ? parseCsvPreviewRows(displayText) : { rows: [], truncatedRows: false }),
    [displayText, kind],
  )

  const canToggleFormatted = kind === 'markdown' || kind === 'csv'

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(displayText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard may be blocked on insecure contexts.
    }
  }

  return (
    <div className={`text-preview-shell is-${surface}`}>
      <div className="text-preview-toolbar">
        <div className="text-preview-toolbar-left">
          {canToggleFormatted ? (
            <div className="text-preview-mode-switch" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'formatted'}
                className={viewMode === 'formatted' ? 'is-active' : undefined}
                onClick={() => setViewMode('formatted')}
              >
                {kind === 'csv' ? <Table2 size={13} /> : <Eye size={13} />}
                <span>
                  {kind === 'csv'
                    ? t('previewTabTable', { defaultValue: 'Bảng' })
                    : t('previewTabFormatted', { defaultValue: 'Xem trước' })}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'raw'}
                className={viewMode === 'raw' ? 'is-active' : undefined}
                onClick={() => setViewMode('raw')}
              >
                <Code2 size={13} />
                <span>{t('previewTabRaw', { defaultValue: 'Gốc' })}</span>
              </button>
            </div>
          ) : null}
          <span className="text-preview-meta-chip">
            <AlignLeft size={13} aria-hidden="true" />
            <span>
              {t('previewLinesCount', {
                count: lineCount,
                defaultValue: `${lineCount} dòng`,
              })}
            </span>
          </span>
        </div>

        {showCopyButton && displayText.length > 0 ? (
          <button
            type="button"
            className={`text-preview-copy-btn${copied ? ' is-copied' : ''}`}
            onClick={() => void handleCopy()}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>
              {copied
                ? t('copiedContentBtn', { defaultValue: 'Đã sao chép' })
                : t('copyContentBtn', { defaultValue: 'Sao chép' })}
            </span>
          </button>
        ) : null}
      </div>

      {truncated ? (
        <div className="text-preview-truncated-banner" role="note">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>
            {t('previewTruncatedNotice', {
              defaultValue: 'Đang hiển thị 128 KB đầu tiên — tải xuống để xem toàn bộ nội dung.',
            })}
          </span>
        </div>
      ) : null}

      <div className="text-preview-body" data-chat-dropdown-scroll="true">
        {displayText.length === 0 ? (
          <div className="text-preview-empty">
            <FileText size={26} aria-hidden="true" />
            <span>{t('previewEmptyFile', { defaultValue: 'Tệp văn bản trống.' })}</span>
          </div>
        ) : kind === 'markdown' && viewMode === 'formatted' ? (
          <article className="text-preview-markdown">
            {markdownBlocks.map((block, idx) => {
              const key = `md-${idx}`
              switch (block.type) {
                case 'heading':
                  if (block.level === 1) return <h1 key={key}>{renderInlineTokens(block.tokens, key)}</h1>
                  if (block.level === 2) return <h2 key={key}>{renderInlineTokens(block.tokens, key)}</h2>
                  if (block.level === 3) return <h3 key={key}>{renderInlineTokens(block.tokens, key)}</h3>
                  return <h4 key={key}>{renderInlineTokens(block.tokens, key)}</h4>
                case 'blockquote':
                  return (
                    <blockquote key={key}>
                      {block.lines.map((quoteLine, qIdx) => (
                        <p key={`${key}-q-${qIdx}`}>{renderInlineTokens(quoteLine, `${key}-q-${qIdx}`)}</p>
                      ))}
                    </blockquote>
                  )
                case 'code':
                  return (
                    <pre key={key} className="text-preview-code-block">
                      <code>{block.content}</code>
                    </pre>
                  )
                case 'list':
                  return block.ordered ? (
                    <ol key={key}>
                      {block.items.map((item, itemIdx) => (
                        <li key={`${key}-li-${itemIdx}`}>{renderInlineTokens(item, `${key}-li-${itemIdx}`)}</li>
                      ))}
                    </ol>
                  ) : (
                    <ul key={key}>
                      {block.items.map((item, itemIdx) => (
                        <li key={`${key}-li-${itemIdx}`}>{renderInlineTokens(item, `${key}-li-${itemIdx}`)}</li>
                      ))}
                    </ul>
                  )
                case 'hr':
                  return <hr key={key} />
                default:
                  return <p key={key}>{renderInlineTokens(block.tokens, key)}</p>
              }
            })}
          </article>
        ) : kind === 'csv' && viewMode === 'formatted' && csvData.rows.length > 0 ? (
          <div className="text-preview-csv-wrap">
            <table className="text-preview-csv-table">
              <thead>
                <tr>
                  {csvData.rows[0].map((cell, cIdx) => (
                    <th key={`th-${cIdx}`}>{cell}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {csvData.rows.slice(1).map((row, rIdx) => (
                  <tr key={`tr-${rIdx}`}>
                    {csvData.rows[0].map((_, cIdx) => (
                      <td key={`td-${rIdx}-${cIdx}`}>{row[cIdx] ?? ''}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {csvData.truncatedRows ? (
              <div className="text-preview-csv-note" role="note">
                <AlertTriangle size={13} aria-hidden="true" />
                <span>
                  {t('previewTruncatedNotice', {
                    defaultValue: 'Đang hiển thị 128 KB đầu tiên — tải xuống để xem toàn bộ nội dung.',
                  })}
                </span>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="text-preview-raw">
            {lines.map((line, idx) => (
              <div className="text-preview-line" key={`ln-${idx}`}>
                <span className="text-preview-ln" aria-hidden="true">
                  {idx + 1}
                </span>
                <span className="text-preview-code">{line || ' '}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
