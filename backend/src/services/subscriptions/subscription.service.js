const { randomUUID } = require('crypto')
const { pool: defaultPool } = require('../../config/db')
const { assertSchemaReady } = require('../schemaReadiness.service')
const {
  ADMIN_BILLING_CYCLES,
  ALLOWED_PLAN_TIERS,
  CHECKOUT_BILLING_CYCLES,
  CURRENCY,
  PAID_PLAN_TIERS,
  PLAN_RANK,
  calculateNextPeriodEnd,
  getEntitlements,
  getPlanPrice,
  getPublicPlansCatalog,
  normalizePlanTier,
  resolveEffectiveTier,
} = require('./subscriptionPlans')
const { resolveVerifiedBadge } = require('../../utils/userDto')

function toSubscriptionDto(row) {
  if (!row) return null
  return {
    id: row.public_id,
    planTier: normalizePlanTier(row.plan_tier),
    billingCycle: row.billing_cycle || 'monthly',
    status: row.status || 'active',
    currentPeriodStart: row.current_period_start || null,
    currentPeriodEnd: row.current_period_end || null,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    source: row.source || 'sandbox',
    canceledAt: row.canceled_at || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  }
}

function toTransactionDto(row) {
  if (!row) return null
  return {
    id: row.public_id,
    userId: row.user_public_id || undefined,
    userName: row.user_name || undefined,
    userEmail: row.user_email || undefined,
    planTier: normalizePlanTier(row.plan_tier),
    billingCycle: row.billing_cycle || 'monthly',
    amount: Number(row.amount || 0),
    currency: row.currency || CURRENCY,
    provider: row.provider || 'sandbox',
    status: row.status || 'succeeded',
    note: row.note || null,
    createdAt: row.created_at || null,
  }
}

function createHttpError(statusCode, message, code = 'SUBSCRIPTION_ERROR') {
  const err = new Error(message)
  err.statusCode = statusCode
  err.code = code
  return err
}

function normalizeIdempotencyKey(rawKey, userId) {
  if (typeof rawKey === 'string' && rawKey.trim().length >= 8) {
    return rawKey.trim().slice(0, 120)
  }
  return `sbx-${userId}-${randomUUID()}`
}

async function getActiveSubscriptionRow(executor, userId) {
  const [rows] = await executor.execute(
    `SELECT *
     FROM user_subscriptions
     WHERE user_id = ?
       AND status = 'active'
       AND (current_period_end IS NULL OR current_period_end > CURRENT_TIMESTAMP)
     ORDER BY id DESC
     LIMIT 1`,
    [userId],
  )
  return rows[0] || null
}

async function getUserSubscriptionUsage(executor, userId) {
  const [[pinRow]] = await executor.execute(
    `SELECT COUNT(*) AS cnt
     FROM conversation_participants cp
     INNER JOIN conversations c ON c.id = cp.conversation_id
     WHERE cp.user_id = ?
       AND cp.left_at IS NULL
       AND cp.is_pinned = 1`,
    [userId],
  )

  let storyHighlights = 0
  try {
    const [[hlRow]] = await executor.execute(
      `SELECT COUNT(*) AS cnt
       FROM story_highlights
       WHERE user_id = ?`,
      [userId],
    )
    storyHighlights = Number(hlRow?.cnt || 0)
  } catch {
    storyHighlights = 0
  }

  return {
    pinnedConversations: Number(pinRow?.cnt || 0),
    storyHighlights,
  }
}

async function getMySubscriptionSummary(userId, options = {}) {
  const db = options.pool || defaultPool
  if (!options.skipReadiness) await assertSchemaReady(db)

  const [[userRow]] = await db.execute(
    `SELECT id, public_id, role, plan_tier
     FROM users
     WHERE id = ? AND deleted_at IS NULL
     LIMIT 1`,
    [userId],
  )

  if (!userRow) {
    throw createHttpError(404, 'Không tìm thấy tài khoản người dùng!', 'USER_NOT_FOUND')
  }

  const storedTier = normalizePlanTier(userRow.plan_tier)
  const effectiveTier = resolveEffectiveTier(storedTier, userRow.role)
  const [activeSub, usage, [txRows]] = await Promise.all([
    getActiveSubscriptionRow(db, userId),
    getUserSubscriptionUsage(db, userId),
    db.execute(
      `SELECT public_id, plan_tier, billing_cycle, amount, currency, provider, status, note, created_at
       FROM subscription_transactions
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 20`,
      [userId],
    ),
  ])

  return {
    planTier: storedTier,
    effectiveTier,
    isAdminBypass: userRow.role === 'admin' || userRow.role === 'owner',
    entitlements: { ...getEntitlements(storedTier, userRow.role) },
    subscription: toSubscriptionDto(activeSub),
    usage,
    transactions: txRows.map(toTransactionDto),
    plans: getPublicPlansCatalog(),
  }
}

async function checkoutSubscription({
  userId,
  planTier,
  billingCycle,
  idempotencyKey,
  pool = defaultPool,
  skipReadiness = false,
  now = new Date(),
}) {
  if (!skipReadiness) await assertSchemaReady(pool)

  const nextTier = String(planTier || '').trim().toLowerCase()
  const nextCycle = String(billingCycle || '').trim().toLowerCase()

  if (!PAID_PLAN_TIERS.has(nextTier)) {
    throw createHttpError(422, 'Gói đăng ký cần chọn là Plus hoặc Pro!', 'INVALID_PLAN_TIER')
  }
  if (!CHECKOUT_BILLING_CYCLES.has(nextCycle)) {
    throw createHttpError(422, 'Chu kỳ thanh toán phải là tháng (monthly) hoặc năm (yearly)!', 'INVALID_BILLING_CYCLE')
  }

  const safeIdempotencyKey = normalizeIdempotencyKey(idempotencyKey, userId)
  const connection = await pool.getConnection()

  try {
    await connection.beginTransaction()

    const [userRows] = await connection.execute(
      `SELECT id, public_id, role, plan_tier
       FROM users
       WHERE id = ? AND deleted_at IS NULL
       LIMIT 1 FOR UPDATE`,
      [userId],
    )
    const userRow = userRows[0]
    if (!userRow) {
      await connection.rollback()
      throw createHttpError(404, 'Không tìm thấy tài khoản người dùng!', 'USER_NOT_FOUND')
    }

    const [existingTxRows] = await connection.execute(
      `SELECT *
       FROM subscription_transactions
       WHERE idempotency_key = ?
       LIMIT 1`,
      [safeIdempotencyKey],
    )
    if (existingTxRows[0]) {
      if (Number(existingTxRows[0].user_id) !== Number(userId)) {
        await connection.rollback()
        throw createHttpError(
          409,
          'Khóa idempotency đã được sử dụng cho một giao dịch khác!',
          'IDEMPOTENCY_KEY_CONFLICT',
        )
      }
      const activeSub = await getActiveSubscriptionRow(connection, userId)
      await connection.commit()
      return {
        idempotentReplay: true,
        planTier: normalizePlanTier(userRow.plan_tier),
        effectiveTier: resolveEffectiveTier(userRow.plan_tier, userRow.role),
        entitlements: { ...getEntitlements(userRow.plan_tier, userRow.role) },
        subscription: toSubscriptionDto(activeSub),
        transaction: toTransactionDto(existingTxRows[0]),
      }
    }

    const [currentSubRows] = await connection.execute(
      `SELECT *
       FROM user_subscriptions
       WHERE user_id = ?
         AND status = 'active'
         AND (current_period_end IS NULL OR current_period_end > CURRENT_TIMESTAMP)
       ORDER BY id DESC
       LIMIT 1 FOR UPDATE`,
      [userId],
    )
    const currentSub = currentSubRows[0] || null

    if (
      currentSub &&
      PLAN_RANK[normalizePlanTier(currentSub.plan_tier)] > PLAN_RANK[nextTier]
    ) {
      await connection.rollback()
      throw createHttpError(
        409,
        'Bạn đang sử dụng gói cao hơn. Vui lòng hủy gia hạn và chờ hết chu kỳ hiện tại để chuyển xuống gói thấp hơn!',
        'DOWNGRADE_NOT_ALLOWED_IMMEDIATELY',
      )
    }

    const nowDate = now instanceof Date ? now : new Date(now)
    const nextPeriodEnd = calculateNextPeriodEnd({
      now: nowDate,
      currentSubscription: currentSub,
      nextTier,
      billingCycle: nextCycle,
    })

    if (currentSub && currentSub.plan_tier !== nextTier) {
      await connection.execute(
        `UPDATE user_subscriptions
         SET status = 'canceled', cancel_at_period_end = 0, canceled_at = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [nowDate, currentSub.id],
      )
    }

    let activeSubId
    let subscriptionRow
    if (currentSub && currentSub.plan_tier === nextTier) {
      await connection.execute(
        `UPDATE user_subscriptions
         SET billing_cycle = ?,
             current_period_end = ?,
             cancel_at_period_end = 0,
             canceled_at = NULL,
             source = 'sandbox',
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [nextCycle, nextPeriodEnd, currentSub.id],
      )
      activeSubId = currentSub.id
      const [updatedRows] = await connection.execute(
        'SELECT * FROM user_subscriptions WHERE id = ? LIMIT 1',
        [activeSubId],
      )
      subscriptionRow = updatedRows[0]
    } else {
      const subPublicId = randomUUID()
      const [insertRes] = await connection.execute(
        `INSERT INTO user_subscriptions (
          public_id, user_id, plan_tier, billing_cycle, status,
          current_period_start, current_period_end, cancel_at_period_end, source
        ) VALUES (?, ?, ?, ?, 'active', ?, ?, 0, 'sandbox')`,
        [subPublicId, userId, nextTier, nextCycle, nowDate, nextPeriodEnd],
      )
      activeSubId = insertRes.insertId
      const [insertedRows] = await connection.execute(
        'SELECT * FROM user_subscriptions WHERE id = ? LIMIT 1',
        [activeSubId],
      )
      subscriptionRow = insertedRows[0]
    }

    await connection.execute(
      `UPDATE users
       SET plan_tier = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [nextTier, userId],
    )

    const amount = getPlanPrice(nextTier, nextCycle)
    const txPublicId = randomUUID()
    const note = currentSub && currentSub.plan_tier === nextTier
      ? `Gia hạn gói ${nextTier.toUpperCase()} (${nextCycle}) qua Sandbox`
      : `Đăng ký gói ${nextTier.toUpperCase()} (${nextCycle}) qua Sandbox`

    await connection.execute(
      `INSERT INTO subscription_transactions (
        public_id, user_id, subscription_id, plan_tier, billing_cycle,
        amount, currency, provider, idempotency_key, status, note, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'sandbox', ?, 'succeeded', ?, ?)`,
      [
        txPublicId,
        userId,
        activeSubId,
        nextTier,
        nextCycle,
        amount,
        CURRENCY,
        safeIdempotencyKey,
        note,
        userId,
      ],
    )

    const [txRows] = await connection.execute(
      'SELECT * FROM subscription_transactions WHERE public_id = ? LIMIT 1',
      [txPublicId],
    )

    await connection.commit()

    return {
      idempotentReplay: false,
      userPublicId: userRow.public_id,
      planTier: nextTier,
      effectiveTier: resolveEffectiveTier(nextTier, userRow.role),
      entitlements: { ...getEntitlements(nextTier, userRow.role) },
      subscription: toSubscriptionDto(subscriptionRow),
      transaction: toTransactionDto(txRows[0]),
    }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function setSubscriptionCancelAtPeriodEnd({
  userId,
  cancelAtPeriodEnd,
  pool = defaultPool,
  skipReadiness = false,
  now = new Date(),
}) {
  if (!skipReadiness) await assertSchemaReady(pool)

  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()

    const [subRows] = await connection.execute(
      `SELECT *
       FROM user_subscriptions
       WHERE user_id = ?
         AND status = 'active'
         AND (current_period_end IS NULL OR current_period_end > CURRENT_TIMESTAMP)
       ORDER BY id DESC
       LIMIT 1 FOR UPDATE`,
      [userId],
    )
    const activeSub = subRows[0]
    if (!activeSub || normalizePlanTier(activeSub.plan_tier) === 'free') {
      await connection.rollback()
      throw createHttpError(404, 'Bạn chưa có gói trả phí đang hoạt động!', 'NO_ACTIVE_SUBSCRIPTION')
    }
    if (!activeSub.current_period_end) {
      await connection.rollback()
      throw createHttpError(409, 'Gói vĩnh viễn không cần hủy gia hạn!', 'LIFETIME_SUBSCRIPTION')
    }

    const nextFlag = cancelAtPeriodEnd ? 1 : 0
    const nextCanceledAt = cancelAtPeriodEnd ? (now instanceof Date ? now : new Date(now)) : null
    await connection.execute(
      `UPDATE user_subscriptions
       SET cancel_at_period_end = ?, canceled_at = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [nextFlag, nextCanceledAt, activeSub.id],
    )

    const [updatedRows] = await connection.execute(
      'SELECT * FROM user_subscriptions WHERE id = ? LIMIT 1',
      [activeSub.id],
    )
    await connection.commit()
    return toSubscriptionDto(updatedRows[0])
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function adminAssignSubscription({
  targetUserId,
  actorUserId,
  planTier,
  billingCycle = 'monthly',
  durationDays = null,
  note = null,
  pool = defaultPool,
  skipReadiness = false,
  now = new Date(),
}) {
  if (!skipReadiness) await assertSchemaReady(pool)

  const nextTier = String(planTier || '').trim().toLowerCase()
  const nextCycle = String(billingCycle || 'monthly').trim().toLowerCase()

  if (!ALLOWED_PLAN_TIERS.has(nextTier)) {
    throw createHttpError(422, 'Gói đăng ký phải là free, plus hoặc pro!', 'INVALID_PLAN_TIER')
  }
  if (nextTier !== 'free' && !ADMIN_BILLING_CYCLES.has(nextCycle)) {
    throw createHttpError(422, 'Chu kỳ cấp gói không hợp lệ!', 'INVALID_BILLING_CYCLE')
  }

  const parsedDurationDays =
    durationDays !== null && durationDays !== undefined && durationDays !== ''
      ? Number.parseInt(String(durationDays), 10)
      : null
  if (
    nextTier !== 'free' &&
    nextCycle !== 'lifetime' &&
    parsedDurationDays !== null &&
    (!Number.isInteger(parsedDurationDays) || parsedDurationDays < 1 || parsedDurationDays > 3650)
  ) {
    throw createHttpError(422, 'Số ngày hiệu lực phải từ 1 đến 3650 ngày!', 'INVALID_DURATION_DAYS')
  }

  const safeNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 480) : null
  const nowDate = now instanceof Date ? now : new Date(now)
  const connection = await pool.getConnection()

  try {
    await connection.beginTransaction()

    const [userRows] = await connection.execute(
      `SELECT id, public_id, role, plan_tier
       FROM users
       WHERE id = ? AND deleted_at IS NULL
       LIMIT 1 FOR UPDATE`,
      [targetUserId],
    )
    const targetUser = userRows[0]
    if (!targetUser) {
      await connection.rollback()
      throw createHttpError(404, 'Không tìm thấy tài khoản người dùng!', 'USER_NOT_FOUND')
    }

    const previousTier = normalizePlanTier(targetUser.plan_tier)

    await connection.execute(
      `UPDATE user_subscriptions
       SET status = 'canceled', cancel_at_period_end = 0, canceled_at = ?, updated_at = CURRENT_TIMESTAMP
       WHERE user_id = ? AND status = 'active'`,
      [nowDate, targetUserId],
    )

    let activeSubRow = null
    if (nextTier !== 'free') {
      const nextEnd = calculateNextPeriodEnd({
        now: nowDate,
        currentSubscription: null,
        nextTier,
        billingCycle: nextCycle,
        durationDaysOverride: parsedDurationDays,
      })
      const subPublicId = randomUUID()
      const [insertRes] = await connection.execute(
        `INSERT INTO user_subscriptions (
          public_id, user_id, plan_tier, billing_cycle, status,
          current_period_start, current_period_end, cancel_at_period_end, source
        ) VALUES (?, ?, ?, ?, 'active', ?, ?, 0, 'admin')`,
        [subPublicId, targetUserId, nextTier, nextCycle, nowDate, nextEnd],
      )
      const [insertedRows] = await connection.execute(
        'SELECT * FROM user_subscriptions WHERE id = ? LIMIT 1',
        [insertRes.insertId],
      )
      activeSubRow = insertedRows[0]

      await connection.execute(
        `INSERT INTO subscription_transactions (
          public_id, user_id, subscription_id, plan_tier, billing_cycle,
          amount, currency, provider, idempotency_key, status, note, created_by
        ) VALUES (?, ?, ?, ?, ?, 0, ?, 'manual_admin', ?, 'succeeded', ?, ?)`,
        [
          randomUUID(),
          targetUserId,
          insertRes.insertId,
          nextTier,
          nextCycle,
          CURRENCY,
          `adm-${targetUserId}-${randomUUID()}`,
          safeNote || `Quản trị viên cấp gói ${nextTier.toUpperCase()} (${nextCycle})`,
          actorUserId || null,
        ],
      )
    }

    await connection.execute(
      `UPDATE users
       SET plan_tier = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [nextTier, targetUserId],
    )

    await connection.commit()

    return {
      userPublicId: targetUser.public_id,
      previousTier,
      planTier: nextTier,
      effectiveTier: resolveEffectiveTier(nextTier, targetUser.role),
      entitlements: { ...getEntitlements(nextTier, targetUser.role) },
      subscription: toSubscriptionDto(activeSubRow),
    }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function expireOverdueSubscriptions(options = {}) {
  const db = options.pool || defaultPool
  if (!options.skipReadiness) await assertSchemaReady(db)

  const nowDate = options.now instanceof Date ? options.now : new Date()
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()

    const [candidateRows] = await connection.execute(
      `SELECT id, user_id, plan_tier
       FROM user_subscriptions
       WHERE status = 'active'
         AND current_period_end IS NOT NULL
         AND current_period_end <= ?
       LIMIT 200`,
      [nowDate],
    )

    if (candidateRows.length === 0) {
      await connection.commit()
      return { expiredCount: 0, affectedUsers: [] }
    }

    const sortedUserIds = [...new Set(candidateRows.map((row) => Number(row.user_id)))].sort(
      (a, b) => a - b,
    )
    const userPlaceholders = sortedUserIds.map(() => '?').join(', ')
    const [lockedUsers] = await connection.execute(
      `SELECT id, role
       FROM users
       WHERE id IN (${userPlaceholders})
       ORDER BY id ASC
       FOR UPDATE`,
      sortedUserIds,
    )
    const userRoleById = new Map(lockedUsers.map((row) => [Number(row.id), row.role]))

    const [overdueRows] = await connection.execute(
      `SELECT id, user_id, plan_tier
       FROM user_subscriptions
       WHERE status = 'active'
         AND current_period_end IS NOT NULL
         AND current_period_end <= ?
         AND user_id IN (${userPlaceholders})
       ORDER BY id ASC
       FOR UPDATE`,
      [nowDate, ...sortedUserIds],
    )

    if (overdueRows.length === 0) {
      await connection.commit()
      return { expiredCount: 0, affectedUsers: [] }
    }

    const subIds = overdueRows.map((row) => row.id)
    const userIds = [...new Set(overdueRows.map((row) => Number(row.user_id)))].sort((a, b) => a - b)
    const subPlaceholders = subIds.map(() => '?').join(', ')

    await connection.execute(
      `UPDATE user_subscriptions
       SET status = 'expired', cancel_at_period_end = 0, updated_at = CURRENT_TIMESTAMP
       WHERE id IN (${subPlaceholders})`,
      subIds,
    )

    const downgradedUsers = []
    for (const uid of userIds) {
      const [stillActive] = await connection.execute(
        `SELECT plan_tier
         FROM user_subscriptions
         WHERE user_id = ?
           AND status = 'active'
           AND (current_period_end IS NULL OR current_period_end > ?)
         ORDER BY id DESC
         LIMIT 1`,
        [uid, nowDate],
      )
      const nextTier = stillActive[0] ? normalizePlanTier(stillActive[0].plan_tier) : 'free'
      await connection.execute(
        `UPDATE users
         SET plan_tier = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [nextTier, uid],
      )
      downgradedUsers.push({
        userId: uid,
        role: userRoleById.get(uid) || 'user',
        planTier: nextTier,
      })
    }

    await connection.commit()
    return {
      expiredCount: overdueRows.length,
      affectedUsers: downgradedUsers,
    }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function getAdminSubscriptionsOverview(options = {}) {
  const db = options.pool || defaultPool
  if (!options.skipReadiness) await assertSchemaReady(db)

  const page = Math.max(1, Number.parseInt(String(options.page || 1), 10) || 1)
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(options.limit || 20), 10) || 20))
  const offset = (page - 1) * limit
  const tierFilter = String(options.tier || '').trim().toLowerCase()
  const search = typeof options.search === 'string' ? options.search.trim() : ''

  const [[tierCountRows], [revenueRows], [activeSubCountRows]] = await Promise.all([
    db.execute(
      `SELECT plan_tier, COUNT(*) AS cnt
       FROM users
       WHERE deleted_at IS NULL
       GROUP BY plan_tier`,
    ),
    db.execute(
      `SELECT
         COALESCE(SUM(amount), 0) AS total_revenue,
         COALESCE(SUM(CASE WHEN created_at >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 30 DAY) THEN amount ELSE 0 END), 0) AS revenue_30d,
         COUNT(*) AS tx_count
       FROM subscription_transactions
       WHERE status = 'succeeded'`,
    ),
    db.execute(
      `SELECT COUNT(*) AS cnt
       FROM user_subscriptions
       WHERE status = 'active'
         AND (current_period_end IS NULL OR current_period_end > CURRENT_TIMESTAMP)`,
    ),
  ])

  const counts = { free: 0, plus: 0, pro: 0 }
  for (const row of tierCountRows) {
    const key = normalizePlanTier(row.plan_tier)
    counts[key] = Number(row.cnt || 0)
  }

  const whereParts = ['u.deleted_at IS NULL']
  const params = []
  if (ALLOWED_PLAN_TIERS.has(tierFilter)) {
    whereParts.push('u.plan_tier = ?')
    params.push(tierFilter)
  }
  if (search) {
    const escaped = search.replace(/[\\%_]/g, '\\$&')
    const term = `%${escaped}%`
    whereParts.push('(u.full_name LIKE ? ESCAPE \'\\\\\' OR u.display_name LIKE ? ESCAPE \'\\\\\' OR u.email LIKE ? ESCAPE \'\\\\\')')
    params.push(term, term, term)
  }
  const whereClause = whereParts.join(' AND ')

  const [[totalRow], [rows], [txRows]] = await Promise.all([
    db.execute(
      `SELECT COUNT(*) AS total FROM users u WHERE ${whereClause}`,
      params,
    ),
    db.execute(
      `SELECT
         u.public_id AS user_public_id,
         u.full_name,
         u.display_name,
         u.email,
         u.avatar_url,
         u.role,
         u.is_verified_badge,
         u.plan_tier,
         s.public_id AS sub_public_id,
         s.billing_cycle,
         s.status AS sub_status,
         s.current_period_start,
         s.current_period_end,
         s.cancel_at_period_end,
         s.source
       FROM users u
       LEFT JOIN user_subscriptions s
         ON s.id = (
           SELECT s2.id
           FROM user_subscriptions s2
           WHERE s2.user_id = u.id
             AND s2.status = 'active'
             AND (s2.current_period_end IS NULL OR s2.current_period_end > CURRENT_TIMESTAMP)
           ORDER BY s2.id DESC
           LIMIT 1
         )
       WHERE ${whereClause}
       ORDER BY FIELD(u.plan_tier, 'pro', 'plus', 'free'), u.id DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params,
    ),
    db.execute(
      `SELECT
         t.public_id,
         u.public_id AS user_public_id,
         COALESCE(u.display_name, u.full_name) AS user_name,
         u.email AS user_email,
         t.plan_tier,
         t.billing_cycle,
         t.amount,
         t.currency,
         t.provider,
         t.status,
         t.note,
         t.created_at
       FROM subscription_transactions t
       INNER JOIN users u ON u.id = t.user_id
       ORDER BY t.id DESC
       LIMIT 30`,
    ),
  ])

  const total = Number(totalRow?.total || 0)

  return {
    stats: {
      counts,
      activePaidSubscriptions: Number(activeSubCountRows[0]?.cnt || 0),
      totalRevenue: Number(revenueRows[0]?.total_revenue || 0),
      revenue30d: Number(revenueRows[0]?.revenue_30d || 0),
      totalTransactions: Number(revenueRows[0]?.tx_count || 0),
      currency: CURRENCY,
    },
    subscribers: rows.map((row) => ({
      userId: row.user_public_id,
      name: row.display_name || row.full_name,
      email: row.email,
      avatarUrl: row.avatar_url || null,
      role: row.role,
      isVerifiedBadge: resolveVerifiedBadge(row.is_verified_badge, row.role),
      planTier: normalizePlanTier(row.plan_tier),
      effectiveTier: resolveEffectiveTier(row.plan_tier, row.role),
      subscription: row.sub_public_id
        ? {
            id: row.sub_public_id,
            planTier: normalizePlanTier(row.plan_tier),
            billingCycle: row.billing_cycle,
            status: row.sub_status,
            currentPeriodStart: row.current_period_start,
            currentPeriodEnd: row.current_period_end,
            cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
            source: row.source,
          }
        : null,
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
    recentTransactions: txRows.map(toTransactionDto),
  }
}

module.exports = {
  adminAssignSubscription,
  checkoutSubscription,
  expireOverdueSubscriptions,
  getActiveSubscriptionRow,
  getAdminSubscriptionsOverview,
  getMySubscriptionSummary,
  getUserSubscriptionUsage,
  setSubscriptionCancelAtPeriodEnd,
  toSubscriptionDto,
  toTransactionDto,
}
