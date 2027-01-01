const path = require('node:path')
const cors = require('cors')
const compression = require('compression')
const express = require('express')
const helmet = require('helmet')
const adminRoutes = require('./routes/system/admin.routes')
const { getModerationSettings } = require('./controllers/system/adminSettings.controller')
const authRoutes = require('./routes/system/auth.routes')
const contactRoutes = require('./routes/core/contact.routes')
const conversationRoutes = require('./routes/core/conversation.routes')
const notificationRoutes = require('./routes/communications/notification.routes')
const pushRoutes = require('./routes/communications/push.routes')
const searchRoutes = require('./routes/core/search.routes')
const userRoutes = require('./routes/core/user.routes')
const storyRoutes = require('./routes/core/story.routes')
const noteRoutes = require('./routes/core/note.routes')
const e2eeRoutes = require('./routes/core/e2ee.routes')
const linkRoutes = require('./routes/core/link.routes')
const musicRoutes = require('./routes/core/music.routes')
const subscriptionRoutes = require('./routes/system/subscription.routes')
const { authenticate, optionalAuthenticate, requireAdmin } = require('./middleware/auth.middleware')
const { previewGroupInvite } = require('./controllers/core/groupInvite.controller')
const {
  closeMySupportTicket,
  createSupportTicket,
  listMySupportTickets,
  lookupSupportTicket,
  replyToMySupportTicket,
} = require('./controllers/system/support.controller')
const { notFoundHandler, errorHandler } = require('./middleware/error.middleware')
const { globalRateLimit, groupInviteRateLimit, supportTicketRateLimit } = require('./middleware/rateLimit.middleware')
const { logRequest } = require('./middleware/requestLogger.middleware')
const { getAllowedOrigins, normalizeOrigin } = require('./utils/allowedOrigins')
const { LOCAL_UPLOADS_DIR } = require('./config/upload')
const { denyTimelineStatic } = require('./utils/timelineMediaAccess')
const { getSystemSettings } = require('./services/platformSettings.service')
const { pool } = require('./config/db')

const app = express()
const isProduction = process.env.NODE_ENV === 'production'
const configuredTrustProxy = process.env.TRUST_PROXY_HOPS
let trustProxyHops = isProduction ? 1 : 0
if (configuredTrustProxy !== undefined && String(configuredTrustProxy).trim() !== '') {
  const parsedHops = Number(configuredTrustProxy)
  if (!Number.isInteger(parsedHops) || parsedHops < 0 || parsedHops > 5) {
    throw new Error('Invalid TRUST_PROXY_HOPS: expected an integer between 0 and 5')
  }
  trustProxyHops = parsedHops
}
app.set('trust proxy', trustProxyHops)

const allowedOriginsList = getAllowedOrigins()
if (isProduction && allowedOriginsList.includes('*')) {
  throw new Error('Insecure CORS configuration: wildcard "*" is not allowed in production')
}
const allowedOrigins = new Set(allowedOriginsList)
const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(normalizeOrigin(origin))) {
      callback(null, true)
      return
    }

    const corsError = new Error('Nguồn gốc không được phép bởi CORS')
    corsError.statusCode = 403
    callback(corsError)
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Range', 'X-Device-Id', 'X-Device-Name', 'X-Auth-Refresh', 'X-Requested-With'],
  exposedHeaders: ['Content-Range', 'Accept-Ranges'],
}

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: isProduction
      ? { maxAge: 31536000, includeSubDomains: true }
      : false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  }),
)
app.use(cors(corsOptions))
app.options('*', cors(corsOptions))
app.use(compression({
  threshold: 1024,
  level: 6,
}))
app.use(logRequest)
const INLINE_SAFE_UPLOAD_EXTS = new Set([
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif',
  '.mp3', '.m4a', '.ogg', '.wav', '.webm', '.mp4', '.mov', '.m4v',
])
const PRIVATE_UPLOAD_DIRS = new Set(['messages', 'stories', 'story-music'])
function denyPrivateUploadsStatic(req, res, next) {
  const enforcePrivate =
    process.env.NODE_ENV === 'production' ||
    String(process.env.REQUIRE_AUTH_MEDIA || '').trim().toLowerCase() === 'true'
  if (enforcePrivate) {
    let normalized
    try {
      normalized = path.posix.normalize(decodeURIComponent(String(req.path || '')).replace(/\\/g, '/'))
    } catch {
      res.setHeader('Cache-Control', 'private, no-store, max-age=0')
      return res.status(403).json({ message: 'Đường dẫn tệp không hợp lệ' })
    }
    const hitsPrivateDir = normalized.split('/').some((part) => {
      const cleaned = part.split(':')[0].replace(/[ .]+$/g, '').toLowerCase()
      return PRIVATE_UPLOAD_DIRS.has(cleaned)
    })
    if (hitsPrivateDir) {
      res.setHeader('Cache-Control', 'private, no-store, max-age=0')
      return res.status(403).json({ message: 'Tệp đính kèm riêng tư yêu cầu xác thực' })
    }
  }
  return next()
}
app.use(
  '/uploads',
  denyTimelineStatic,
  denyPrivateUploadsStatic,
  express.static(LOCAL_UPLOADS_DIR, {
    dotfiles: 'deny',
    index: false,
    maxAge: '1h',
    setHeaders(res, filePath) {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
      const ext = path.extname(String(filePath || '')).toLowerCase()
      if (!INLINE_SAFE_UPLOAD_EXTS.has(ext)) {
        res.setHeader('Content-Disposition', 'attachment')
      }
    },
  }),
)
const { getRedisHealth } = require('./config/redis')
const {
  validateRequest,
  supportTicketCreateSchema,
  supportTicketLookupSchema,
} = require('./middleware/validate.middleware')

app.get('/api/health/live', (_request, response) => {
  response.json({
    ok: true,
    status: 'alive',
    service: 'inbox-system-management-api',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  })
})

async function handleReadinessProbe(_request, response) {
  const uptimeSeconds = Math.floor(process.uptime())
  if (app.locals.isShuttingDown) {
    return response.status(503).json({
      ok: false,
      status: 'draining',
      db: 'draining',
      service: 'inbox-system-management-api',
      uptimeSeconds,
      timestamp: new Date().toISOString(),
    })
  }
  try {
    await pool.query('SELECT 1')
    const redis = await getRedisHealth()
    const isReady = !redis.configured || redis.status === 'up'
    return response.status(isReady ? 200 : 503).json({
      ok: isReady,
      db: 'up',
      redis: redis.status,
      service: 'inbox-system-management-api',
      uptimeSeconds,
      timestamp: new Date().toISOString(),
    })
  } catch {
    return response.status(503).json({
      ok: false,
      db: 'down',
      service: 'inbox-system-management-api',
      uptimeSeconds,
      timestamp: new Date().toISOString(),
    })
  }
}

app.get('/api/health/ready', handleReadinessProbe)
app.get('/api/health', handleReadinessProbe)

app.use('/api', globalRateLimit)
app.put('/api/e2ee/vault-backup', authenticate, express.json({ limit: '5mb' }))
app.post('/api/subscriptions/webhooks/stripe', express.raw({ type: 'application/json', limit: '256kb' }))
app.use(express.json({ limit: '256kb' }))

app.get('/api/system/status', async (_request, response, next) => {
  try {
    const [settings, dbOk, redis] = await Promise.all([
      getSystemSettings(),
      pool.query('SELECT 1').then(() => true).catch(() => false),
      getRedisHealth().catch(() => ({ configured: false, status: 'disabled' })),
    ])
    const overallStatus = settings.maintenanceMode
      ? 'maintenance'
      : !dbOk || (redis.configured && redis.status !== 'up')
        ? 'degraded'
        : 'operational'

    response.json({
      status: overallStatus,
      uptimeSeconds: Math.floor(process.uptime()),
      checkedAt: new Date().toISOString(),
      components: {
        api: 'operational',
        database: dbOk ? 'operational' : 'outage',
        redis: !redis.configured ? 'disabled' : redis.status === 'up' ? 'operational' : 'degraded',
        realtime: dbOk ? 'operational' : 'degraded',
        media: 'operational',
      },
      settings: {
        maintenanceMode: settings.maintenanceMode,
        maintenanceMessage: settings.maintenanceMessage || '',
        allowRegistration: settings.allowRegistration,
        linkPreviewEnabled: settings.linkPreviewEnabled,
      },
    })
  } catch (error) {
    next(error)
  }
})

app.use('/api/auth', authRoutes)
app.post('/api/support/tickets', supportTicketRateLimit, optionalAuthenticate, validateRequest(supportTicketCreateSchema), createSupportTicket)
app.get('/api/support/tickets/me', authenticate, listMySupportTickets)
app.post('/api/support/tickets/:ticketCode/replies', supportTicketRateLimit, authenticate, replyToMySupportTicket)
app.post('/api/support/tickets/:ticketCode/close', supportTicketRateLimit, authenticate, closeMySupportTicket)
app.get('/api/support/tickets/lookup', supportTicketRateLimit, validateRequest(supportTicketLookupSchema), lookupSupportTicket)
app.use('/api/admin', authenticate, requireAdmin, adminRoutes)
app.get('/api/moderation/settings', authenticate, getModerationSettings)
app.use('/api/contacts', authenticate, contactRoutes)
app.get('/api/conversations/join/:token/preview', groupInviteRateLimit, optionalAuthenticate, previewGroupInvite)
app.use('/api/conversations', authenticate, conversationRoutes)
app.use('/api/notifications', authenticate, notificationRoutes)
app.use('/api/push', authenticate, pushRoutes)
app.use('/api/search', authenticate, searchRoutes)
app.use('/api/users', authenticate, userRoutes)
app.use('/api/stories', authenticate, storyRoutes)
app.use('/api/notes', authenticate, noteRoutes)
app.use('/api/music', authenticate, musicRoutes)
app.use('/api/subscriptions', subscriptionRoutes)
app.use('/api/e2ee', authenticate, e2eeRoutes)
app.use('/api/link-preview', authenticate, linkRoutes)

app.use(notFoundHandler)
app.use(errorHandler)

module.exports = app
