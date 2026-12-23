function validateMediaMagicBytes(buffer, mimetype) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false
  const mime = String(mimetype || '').toLowerCase()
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
    mime === 'video/quicktime' ||
    mime === 'audio/mp4' ||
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
  if (mime === 'audio/ogg') {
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
  if (!validateMediaMagicBytes(request.file.buffer, request.file.mimetype)) {
    return response.status(422).json({
      message: 'Nội dung tệp ảnh không hợp lệ hoặc không khớp định dạng!',
    })
  }
  next()
}

function magicBytesMessageMiddleware(request, response, next) {
  if (!request.file) {
    next()
    return
  }
  const mime = String(request.file.mimetype || '').toLowerCase()
  const buffer = request.file.buffer
  if (mime.startsWith('image/') || mime.startsWith('video/') || mime.startsWith('audio/')) {
    if (!validateMediaMagicBytes(buffer, mime)) {
      return response.status(422).json({
        message: 'Nội dung tệp media không hợp lệ hoặc không khớp định dạng!',
      })
    }
    next()
    return
  }
  if (mime === 'application/pdf') {
    const isPdf = Buffer.isBuffer(buffer) && buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-'
    if (!isPdf) {
      return response.status(422).json({
        message: 'Nội dung tệp PDF không hợp lệ!',
      })
    }
  }
  next()
}

module.exports = {
  magicBytesImageMiddleware,
  magicBytesMessageMiddleware,
  validateMediaMagicBytes,
}
