import { useMemo, type ReactNode } from 'react'
import {
  parseMarkdownBlocks,
  type MarkdownInlineToken,
} from '../../utils/textFilePreview'
import {
  buildAnnouncementSrcDoc,
  type AnnouncementContentFormat,
} from '../../utils/richNotification'

type AnnouncementContentRendererProps = {
  content: string
  format: AnnouncementContentFormat
  title?: string
  theme?: 'light' | 'dark'
  compact?: boolean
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

export function AnnouncementContentRenderer({
  content,
  format,
  title = 'Announcement preview',
  theme,
  compact = false,
}: AnnouncementContentRendererProps) {
  const resolvedTheme: 'light' | 'dark' =
    theme ??
    (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light')

  const markdownBlocks = useMemo(
    () => (format === 'markdown' ? parseMarkdownBlocks(content) : []),
    [content, format],
  )

  const srcDoc = useMemo(
    () => (format === 'html' ? buildAnnouncementSrcDoc(content, resolvedTheme) : ''),
    [content, format, resolvedTheme],
  )

  if (format === 'html') {
    return (
      <iframe
        className={`ann-preview-iframe${compact ? ' is-compact' : ''}`}
        sandbox=""
        srcDoc={srcDoc}
        title={title}
      />
    )
  }

  if (format === 'markdown') {
    if (!content.trim()) {
      return <div className="ann-preview-empty">—</div>
    }
    return (
      <div className="ann-markdown-body">
        {markdownBlocks.map((block, index) => {
          const key = `ann-md-${index}`
          if (block.type === 'heading') {
            const Tag =
              block.level === 1
                ? 'h1'
                : block.level === 2
                  ? 'h2'
                  : block.level === 3
                    ? 'h3'
                    : 'h4'
            return (
              <Tag key={key} className={`ann-md-h${block.level}`}>
                {renderInlineTokens(block.tokens, key)}
              </Tag>
            )
          }
          if (block.type === 'code') {
            return (
              <pre key={key} className="ann-md-code">
                <code>{block.content}</code>
              </pre>
            )
          }
          if (block.type === 'list') {
            const ListTag = block.ordered ? 'ol' : 'ul'
            return (
              <ListTag key={key} className="ann-md-list">
                {block.items.map((itemTokens, itemIdx) => (
                  <li key={`${key}-${itemIdx}`}>
                    {renderInlineTokens(itemTokens, `${key}-${itemIdx}`)}
                  </li>
                ))}
              </ListTag>
            )
          }
          if (block.type === 'blockquote') {
            return (
              <blockquote key={key} className="ann-md-quote">
                {block.lines.map((lineTokens, lineIdx) => (
                  <p key={`${key}-${lineIdx}`}>
                    {renderInlineTokens(lineTokens, `${key}-${lineIdx}`)}
                  </p>
                ))}
              </blockquote>
            )
          }
          if (block.type === 'hr') {
            return <hr key={key} className="ann-md-hr" />
          }
          return (
            <p key={key} className="ann-md-p">
              {renderInlineTokens(block.tokens, key)}
            </p>
          )
        })}
      </div>
    )
  }

  return <p className="ann-plain-body">{content}</p>
}
