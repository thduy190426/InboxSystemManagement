const Redis = require('ioredis')
const { createAdapter } = require('@socket.io/redis-adapter')
const logger = require('../utils/logger')

const SESSION_REVOCATION_CHANNEL = 'ism:session:revoked'

let primaryClient = null
let pubClient = null
let subClient = null
let eventSubClient = null
let initialized = false

function isRedisConfigured(env = process.env) {
  return Boolean(String(env?.REDIS_URL || '').trim())
}

function buildRedisOptions() {
  return {
    maxRetriesPerRequest: 2,
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy(times) {
      if (times > 5) return null
      return Math.min(times * 250, 2000)
    },
  }
}

async function initRedisInfrastructure(env = process.env) {
  if (initialized) return { enabled: Boolean(primaryClient) }
  initialized = true

  const redisUrl = String(env?.REDIS_URL || '').trim()
  if (!redisUrl) {
    return { enabled: false }
  }

  try {
    const opts = buildRedisOptions()
    primaryClient = new Redis(redisUrl, opts)
    pubClient = new Redis(redisUrl, opts)
    subClient = new Redis(redisUrl, opts)
    eventSubClient = new Redis(redisUrl, opts)

    for (const [name, client] of [
      ['primary', primaryClient],
      ['pub', pubClient],
      ['sub', subClient],
      ['eventSub', eventSubClient],
    ]) {
      client.on('error', (err) => {
        logger.warn(`[REDIS:${name}] Connection error:`, err?.message || err)
      })
    }

    await Promise.all([
      primaryClient.connect(),
      pubClient.connect(),
      subClient.connect(),
      eventSubClient.connect(),
    ])

    logger.info('[REDIS] Kết nối Redis thành công (multi-replica mode active).')
    return { enabled: true }
  } catch (error) {
    logger.warn('[REDIS] Không thể kết nối Redis, chuyển về chế độ in-memory đơn tiến trình:', error?.message || error)
    await closeRedis()
    return { enabled: false, error }
  }
}

function attachSocketRedisAdapter(io) {
  if (!io || !pubClient || !subClient) return false
  try {
    io.adapter(createAdapter(pubClient, subClient))
    logger.info('[REDIS] Đã gắn @socket.io/redis-adapter cho Socket.IO.')
    return true
  } catch (error) {
    logger.warn('[REDIS] Không thể gắn Socket.IO Redis adapter:', error?.message || error)
    return false
  }
}

const SLIDING_COUNTER_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local pttl = redis.call('PTTL', KEYS[1])
if pttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  pttl = tonumber(ARGV[1])
end
return { current, pttl }
`

function createRedisRateLimitStore(client = primaryClient) {
  if (!client) return null
  return {
    async consume(key, limit, windowMs) {
      const redisKey = `ism:rl:${key}`
      const res = await client.eval(SLIDING_COUNTER_LUA, 1, redisKey, String(windowMs))
      const count = Number(res?.[0] || 0)
      const pttl = Math.max(1000, Number(res?.[1] || windowMs))
      const resetAt = Math.ceil((Date.now() + pttl) / 1000)
      if (count > limit) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil(pttl / 1000)),
          resetAt,
        }
      }
      return {
        allowed: true,
        remaining: Math.max(0, limit - count),
        retryAfterSeconds: 0,
        resetAt,
      }
    },
  }
}

async function publishSessionInvalidation(payload) {
  if (!pubClient || pubClient.status !== 'ready') return false
  try {
    await pubClient.publish(SESSION_REVOCATION_CHANNEL, JSON.stringify(payload))
    return true
  } catch {
    return false
  }
}

async function subscribeSessionInvalidation(onMessage) {
  if (!eventSubClient || typeof onMessage !== 'function') return false
  try {
    await eventSubClient.subscribe(SESSION_REVOCATION_CHANNEL)
    eventSubClient.on('message', (channel, raw) => {
      if (channel !== SESSION_REVOCATION_CHANNEL) return
      try {
        const parsed = JSON.parse(raw)
        onMessage(parsed)
      } catch {
        // ignore malformed message
      }
    })
    return true
  } catch (error) {
    logger.warn('[REDIS] Không thể đăng ký kênh thu hồi phiên phân tán:', error?.message || error)
    return false
  }
}

async function getRedisHealth() {
  if (!isRedisConfigured()) {
    return { configured: false, status: 'disabled' }
  }
  if (!primaryClient) {
    return { configured: true, status: 'down' }
  }
  try {
    const pong = await primaryClient.ping()
    return { configured: true, status: pong === 'PONG' ? 'up' : 'degraded' }
  } catch {
    return { configured: true, status: 'down' }
  }
}

async function closeRedis() {
  const clients = [primaryClient, pubClient, subClient, eventSubClient].filter(Boolean)
  primaryClient = null
  pubClient = null
  subClient = null
  eventSubClient = null
  initialized = false
  await Promise.all(
    clients.map((client) =>
      client.quit().catch(() => {
        try {
          client.disconnect()
        } catch {
          // ignore
        }
      }),
    ),
  )
}

module.exports = {
  SESSION_REVOCATION_CHANNEL,
  attachSocketRedisAdapter,
  closeRedis,
  createRedisRateLimitStore,
  getRedisHealth,
  initRedisInfrastructure,
  isRedisConfigured,
  publishSessionInvalidation,
  subscribeSessionInvalidation,
}
