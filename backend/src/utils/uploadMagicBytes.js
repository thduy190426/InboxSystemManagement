const fs = require('node:fs')

const DANGEROUS_ZIP_EXT_SET = new Set([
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

const ACTIVE_TEXT_PAYLOAD_RE =
  /<\s*script\b|<\s*svg\b|<\s*iframe\b|<\s*object\b|<\s*embed\b|<!\s*doctype\s+html|<\s*html\b|<\?php|javascript\s*:|vbscript\s*:|\bon(?:error|load|click|mouseover)\s*=/i

function hasDangerousHeaderBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 2) return false
  if (buffer[0] === 0x4d && buffer[1] === 0x5a) return true
  if (buffer.length >= 4 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) return true
  if (buffer.length >= 4) {
    const m0 = buffer[0]
    const m1 = buffer[1]
    const m2 = buffer[2]
    const m3 = buffer[3]
    const isMachO =
      (m0 === 0xfe && m1 === 0xed && m2 === 0xfa && (m3 === 0xce || m3 === 0xcf)) ||
      ((m0 === 0xce || m0 === 0xcf) && m1 === 0xfa && m2 === 0xed && m3 === 0xfe) ||
      (m0 === 0xca && m1 === 0xfe && m2 === 0xba && m3 === 0xbe)
    if (isMachO) return true
  }
  if (buffer[0] === 0x23 && buffer[1] === 0x21) return true
  const head = buffer.subarray(0, Math.min(256, buffer.length)).toString('utf8').trimStart()
  return /^(?:<\?php|<\s*script\b|<!\s*doctype\s+html|<\s*html\b|<\s*svg\b)/i.test(head)
}

function hasDangerousZipEntryName(entryName) {
  const parts = String(entryName || '').toLowerCase().split('.')
  if (parts.length < 2) return false
  for (let i = 1; i < parts.length; i += 1) {
    const ext = parts[i].trim()
    if (ext && DANGEROUS_ZIP_EXT_SET.has(ext)) return true
  }
  return false
}

function hasDangerousZipEntries(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 30) return false
  let offset = 0
  let scanned = 0
  const maxEntries = 500
  while (offset + 30 <= buffer.length && scanned < maxEntries) {
    const sig = buffer.readUInt32LE(offset)
    if (sig === 0x04034b50) {
      const compressedSize = buffer.readUInt32LE(offset + 18)
      const nameLen = buffer.readUInt16LE(offset + 26)
      const extraLen = buffer.readUInt16LE(offset + 28)
      if (offset + 30 + nameLen > buffer.length) break
      const name = buffer.subarray(offset + 30, offset + 30 + nameLen).toString('utf8')
      if (hasDangerousZipEntryName(name)) return true
      const nextOffset = offset + 30 + nameLen + extraLen + compressedSize
      if (nextOffset <= offset) break
      offset = nextOffset
      scanned += 1
      continue
    }
    if (sig === 0x02014b50 && offset + 46 <= buffer.length) {
      const nameLen = buffer.readUInt16LE(offset + 28)
      const extraLen = buffer.readUInt16LE(offset + 30)
      const commentLen = buffer.readUInt16LE(offset + 32)
      if (offset + 46 + nameLen > buffer.length) break
      const name = buffer.subarray(offset + 46, offset + 46 + nameLen).toString('utf8')
      if (hasDangerousZipEntryName(name)) return true
      offset += 46 + nameLen + extraLen + commentLen
      scanned += 1
      continue
    }
    break
  }
  return false
}

function hasDangerousZipCentralDirectoryEntries(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 46) return false
  let offset = 0
  let scanned = 0
  const maxEntries = 500
  while (offset + 46 <= buffer.length && scanned < maxEntries) {
    const idx = buffer.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), offset)
    if (idx === -1 || idx + 46 > buffer.length) break
    const nameLen = buffer.readUInt16LE(idx + 28)
    const extraLen = buffer.readUInt16LE(idx + 30)
    const commentLen = buffer.readUInt16LE(idx + 32)
    if (idx + 46 + nameLen > buffer.length) break
    const name = buffer.subarray(idx + 46, idx + 46 + nameLen).toString('utf8')
    if (hasDangerousZipEntryName(name)) return true
    offset = idx + 46 + nameLen + extraLen + commentLen
    scanned += 1
  }
  return false
}

async function readFileSlice(filePath, offset, length) {
  let handle = null
  try {
    handle = await fs.promises.open(filePath, 'r')
    const stat = await handle.stat()
    const start = Math.max(0, Math.min(offset, stat.size))
    const toRead = Math.max(0, Math.min(length, stat.size - start))
    if (toRead === 0) return { buffer: Buffer.alloc(0), fileSize: stat.size }
    const buf = Buffer.alloc(toRead)
    const { bytesRead } = await handle.read(buf, 0, toRead, start)
    return { buffer: buf.subarray(0, bytesRead), fileSize: stat.size }
  } finally {
    if (handle) await handle.close().catch(() => undefined)
  }
}

async function unlinkTempUploadQuietly(file) {
  if (file && typeof file.path === 'string' && file.path) {
    await fs.promises.unlink(file.path).catch(() => undefined)
  }
}

function normalizeMimeType(mimetype) {
  const base = String(mimetype || '').split(';')[0].trim().toLowerCase()
  if (base === 'video/x-matroska') return 'video/webm'
  if (base === 'audio/x-matroska') return 'audio/webm'
  return base
}

function validateMediaMagicBytes(buffer, mimetype) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false
  const mime = normalizeMimeType(mimetype)
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  }
  if (mime === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
  }
  if (mime === 'image/gif') {
    const hdr = buffer.subarray(0, 6).toString('ascii')
    return hdr === 'GIF87a' || hdr === 'GIF89a'
  }
  if (mime === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    )
  }
  if (
    mime === 'image/avif' ||
    mime === 'video/mp4' ||
    mime === 'video/x-m4v' ||
    mime === 'video/quicktime' ||
    mime === 'audio/mp4' ||
    mime === 'audio/m4a' ||
    mime === 'audio/x-m4a'
  ) {
    return buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp'
  }
  if (mime === 'video/webm' || mime === 'audio/webm') {
    return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3
  }
  if (mime === 'audio/mpeg' || mime === 'audio/mp3') {
    const isId3 = buffer.subarray(0, 3).toString('ascii') === 'ID3'
    const isFrameSync = buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0
    return isId3 || isFrameSync
  }
  if (mime === 'audio/aac' || mime === 'audio/x-aac') {
    const isAdts = buffer[0] === 0xff && (buffer[1] & 0xf0) === 0xf0
    const isId3 = buffer.subarray(0, 3).toString('ascii') === 'ID3'
    const isFtyp = buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp'
    return isAdts || isId3 || isFtyp
  }
  if (mime === 'audio/ogg' || mime === 'application/ogg') {
    return buffer.subarray(0, 4).toString('ascii') === 'OggS'
  }
  if (mime === 'audio/wav' || mime === 'audio/wave' || mime === 'audio/x-wav') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WAVE'
    )
  }
  return false
}

function magicBytesImageMiddleware(request, response, next) {
  if (!request.file) {
    next()
    return
  }
  if (Buffer.isBuffer(request.file.buffer)) {
    if (!validateMediaMagicBytes(request.file.buffer, request.file.mimetype)) {
      return response.status(422).json({
        message: 'Nội dung tệp ảnh không hợp lệ hoặc không khớp định dạng',
      })
    }
    next()
    return
  }
  if (request.file.path) {
    readFileSlice(request.file.path, 0, 64)
      .then(async ({ buffer }) => {
        if (!validateMediaMagicBytes(buffer, request.file.mimetype)) {
          await unlinkTempUploadQuietly(request.file)
          return response.status(422).json({
            message: 'Nội dung tệp ảnh không hợp lệ hoặc không khớp định dạng',
          })
        }
        next()
      })
      .catch(async (error) => {
        await unlinkTempUploadQuietly(request.file)
        next(error)
      })
    return
  }
  return response.status(422).json({
    message: 'Nội dung tệp ảnh không hợp lệ hoặc không khớp định dạng',
  })
}

function inspectMessageMagicBytesBuffer(buffer, mime, tailBuffer = null) {
  if (hasDangerousHeaderBytes(buffer)) {
    return 'Tệp bị từ chối do phát hiện nội dung thực thi hoặc mã độc tiềm ẩn'
  }
  if (
    mime === 'text/plain' ||
    mime === 'text/csv' ||
    mime === 'text/markdown' ||
    mime === 'text/x-markdown' ||
    mime === 'application/json' ||
    mime === 'text/json'
  ) {
    const sampleBuf = Buffer.isBuffer(buffer) ? buffer.subarray(0, Math.min(8192, buffer.length)) : Buffer.alloc(0)
    if (sampleBuf.includes(0x00) || ACTIVE_TEXT_PAYLOAD_RE.test(sampleBuf.toString('utf8'))) {
      return 'Tệp văn bản chứa nội dung không an toàn hoặc mã thực thi'
    }
    return null
  }
  if (mime.startsWith('image/') || mime.startsWith('video/') || mime.startsWith('audio/')) {
    if (!validateMediaMagicBytes(buffer, mime)) {
      return 'Nội dung tệp media không hợp lệ hoặc không khớp định dạng'
    }
    return null
  }
  if (mime === 'application/pdf') {
    const isPdf = Buffer.isBuffer(buffer) && buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-'
    if (!isPdf) {
      return 'Nội dung tệp PDF không hợp lệ'
    }
    return null
  }
  const ZIP_BASED_MIMES = new Set([
    'application/zip',
    'application/x-zip-compressed',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ])
  if (ZIP_BASED_MIMES.has(mime)) {
    const isZip =
      Buffer.isBuffer(buffer) &&
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
      (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08)
    if (!isZip) {
      return 'Nội dung tệp nén hoặc tài liệu Office không hợp lệ'
    }
    if (
      (mime === 'application/zip' || mime === 'application/x-zip-compressed') &&
      (hasDangerousZipEntries(buffer) || (tailBuffer && hasDangerousZipCentralDirectoryEntries(tailBuffer)))
    ) {
      return 'Tệp nén ZIP chứa tệp thực thi hoặc định dạng nguy hiểm bị chặn'
    }
    return null
  }
  if (mime === 'application/x-rar-compressed' || mime === 'application/vnd.rar') {
    const isRar =
      Buffer.isBuffer(buffer) &&
      buffer.length >= 7 &&
      buffer[0] === 0x52 &&
      buffer[1] === 0x61 &&
      buffer[2] === 0x72 &&
      buffer[3] === 0x21 &&
      buffer[4] === 0x1a &&
      buffer[5] === 0x07
    if (!isRar) {
      return 'Nội dung tệp RAR không hợp lệ'
    }
    return null
  }
  if (mime === 'application/x-7z-compressed') {
    const is7z =
      Buffer.isBuffer(buffer) &&
      buffer.length >= 6 &&
      buffer[0] === 0x37 &&
      buffer[1] === 0x7a &&
      buffer[2] === 0xbc &&
      buffer[3] === 0xaf &&
      buffer[4] === 0x27 &&
      buffer[5] === 0x1c
    if (!is7z) {
      return 'Nội dung tệp 7z không hợp lệ'
    }
    return null
  }
  const OLE2_OFFICE_MIMES = new Set([
    'application/msword',
    'application/vnd.ms-excel',
    'application/vnd.ms-powerpoint',
  ])
  if (OLE2_OFFICE_MIMES.has(mime)) {
    const isOle2 =
      Buffer.isBuffer(buffer) &&
      buffer.length >= 8 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0 &&
      buffer[4] === 0xa1 &&
      buffer[5] === 0xb1 &&
      buffer[6] === 0x1a &&
      buffer[7] === 0xe1
    if (!isOle2) {
      return 'Nội dung tài liệu Office cũ (OLE2) không hợp lệ'
    }
  }
  return null
}

function magicBytesMessageMiddleware(request, response, next) {
  if (!request.file) {
    next()
    return
  }
  const mime = normalizeMimeType(request.file.mimetype)
  request.file.mimetype = mime

  if (Buffer.isBuffer(request.file.buffer)) {
    const errorMessage = inspectMessageMagicBytesBuffer(request.file.buffer, mime)
    if (errorMessage) {
      return response.status(422).json({ message: errorMessage })
    }
    next()
    return
  }

  if (!request.file.path) {
    return response.status(422).json({ message: 'Nội dung tệp tải lên không hợp lệ' })
  }

  const isZipArchive = mime === 'application/zip' || mime === 'application/x-zip-compressed'
  const isTextLike =
    mime === 'text/plain' ||
    mime === 'text/csv' ||
    mime === 'text/markdown' ||
    mime === 'text/x-markdown' ||
    mime === 'application/json' ||
    mime === 'text/json'
  const headBytes = isZipArchive ? 262144 : isTextLike ? 8192 : 256

  ;(async () => {
    const { buffer, fileSize } = await readFileSlice(request.file.path, 0, headBytes)
    let tailBuffer = null
    if (isZipArchive && fileSize > headBytes) {
      const tailLen = Math.min(131072, fileSize)
      const tail = await readFileSlice(request.file.path, fileSize - tailLen, tailLen)
      tailBuffer = tail.buffer
    }
    const errorMessage = inspectMessageMagicBytesBuffer(buffer, mime, tailBuffer)
    if (errorMessage) {
      await unlinkTempUploadQuietly(request.file)
      return response.status(422).json({ message: errorMessage })
    }
    next()
  })().catch(async (error) => {
    await unlinkTempUploadQuietly(request.file)
    next(error)
  })
}

module.exports = {
  hasDangerousHeaderBytes,
  hasDangerousZipEntries,
  magicBytesImageMiddleware,
  magicBytesMessageMiddleware,
  validateMediaMagicBytes,
}
