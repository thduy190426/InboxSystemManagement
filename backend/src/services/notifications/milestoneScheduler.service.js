const { pool: defaultPool } = require('../../config/db')
const { emitToUsers: defaultEmitToUsers } = require('../../realtime/socket')
const { sendWebPushToUsers: defaultSendWebPushToUsers } = require('../push.service')
const logger = require('../../utils/logger')
const {
  computeUpcomingMilestones,
  evaluateMilestoneDueCandidates,
  normalizePreferences,
} = require('./milestoneCalculator')

const DEFAULT_SCAN_INTERVAL_MS = 15 * 60 * 1000
const STARTUP_SCAN_DELAY_MS = 5000

let schedulerTimer = null
let startupTimer = null
let activeCyclePromise = null

function formatShortDayMonth(eventDateStr) {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(eventDateStr || ''))
  if (!match) return ''
  return `${match[2]}/${match[1]}`
}

function buildMilestoneNotificationCopy(candidate) {
  const peerName = candidate.peerName || 'Bạn bè'
  const dayMonth = formatShortDayMonth(candidate.eventDate)

  if (candidate.eventType === 'birthday') {
    if (candidate.leadDays === 0) {
      return {
        title: `Hôm nay là sinh nhật của ${peerName}!`,
        body: 'Hãy gửi một lời chúc ấm áp tới bạn của bạn ngay nhé.',
      }
    }
    return {
      title: `Sắp tới sinh nhật của ${peerName}!`,
      body: `Còn ${candidate.leadDays} ngày nữa (${dayMonth}) là sinh nhật của ${peerName}.`,
    }
  }

  const yearsLabel = candidate.yearsCount ? `${candidate.yearsCount} năm ` : ''
  if (candidate.leadDays === 0) {
    return {
      title: `Kỷ niệm ${yearsLabel}kết bạn với ${peerName}!`,
      body: `Hôm nay đánh dấu ${yearsLabel}hai bạn trở thành bạn bè trên TDuyyMessage.`,
    }
  }
  return {
    title: `Sắp tới kỷ niệm ${yearsLabel}kết bạn với ${peerName}!`,
    body: `Còn ${candidate.leadDays} ngày nữa (${dayMonth}) là tròn ${yearsLabel}hai bạn kết nối cùng nhau.`,
  }
}

function buildWindowMonthDayList(now = new Date(), daysBack = 1, daysAhead = 8) {
  const keys = new Set()
  const baseMs = (now instanceof Date ? now : new Date(now)).getTime()
  const dayMs = 24 * 60 * 60 * 1000
  for (let offset = -daysBack; offset <= daysAhead; offset += 1) {
    const d = new Date(baseMs + offset * dayMs)
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
    const dd = String(d.getUTCDate()).padStart(2, '0')
    keys.add(`${mm}-${dd}`)
  }
  return Array.from(keys)
}

async function fetchDirectConversationMap(pairs, dbPool) {
  const map = new Map()
  if (!pairs.length) return map

  const userIds = Array.from(
    new Set(pairs.flatMap(([a, b]) => [Number(a), Number(b)]).filter(Boolean)),
  )
  if (!userIds.length) return map

  const placeholders = userIds.map(() => '?').join(', ')
  const [rows] = await dbPool.execute(
    `SELECT
      LEAST(cp1.user_id, cp2.user_id) AS u1,
      GREATEST(cp1.user_id, cp2.user_id) AS u2,
      MIN(c_conv.id) AS direct_conversation_id
     FROM conversations AS c_conv
     INNER JOIN conversation_participants AS cp1
       ON cp1.conversation_id = c_conv.id AND cp1.left_at IS NULL AND cp1.user_id IN (${placeholders})
     INNER JOIN conversation_participants AS cp2
       ON cp2.conversation_id = c_conv.id AND cp2.left_at IS NULL AND cp2.user_id IN (${placeholders}) AND cp2.user_id > cp1.user_id
     WHERE c_conv.type = 'direct'
       AND c_conv.deleted_at IS NULL
     GROUP BY u1, u2`,
    [...userIds, ...userIds],
  )

  for (const row of rows || []) {
    map.set(`${Number(row.u1)}:${Number(row.u2)}`, Number(row.direct_conversation_id))
  }
  return map
}

async function fetchConnectedMilestoneGraph(userIds = null, dbPool = defaultPool, options = {}) {
  const hasFilter = Array.isArray(userIds) && userIds.length > 0
  const filterPlaceholders = hasFilter ? userIds.map(() => '?').join(', ') : ''
  const whereFilter = hasFilter ? `AND u_me.id IN (${filterPlaceholders})` : ''
  const params = hasFilter ? [...userIds] : []

  let dateWindowFilter = ''
  if (!hasFilter) {
    // Full background scan: pre-filter to peers whose birthday or friendship anniversary
    // falls inside [-1d .. +8d] MM-DD window (covers all timezones and lead days up to 7).
    const monthDays = buildWindowMonthDayList(options.now || new Date(), 1, 8)
    const mdPlaceholders = monthDays.map(() => '?').join(', ')
    dateWindowFilter = `AND (
      (u_peer.birth_date IS NOT NULL AND DATE_FORMAT(u_peer.birth_date, '%m-%d') IN (${mdPlaceholders}))
      OR (edges.friendship_since IS NOT NULL AND DATE_FORMAT(edges.friendship_since, '%m-%d') IN (${mdPlaceholders}))
    )`
    params.push(...monthDays, ...monthDays)
  }

  // Canonical reciprocal pairing: one deterministic row per (me_id, peer_id)
  const [rows] = await dbPool.execute(
    `SELECT
      u_me.id AS recipient_user_id,
      u_me_pref.birthday_notifications_enabled AS r_birthday_enabled,
      u_me_pref.anniversary_notifications_enabled AS r_anniversary_enabled,
      u_me_pref.notify_on_day AS r_notify_on_day,
      u_me_pref.days_before AS r_days_before,
      u_me_pref.reminder_hour AS r_reminder_hour,
      u_me_pref.timezone AS r_timezone,
      u_me_pref.share_birthday_milestone AS r_share_birthday,
      u_me_pref.share_friendship_anniversary AS r_share_anniversary,
      u_peer.id AS peer_user_id,
      u_peer.public_id AS peer_public_id,
      u_peer.full_name AS peer_full_name,
      u_peer.display_name AS peer_display_name,
      u_peer.avatar_url AS peer_avatar_url,
      DATE_FORMAT(u_peer.birth_date, '%Y-%m-%d') AS peer_birth_date,
      u_peer.show_birth_date AS peer_show_birth_date,
      u_peer_pref.share_birthday_milestone AS peer_share_birthday,
      u_peer_pref.share_friendship_anniversary AS peer_share_anniversary,
      edges.friendship_since
    FROM (
      SELECT me_id, peer_id, MIN(since_at) AS friendship_since
      FROM (
        SELECT
          owner_user_id AS me_id,
          contact_user_id AS peer_id,
          COALESCE(accepted_at, created_at) AS since_at
        FROM contacts
        WHERE status = 'accepted'
        UNION ALL
        SELECT
          contact_user_id AS me_id,
          owner_user_id AS peer_id,
          COALESCE(accepted_at, created_at) AS since_at
        FROM contacts
        WHERE status = 'accepted'
      ) AS raw_edges
      GROUP BY me_id, peer_id
    ) AS edges
    INNER JOIN users AS u_me ON u_me.id = edges.me_id
    INNER JOIN users AS u_peer ON u_peer.id = edges.peer_id
    LEFT JOIN user_milestone_preferences AS u_me_pref ON u_me_pref.user_id = u_me.id
    LEFT JOIN user_milestone_preferences AS u_peer_pref ON u_peer_pref.user_id = u_peer.id
    WHERE u_me.is_active = 1 AND u_me.deleted_at IS NULL AND u_me.deactivated_at IS NULL
      AND u_peer.is_active = 1 AND u_peer.deleted_at IS NULL AND u_peer.deactivated_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM contacts AS blk
        WHERE ((blk.owner_user_id = u_me.id AND blk.contact_user_id = u_peer.id)
            OR (blk.owner_user_id = u_peer.id AND blk.contact_user_id = u_me.id))
          AND blk.status = 'blocked'
      )
      ${whereFilter}
      ${dateWindowFilter}`,
    params,
  )

  const directPairs = (rows || []).map((row) => [row.recipient_user_id, row.peer_user_id])
  const directConvMap = await fetchDirectConversationMap(directPairs, dbPool)

  const byRecipient = new Map()
  for (const row of rows) {
    const recipientId = String(row.recipient_user_id)
    if (!byRecipient.has(recipientId)) {
      byRecipient.set(recipientId, {
        recipient: {
          id: row.recipient_user_id,
          userId: row.recipient_user_id,
          ...normalizePreferences({
            birthday_notifications_enabled: row.r_birthday_enabled,
            anniversary_notifications_enabled: row.r_anniversary_enabled,
            notify_on_day: row.r_notify_on_day,
            days_before: row.r_days_before,
            reminder_hour: row.r_reminder_hour,
            timezone: row.r_timezone,
            share_birthday_milestone: row.r_share_birthday,
            share_friendship_anniversary: row.r_share_anniversary,
          }),
        },
        peers: [],
      })
    }

    const bucket = byRecipient.get(recipientId)
    const existingPeer = bucket.peers.find((p) => String(p.id) === String(row.peer_user_id))
    const rowSince = row.friendship_since ? new Date(row.friendship_since) : null

    if (existingPeer) {
      if (rowSince && (!existingPeer.friendshipSince || rowSince < new Date(existingPeer.friendshipSince))) {
        existingPeer.friendshipSince = row.friendship_since
      }
      continue
    }

    bucket.peers.push({
      id: row.peer_user_id,
      userId: row.peer_user_id,
      publicId: row.peer_public_id,
      fullName: row.peer_full_name,
      displayName: row.peer_display_name,
      avatarUrl: row.peer_avatar_url,
      friendshipStatus: 'accepted',
      isBlocked: false,
      isActive: true,
      birthDate: row.peer_birth_date || null,
      showBirthDate: Boolean(row.peer_show_birth_date),
      shareBirthdayMilestone:
        row.peer_share_birthday === undefined || row.peer_share_birthday === null
          ? true
          : Boolean(row.peer_share_birthday),
      friendshipSince: row.friendship_since,
      shareFriendshipAnniversary:
        row.peer_share_anniversary === undefined || row.peer_share_anniversary === null
          ? true
          : Boolean(row.peer_share_anniversary),
      directConversationId:
        directConvMap.get(
          `${Math.min(Number(row.recipient_user_id), Number(row.peer_user_id))}:${Math.max(Number(row.recipient_user_id), Number(row.peer_user_id))}`,
        ) || null,
    })
  }

  return byRecipient
}

async function deliverMilestoneCandidate(candidate, deps = {}) {
  const dbPool = deps.pool || defaultPool
  const emitToUsers = deps.emitToUsers || defaultEmitToUsers
  const sendWebPushToUsers = deps.sendWebPushToUsers || defaultSendWebPushToUsers

  const { title, body } = buildMilestoneNotificationCopy(candidate)
  const connection = await dbPool.getConnection()
  let notificationId = null

  try {
    await connection.beginTransaction()

    const [deliveryRes] = await connection.execute(
      `INSERT IGNORE INTO milestone_notification_deliveries (
        recipient_user_id,
        peer_user_id,
        event_type,
        milestone_year,
        lead_days,
        event_date
      ) VALUES (?, ?, ?, ?, ?, ?)`,
      [
        candidate.recipientUserId,
        candidate.peerUserId,
        candidate.eventType,
        candidate.milestoneYear,
        candidate.leadDays,
        candidate.eventDate,
      ],
    )

    if (!deliveryRes.affectedRows) {
      await connection.rollback()
      return { delivered: false, reason: 'duplicate' }
    }

    const deliveryId = deliveryRes.insertId
    const [notifRes] = await connection.execute(
      `INSERT INTO notifications (
        user_id,
        actor_id,
        conversation_id,
        type,
        event_type,
        milestone_year,
        milestone_lead_days,
        milestone_event_date,
        title,
        body
      ) VALUES (?, ?, ?, 'system', ?, ?, ?, ?, ?, ?)`,
      [
        candidate.recipientUserId,
        candidate.peerUserId,
        candidate.directConversationId || null,
        candidate.eventType,
        candidate.milestoneYear,
        candidate.leadDays,
        candidate.eventDate,
        title.slice(0, 160),
        body.slice(0, 500),
      ],
    )

    notificationId = notifRes.insertId
    await connection.execute(
      `UPDATE milestone_notification_deliveries
       SET notification_id = ?
       WHERE id = ?`,
      [notificationId, deliveryId],
    )

    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    throw error
  } finally {
    connection.release()
  }

  try {
    emitToUsers([candidate.recipientUserId], 'notifications:changed', {
      eventType: `milestone:${candidate.eventType}`,
      notificationId: String(notificationId),
    })
  } catch {
    // Non-fatal socket emit error
  }

  try {
    await sendWebPushToUsers([candidate.recipientUserId], {
      type: 'notification',
      title,
      body,
      url: candidate.directConversationId
        ? `/chat/${candidate.directConversationId}`
        : '/notifications',
      conversationId: candidate.directConversationId || undefined,
      tag: `milestone:${candidate.eventType}:${candidate.peerUserId}:${candidate.milestoneYear}:${candidate.leadDays}`,
    })
  } catch {
    // Non-fatal Web Push error
  }

  return { delivered: true, notificationId }
}

async function runMilestoneCheckCycle(options = {}) {
  if (activeCyclePromise && !options.bypassMutex) {
    return activeCyclePromise
  }

  const execute = async () => {
    const now = options.now instanceof Date ? options.now : new Date()
    const dbPool = options.pool || defaultPool
    const graph = await fetchConnectedMilestoneGraph(options.userIds || null, dbPool, { now })

    let checkedUsers = 0
    let dueCount = 0
    let deliveredCount = 0
    let skippedDuplicates = 0

    for (const { recipient, peers } of graph.values()) {
      checkedUsers += 1
      const candidates = evaluateMilestoneDueCandidates({ recipient, peers, now })
      dueCount += candidates.length

      for (const candidate of candidates) {
        const res = await deliverMilestoneCandidate(candidate, options)
        if (res.delivered) deliveredCount += 1
        else skippedDuplicates += 1
      }
    }

    return { checkedUsers, dueCount, deliveredCount, skippedDuplicates }
  }

  if (options.bypassMutex) {
    return execute()
  }

  activeCyclePromise = execute().finally(() => {
    activeCyclePromise = null
  })
  return activeCyclePromise
}

async function getUpcomingMilestonesForUser(userId, options = {}) {
  const dbPool = options.pool || defaultPool
  const horizonDays = options.horizonDays ?? 30
  const now = options.now instanceof Date ? options.now : new Date()
  const graph = await fetchConnectedMilestoneGraph([userId], dbPool)
  const entry = graph.get(String(userId))
  if (!entry) return []
  return computeUpcomingMilestones({
    recipient: entry.recipient,
    peers: entry.peers,
    now,
    horizonDays,
  })
}

function startMilestoneScheduler(options = {}) {
  const intervalMs = Number(options.intervalMs || DEFAULT_SCAN_INTERVAL_MS)
  if (schedulerTimer || startupTimer) return

  startupTimer = setTimeout(() => {
    startupTimer = null
    runMilestoneCheckCycle().catch((err) => {
      logger.error('Lỗi khi chạy kiểm tra cột mốc khởi động:', err)
    })
  }, Number(options.startupDelayMs ?? STARTUP_SCAN_DELAY_MS))
  if (startupTimer.unref) startupTimer.unref()

  schedulerTimer = setInterval(() => {
    runMilestoneCheckCycle().catch((err) => {
      logger.error('Lỗi trong chu kỳ kiểm tra cột mốc định kỳ:', err)
    })
  }, intervalMs)
  if (schedulerTimer.unref) schedulerTimer.unref()
}

function stopMilestoneScheduler() {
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
  buildMilestoneNotificationCopy,
  deliverMilestoneCandidate,
  fetchConnectedMilestoneGraph,
  getUpcomingMilestonesForUser,
  runMilestoneCheckCycle,
  startMilestoneScheduler,
  stopMilestoneScheduler,
}
