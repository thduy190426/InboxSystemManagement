const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const multer = require('multer')
const { v2: cloudinary } = require('cloudinary')
const logger = require('../utils/logger')
const { validateUploadFileAgainstModeration } = require('../services/platformSettings.service')
const { PRIVATE_CLOUD_PREFIX, MEDIA_FORMATS } = require('../utils/timelineMediaAccess')
const { createTimelineMediaDelivery } = require('../services/timelineMediaDelivery.service')
const { magicBytesImageMiddleware, magicBytesMessageMiddleware, validateMediaMagicBytes } = require('../utils/uploadMagicBytes')

const LOCAL_UPLOADS_DIR = path.resolve(__dirname, '..', '..', 'uploads')
const avatarStorage = multer.memoryStorage()
const messageStorage = multer.memoryStorage()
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

function resolveSafeExtension(file) {
  const rawExt = path.extname(String(file?.originalname || '')).toLowerCase()
  if (
    rawExt &&
    /^\.[a-z0-9]{1,8}$/.test(rawExt) &&
    !BLOCKED_EXECUTABLE_EXT_PATTERN.test(`file${rawExt}`)
  ) {
    return rawExt
  }
  return MIME_EXTENSION_MAP[String(file?.mimetype || '').toLowerCase()] || '.bin'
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
    const error = new Error('Cloudinary chưa được cấu hình. Vui lòng kiểm tra biến môi trường!')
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

const BLOCKED_EXECUTABLE_EXT_PATTERN =
  /\.(exe|bat|cmd|com|msi|sh|bash|ps1|vbs|js|mjs|cjs|html?|xhtml|svg|php|phtml|jar|scr|dll)$/i

function imageFileFilter(_request, file, callback) {
  const originalName = String(file.originalname || '').toLowerCase()
  if (
    !ALLOWED_RASTER_IMAGE_MIMES.has(file.mimetype) ||
    BLOCKED_EXECUTABLE_EXT_PATTERN.test(originalName)
  ) {
    const error = new Error('Chỉ hỗ trợ upload file ảnh hợp lệ (JPG, PNG, GIF, WEBP, AVIF)!')
    error.statusCode = 422
    callback(error)
    return
  }

  callback(null, true)
}

function messageFileFilter(_request, file, callback) {
  const originalName = String(file.originalname || '').toLowerCase()
  if (BLOCKED_EXECUTABLE_EXT_PATTERN.test(originalName) || file.mimetype === 'image/svg+xml') {
    const error = new Error('Định dạng tệp không được phép tải lên vì lý do bảo mật!')
    error.statusCode = 422
    callback(error)
    return
  }

  const hasSupportedMessageExtension =
    /\.(jpe?g|png|gif|webp|avif|mp3|m4a|ogg|wav|webm|mp4|mov|m4v|pdf|docx?|xlsx?|pptx?|txt|csv|zip|rar)$/i.test(originalName)
  const hasSupportedMime =
    ALLOWED_RASTER_IMAGE_MIMES.has(file.mimetype) ||
    file.mimetype.startsWith('audio/') ||
    file.mimetype.startsWith('video/') ||
    file.mimetype === 'application/pdf' ||
    file.mimetype === 'text/plain' ||
    file.mimetype === 'text/csv' ||
    file.mimetype === 'application/zip' ||
    file.mimetype === 'application/x-rar-compressed' ||
    file.mimetype.includes('officedocument') ||
    file.mimetype === 'application/msword' ||
    file.mimetype === 'application/vnd.ms-excel' ||
    file.mimetype === 'application/vnd.ms-powerpoint'

  if (!hasSupportedMime || !hasSupportedMessageExtension) {
    const error = new Error('Chỉ hỗ trợ gửi ảnh, âm thanh, video hoặc tài liệu hợp lệ trong cuộc trò chuyện!')
    error.statusCode = 422
    callback(error)
    return
  }

  callback(null, true)
}

async function uploadBufferToLocalDisk(file, options = {}) {
  const safeFolder = sanitizeFolderSegment(options.folder)
  const targetDir = path.resolve(LOCAL_UPLOADS_DIR, safeFolder)
  const safeBasePrefix = LOCAL_UPLOADS_DIR.endsWith(path.sep)
    ? LOCAL_UPLOADS_DIR
    : `${LOCAL_UPLOADS_DIR}${path.sep}`
  if (!targetDir.startsWith(safeBasePrefix)) {
    const error = new Error('Đường dẫn lưu trữ tệp cục bộ không hợp lệ!')
    error.statusCode = 400
    throw error
  }

  await fs.promises.mkdir(targetDir, { recursive: true })

  const ext = options.privateTimeline
    ? MIME_EXTENSION_MAP[String(file?.mimetype || '').toLowerCase()]
    : resolveSafeExtension(file)
  if (!ext) throw new Error('Unsupported timeline media format')
  const filename = `${Date.now()}-${crypto.randomUUID().slice(0, 12)}${ext}`
  const targetPath = path.join(targetDir, filename)
  const buffer = Buffer.isBuffer(file?.buffer) ? file.buffer : Buffer.from(file?.buffer || [])

  await fs.promises.writeFile(targetPath, buffer)

  const relativePath = `${safeFolder}/${filename}`
  const publicUrl = `${getLocalPublicBaseUrl(options.request)}/uploads/${relativePath}`
  const mime = String(file?.mimetype || '').toLowerCase()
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
    bytes: buffer.length || file?.size || 0,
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
            const privateError = new Error('Không thể xác minh lưu trữ media riêng tư!')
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

    uploadStream.end(file.buffer)
  }).catch((error) => {
    if (!options.privateTimeline) throw error
    // Provider exceptions may embed signed request URLs or credentials.
    const safeError = new Error('Không thể lưu media riêng tư. Vui lòng thử lại sau!')
    safeError.statusCode = 503
    throw safeError
  })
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
          return response.status(422).json({
            message: 'Tệp vượt quá giới hạn dung lượng tối đa (50 MB)!',
          })
        }
        const tierLimitMB = getEntitlements(request.user.plan_tier, request.user.role).maxAttachmentSizeMB
        if (fileSizeBytes > tierLimitMB * 1024 * 1024 && tierLimitMB < 50) {
          const plusLimitMB = getPlanDefinition('plus').entitlements.maxAttachmentSizeMB
          const requiredTier = fileSizeBytes > plusLimitMB * 1024 * 1024 ? 'pro' : 'plus'
          return response.status(403).json(
            buildUpgradeRequiredPayload({
              feature: 'attachment_size',
              requiredTier,
              currentTier,
              limit: tierLimitMB,
              message: `Gói hiện tại hỗ trợ gửi tệp tối đa ${tierLimitMB} MB. Nâng cấp lên gói ${requiredTier === 'pro' ? 'Pro' : 'Plus'} để gửi tệp lớn hơn!`,
            }),
          )
        }
        effectiveOptions.maxSizeCapMB = tierLimitMB
      }

      const check = await validateUploadFileAgainstModeration(request.file, effectiveOptions)
      if (!check.allowed) {
        return response.status(check.statusCode || 422).json({
          message: check.message,
        })
      }
      next()
    } catch (error) {
      next(error)
    }
  }
}

// magic-byte validators extracted to ../utils/uploadMagicBytes

const avatarUpload = {
  single(fieldName) {
    return [
      avatarMulter.single(fieldName),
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

module.exports = {
  LOCAL_UPLOADS_DIR,
  deliverTimelineMedia: createTimelineMediaDelivery({ uploadsDir: LOCAL_UPLOADS_DIR, cloudinary }),
  BLOCKED_EXECUTABLE_EXT_PATTERN,
  isCloudinaryConfigured,
  shouldUseLocalUploadFallback,
  avatarUpload,
  coverUpload,
  messageUpload,
  backgroundUpload,
  moderationUploadMiddleware,
  uploadBufferToCloudinary,
  uploadBufferToLocalDisk,
  deleteStoredMedia,
  validateMediaMagicBytes,
}
