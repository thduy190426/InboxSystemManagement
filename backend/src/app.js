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
const { createSupportTicket } = require('./controllers/system/support.controller')
const { notFoundHandler, errorHandler } = require('./middleware/error.middleware')
const { globalRateLimit, groupInviteRateLimit, supportTicketRateLimit } = require('./middleware/rateLimit.middleware')
const { logRequest } = require('./middleware/requestLogger.middleware')
const { getAllowedOrigins, normalizeOrigin } = require('./utils/allowedOrigins')
const { LOCAL_UPLOADS_DIR } = require('./config/upload')
const { denyTimelineStatic } = require('./utils/timelineMediaAccess')
const { getSystemSettings } = require('./services/platformSettings.service')
const { pool } = require('./config/db')

const app = express()
const configuredTrustProxy = process.env.TRUST_PROXY_HOPS
app.set(
  'trust proxy',
  configuredTrustProxy !== undefined && configuredTrustProxy !== ''
    ? Number(configuredTrustProxy)
    : process.env.NODE_ENV === 'production'
      ? 1
      : 0,
)
const allowedOrigins = new Set(getAllowedOrigins())
const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(normalizeOrigin(origin))) {
      callback(null, true)
      return
    }

    const corsError = new Error('Nguồn gốc không được phép bởi CORS!')
    corsError.statusCode = 403
    callback(corsError)
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Range', 'X-Device-Id', 'X-Device-Name'],
  exposedHeaders: ['Content-Range', 'Accept-Ranges'],
}

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
)
app.use(cors(corsOptions))
app.options('*', cors(corsOptions))
app.use(compression({
  threshold: 1024,
  level: 6,
}))
app.use(express.json({ limit: '1mb' }))
app.use(logRequest)
app.use(
  '/uploads',
  denyTimelineStatic,
  express.static(LOCAL_UPLOADS_DIR, {
    dotfiles: 'deny',
    index: false,
    maxAge: '1h',
    setHeaders(res) {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
    },
  }),
)
app.get('/api/health', async (_request, response) => {
  const uptimeSeconds = Math.floor(process.uptime())
  try {
    await pool.query('SELECT 1')
    response.json({
      ok: true,
      db: 'up',
      service: 'inbox-system-management-api',
      uptimeSeconds,
      timestamp: new Date().toISOString(),
    })
  } catch {
    response.status(503).json({
      ok: false,
      db: 'down',
      service: 'inbox-system-management-api',
      uptimeSeconds,
      timestamp: new Date().toISOString(),
    })
  }
})

app.use('/api', globalRateLimit)

app.get('/api/system/status', async (_request, response, next) => {
  try {
    const settings = await getSystemSettings()
    response.json({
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
app.post('/api/support/tickets', supportTicketRateLimit, optionalAuthenticate, createSupportTicket)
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
