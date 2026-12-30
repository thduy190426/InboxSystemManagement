export type AnnouncementContentFormat = 'plain' | 'markdown' | 'html'

export const RICH_ANNOUNCEMENT_LIMITS: Record<AnnouncementContentFormat, number> = {
  plain: 1500,
  markdown: 10000,
  html: 20000,
}

export function normalizeAnnouncementFormat(raw?: string | null): AnnouncementContentFormat {
  const value = String(raw || 'plain').trim().toLowerCase()
  if (value === 'markdown' || value === 'html') return value
  return 'plain'
}

export function sanitizeAnnouncementCss(rawCss: string): string {
  return String(rawCss || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@import\b[^;]*;?/gi, '')
    .replace(/@charset\b[^;]*;?/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/behavior\s*:[^;}"']*/gi, '')
    .replace(/-moz-binding\s*:[^;}"']*/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/vbscript\s*:/gi, '')
}

export function sanitizeAnnouncementHtml(rawHtml: string): string {
  let html = String(rawHtml || '')
  if (!html) return ''

  html = html.replace(
    /<\s*(script|iframe|object|embed|applet|foreignobject|noscript|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    '',
  )
  html = html.replace(
    /<\s*\/?\s*(script|iframe|object|embed|applet|base|meta|link|form|input|button|select|textarea|foreignobject|noscript|template)\b[^>]*\/?>/gi,
    '',
  )
  html = html.replace(
    /(<\s*style\b[^>]*>)([\s\S]*?)(<\s*\/\s*style\s*>)/gi,
    (_, openTag: string, cssBody: string, closeTag: string) =>
      `${openTag}${sanitizeAnnouncementCss(cssBody)}${closeTag}`,
  )
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  html = html.replace(
    /\b(href|src|action|formaction|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (match, attr: string, dq?: string, sq?: string, unq?: string) => {
      const value = (dq ?? sq ?? unq ?? '').trim()
      const compact = value.replace(/[\u0000-\u0020\u007f]/g, '').toLowerCase()
      if (
        compact.startsWith('javascript:') ||
        compact.startsWith('vbscript:') ||
        compact.startsWith('data:text/html')
      ) {
        return `${attr}="#"`
      }
      return match
    },
  )
  html = html.replace(/\bstyle\s*=\s*("([^"]*)"|'([^']*)')/gi, (_, _full, dq?: string, sq?: string) => {
    const quote = dq !== undefined ? '"' : "'"
    return `style=${quote}${sanitizeAnnouncementCss(dq ?? sq ?? '')}${quote}`
  })

  return html.trim()
}

function decodeBasicEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
}

export function buildAnnouncementExcerpt(
  content: string,
  format: AnnouncementContentFormat = 'plain',
  maxLength = 480,
): string {
  let plain = String(content || '')

  if (format === 'html') {
    plain = plain
      .replace(/<\s*(style|script)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
      .replace(/<\s*br\s*\/?>/gi, ' ')
      .replace(/<\s*\/\s*(p|div|li|h[1-6]|tr|section|article|header|footer)\s*>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
    plain = decodeBasicEntities(plain)
  } else if (format === 'markdown') {
    plain = plain
      .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-z0-9_-]*/gi, '').replace(/```/g, ' '))
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/^>\s?/gm, '')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^\s*---+\s*$/gm, ' ')
      .replace(/[*_`~]+/g, '')
  }

  plain = plain.replace(/\s+/g, ' ').trim()
  if (plain.length <= maxLength) return plain
  return `${plain.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`
}

export function buildAnnouncementSrcDoc(
  rawHtml: string,
  theme: 'light' | 'dark' = 'dark',
): string {
  const safeHtml = sanitizeAnnouncementHtml(rawHtml)
  const isDark = theme === 'dark'
  const bg = isDark ? '#0f172a' : '#ffffff'
  const fg = isDark ? '#e2e8f0' : '#0f172a'
  const muted = isDark ? '#94a3b8' : '#475569'
  const border = isDark ? 'rgba(148,163,184,0.22)' : '#e2e8f0'
  const linkColor = isDark ? '#5eead4' : '#0f766e'

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; font-src 'none';" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: ${bg};
    color: ${fg};
    color-scheme: ${isDark ? 'dark' : 'light'};
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    font-size: 14.5px;
    line-height: 1.6;
  }
  body { padding: 18px 20px; overflow-wrap: break-word; }
  a { color: ${linkColor}; text-decoration: underline; }
  img { max-width: 100%; height: auto; border-radius: 10px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid ${border}; padding: 8px 10px; text-align: left; }
  hr { border: 0; border-top: 1px solid ${border}; margin: 16px 0; }
  small, .muted { color: ${muted}; }
</style>
</head>
<body>${safeHtml}</body>
</html>`
}
