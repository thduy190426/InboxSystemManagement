const ALLOWED_CONTENT_FORMATS = new Set(['plain', 'markdown', 'html'])

const RICH_CONTENT_LIMITS = Object.freeze({
  plain: 1500,
  markdown: 10000,
  html: 20000,
})

function normalizeContentFormat(rawFormat) {
  const normalized = String(rawFormat || 'plain').trim().toLowerCase()
  return ALLOWED_CONTENT_FORMATS.has(normalized) ? normalized : 'plain'
}

function sanitizeCssValue(rawCss) {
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

function sanitizeRichHtmlContent(rawHtml) {
  let html = String(rawHtml || '')
  if (!html) return ''

  // Remove executable/navigation/form container tags along with their inner content.
  html = html.replace(
    /<\s*(script|iframe|object|embed|applet|foreignobject|noscript|template)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    '',
  )
  // Remove self-closing or unclosed dangerous tags.
  html = html.replace(
    /<\s*\/?\s*(script|iframe|object|embed|applet|base|meta|link|form|input|button|select|textarea|foreignobject|noscript|template)\b[^>]*\/?>/gi,
    '',
  )

  // Sanitize contents of <style> blocks against legacy CSS script vectors and @import exfiltration.
  html = html.replace(
    /(<\s*style\b[^>]*>)([\s\S]*?)(<\s*\/\s*style\s*>)/gi,
    (_, openTag, cssBody, closeTag) => `${openTag}${sanitizeCssValue(cssBody)}${closeTag}`,
  )

  // Strip inline event handlers (onclick, onerror, onload, etc.).
  html = html.replace(
    /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    '',
  )

  // Neutralize dangerous URL schemes in href/src/action/formaction/xlink:href attributes.
  html = html.replace(
    /\b(href|src|action|formaction|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (match, attr, dq, sq, unq) => {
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

  // Neutralize legacy CSS script vectors inside inline style attributes.
  html = html.replace(
    /\bstyle\s*=\s*("([^"]*)"|'([^']*)')/gi,
    (_, _full, dq, sq) => {
      const quote = dq !== undefined ? '"' : "'"
      const cleaned = sanitizeCssValue(dq ?? sq ?? '')
      return `style=${quote}${cleaned}${quote}`
    },
  )

  return html.trim()
}

function decodeBasicHtmlEntities(text) {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
}

function buildNotificationPlainExcerpt(content, format = 'plain', maxLength = 480) {
  const normalizedFormat = normalizeContentFormat(format)
  let plain = String(content || '')

  if (normalizedFormat === 'html') {
    plain = plain
      .replace(/<\s*(style|script)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
      .replace(/<\s*br\s*\/?>/gi, ' ')
      .replace(/<\s*\/\s*(p|div|li|h[1-6]|tr|section|article|header|footer)\s*>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
    plain = decodeBasicHtmlEntities(plain)
  } else if (normalizedFormat === 'markdown') {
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
  return `${plain.slice(0, Math.max(0, maxLength - 1)).trimEnd()}`
}

module.exports = {
  ALLOWED_CONTENT_FORMATS,
  RICH_CONTENT_LIMITS,
  buildNotificationPlainExcerpt,
  normalizeContentFormat,
  sanitizeCssValue,
  sanitizeRichHtmlContent,
}
