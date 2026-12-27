const { pool: defaultPool } = require('../../config/db')
const { deleteStoredMedia } = require('../../config/upload')
const logger = require('../../utils/logger')

const DEFAULT_INTERVAL_MS = 30 * 60 * 1000
const STARTUP_DELAY_MS = 45 * 1000
const DEFAULT_STORY_RETENTION_DAYS = 90
const BATCH_LIMIT = 200

let schedulerTimer = null
let startupTimer = null
let isRunning = false

function resolveStoryRetentionDays(env = process.env) {
  const raw = Number(env.STORY_RETENTION_DAYS)
  if (Number.isInteger(raw) && raw >= 0) {
    return raw
  }
  return DEFAULT_STORY_RETENTION_DAYS
}

async function cleanupExpiredUserNotes(db = defaultPool) {
  try {
    const [result] = await db.execute(
      `DELETE FROM user_notes
       WHERE expires_at <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
       LIMIT ${BATCH_LIMIT}`,
    )
    return Number(result?.affectedRows || 0)
  } catch (error) {
    // Table may not exist on fresh DB until note schema initializes lazily.
    if (error && error.code === 'ER_NO_SUCH_TABLE') return 0
    throw error
  }
}

async function cleanupExpiredStoriesRetention(db = defaultPool, retentionDays = resolveStoryRetentionDays()) {
  if (!retentionDays || retentionDays <= 0) {
    return 0
  }
  // Never prune stories that are currently pinned inside a user's Story Highlight.
  const [rows] = await db.execute(
    `SELECT s.id, s.media_url, s.media_public_id, s.media_type
     FROM stories s
     LEFT JOIN story_highlight_items shi ON shi.story_id = s.id
     WHERE s.expires_at <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? DAY)
       AND shi.story_id IS NULL
     LIMIT ${BATCH_LIMIT}`,
    [retentionDays],
  )
  if (!rows || rows.length === 0) return 0

  const ids = rows.map((row) => row.id)
  const placeholders = ids.map(() => '?').join(', ')
  const [delResult] = await db.execute(
    `DELETE FROM stories WHERE id IN (${placeholders})`,
    ids,
  )
  for (const row of rows) {
    if (row.media_url) {
      void deleteStoredMedia(
        row.media_url,
        row.media_public_id || null,
        row.media_type === 'video' ? 'video' : 'image',
      )
    }
  }
  return Number(delResult?.affectedRows || 0)
}

async function runContentCleanupSweep(options = {}) {
  if (isRunning && !options.force) {
    return { deletedNotes: 0, deletedStories: 0 }
  }
  isRunning = true
  try {
    const db = options.pool || defaultPool
    const retentionDays =
      options.storyRetentionDays !== undefined
        ? Number(options.storyRetentionDays)
        : resolveStoryRetentionDays()
    const [deletedNotes, deletedStories] = await Promise.all([
      cleanupExpiredUserNotes(db),
      cleanupExpiredStoriesRetention(db, retentionDays),
    ])
    if (deletedNotes > 0 || deletedStories > 0) {
      logger.info('Đã dọn dẹp dữ liệu hết hạn (user_notes / stories).', {
        deletedNotes,
        deletedStories,
        retentionDays,
      })
    }
    return { deletedNotes, deletedStories }
  } catch (error) {
    logger.warn('Không thể chạy scheduler dọn dẹp user_notes/stories:', error?.message || error)
    return { deletedNotes: 0, deletedStories: 0 }
  } finally {
    isRunning = false
  }
}

function startContentCleanupScheduler(intervalMs = DEFAULT_INTERVAL_MS) {
  if (schedulerTimer || startupTimer) return
  startupTimer = setTimeout(() => {
    startupTimer = null
    void runContentCleanupSweep()
  }, STARTUP_DELAY_MS)
  if (startupTimer.unref) startupTimer.unref()

  schedulerTimer = setInterval(() => {
    void runContentCleanupSweep()
  }, intervalMs)
  if (schedulerTimer.unref) schedulerTimer.unref()
}

function stopContentCleanupScheduler() {
  if (startupTimer) {
    clearTimeout(startupTimer)
    startupTimer = null
  }
  if (schedulerTimer) {
    clearInterval(schedulerTimer)
    schedulerTimer = null
  }
}

module.exports = {
  cleanupExpiredStoriesRetention,
  cleanupExpiredUserNotes,
  resolveStoryRetentionDays,
  runContentCleanupSweep,
  startContentCleanupScheduler,
  stopContentCleanupScheduler,
}
