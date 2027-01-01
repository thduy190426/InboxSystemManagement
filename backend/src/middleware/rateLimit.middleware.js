const buckets = new Map()
const MAX_BUCKETS = 50000
let customStore = null

function setRateLimitStore(adapter) {
  if (adapter && typeof adapter.consume !== 'function') {
    throw new TypeError('Rate limit store adapter must implement consume(key, limit, windowMs)')
  }
  customStore = adapter || null
}

function getClientIp(request) {
  return request.ip || request.socket?.remoteAddress || 'unknown'
}

function isLoopbackIp(rawIp) {
  const ip = String(rawIp || '').trim().toLowerCase()
  return (
    ip === '127.0.0.1' ||
    ip === '::1' ||
    ip === '::ffff:127.0.0.1' ||
    ip === 'localhost'
  )
}

function resetRateLimitBuckets() {
  buckets.clear()
}

function cleanupExpiredBuckets(defaultMaxIdleTimeMs = 15 * 60 * 1000) {
  const now = Date.now()
  for (const [key, entry] of buckets.entries()) {
    if (Array.isArray(entry)) {
      if (entry.length === 0 || now - entry[entry.length - 1] >= defaultMaxIdleTimeMs) {
        buckets.delete(key)
      }
      continue
    }
    if (!entry || typeof entry !== 'object') {
      buckets.delete(key)
      continue
    }
    const ttlMs = (entry.windowMs || defaultMaxIdleTimeMs) * 2
    const lastHit = Number(entry.lastHit || entry.windowStart || 0)
    if (now - lastHit >= ttlMs) {
      buckets.delete(key)
    }
  }
}

function consumeSlidingWindowCounter(key, limit, windowMs, now = Date.now()) {
  const existing = buckets.get(key)
  let windowStart = now
  let count = 0
  let prevCount = 0

  if (existing && !Array.isArray(existing) && typeof existing.windowStart === 'number') {
    const elapsed = now - existing.windowStart
    if (elapsed < windowMs) {
      windowStart = existing.windowStart
      count = existing.count
      prevCount = existing.prevCount
    } else if (elapsed < windowMs * 2) {
      windowStart = existing.windowStart + windowMs
      prevCount = existing.count
      count = 0
    }
  } else if (Array.isArray(existing) && existing.length > 0) {
    count = existing.filter((ts) => now - ts < windowMs).length
  }

  const elapsedInWindow = Math.max(0, now - windowStart)
  const weight = Math.max(0, 1 - elapsedInWindow / windowMs)
  const estimatedHits = count + prevCount * weight

  if (estimatedHits >= limit) {
    const resetAt = Math.ceil((windowStart + windowMs) / 1000)
    const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - elapsedInWindow) / 1000))
    return { allowed: false, remaining: 0, retryAfterSeconds, resetAt }
  }

  const nextCount = count + 1
  if (!buckets.has(key) && buckets.size >= MAX_BUCKETS) {
    cleanupExpiredBuckets()
    if (buckets.size >= MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value
      if (oldestKey !== undefined) {
        buckets.delete(oldestKey)
      }
    }
  }
  buckets.set(key, { windowMs, windowStart, count: nextCount, prevCount, lastHit: now })

  const remaining = Math.max(0, Math.floor(limit - (nextCount + prevCount * weight)))
  const resetAt = Math.ceil((windowStart + windowMs) / 1000)
  return { allowed: true, remaining, retryAfterSeconds: 0, resetAt }
}

function checkSocketRateLimit(key, limit, windowMs) {
  return consumeSlidingWindowCounter(`ws:${key}`, limit, windowMs).allowed
}

const cleanupInterval = setInterval(() => {
  cleanupExpiredBuckets()
}, 5 * 60 * 1000)

if (cleanupInterval.unref) {
  cleanupInterval.unref()
}

function createRateLimiter({
  limit,
  windowMs,
  keyPrefix,
  message = 'Bạn thao tác quá nhanh. Vui lòng thử lại sau.',
  keyGenerator,
  skip,
}) {
  return function rateLimiter(request, response, next) {
    if (skip && skip(request)) {
      return next()
    }
    const identity = keyGenerator
      ? keyGenerator(request)
      : request.user?.id
        ? `user:${request.user.id}`
        : `ip:${getClientIp(request)}`
    const key = `${keyPrefix}:${identity}`

    const finalize = (result) => {
      response.setHeader('X-RateLimit-Limit', String(limit))
      response.setHeader('X-RateLimit-Remaining', String(result.remaining))
      if (result.resetAt) {
        response.setHeader('X-RateLimit-Reset', String(result.resetAt))
      }

      if (!result.allowed) {
        const retryAfterSeconds = Math.max(1, Number(result.retryAfterSeconds || 1))
        response.setHeader('Retry-After', String(retryAfterSeconds))
        return response.status(429).json({
          message,
          retryAfterSeconds,
        })
      }

      return next()
    }

    if (customStore) {
      Promise.resolve(customStore.consume(key, limit, windowMs))
        .then(finalize)
        .catch(() => finalize(consumeSlidingWindowCounter(key, limit, windowMs)))
      return undefined
    }

    return finalize(consumeSlidingWindowCounter(key, limit, windowMs))
  }
}

const authRateLimitKey = (request) => `ip:${getClientIp(request)}`
const authEmailRateLimitKey = (request) => {
  const rawEmail = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : ''
  return rawEmail ? `ip:${getClientIp(request)}:email:${rawEmail}` : `ip:${getClientIp(request)}`
}
const userRateLimitKey = (request) =>
  request.user?.id ? `user:${request.user.id}` : `ip:${getClientIp(request)}`

const loginRateLimit = createRateLimiter({
  keyPrefix: 'auth:login',
  keyGenerator: authRateLimitKey,
  limit: 8,
  windowMs: 15 * 60 * 1000,
  message: 'Đăng nhập quá nhiều lần. Vui lòng thử lại sau.',
})

const registerRateLimit = createRateLimiter({
  keyPrefix: 'auth:register',
  keyGenerator: authRateLimitKey,
  limit: 5,
  windowMs: 60 * 60 * 1000,
  message: 'Đăng ký quá nhiều lần. Vui lòng thử lại sau.',
})

const oauthRateLimit = createRateLimiter({
  keyPrefix: 'auth:oauth',
  keyGenerator: authRateLimitKey,
  limit: 15,
  windowMs: 15 * 60 * 1000,
  message: 'Đăng nhập mạng xã hội quá nhanh. Vui lòng thử lại sau.',
})

const forgotPasswordRateLimit = createRateLimiter({
  keyPrefix: 'auth:forgot-password',
  keyGenerator: authEmailRateLimitKey,
  limit: 6,
  windowMs: 60 * 60 * 1000,
  message: 'Yêu cầu đặt lại mật khẩu quá nhiều lần. Vui lòng thử lại sau.',
})

const resetPasswordRateLimit = createRateLimiter({
  keyPrefix: 'auth:reset-password',
  keyGenerator: authEmailRateLimitKey,
  limit: 12,
  windowMs: 60 * 60 * 1000,
  message: 'Thử đặt lại mật khẩu quá nhiều lần. Vui lòng thử lại sau.',
})

const verificationRateLimit = createRateLimiter({
  keyPrefix: 'auth:verification',
  keyGenerator: authEmailRateLimitKey,
  limit: 12,
  windowMs: 60 * 60 * 1000,
  message: 'Thử xác thực quá nhiều lần. Vui lòng thử lại sau.',
})

const resendVerificationRateLimit = createRateLimiter({
  keyPrefix: 'auth:resend-verification',
  keyGenerator: authEmailRateLimitKey,
  limit: 6,
  windowMs: 60 * 60 * 1000,
  message: 'Yêu cầu gửi lại mã quá nhiều lần. Vui lòng thử lại sau.',
})

const login2FARateLimit = createRateLimiter({
  keyPrefix: 'auth:login-2fa',
  keyGenerator: authRateLimitKey,
  limit: 10,
  windowMs: 15 * 60 * 1000,
  message: 'Thử mã xác thực 2 bước quá nhiều lần. Vui lòng thử lại sau.',
})

const verify2FASetupRateLimit = createRateLimiter({
  keyPrefix: 'auth:verify-2fa',
  keyGenerator: userRateLimitKey,
  limit: 10,
  windowMs: 15 * 60 * 1000,
  message: 'Thử mã xác thực 2FA quá nhiều lần. Vui lòng thử lại sau.',
})

const presenceRateLimit = createRateLimiter({
  keyPrefix: 'auth:presence',
  keyGenerator: userRateLimitKey,
  limit: 60,
  windowMs: 60 * 1000,
  message: 'Cập nhật trạng thái trực tuyến quá thường xuyên',
})

const createStoryRateLimit = createRateLimiter({
  keyPrefix: 'stories:create',
  keyGenerator: userRateLimitKey,
  limit: 5,
  windowMs: 10 * 60 * 1000,
  message: 'Bạn đăng story quá nhanh. Vui lòng chờ vài phút rồi thử lại.',
})

const sendMessageRateLimit = createRateLimiter({
  keyPrefix: 'messages:create',
  keyGenerator: userRateLimitKey,
  limit: 20,
  windowMs: 60 * 1000,
  message: 'Gửi tin nhắn quá nhanh. Vui lòng thử lại sau.',
})

const attachmentUploadRateLimit = createRateLimiter({
  keyPrefix: 'messages:attachments',
  keyGenerator: userRateLimitKey,
  limit: 10,
  windowMs: 60 * 1000,
  message: 'Bạn tải tệp lên quá nhanh. Vui lòng chờ trong giây lát.',
})

const createConversationRateLimit = createRateLimiter({
  keyPrefix: 'conversations:direct',
  keyGenerator: userRateLimitKey,
  limit: 15,
  windowMs: 60 * 1000,
  message: 'Tạo cuộc trò chuyện quá nhanh. Vui lòng thử lại sau.',
})

const createGroupRateLimit = createRateLimiter({
  keyPrefix: 'conversations:create-group',
  keyGenerator: userRateLimitKey,
  limit: 5,
  windowMs: 10 * 60 * 1000,
  message: 'Bạn tạo nhóm quá nhiều lần. Vui lòng thử lại sau vài phút.',
})

const typingRateLimit = createRateLimiter({
  keyPrefix: 'conversations:typing',
  keyGenerator: userRateLimitKey,
  limit: 30,
  windowMs: 60 * 1000,
  message: 'Thao tác gõ phím quá nhanh',
})

const reactionRateLimit = createRateLimiter({
  keyPrefix: 'conversations:reactions',
  keyGenerator: userRateLimitKey,
  limit: 60,
  windowMs: 60 * 1000,
  message: 'Thả cảm xúc quá nhanh. Vui lòng chậm lại một chút.',
})

const commentRateLimit = createRateLimiter({
  keyPrefix: 'conversations:comments',
  keyGenerator: userRateLimitKey,
  limit: 30,
  windowMs: 60 * 1000,
  message: 'Bạn bình luận quá nhanh. Vui lòng chậm lại một chút.',
})

const reportMessageRateLimit = createRateLimiter({
  keyPrefix: 'conversations:report',
  keyGenerator: userRateLimitKey,
  limit: 5,
  windowMs: 10 * 60 * 1000,
  message: 'Bạn gửi báo cáo quá nhiều lần. Vui lòng thử lại sau.',
})

const supportTicketRateLimit = createRateLimiter({
  keyPrefix: 'support:tickets',
  keyGenerator: authRateLimitKey,
  limit: 5,
  windowMs: 60 * 60 * 1000,
  message: 'Bạn đã gửi quá nhiều yêu cầu hỗ trợ. Vui lòng thử lại sau.',
})

const groupInviteRateLimit = createRateLimiter({
  keyPrefix: 'conversations:invite',
  keyGenerator: userRateLimitKey,
  limit: 10,
  windowMs: 5 * 60 * 1000,
  message: 'Thao tác mời hoặc tham gia nhóm quá nhanh. Vui lòng thử lại sau.',
})

const friendRequestRateLimit = createRateLimiter({
  keyPrefix: 'contacts:friend-request',
  keyGenerator: userRateLimitKey,
  limit: 10,
  windowMs: 60 * 1000,
  message: 'Bạn gửi lời mời kết bạn quá nhanh. Vui lòng đợi một lát.',
})

const contactMutationRateLimit = createRateLimiter({
  keyPrefix: 'contacts:mutation',
  keyGenerator: userRateLimitKey,
  limit: 30,
  windowMs: 60 * 1000,
  message: 'Bạn thao tác danh bạ quá nhanh. Vui lòng đợi một lát.',
})

const searchRateLimit = createRateLimiter({
  keyPrefix: 'contacts:search',
  keyGenerator: userRateLimitKey,
  limit: 30,
  windowMs: 60 * 1000,
  message: 'Tìm kiếm quá nhiều lần. Vui lòng chậm lại một chút.',
})

const pushSubscriptionRateLimit = createRateLimiter({
  keyPrefix: 'push:subscriptions',
  keyGenerator: userRateLimitKey,
  limit: 20,
  windowMs: 15 * 60 * 1000,
  message: 'Bạn thay đổi đăng ký thông báo đẩy quá nhanh. Vui lòng thử lại sau.',
})

const changePasswordRateLimit = createRateLimiter({
  keyPrefix: 'user:change-password',
  keyGenerator: userRateLimitKey,
  limit: 5,
  windowMs: 15 * 60 * 1000,
  message: 'Đổi mật khẩu quá nhiều lần. Vui lòng thử lại sau.',
})

const uploadAvatarRateLimit = createRateLimiter({
  keyPrefix: 'user:upload-avatar',
  keyGenerator: userRateLimitKey,
  limit: 3,
  windowMs: 60 * 1000,
  message: 'Bạn thay đổi ảnh đại diện quá nhiều lần. Vui lòng thử lại sau.',
})

const updateProfileRateLimit = createRateLimiter({
  keyPrefix: 'user:update-profile',
  keyGenerator: userRateLimitKey,
  limit: 20,
  windowMs: 60 * 1000,
  message: 'Cập nhật hồ sơ quá nhiều lần. Vui lòng chậm lại.',
})

const linkPreviewRateLimit = createRateLimiter({
  keyPrefix: 'utils:link-preview',
  keyGenerator: userRateLimitKey,
  limit: 30,
  windowMs: 60 * 1000,
  message: 'Tải trước liên kết quá nhanh. Vui lòng thử lại sau.',
})

const musicSearchRateLimit = createRateLimiter({
  keyPrefix: 'music:search',
  keyGenerator: userRateLimitKey,
  limit: 45,
  windowMs: 60 * 1000,
  message: 'Tìm kiếm nhạc quá nhanh. Vui lòng thử lại sau.',
})

const placesSearchRateLimit = createRateLimiter({
  keyPrefix: 'places:search',
  keyGenerator: userRateLimitKey,
  limit: 20,
  windowMs: 60 * 1000,
  message: 'Tìm kiếm địa điểm quá nhanh. Vui lòng thử lại sau.',
})

const e2eeUploadKeysRateLimit = createRateLimiter({
  keyPrefix: 'e2ee:upload-keys',
  keyGenerator: userRateLimitKey,
  limit: 30,
  windowMs: 15 * 60 * 1000,
  message: 'Bạn cập nhật khóa E2EE quá nhiều lần. Vui lòng thử lại sau.',
})

const e2eeFetchKeysRateLimit = createRateLimiter({
  keyPrefix: 'e2ee:fetch-keys',
  keyGenerator: userRateLimitKey,
  limit: 120,
  windowMs: 15 * 60 * 1000,
  message: 'Yêu cầu lấy khóa E2EE quá nhanh. Vui lòng chậm lại.',
})

const targetEmailRateLimitKey = (request) => {
  const rawEmail = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : ''
  return rawEmail ? `email:${rawEmail}` : `ip:${getClientIp(request)}`
}

const forgotPasswordTargetEmailRateLimit = createRateLimiter({
  keyPrefix: 'auth:forgot-password-email',
  keyGenerator: targetEmailRateLimitKey,
  limit: 10,
  windowMs: 60 * 60 * 1000,
  message: 'Email này đã nhận quá nhiều yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau.',
})

const resendVerificationTargetEmailRateLimit = createRateLimiter({
  keyPrefix: 'auth:resend-verification-email',
  keyGenerator: targetEmailRateLimitKey,
  limit: 10,
  windowMs: 60 * 60 * 1000,
  message: 'Email này đã nhận quá nhiều yêu cầu gửi lại mã xác thực. Vui lòng thử lại sau.',
})

const noteWriteRateLimit = createRateLimiter({
  keyPrefix: 'notes:write',
  keyGenerator: userRateLimitKey,
  limit: 10,
  windowMs: 10 * 60 * 1000,
  message: 'Bạn cập nhật ghi chú quá nhanh. Vui lòng thử lại sau.',
})

const storyViewRateLimit = createRateLimiter({
  keyPrefix: 'stories:view',
  keyGenerator: userRateLimitKey,
  limit: 120,
  windowMs: 60 * 1000,
  message: 'Yêu cầu xem story quá nhanh. Vui lòng chậm lại.',
})

const billingMutationRateLimit = createRateLimiter({
  keyPrefix: 'billing:mutation',
  keyGenerator: userRateLimitKey,
  limit: 10,
  windowMs: 15 * 60 * 1000,
  message: 'Thao tác gói đăng ký quá nhiều lần. Vui lòng thử lại sau.',
})

const invoicePdfRateLimit = createRateLimiter({
  keyPrefix: 'billing:invoice-pdf',
  keyGenerator: userRateLimitKey,
  limit: 15,
  windowMs: 60 * 1000,
  message: 'Tải hóa đơn PDF quá thường xuyên. Vui lòng thử lại sau ít phút.',
})

const adminMutationRateLimit = createRateLimiter({
  keyPrefix: 'admin:mutation',
  keyGenerator: userRateLimitKey,
  limit: 60,
  windowMs: 60 * 1000,
  message: 'Thao tác quản trị quá nhanh. Vui lòng thử lại sau.',
})

const adminBroadcastRateLimit = createRateLimiter({
  keyPrefix: 'admin:broadcast',
  keyGenerator: userRateLimitKey,
  limit: 5,
  windowMs: 10 * 60 * 1000,
  message: 'Bạn gửi thông báo toàn hệ thống quá thường xuyên. Vui lòng chờ vài phút.',
})

const globalRateLimit = createRateLimiter({
  keyPrefix: 'global',
  keyGenerator: (request) => `ip:${getClientIp(request)}`,
  skip: (request) =>
    process.env.NODE_ENV !== 'production' &&
    process.env.ENFORCE_LOCAL_GLOBAL_RATE_LIMIT !== 'true' &&
    isLoopbackIp(getClientIp(request)),
  limit: Number(process.env.GLOBAL_RATE_LIMIT || 3000),
  windowMs: 15 * 60 * 1000,
  message: 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.',
})

module.exports = {
  createRateLimiter,
  checkSocketRateLimit,
  setRateLimitStore,
  cleanupExpiredBuckets,
  isLoopbackIp,
  resetRateLimitBuckets,
  _buckets: buckets,
  loginRateLimit,
  login2FARateLimit,
  registerRateLimit,
  oauthRateLimit,
  forgotPasswordRateLimit,
  forgotPasswordTargetEmailRateLimit,
  resetPasswordRateLimit,
  verificationRateLimit,
  resendVerificationRateLimit,
  resendVerificationTargetEmailRateLimit,
  verify2FASetupRateLimit,
  presenceRateLimit,
  createStoryRateLimit,
  storyViewRateLimit,
  noteWriteRateLimit,
  billingMutationRateLimit,
  invoicePdfRateLimit,
  adminMutationRateLimit,
  adminBroadcastRateLimit,
  sendMessageRateLimit,
  attachmentUploadRateLimit,
  createConversationRateLimit,
  createGroupRateLimit,
  typingRateLimit,
  reactionRateLimit,
  commentRateLimit,
  reportMessageRateLimit,
  supportTicketRateLimit,
  groupInviteRateLimit,
  friendRequestRateLimit,
  contactMutationRateLimit,
  searchRateLimit,
  pushSubscriptionRateLimit,
  changePasswordRateLimit,
  uploadAvatarRateLimit,
  updateProfileRateLimit,
  linkPreviewRateLimit,
  musicSearchRateLimit,
  placesSearchRateLimit,
  e2eeUploadKeysRateLimit,
  e2eeFetchKeysRateLimit,
  globalRateLimit,
}
