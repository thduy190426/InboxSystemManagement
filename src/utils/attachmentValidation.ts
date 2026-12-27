export type AttachmentPickerMode = 'any' | 'image' | 'file'

export type AttachmentValidationErrorCode =
  | 'empty'
  | 'too_large'
  | 'blocked_policy'
  | 'dangerous_name'
  | 'dangerous_ext'
  | 'image_only'
  | 'file_mode_no_image'
  | 'unsupported_type'
  | 'mime_mismatch'
  | 'invalid_signature'
  | 'dangerous_content'
  | 'dangerous_archive_entry'

export type AttachmentValidationResult =
  | { ok: true; kind: 'image' | 'video' | 'audio' | 'file' }
  | { ok: false; code: AttachmentValidationErrorCode; fileName: string }

export const IMAGE_ACCEPT_ATTR = 'image/jpeg,image/png,image/gif,image/webp,image/avif'
export const FILE_ACCEPT_ATTR =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.markdown,.log,.csv,.json,.zip,.rar,audio/mpeg,audio/mp4,audio/ogg,audio/wav,audio/webm,audio/aac,audio/x-m4a,video/mp4,video/webm,video/quicktime,video/x-m4v'

const BIDI_OR_CONTROL_RE = /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/

const DANGEROUS_EXT_SET = new Set([
  'exe', 'dll', 'com', 'bat', 'cmd', 'msi', 'msp', 'mst', 'scr', 'pif',
  'sh', 'bash', 'zsh', 'csh', 'ksh', 'ps1', 'psm1', 'psd1', 'vbs', 'vbe',
  'js', 'mjs', 'cjs', 'jse', 'wsf', 'wsh', 'hta', 'lnk', 'reg', 'scf',
  'url', 'inf', 'iso', 'img', 'vhd', 'vhdx', 'cab', 'cpl', 'gadget',
  'php', 'phtml', 'php3', 'php4', 'php5', 'phar', 'asp', 'aspx', 'jsp',
  'jspx', 'py', 'pyw', 'rb', 'pl', 'cgi', 'jar', 'class', 'war', 'apk',
  'app', 'dmg', 'pkg', 'deb', 'rpm', 'elf', 'wasm',
  'htm', 'html', 'xhtml', 'mhtml', 'svg', 'svgz', 'xml', 'xsl', 'xslt',
  'docm', 'dotm', 'xlsm', 'xltm', 'xlam', 'pptm', 'potm', 'ppam', 'ppsm',
])

type FileRule = {
  kind: 'image' | 'video' | 'audio' | 'file'
  signature: 'jpeg' | 'png' | 'gif' | 'webp' | 'ftyp' | 'webm' | 'mp3' | 'ogg' | 'wav' | 'aac' | 'pdf' | 'zip' | 'ooxml' | 'rar' | 'ole2' | 'text'
  mimes: readonly string[]
}

const ALLOWED_EXTENSION_RULES: Record<string, FileRule> = {
  jpg: { kind: 'image', signature: 'jpeg', mimes: ['image/jpeg', 'image/jpg'] },
  jpeg: { kind: 'image', signature: 'jpeg', mimes: ['image/jpeg', 'image/jpg'] },
  png: { kind: 'image', signature: 'png', mimes: ['image/png'] },
  gif: { kind: 'image', signature: 'gif', mimes: ['image/gif'] },
  webp: { kind: 'image', signature: 'webp', mimes: ['image/webp'] },
  avif: { kind: 'image', signature: 'ftyp', mimes: ['image/avif'] },

  mp3: { kind: 'audio', signature: 'mp3', mimes: ['audio/mpeg', 'audio/mp3'] },
  m4a: { kind: 'audio', signature: 'ftyp', mimes: ['audio/mp4', 'audio/x-m4a', 'audio/m4a'] },
  aac: { kind: 'audio', signature: 'aac', mimes: ['audio/aac', 'audio/x-aac', 'audio/mp4'] },
  ogg: { kind: 'audio', signature: 'ogg', mimes: ['audio/ogg', 'application/ogg'] },
  wav: { kind: 'audio', signature: 'wav', mimes: ['audio/wav', 'audio/wave', 'audio/x-wav'] },

  mp4: { kind: 'video', signature: 'ftyp', mimes: ['video/mp4'] },
  m4v: { kind: 'video', signature: 'ftyp', mimes: ['video/x-m4v', 'video/mp4'] },
  mov: { kind: 'video', signature: 'ftyp', mimes: ['video/quicktime'] },
  webm: { kind: 'video', signature: 'webm', mimes: ['video/webm', 'audio/webm'] },

  pdf: { kind: 'file', signature: 'pdf', mimes: ['application/pdf'] },
  doc: { kind: 'file', signature: 'ole2', mimes: ['application/msword'] },
  xls: { kind: 'file', signature: 'ole2', mimes: ['application/vnd.ms-excel'] },
  ppt: { kind: 'file', signature: 'ole2', mimes: ['application/vnd.ms-powerpoint'] },
  docx: {
    kind: 'file',
    signature: 'ooxml',
    mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  },
  xlsx: {
    kind: 'file',
    signature: 'ooxml',
    mimes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  },
  pptx: {
    kind: 'file',
    signature: 'ooxml',
    mimes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  },
  txt: { kind: 'file', signature: 'text', mimes: ['text/plain'] },
  log: { kind: 'file', signature: 'text', mimes: ['text/plain'] },
  md: { kind: 'file', signature: 'text', mimes: ['text/markdown', 'text/x-markdown', 'text/plain'] },
  markdown: { kind: 'file', signature: 'text', mimes: ['text/markdown', 'text/x-markdown', 'text/plain'] },
  csv: { kind: 'file', signature: 'text', mimes: ['text/csv', 'application/vnd.ms-excel', 'text/plain'] },
  json: { kind: 'file', signature: 'text', mimes: ['application/json', 'text/json', 'text/plain'] },
  zip: { kind: 'file', signature: 'zip', mimes: ['application/zip', 'application/x-zip-compressed'] },
  rar: { kind: 'file', signature: 'rar', mimes: ['application/x-rar-compressed', 'application/vnd.rar'] },
}

const ACTIVE_TEXT_PAYLOAD_RE =
  /<\s*script\b|<\s*svg\b|<\s*iframe\b|<\s*object\b|<\s*embed\b|<!\s*doctype\s+html|<\s*html\b|<\?php|javascript\s*:|vbscript\s*:|\bon(?:error|load|click|mouseover)\s*=/i

function readAscii(bytes: Uint8Array, start: number, end: number): string {
  const slice = bytes.subarray(start, Math.min(end, bytes.length))
  let out = ''
  for (let i = 0; i < slice.length; i += 1) {
    out += String.fromCharCode(slice[i])
  }
  return out
}

function hasDangerousExtensionToken(fileName: string): boolean {
  const parts = fileName.toLowerCase().split('.')
  if (parts.length < 2) return false
  // Check every extension segment after the base name to catch double extensions (e.g. invoice.exe.pdf)
  for (let i = 1; i < parts.length; i += 1) {
    const ext = parts[i].trim()
    if (ext && DANGEROUS_EXT_SET.has(ext)) {
      return true
    }
  }
  return false
}

function hasDangerousHeaderBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 2) return false
  // Windows PE / DOS executable (MZ)
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return true
  // Linux ELF executable
  if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return true
  // Mach-O executables / fat binary
  if (bytes.length >= 4) {
    const m0 = bytes[0]
    const m1 = bytes[1]
    const m2 = bytes[2]
    const m3 = bytes[3]
    const isMachO =
      (m0 === 0xfe && m1 === 0xed && m2 === 0xfa && (m3 === 0xce || m3 === 0xcf)) ||
      ((m0 === 0xce || m0 === 0xcf) && m1 === 0xfa && m2 === 0xed && m3 === 0xfe) ||
      (m0 === 0xca && m1 === 0xfe && m2 === 0xba && m3 === 0xbe)
    if (isMachO) return true
  }
  // Shebang shell script (#!)
  if (bytes[0] === 0x23 && bytes[1] === 0x21) return true
  // Active markup/script prefixes
  const head = readAscii(bytes, 0, 256).trimStart()
  if (/^(?:<\?php|<\s*script\b|<!\s*doctype\s+html|<\s*html\b|<\s*svg\b)/i.test(head)) {
    return true
  }
  return false
}

function matchesSignature(bytes: Uint8Array, signature: FileRule['signature']): boolean {
  switch (signature) {
    case 'jpeg':
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    case 'png':
      return bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    case 'gif': {
      const hdr = readAscii(bytes, 0, 6)
      return hdr === 'GIF87a' || hdr === 'GIF89a'
    }
    case 'webp':
      return bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 12) === 'WEBP'
    case 'ftyp':
      return bytes.length >= 12 && readAscii(bytes, 4, 8) === 'ftyp'
    case 'webm':
      return bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3
    case 'mp3':
      return (
        bytes.length >= 3 &&
        (readAscii(bytes, 0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))
      )
    case 'aac':
      return (
        bytes.length >= 4 &&
        ((bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) || readAscii(bytes, 4, 8) === 'ftyp')
      )
    case 'ogg':
      return bytes.length >= 4 && readAscii(bytes, 0, 4) === 'OggS'
    case 'wav':
      return bytes.length >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 12) === 'WAVE'
    case 'pdf':
      return bytes.length >= 5 && readAscii(bytes, 0, 5) === '%PDF-'
    case 'zip':
    case 'ooxml':
      return (
        bytes.length >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
        (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
      )
    case 'rar':
      return (
        bytes.length >= 7 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x61 &&
        bytes[2] === 0x72 &&
        bytes[3] === 0x21 &&
        bytes[4] === 0x1a &&
        bytes[5] === 0x07
      )
    case 'ole2':
      return (
        bytes.length >= 8 &&
        bytes[0] === 0xd0 &&
        bytes[1] === 0xcf &&
        bytes[2] === 0x11 &&
        bytes[3] === 0xe0 &&
        bytes[4] === 0xa1 &&
        bytes[5] === 0xb1 &&
        bytes[6] === 0x1a &&
        bytes[7] === 0xe1
      )
    case 'text':
      return true
  }
}

export function scanZipBufferForDangerousEntries(bytes: Uint8Array): boolean {
  let offset = 0
  let scannedEntries = 0
  const maxEntries = 200
  while (offset + 30 <= bytes.length && scannedEntries < maxEntries) {
    // Check Local File Header signature: 0x04034b50
    if (
      bytes[offset] !== 0x50 ||
      bytes[offset + 1] !== 0x4b ||
      bytes[offset + 2] !== 0x03 ||
      bytes[offset + 3] !== 0x04
    ) {
      // Advance by 1 byte only until next PK signature would be slow; check Central Directory
      if (
        bytes[offset] === 0x50 &&
        bytes[offset + 1] === 0x4b &&
        bytes[offset + 2] === 0x01 &&
        bytes[offset + 3] === 0x02 &&
        offset + 46 <= bytes.length
      ) {
        const nameLen = bytes[offset + 28] | (bytes[offset + 29] << 8)
        const extraLen = bytes[offset + 30] | (bytes[offset + 31] << 8)
        const commentLen = bytes[offset + 32] | (bytes[offset + 33] << 8)
        if (offset + 46 + nameLen <= bytes.length) {
          const entryName = readAscii(bytes, offset + 46, offset + 46 + nameLen)
          if (hasDangerousExtensionToken(entryName)) return true
        }
        offset += 46 + nameLen + extraLen + commentLen
        scannedEntries += 1
        continue
      }
      break
    }

    const compressedSize =
      (bytes[offset + 18] |
        (bytes[offset + 19] << 8) |
        (bytes[offset + 20] << 16) |
        (bytes[offset + 21] << 24)) >>>
      0
    const nameLen = bytes[offset + 26] | (bytes[offset + 27] << 8)
    const extraLen = bytes[offset + 28] | (bytes[offset + 29] << 8)
    if (offset + 30 + nameLen > bytes.length) break

    const entryName = readAscii(bytes, offset + 30, offset + 30 + nameLen)
    if (hasDangerousExtensionToken(entryName)) return true

    const nextOffset = offset + 30 + nameLen + extraLen + compressedSize
    if (nextOffset <= offset) break
    offset = nextOffset
    scannedEntries += 1
  }
  return false
}

export function validateAttachmentMetadata(
  file: { name: string; type: string; size: number },
  options: {
    mode: AttachmentPickerMode
    maxBytes: number
    isFileBlocked: (fileName: string) => boolean
  },
): AttachmentValidationResult {
  const fileName = String(file.name || '')
  if (file.size <= 0) {
    return { ok: false, code: 'empty', fileName }
  }
  if (file.size > options.maxBytes) {
    return { ok: false, code: 'too_large', fileName }
  }
  if (BIDI_OR_CONTROL_RE.test(fileName) || fileName.includes('/') || fileName.includes('\\')) {
    return { ok: false, code: 'dangerous_name', fileName }
  }
  if (options.isFileBlocked(fileName)) {
    return { ok: false, code: 'blocked_policy', fileName }
  }
  if (hasDangerousExtensionToken(fileName)) {
    return { ok: false, code: 'dangerous_ext', fileName }
  }

  const rawMime = String(file.type || '').split(';')[0].trim().toLowerCase()
  const normalizedMime =
    rawMime === 'video/x-matroska'
      ? 'video/webm'
      : rawMime === 'audio/x-matroska'
        ? 'audio/webm'
        : rawMime
  if (normalizedMime === 'image/svg+xml' || normalizedMime === 'text/html' || normalizedMime === 'application/xhtml+xml') {
    return { ok: false, code: 'dangerous_ext', fileName }
  }

  const dotIdx = fileName.lastIndexOf('.')
  const ext = dotIdx >= 0 ? fileName.slice(dotIdx + 1).trim().toLowerCase() : ''
  const rule = ext ? ALLOWED_EXTENSION_RULES[ext] : undefined

  if (!rule) {
    return {
      ok: false,
      code: options.mode === 'image' ? 'image_only' : 'unsupported_type',
      fileName,
    }
  }

  if (options.mode === 'image' && rule.kind !== 'image') {
    return { ok: false, code: 'image_only', fileName }
  }
  if (options.mode === 'file' && rule.kind === 'image') {
    return { ok: false, code: 'file_mode_no_image', fileName }
  }

  if (normalizedMime && !rule.mimes.includes(normalizedMime)) {
    // Allow video/webm for .webm even if browser tags audio/webm or vice versa (already included above)
    return { ok: false, code: 'mime_mismatch', fileName }
  }

  return { ok: true, kind: rule.kind }
}

export function validateAttachmentHeaderBytes(
  fileName: string,
  bytes: Uint8Array,
): AttachmentValidationResult {
  const dotIdx = fileName.lastIndexOf('.')
  const ext = dotIdx >= 0 ? fileName.slice(dotIdx + 1).trim().toLowerCase() : ''
  const rule = ext ? ALLOWED_EXTENSION_RULES[ext] : undefined
  if (!rule) {
    return { ok: false, code: 'unsupported_type', fileName }
  }

  if (hasDangerousHeaderBytes(bytes)) {
    return { ok: false, code: 'dangerous_content', fileName }
  }

  if (rule.signature === 'text') {
    for (let i = 0; i < bytes.length; i += 1) {
      if (bytes[i] === 0x00) {
        return { ok: false, code: 'dangerous_content', fileName }
      }
    }
    const sample = readAscii(bytes, 0, 4096)
    if (ACTIVE_TEXT_PAYLOAD_RE.test(sample)) {
      return { ok: false, code: 'dangerous_content', fileName }
    }
    return { ok: true, kind: rule.kind }
  }

  if (!matchesSignature(bytes, rule.signature)) {
    return { ok: false, code: 'invalid_signature', fileName }
  }

  if (rule.signature === 'zip' && scanZipBufferForDangerousEntries(bytes)) {
    return { ok: false, code: 'dangerous_archive_entry', fileName }
  }

  return { ok: true, kind: rule.kind }
}

export async function validateAttachmentFileStrict(
  file: File,
  options: {
    mode: AttachmentPickerMode
    maxBytes: number
    isFileBlocked: (fileName: string) => boolean
  },
): Promise<AttachmentValidationResult> {
  const metaResult = validateAttachmentMetadata(file, options)
  if (!metaResult.ok) return metaResult

  try {
    const dotIdx = file.name.lastIndexOf('.')
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx + 1).trim().toLowerCase() : ''
    const isArchive = ext === 'zip'
    const isText = ext === 'txt' || ext === 'csv'
    const inspectLen = isArchive ? Math.min(file.size, 65536) : isText ? Math.min(file.size, 4096) : Math.min(file.size, 512)
    const buffer = await file.slice(0, inspectLen).arrayBuffer()
    return validateAttachmentHeaderBytes(file.name, new Uint8Array(buffer))
  } catch {
    return { ok: false, code: 'invalid_signature', fileName: file.name }
  }
}
