const path = require('path')
const { BLOCKED_EXECUTABLE_EXT_PATTERN } = require('../config/upload')

const ALLOWED_STORY_MEDIA_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
])

const STORY_MEDIA_MIME_ALIASES = {
  'image/pjpeg': 'image/jpeg',
  'image/jfif': 'image/jpeg',
  'image/x-png': 'image/png',
  'video/x-m4v': 'video/mp4',
  'video/m4v': 'video/mp4',
}

const STORY_MEDIA_EXT_TO_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
}

const ALLOWED_STORY_MEDIA_EXT_PATTERN = /\.(jpe?g|jfif|png|gif|webp|avif|mp4|webm|mov|m4v)$/i

const ALLOWED_STORY_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/ogg',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/webm',
])

const STORY_AUDIO_MIME_ALIASES = {
  'audio/x-mpeg': 'audio/mpeg',
  'audio/m4a': 'audio/mp4',
}

const STORY_AUDIO_EXT_TO_MIME = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
}

const ALLOWED_STORY_AUDIO_EXT_PATTERN = /\.(mp3|m4a|ogg|wav|webm)$/i

function normalizeMime(rawMime, ext, aliasMap, extMap) {
  const baseMime = String(rawMime || '').split(';')[0].trim().toLowerCase()
  const mappedAlias = aliasMap[baseMime] || baseMime
  if (!mappedAlias || mappedAlias === 'application/octet-stream') {
    return extMap[ext] || mappedAlias
  }
  return mappedAlias
}

function storyFileFilter(_req, file, cb) {
  const name = String(file?.originalname || '').trim().toLowerCase()
  const ext = path.extname(name)

  if (BLOCKED_EXECUTABLE_EXT_PATTERN.test(name)) {
    const err = new Error('Định dạng tệp không được phép tải lên vì lý do bảo mật!')
    err.statusCode = 422
    return cb(err)
  }

  if (file?.fieldname === 'music') {
    const normalizedAudioMime = normalizeMime(
      file.mimetype,
      ext,
      STORY_AUDIO_MIME_ALIASES,
      STORY_AUDIO_EXT_TO_MIME,
    )
    const hasAllowedExt = !ext || ALLOWED_STORY_AUDIO_EXT_PATTERN.test(name)
    if (!ALLOWED_STORY_AUDIO_MIMES.has(normalizedAudioMime) || !hasAllowedExt) {
      const err = new Error('Chỉ hỗ trợ tải lên tệp âm thanh hợp lệ (MP3, M4A, OGG, WAV, WEBM)!')
      err.statusCode = 422
      return cb(err)
    }
    file.mimetype = normalizedAudioMime
    return cb(null, true)
  }

  const normalizedMediaMime = normalizeMime(
    file?.mimetype,
    ext,
    STORY_MEDIA_MIME_ALIASES,
    STORY_MEDIA_EXT_TO_MIME,
  )
  const hasAllowedExt = !ext || ALLOWED_STORY_MEDIA_EXT_PATTERN.test(name)
  if (!ALLOWED_STORY_MEDIA_MIMES.has(normalizedMediaMime) || !hasAllowedExt) {
    const err = new Error('Chỉ hỗ trợ tải lên ảnh hoặc video hợp lệ cho Story!')
    err.statusCode = 422
    return cb(err)
  }

  file.mimetype = normalizedMediaMime
  return cb(null, true)
}

module.exports = {
  ALLOWED_STORY_AUDIO_MIMES,
  ALLOWED_STORY_MEDIA_MIMES,
  storyFileFilter,
}
