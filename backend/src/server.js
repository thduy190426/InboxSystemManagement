require('dotenv').config()
const dns = require('node:dns');
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}
const http = require('http')
const app = require('./app')
const { pool, testConnection } = require('./config/db')
const {
  attachSocketRedisAdapter,
  closeRedis,
  createRedisRateLimitStore,
  initRedisInfrastructure,
  subscribeSessionInvalidation,
} = require('./config/redis')
const { assertSchemaReady } = require('./services/schemaReadiness.service')
const { assertAccessTokenSecretConfigured } = require('./services/auth/accessToken.service')
const { initRealtime, getIO } = require('./realtime/socket')
const { setRateLimitStore } = require('./middleware/rateLimit.middleware')
const { applyRemoteSessionInvalidation } = require('./middleware/auth.middleware')
const { captureException } = require('./services/telemetry.service')
const { getAllowedOrigins } = require('./utils/allowedOrigins')
const {
  startMilestoneScheduler,
  stopMilestoneScheduler,
} = require('./services/notifications/milestoneScheduler.service')
const {
  startSubscriptionScheduler,
  stopSubscriptionScheduler,
} = require('./services/subscriptions/subscriptionScheduler.service')
const {
  loadPlanOverridesFromDb,
  loadPromotionsFromDb,
} = require('./services/subscriptions/subscription.service')
const { getSystemSettings } = require('./services/platformSettings.service')
const {
  startAccountLifecycleScheduler,
  stopAccountLifecycleScheduler,
} = require('./services/user/accountLifecycleScheduler.service')
const {
  startLoginAlertScheduler,
  stopLoginAlertScheduler,
} = require('./services/security/loginAlertScheduler.service')
const {
  startContentCleanupScheduler,
  stopContentCleanupScheduler,
} = require('./services/social/contentCleanupScheduler.service')
const logger = require('./utils/logger')

const port = Number(process.env.PORT || 4000)
const server = http.createServer(app)
// Keep Node HTTP keep-alive higher than reverse proxy (Nginx 60s) to avoid premature ECONNRESET/502.
server.keepAliveTimeout = 65_000
server.headersTimeout = 66_000
let isShuttingDown = false

async function gracefulShutdown(signal) {
  if (isShuttingDown) return
  isShuttingDown = true
  app.locals.isShuttingDown = true
  logger.info(`Nhận tín hiệu ${signal}, đang dừng máy chủ an toàn...`)

  const forceTimer = setTimeout(() => {
    logger.error('Hết thời gian chờ dừng máy chủ an toàn, buộc ngắt kết nối còn lại và thoát.')
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections()
    }
    process.exit(1)
  }, 10000)
  if (forceTimer.unref) forceTimer.unref()

  try {
    stopMilestoneScheduler()
    stopSubscriptionScheduler()
    stopAccountLifecycleScheduler()
    stopLoginAlertScheduler()
    stopContentCleanupScheduler()
    let io = null
    try {
      io = typeof getIO === 'function' ? getIO() : null
    } catch {
      io = null
    }
    // Drain in-flight HTTP requests first; only close idle keep-alive sockets so active calls finish cleanly.
    const httpClosePromise = new Promise((resolve) => server.close(() => resolve()))
    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections()
    }
    if (io) {
      await new Promise((resolve) => io.close(() => resolve()))
    }
    await httpClosePromise
    await closeRedis()
    await pool.end()
    clearTimeout(forceTimer)
    logger.info('Máy chủ đã dừng sạch sẽ.')
    process.exit(0)
  } catch (error) {
    logger.error('Lỗi khi dừng máy chủ an toàn:', error)
    process.exit(1)
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('SIGINT', () => gracefulShutdown('SIGINT'))
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection', reason instanceof Error ? reason : { reason })
  captureException(reason instanceof Error ? reason : new Error(String(reason)), { route: 'process.unhandledRejection' })
})
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception', error)
  captureException(error, { route: 'process.uncaughtException' })
  gracefulShutdown('uncaughtException')
})

async function startServer() {
  try {
    assertAccessTokenSecretConfigured()
    await testConnection()
    logger.info('Kết nối cơ sở dữ liệu thành công.')
    await assertSchemaReady()
    const redisState = await initRedisInfrastructure()
    if (redisState.enabled) {
      const redisRateLimitStore = createRedisRateLimitStore()
      if (redisRateLimitStore) {
        setRateLimitStore(redisRateLimitStore)
      }
      await subscribeSessionInvalidation((payload) => {
        applyRemoteSessionInvalidation(payload)
      })
    }
    await loadPlanOverridesFromDb(pool)
    await loadPromotionsFromDb(pool)
    await getSystemSettings({ bypassCache: true }).catch((err) => {
      logger.warn('Không thể nạp trước cấu hình hệ thống:', err?.message || err)
    })
    const io = initRealtime(server, getAllowedOrigins())
    if (redisState.enabled) {
      attachSocketRedisAdapter(io)
    }
    startMilestoneScheduler()
    startSubscriptionScheduler()
    startAccountLifecycleScheduler()
    startLoginAlertScheduler()
    startContentCleanupScheduler()

    server.listen(port, () => {
      const logCfg = typeof logger.getEffectiveConfig === 'function' ? logger.getEffectiveConfig() : null
      logger.info(`Máy chủ API đang chạy ở cổng http://127.0.0.1:${port}!`, {
        port,
        env: process.env.NODE_ENV || 'development',
        pid: process.pid,
        ...(logCfg ? { logLevel: logCfg.effectiveLevel, logFormat: logCfg.useJson ? 'json' : 'pretty' } : {}),
      })
    })
  } catch (error) {
    logger.error('Khởi động máy chủ API thất bại!', error)
    if (error?.cause instanceof Error && error.cause.message) {
      logger.error('Chi tiết nguyên nhân schema/startup', error.cause)
    }
    process.exit(1)
  }
}

startServer()
