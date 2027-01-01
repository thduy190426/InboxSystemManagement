const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')
const multer = require('multer')
const { v2: cloudinary } = require('cloudinary')
const logger = require('../utils/logger')
const { validateUploadFileAgainstModeration } = require('../services/platformSettings.service')
const { PRIVATE_CLOUD_PREFIX, MEDIA_FORMATS } = require('../utils/timelineMediaAccess')
const { createTimelineMediaDelivery } = require('../services/timelineMediaDelivery.service')
const { magicBytesImageMiddleware, magicBytesMessageMiddleware, validateMediaMagicBytes } = require('../utils/uploadMagicBytes')

const LOCAL_UPLOADS_DIR = path.resolve(__dirname, '..', '..', 'uploads')
const TEMP_UPLOAD_DIR = path.join(os.tmpdir(), 'inbox-system-uploads')

function createTempDiskStorage() {
  return multer.diskStorage({
    destination(_req, _file, cb) {
      fs.mkdir(TEMP_UPLOAD_DIR, { recursive: true }, (err) => cb(err, TEMP_UPLOAD_DIR))
    },
    filename(_req, _file, cb) {
      cb(null, `${Date.now()}-${crypto.randomUUID()}.upload`)
    },
  })
}

const avatarStorage = createTempDiskStorage()
const messageStorage = createTempDiskStorage()
const AVATAR_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024
const MESSAGE_UPLOAD_CEILING_BYTES = 50 * 1024 * 1024

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
})

const MIME_EXTENSION_MAP = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/ogg': '.ogg',
  'audio/wav': '.wav',
  'audio/webm': '.webm',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'text/markdown': '.md',
  'text/x-markdown': '.md',
  'application/json': '.json',
  'text/json': '.json',
  'application/zip': '.zip',
  'application/x-rar-compressed': '.rar',
}

function isCloudinaryConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET,
  )
}

function shouldUseLocalUploadFallback() {
  const allowProdLocal = String(process.env.ALLOW_LOCAL_UPLOADS || '').trim().toLowerCase() === 'true'
  return !isCloudinaryConfigured() && (process.env.NODE_ENV !== 'production' || allowProdLocal)
}

function sanitizeFolderSegment(folderName) {
  const cleaned = String(folderName || 'misc')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
  return cleaned || 'misc'
}

function normalizeMimeType(rawMime) {
  const base = String(rawMime || '').split(';')[0].trim().toLowerCase()
  if (base === 'video/x-matroska') return 'video/webm'
  if (base === 'audio/x-matroska') return 'audio/webm'
  return base
}

function resolveSafeExtension(file) {
  const rawExt = path.extname(String(file?.originalname || '')).toLowerCase()
  if (
    rawExt &&
    /^\.[a-z0-9]{1,8}$/.test(rawExt) &&
    !BLOCKED_EXECUTABLE_EXT_PATTERN.test(`file${rawExt}`)
  ) {
    return rawExt
  }
  return MIME_EXTENSION_MAP[normalizeMimeType(file?.mimetype)] || '.bin'
}

function getLocalPublicBaseUrl(request) {
  const explicitOrigin = String(process.env.PUBLIC_API_ORIGIN || '').trim().replace(/\/+$/, '')
  if (explicitOrigin) {
    return explicitOrigin
  }
  if (request && typeof request.get === 'function') {
    const host = request.get('host')
    if (host) {
      return `${request.protocol || 'http'}://${host}`
    }
  }
  const port = Number(process.env.PORT || 4000)
  return `http://127.0.0.1:${port}`
}

function getCloudinaryFolder(folderName) {
  const rootFolder = process.env.CLOUDINARY_ROOT_FOLDER || 'inbox-system-management'

  return `${rootFolder}/${folderName}`
}

function assertCloudinaryConfigured() {
  if (!isCloudinaryConfigured()) {
    const error = new Error('Cloudinary chưa được cấu hình. Vui lòng kiểm tra biến môi trường.')
    error.statusCode = 500
    throw error
  }
}

const ALLOWED_RASTER_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
])

const BIDI_OR_CONTROL_NAME_RE = /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/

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

const BLOCKED_EXECUTABLE_EXT_PATTERN = new RegExp(`\\.(${Array.from(DANGEROUS_EXT_SET).join('|')})$`, 'i')

const MESSAGE_EXTENSION_MIMES = {
  jpg: ['image/jpeg', 'image/jpg'],
  jpeg: ['image/jpeg', 'image/jpg'],
  png: ['image/png'],
  gif: ['image/gif'],
  webp: ['image/webp'],
  avif: ['image/avif'],
  mp3: ['audio/mpeg', 'audio/mp3'],
  m4a: ['audio/mp4', 'audio/x-m4a', 'audio/m4a'],
  aac: ['audio/aac', 'audio/x-aac', 'audio/mp4'],
  ogg: ['audio/ogg', 'application/ogg'],
  wav: ['audio/wav', 'audio/wave', 'audio/x-wav'],
  mp4: ['video/mp4'],
  m4v: ['video/x-m4v', 'video/mp4'],
  mov: ['video/quicktime'],
  webm: ['video/webm', 'audio/webm'],
  pdf: ['application/pdf'],
  doc: ['application/msword'],
  xls: ['application/vnd.ms-excel'],
  ppt: ['application/vnd.ms-powerpoint'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  txt: ['text/plain'],
  log: ['text/plain'],
  md: ['text/markdown', 'text/x-markdown', 'text/plain'],
  markdown: ['text/markdown', 'text/x-markdown', 'text/plain'],
  csv: ['text/csv', 'application/vnd.ms-excel', 'text/plain'],
  json: ['application/json', 'text/json', 'text/plain'],
  zip: ['application/zip', 'application/x-zip-compressed'],
  rar: ['application/x-rar-compressed', 'application/vnd.rar'],
}

function hasDangerousExtensionToken(fileName) {
  const parts = String(fileName || '').toLowerCase().split('.')
  if (parts.length < 2) return false
  for (let i = 1; i < parts.length; i += 1) {
    const ext = parts[i].trim()
    if (ext && DANGEROUS_EXT_SET.has(ext)) {
      return true
    }
  }
  return false
}

function hasUnsafeFilenameChars(fileName) {
  const raw = String(fileName || '')
  return BIDI_OR_CONTROL_NAME_RE.test(raw) || raw.includes('/') || raw.includes('\\')
}

function extractExtension(fileName) {
  const raw = String(fileName || '')
  const dotIdx = raw.lastIndexOf('.')
  return dotIdx >= 0 ? raw.slice(dotIdx + 1).trim().toLowerCase() : ''
}

function imageFileFilter(_request, file, callback) {
  const originalName = String(file.originalname || '')
  const mime = normalizeMimeType(file.mimetype)
  const ext = extractExtension(originalName)
  if (
    hasUnsafeFilenameChars(originalName) ||
    !ALLOWED_RASTER_IMAGE_MIMES.has(mime) ||
    !['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif'].includes(ext) ||
    hasDangerousExtensionToken(originalName)
  ) {
    const error = new Error('Chỉ hỗ trợ upload file ảnh hợp lệ (JPG, PNG, GIF, WEBP, AVIF)')
    error.statusCode = 422
    callback(error)
    return
  }

  file.mimetype = mime
  callback(null, true)
}

function messageFileFilter(_request, file, callback) {
  const originalName = String(file.originalname || '')
  const mime = normalizeMimeType(file.mimetype)
  if (
    hasUnsafeFilenameChars(originalName) ||
    hasDangerousExtensionToken(originalName) ||
    mime === 'image/svg+xml' ||
    mime === 'text/html' ||
    mime === 'application/xhtml+xml'
  ) {
    const error = new Error('Định dạng tệp không được phép tải lên vì lý do bảo mật')
    error.statusCode = 422
    callback(error)
    return
  }

  const ext = extractExtension(originalName)
  const allowedMimes = MESSAGE_EXTENSION_MIMES[ext]
  if (!allowedMimes || !allowedMimes.includes(mime)) {
    const error = new Error('Chỉ hỗ trợ gửi ảnh, âm thanh, video hoặc tài liệu hợp lệ trong cuộc trò chuyện')
    error.statusCode = 422
    callback(error)
    return
  }

  file.mimetype = mime
  callback(null, true)
}

async function uploadBufferToLocalDisk(file, options = {}) {
  const safeFolder = sanitizeFolderSegment(options.folder)
  const targetDir = path.resolve(LOCAL_UPLOADS_DIR, safeFolder)
  const safeBasePrefix = LOCAL_UPLOADS_DIR.endsWith(path.sep)
    ? LOCAL_UPLOADS_DIR
    : `${LOCAL_UPLOADS_DIR}${path.sep}`
  if (!targetDir.startsWith(safeBasePrefix)) {
    const error = new Error('Đường dẫn lưu trữ tệp cục bộ không hợp lệ')
    error.statusCode = 400
    throw error
  }

  await fs.promises.mkdir(targetDir, { recursive: true })

  const ext = options.privateTimeline
    ? MIME_EXTENSION_MAP[normalizeMimeType(file?.mimetype)]
    : resolveSafeExtension(file)
  if (!ext) throw new Error('Unsupported timeline media format')
  const filename = `${Date.now()}-${crypto.randomUUID().slice(0, 12)}${ext}`
  const targetPath = path.join(targetDir, filename)
  let bytesWritten = 0
  if (file?.path) {
    await fs.promises.copyFile(file.path, targetPath)
    const stat = await fs.promises.stat(targetPath)
    bytesWritten = stat.size
  } else {
    const buffer = Buffer.isBuffer(file?.buffer) ? file.buffer : Buffer.from(file?.buffer || [])
    await fs.promises.writeFile(targetPath, buffer)
    bytesWritten = buffer.length
  }

  const relativePath = `${safeFolder}/${filename}`
  const publicUrl = `${getLocalPublicBaseUrl(options.request)}/uploads/${relativePath}`
  const mime = normalizeMimeType(file?.mimetype)
  const inferredResourceType =
    options.resourceType && options.resourceType !== 'auto'
      ? options.resourceType
      : mime.startsWith('image/')
        ? 'image'
        : mime.startsWith('video/') || mime.startsWith('audio/')
          ? 'video'
          : 'raw'

  logger.info(`[LOCAL_UPLOAD] Đã lưu tệp cục bộ tại backend/uploads/${relativePath}`)

  return {
    public_id: `local/${relativePath}`,
    resource_type: inferredResourceType,
    secure_url: publicUrl,
    url: publicUrl,
    format: ext.replace(/^\./, '') || null,
    bytes: bytesWritten || file?.size || 0,
    storage: 'local',
  }
}

function uploadBufferToCloudinary(file, options = {}) {
  if (shouldUseLocalUploadFallback()) {
    return uploadBufferToLocalDisk(file, options)
  }

  assertCloudinaryConfigured()

  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        resource_type: options.resourceType,
        folder: getCloudinaryFolder(options.folder),
        use_filename: true,
        unique_filename: true,
        overwrite: false,
        ...(options.privateTimeline ? { type: 'authenticated', use_filename: false } : {}),
      },
      (error, result) => {
        if (error) {
          reject(error)
          return
        }

        if (options.privateTimeline) {
          const format = String(result?.format || '').toLowerCase()
          if (result?.type !== 'authenticated' || !result?.public_id || !MEDIA_FORMATS[format]) {
            const privateError = new Error('Không thể xác minh lưu trữ media riêng tư')
            privateError.statusCode = 503
            reject(privateError)
            return
          }
          // Persist a storage marker, never the provider's signed delivery capability.
          resolve({ ...result, secure_url: `${PRIVATE_CLOUD_PREFIX}${format}`, url: undefined })
          return
        }
        resolve(result)
      },
    )

    if (file?.path) {
      const readStream = fs.createReadStream(file.path)
      readStream.on('error', (err) => {
        uploadStream.destroy(err)
        reject(err)
      })
      readStream.pipe(uploadStream)
    } else {
      uploadStream.end(file.buffer)
    }
  }).catch((error) => {
    if (!options.privateTimeline) throw error
    // Provider exceptions may embed signed request URLs or credentials.
    const safeError = new Error('Không thể lưu media riêng tư. Vui lòng thử lại sau.')
    safeError.statusCode = 503
    throw safeError
  })
}

function attachTempUploadCleanupMiddleware(request, response, next) {
  const file = request.file
  if (file?.path && response && typeof response.once === 'function') {
    const cleanup = () => {
      void cleanupTempUploadFiles(file)
    }
    response.once('finish', cleanup)
    response.once('close', cleanup)
  }
  next()
}

function cloudinaryUploadMiddleware(options) {
  return async (request, _response, next) => {
    if (!request.file) {
      next()
      return
    }

    try {
      const result = await uploadBufferToCloudinary(request.file, {
        ...options,
        request,
      })

      request.file.cloudinary = {
        publicId: result.public_id,
        resourceType: result.resource_type,
        secureUrl: result.secure_url,
        url: result.secure_url || result.url,
        format: result.format || null,
        bytes: result.bytes || request.file.size,
      }
      next()
    } catch (error) {
      next(error)
    } finally {
      await cleanupTempUploadFiles(request.file)
    }
  }
}

const avatarMulter = multer({
  storage: avatarStorage,
  fileFilter: imageFileFilter,
  limits: {
    fileSize: AVATAR_UPLOAD_SIZE_BYTES,
  },
})

const messageMulter = multer({
  storage: messageStorage,
  fileFilter: messageFileFilter,
  limits: {
    fileSize: MESSAGE_UPLOAD_CEILING_BYTES,
  },
})

const {
  buildUpgradeRequiredPayload,
  getEntitlements,
  getPlanDefinition,
  resolveEffectiveTier,
} = require('../services/subscriptions/subscriptionPlans')

function moderationUploadMiddleware(options = {}) {
  return async (request, response, next) => {
    if (!request.file) {
      next()
      return
    }

    try {
      const currentTier = resolveEffectiveTier(request.user?.plan_tier, request.user?.role)
      const effectiveOptions = { ...options }
      if (options.applyTierLimit && request.user) {
        const fileSizeBytes = Number(request.file.size || 0)
        if (fileSizeBytes > 50 * 1024 * 1024) {
          await cleanupTempUploadFiles(request.file)
          return response.status(422).json({
            message: 'Tệp vượt quá giới hạn dung lượng tối đa (50 MB)',
          })
        }
        const tierLimitMB = getEntitlements(request.user.plan_tier, request.user.role).maxAttachmentSizeMB
        if (fileSizeBytes > tierLimitMB * 1024 * 1024 && tierLimitMB < 50) {
          await cleanupTempUploadFiles(request.file)
          const plusLimitMB = getPlanDefinition('plus').entitlements.maxAttachmentSizeMB
          const requiredTier = fileSizeBytes > plusLimitMB * 1024 * 1024 ? 'pro' : 'plus'
          return response.status(403).json(
            buildUpgradeRequiredPayload({
              feature: 'attachment_size',
              requiredTier,
              currentTier,
              limit: tierLimitMB,
              message: `Gói hiện tại hỗ trợ gửi tệp tối đa ${tierLimitMB} MB. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để gửi tệp lớn hơn.`,
            }),
          )
        }
        effectiveOptions.maxSizeCapMB = tierLimitMB
      }

      const check = await validateUploadFileAgainstModeration(request.file, effectiveOptions)
      if (!check.allowed) {
        await cleanupTempUploadFiles(request.file)
        return response.status(check.statusCode || 422).json({
          message: check.message,
        })
      }
      next()
    } catch (error) {
      await cleanupTempUploadFiles(request.file)
      next(error)
    }
  }
}

// magic-byte validators extracted to ../utils/uploadMagicBytes

const avatarUpload = {
  single(fieldName) {
    return [
      avatarMulter.single(fieldName),
      attachTempUploadCleanupMiddleware,
      magicBytesImageMiddleware,
      moderationUploadMiddleware({ maxSizeMBOverride: 10 }),
      cloudinaryUploadMiddleware({
        folder: 'avatars',
        resourceType: 'image',
      }),
    ]
  },
}

const coverUpload = {
  single(fieldName) {
    return [
      avatarMulter.single(fieldName),
      attachTempUploadCleanupMiddleware,
      magicBytesImageMiddleware,
      moderationUploadMiddleware({ maxSizeMBOverride: 10 }),
      cloudinaryUploadMiddleware({
        folder: 'covers',
        resourceType: 'image',
      }),
    ]
  },
}

const messageUpload = {
  single(fieldName) {
    return [
      messageMulter.single(fieldName),
      attachTempUploadCleanupMiddleware,
      magicBytesMessageMiddleware,
      moderationUploadMiddleware({ enforceSizeLimit: true, applyTierLimit: true }),
      cloudinaryUploadMiddleware({
        folder: 'messages',
        resourceType: 'auto',
      }),
    ]
  },
}

const backgroundUpload = {
  single(fieldName) {
    return [
      avatarMulter.single(fieldName),
      attachTempUploadCleanupMiddleware,
      magicBytesImageMiddleware,
      moderationUploadMiddleware({ maxSizeMBOverride: 10 }),
      cloudinaryUploadMiddleware({
        folder: 'backgrounds',
        resourceType: 'image',
      }),
    ]
  },
}

// validateMediaMagicBytes extracted to ../utils/uploadMagicBytes

async function deleteStoredMedia(mediaUrl, publicId = null, resourceType = 'image') {
  try {
    const safePrefix = LOCAL_UPLOADS_DIR.endsWith(path.sep)
      ? LOCAL_UPLOADS_DIR
      : `${LOCAL_UPLOADS_DIR}${path.sep}`

    if (publicId && String(publicId).startsWith('local/')) {
      const rel = String(publicId).slice('local/'.length)
      const fullPath = path.resolve(LOCAL_UPLOADS_DIR, rel)
      if (fullPath.startsWith(safePrefix)) {
        await fs.promises.unlink(fullPath).catch(() => {})
      }
      return
    }

    if (typeof mediaUrl === 'string' && mediaUrl.includes('/uploads/')) {
      const idx = mediaUrl.indexOf('/uploads/')
      const rel = decodeURIComponent(mediaUrl.slice(idx + '/uploads/'.length).split('?')[0])
      const fullPath = path.resolve(LOCAL_UPLOADS_DIR, rel)
      if (fullPath.startsWith(safePrefix)) {
        await fs.promises.unlink(fullPath).catch(() => {})
      }
      return
    }

    if (isCloudinaryConfigured() && publicId && !String(publicId).startsWith('local/')) {
      await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType,
        ...(String(mediaUrl || '').startsWith(PRIVATE_CLOUD_PREFIX) ? { type: 'authenticated', invalidate: true } : {}),
      }).catch((err) => {
        logger.warn('[upload] Failed to destroy Cloudinary media:', err?.message || err)
      })
    }
  } catch (err) {
    logger.warn('[upload] deleteStoredMedia warning:', err?.message || err)
  }
}

async function readUploadHeaderBytes(file, maxBytes = 64) {
  if (Buffer.isBuffer(file?.buffer)) {
    return file.buffer.subarray(0, maxBytes)
  }
  if (!file?.path) return Buffer.alloc(0)
  let handle = null
  try {
    handle = await fs.promises.open(file.path, 'r')
    const buf = Buffer.alloc(maxBytes)
    const { bytesRead } = await handle.read(buf, 0, maxBytes, 0)
    return buf.subarray(0, bytesRead)
  } finally {
    if (handle) await handle.close().catch(() => undefined)
  }
}

async function cleanupTempUploadFiles(files) {
  const list = Array.isArray(files) ? files : files ? [files] : []
  await Promise.all(
    list
      .filter((file) => file && typeof file.path === 'string' && file.path)
      .map((file) => fs.promises.unlink(file.path).catch(() => undefined)),
  )
}

module.exports = {
  LOCAL_UPLOADS_DIR,
  deliverTimelineMedia: createTimelineMediaDelivery({ uploadsDir: LOCAL_UPLOADS_DIR, cloudinary }),
  BLOCKED_EXECUTABLE_EXT_PATTERN,
  isCloudinaryConfigured,
  shouldUseLocalUploadFallback,
  avatarUpload,
  coverUpload,
  messageUpload,
  messageFileFilter,
  normalizeMimeType,
  backgroundUpload,
  moderationUploadMiddleware,
  uploadBufferToCloudinary,
  uploadBufferToLocalDisk,
  readUploadHeaderBytes,
  cleanupTempUploadFiles,
  deleteStoredMedia,
  validateMediaMagicBytes,
}
