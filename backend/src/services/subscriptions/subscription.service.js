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
  applyPlanOverrides,
  applyPromotionsOverrides,
  calculateNextPeriodEnd,
  getEntitlements,
  getPlanPrice,
  getPublicPlansCatalog,
  normalizePlanTier,
  resolveEffectiveTier,
  validatePlanConfigUpdate,
} = require('./subscriptionPlans')
const {
  resolveBestPromotionForPlanCycle,
  toPromotionDto,
  validatePromotionInput,
} = require('./subscriptionPromotions')
const {
  calculateFinalCheckoutPricing,
  normalizeCouponCode,
  toCouponDto,
  validateCouponInput,
} = require('./subscriptionPricing.service')
const {
  createGatewayCheckoutSession,
  getAvailablePaymentProviders,
  isSandboxEnabled,
  issueGatewayRefund,
} = require('./paymentGateways.service')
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
    scheduledPlanTier: row.scheduled_plan_tier ? normalizePlanTier(row.scheduled_plan_tier) : null,
    scheduledBillingCycle: row.scheduled_billing_cycle || null,
    cancelReason: row.cancel_reason || null,
    cancelFeedback: row.cancel_feedback || null,
    source: row.source_provider || row.source || 'sandbox',
    canceledAt: row.canceled_at || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  }
}

function toBillingProfileDto(row) {
  if (!row) {
    return {
      companyName: '',
      taxId: '',
      billingAddress: '',
      billingEmail: '',
      updatedAt: null,
    }
  }
  return {
    companyName: row.company_name || '',
    taxId: row.tax_id || '',
    billingAddress: row.billing_address || '',
    billingEmail: row.billing_email || '',
    updatedAt: row.updated_at || null,
  }
}

function toRefundRequestDto(row) {
  if (!row) return null
  return {
    id: row.public_id,
    transactionId: row.tx_public_id || String(row.transaction_id),
    reason: row.reason,
    status: row.status || 'pending',
    adminNote: row.admin_note || null,
    reviewedAt: row.reviewed_at || null,
    createdAt: row.created_at || null,
  }
}

function toTransactionDto(row) {
  if (!row) return null
  const amount = Number(row.amount || 0)
  const discountAmount = Number(row.discount_amount || 0)
  const originalAmount =
    row.original_amount !== null && row.original_amount !== undefined
      ? Number(row.original_amount)
      : amount + discountAmount
  return {
    id: row.public_id,
    userId: row.user_public_id || undefined,
    userName: row.user_name || undefined,
    userEmail: row.user_email || undefined,
    userAvatarUrl: row.user_avatar_url || undefined,
    planTier: normalizePlanTier(row.plan_tier),
    billingCycle: row.billing_cycle || 'monthly',
    amount,
    originalAmount: discountAmount > 0 ? originalAmount : null,
    discountAmount,
    promotionName: row.promotion_name || null,
    couponCode: row.coupon_code || null,
    prorationCredit: Number(row.proration_credit || 0),
    currency: row.currency || CURRENCY,
    provider: row.gateway_provider || row.provider || 'sandbox',
    externalTxId: row.external_tx_id || null,
    status: row.status || 'succeeded',
    note: row.note || null,
    refundedAt: row.refunded_at || null,
    refundReason: row.refund_reason || null,
    createdAt: row.created_at || null,
  }
}

function toPaymentIntentDto(row) {
  if (!row) return null
  return {
    id: row.public_id,
    planTier: normalizePlanTier(row.plan_tier),
    billingCycle: row.billing_cycle || 'monthly',
    provider: row.provider,
    status: row.status,
    amount: Number(row.amount || 0),
    originalAmount: Number(row.original_amount || 0),
    discountAmount: Number(row.discount_amount || 0),
    prorationCredit: Number(row.proration_credit || 0),
    promotionName: row.promotion_name || null,
    couponCode: row.coupon_code || null,
    currency: row.currency || CURRENCY,
    checkoutUrl: row.checkout_url || null,
    externalTxId: row.external_tx_id || null,
    failureReason: row.failure_reason || null,
    expiresAt: row.expires_at || null,
    completedAt: row.completed_at || null,
    createdAt: row.created_at || null,
  }
}

function formatPeriodEndDdMmYyyy(value) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`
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

const SUMMARY_CACHE_TTL_MS = 30_000
const SUMMARY_CACHE_MAX_ENTRIES = 1000
const subscriptionSummaryCache = new Map()

function invalidateSubscriptionSummaryCache(userId = null) {
  if (userId === null || userId === undefined) {
    subscriptionSummaryCache.clear()
    return
  }
  subscriptionSummaryCache.delete(Number(userId))
}

async function getMySubscriptionSummary(userId, options = {}) {
  const db = options.pool || defaultPool
  const useCache = !options.pool && !options.skipCache
  const cacheKey = Number(userId)
  if (useCache) {
    const cached = subscriptionSummaryCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value
    }
  }
  if (!options.skipReadiness) await assertSchemaReady(db)

  const [[userRow]] = await db.execute(
    `SELECT id, public_id, role, plan_tier
     FROM users
     WHERE id = ? AND deleted_at IS NULL
     LIMIT 1`,
    [userId],
  )

  if (!userRow) {
    throw createHttpError(404, 'Không tìm thấy tài khoản người dùng', 'USER_NOT_FOUND')
  }

  const storedTier = normalizePlanTier(userRow.plan_tier)
  const effectiveTier = resolveEffectiveTier(storedTier, userRow.role)
  const [activeSub, usage, [txRows], [pendingIntentRows], [billingProfileRows], [refundRequestRows]] = await Promise.all([
    getActiveSubscriptionRow(db, userId),
    getUserSubscriptionUsage(db, userId),
    db.execute(
      `SELECT public_id, plan_tier, billing_cycle, amount, original_amount, discount_amount,
              proration_credit, promotion_name, coupon_code, currency, provider, gateway_provider,
              external_tx_id, status, note, refunded_at, refund_reason, created_at
       FROM subscription_transactions
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 20`,
      [userId],
    ),
    db.execute(
      `SELECT *
       FROM payment_intents
       WHERE user_id = ? AND status = 'pending'
       ORDER BY id DESC
       LIMIT 10`,
      [userId],
    ).catch(() => [[]]),
    db.execute(
      `SELECT company_name, tax_id, billing_address, billing_email, updated_at
       FROM user_billing_profiles
       WHERE user_id = ?
       LIMIT 1`,
      [userId],
    ).catch(() => [[]]),
    db.execute(
      `SELECT r.public_id, r.transaction_id, t.public_id AS tx_public_id, r.reason, r.status,
              r.admin_note, r.reviewed_at, r.created_at
       FROM subscription_refund_requests r
       INNER JOIN subscription_transactions t ON t.id = r.transaction_id
       WHERE r.user_id = ?
       ORDER BY r.id DESC
       LIMIT 20`,
      [userId],
    ).catch(() => [[]]),
  ])

  const summary = {
    planTier: storedTier,
    effectiveTier,
    isAdminBypass: userRow.role === 'admin' || userRow.role === 'owner',
    entitlements: { ...getEntitlements(storedTier, userRow.role) },
    subscription: toSubscriptionDto(activeSub),
    usage,
    transactions: txRows.map(toTransactionDto),
    pendingIntents: (pendingIntentRows || []).map(toPaymentIntentDto),
    billingProfile: toBillingProfileDto((billingProfileRows || [])[0] || null),
    refundRequests: (refundRequestRows || []).map(toRefundRequestDto),
    providers: getAvailablePaymentProviders(),
    plans: getPublicPlansCatalog(),
  }

  if (useCache) {
    if (subscriptionSummaryCache.size >= SUMMARY_CACHE_MAX_ENTRIES) {
      const oldestKey = subscriptionSummaryCache.keys().next().value
      subscriptionSummaryCache.delete(oldestKey)
    }
    subscriptionSummaryCache.set(cacheKey, {
      expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
      value: summary,
    })
  }

  return summary
}

function isSandboxCheckoutEnabled(env = process.env) {
  return isSandboxEnabled(env)
}

async function fetchActivePromotions(executor, nowDate) {
  const [rows] = await executor.execute(
    `SELECT id, public_id, name_vi, name_en, occasion, discount_type, discount_value,
            target_plans_json, target_cycles_json, starts_at, ends_at, is_active,
            created_at, updated_at
     FROM subscription_promotions
     WHERE is_active = 1
       AND starts_at <= ?
       AND ends_at >= ?`,
    [nowDate, nowDate],
  )
  return rows || []
}

async function fetchCouponWithUsage(executor, userId, rawCouponCode, { forUpdate = false, includePending = false } = {}) {
  const code = normalizeCouponCode(rawCouponCode)
  if (!code) return { coupon: null, usageCount: 0 }
  const [couponRows] = await executor.execute(
    `SELECT * FROM subscription_coupons WHERE code = ? LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [code],
  )
  const coupon = couponRows[0] || null
  if (!coupon) return { coupon: null, usageCount: 0 }
  const [[usageRow]] = await executor.execute(
    `SELECT COUNT(*) AS cnt
     FROM subscription_coupon_usages
     WHERE coupon_id = ? AND user_id = ?`,
    [coupon.id, userId],
  )
  let pendingUserCount = 0
  if (includePending) {
    const [[pendingRow]] = await executor.execute(
      `SELECT COUNT(*) AS cnt
       FROM payment_intents
       WHERE coupon_code = ? AND user_id = ? AND status = 'pending'
         AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)`,
      [code, userId],
    ).catch(() => [[{ cnt: 0 }]])
    pendingUserCount = Number(pendingRow?.cnt || 0)
  }
  return { coupon, usageCount: Number(usageRow?.cnt || 0) + pendingUserCount }
}

async function quoteSubscriptionCheckout({
  userId,
  planTier,
  billingCycle,
  couponCode = null,
  pool = defaultPool,
  skipReadiness = false,
  now = new Date(),
}) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const nextTier = String(planTier || '').trim().toLowerCase()
  const nextCycle = String(billingCycle || '').trim().toLowerCase()
  if (!PAID_PLAN_TIERS.has(nextTier)) {
    throw createHttpError(422, 'Gói đăng ký cần chọn là Plus hoặc Pro', 'INVALID_PLAN_TIER')
  }
  if (!CHECKOUT_BILLING_CYCLES.has(nextCycle)) {
    throw createHttpError(422, 'Chu kỳ thanh toán phải là tháng (monthly) hoặc năm (yearly)', 'INVALID_BILLING_CYCLE')
  }
  const nowDate = now instanceof Date ? now : new Date(now)
  const [currentSub, activePromoRows] = await Promise.all([
    getActiveSubscriptionRow(pool, userId),
    fetchActivePromotions(pool, nowDate),
  ])
  const trimmedCode = normalizeCouponCode(couponCode)
  const { coupon, usageCount } = trimmedCode
    ? await fetchCouponWithUsage(pool, userId, trimmedCode)
    : { coupon: null, usageCount: 0 }
  const pricing = calculateFinalCheckoutPricing({
    planTier: nextTier,
    billingCycle: nextCycle,
    currentSubscription: currentSub,
    activePromotionRows: activePromoRows,
    coupon: trimmedCode ? coupon : null,
    couponUserUsageCount: usageCount,
    now: nowDate,
  })
  if (trimmedCode && !coupon) {
    pricing.couponError = { valid: false, code: 'COUPON_NOT_FOUND', message: 'Mã giảm giá không tồn tại' }
  }
  return {
    planTier: nextTier,
    billingCycle: nextCycle,
    currency: CURRENCY,
    originalAmount: pricing.originalAmount,
    promotionName: pricing.promotionName,
    promotionDiscount: pricing.promotionDiscount,
    couponCode: pricing.couponCode,
    couponDiscount: pricing.couponDiscount,
    couponError: pricing.couponError ? pricing.couponError.message : null,
    couponErrorCode: pricing.couponError ? pricing.couponError.code : null,
    prorationCredit: pricing.prorationCredit,
    prorationRemainingDays: pricing.prorationRemainingDays,
    finalAmount: pricing.finalAmount,
    providers: getAvailablePaymentProviders(),
  }
}

async function activateSubscriptionAndRecordTx(connection, {
  userRow,
  currentSub,
  nextTier,
  nextCycle,
  safeIdempotencyKey,
  providerLabel,
  gatewayProvider = null,
  externalTxId = null,
  pricing,
  coupon = null,
  nowDate,
  noteSuffix = '',
}) {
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
  const rawSourceProvider = String(gatewayProvider || providerLabel || 'sandbox').trim().toLowerCase()
  const sourceProvider = ['sandbox', 'vnpay', 'momo', 'stripe'].includes(rawSourceProvider) ? rawSourceProvider : 'sandbox'
  const enumSource = ['sandbox', 'admin', 'system'].includes(rawSourceProvider) ? rawSourceProvider : 'sandbox'
  const enumTxProvider = rawSourceProvider === 'manual_admin' ? 'manual_admin' : 'sandbox'

  if (currentSub && currentSub.plan_tier === nextTier) {
    await connection.execute(
      `UPDATE user_subscriptions
       SET billing_cycle = ?,
           current_period_end = ?,
           cancel_at_period_end = 0,
           canceled_at = NULL,
           source = ?,
           source_provider = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [nextCycle, nextPeriodEnd, enumSource, sourceProvider, currentSub.id],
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
        current_period_start, current_period_end, cancel_at_period_end, source, source_provider
      ) VALUES (?, ?, ?, ?, 'active', ?, ?, 0, ?, ?)`,
      [subPublicId, userRow.id, nextTier, nextCycle, nowDate, nextPeriodEnd, enumSource, sourceProvider],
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
    [nextTier, userRow.id],
  )

  const baseNote = currentSub && currentSub.plan_tier === nextTier
    ? `Gia hạn gói ${nextTier.toUpperCase()} (${nextCycle})`
    : `Đăng ký gói ${nextTier.toUpperCase()} (${nextCycle})`
  const noteParts = [baseNote]
  if (pricing.promotionName) noteParts.push(`KM: ${pricing.promotionName}`)
  if (pricing.couponCode) noteParts.push(`Mã: ${pricing.couponCode}`)
  if (pricing.prorationCredit > 0) noteParts.push(`Khấu trừ gói cũ: -${pricing.prorationCredit.toLocaleString('vi-VN')}₫`)
  if (noteSuffix) noteParts.push(noteSuffix)
  const note = noteParts.join(' · ').slice(0, 500)

  const txPublicId = randomUUID()
  const [txInsertRes] = await connection.execute(
    `INSERT INTO subscription_transactions (
      public_id, user_id, subscription_id, plan_tier, billing_cycle,
      amount, original_amount, discount_amount, proration_credit, currency,
      provider, gateway_provider, external_tx_id, idempotency_key,
      status, note, promotion_id, promotion_name, coupon_code, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'succeeded', ?, ?, ?, ?, ?)`,
    [
      txPublicId,
      userRow.id,
      activeSubId,
      nextTier,
      nextCycle,
      pricing.finalAmount,
      pricing.originalAmount,
      pricing.totalDiscount,
      pricing.prorationCredit || 0,
      CURRENCY,
      enumTxProvider,
      gatewayProvider || providerLabel || 'sandbox',
      externalTxId || null,
      safeIdempotencyKey,
      note,
      pricing.promotion ? pricing.promotion.internalId : null,
      pricing.promotionName || null,
      pricing.couponCode || null,
      userRow.id,
    ],
  )

  if (coupon && pricing.couponCode) {
    await connection.execute(
      `UPDATE subscription_coupons
       SET uses_count = uses_count + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [coupon.id],
    )
    await connection.execute(
      `INSERT INTO subscription_coupon_usages (coupon_id, user_id, transaction_id, discount_amount)
       VALUES (?, ?, ?, ?)`,
      [coupon.id, userRow.id, txInsertRes.insertId, pricing.couponDiscount || 0],
    )
  }

  const [txRows] = await connection.execute(
    'SELECT * FROM subscription_transactions WHERE id = ? LIMIT 1',
    [txInsertRes.insertId],
  )

  return {
    subscriptionRow,
    transactionRow: txRows[0],
  }
}

async function checkoutSubscription({
  userId,
  planTier,
  billingCycle,
  provider = 'sandbox',
  couponCode = null,
  idempotencyKey,
  returnUrl = null,
  cancelUrl = null,
  ipnUrl = null,
  ipAddress = '127.0.0.1',
  pool = defaultPool,
  skipReadiness = false,
  now = new Date(),
  fetchImpl = fetch,
}) {
  const chosenProvider = String(provider || 'sandbox').trim().toLowerCase()
  if (!['sandbox', 'vnpay', 'momo', 'stripe'].includes(chosenProvider)) {
    throw createHttpError(400, 'Cổng thanh toán không hợp lệ', 'UNSUPPORTED_GATEWAY')
  }
  if (chosenProvider === 'sandbox' && !isSandboxCheckoutEnabled()) {
    throw createHttpError(
      503,
      'Thanh toán Sandbox bị vô hiệu hóa trên môi trường Production. Vui lòng chọn cổng thanh toán chính thức.',
      'SANDBOX_CHECKOUT_DISABLED',
    )
  }
  if (!skipReadiness) await assertSchemaReady(pool)

  const nextTier = String(planTier || '').trim().toLowerCase()
  const nextCycle = String(billingCycle || '').trim().toLowerCase()

  if (!PAID_PLAN_TIERS.has(nextTier)) {
    throw createHttpError(422, 'Gói đăng ký cần chọn là Plus hoặc Pro', 'INVALID_PLAN_TIER')
  }
  if (!CHECKOUT_BILLING_CYCLES.has(nextCycle)) {
    throw createHttpError(422, 'Chu kỳ thanh toán phải là tháng (monthly) hoặc năm (yearly)', 'INVALID_BILLING_CYCLE')
  }

  const safeIdempotencyKey = normalizeIdempotencyKey(idempotencyKey, userId)
  let connection = await pool.getConnection()
  let transactionOpen = false

  try {
    await connection.beginTransaction()
    transactionOpen = true

    const [userRows] = await connection.execute(
      `SELECT id, public_id, email, role, plan_tier
       FROM users
       WHERE id = ? AND deleted_at IS NULL
       LIMIT 1 FOR UPDATE`,
      [userId],
    )
    const userRow = userRows[0]
    if (!userRow) {
      await connection.rollback()
      throw createHttpError(404, 'Không tìm thấy tài khoản người dùng', 'USER_NOT_FOUND')
    }

    const [existingTxRows] = await connection.execute(
      `SELECT * FROM subscription_transactions WHERE idempotency_key = ? LIMIT 1`,
      [safeIdempotencyKey],
    )
    if (existingTxRows[0]) {
      if (Number(existingTxRows[0].user_id) !== Number(userId)) {
        await connection.rollback()
        throw createHttpError(
          409,
          'Khóa idempotency đã được sử dụng cho một giao dịch khác',
          'IDEMPOTENCY_KEY_CONFLICT',
        )
      }
      const activeSub = await getActiveSubscriptionRow(connection, userId)
      await connection.commit()
      return {
        idempotentReplay: true,
        pending: false,
        planTier: normalizePlanTier(userRow.plan_tier),
        effectiveTier: resolveEffectiveTier(userRow.plan_tier, userRow.role),
        entitlements: { ...getEntitlements(userRow.plan_tier, userRow.role) },
        subscription: toSubscriptionDto(activeSub),
        transaction: toTransactionDto(existingTxRows[0]),
      }
    }

    const [existingIntentRows] = await connection.execute(
      `SELECT * FROM payment_intents WHERE idempotency_key = ? LIMIT 1`,
      [safeIdempotencyKey],
    )
    if (existingIntentRows[0]) {
      if (Number(existingIntentRows[0].user_id) !== Number(userId)) {
        await connection.rollback()
        throw createHttpError(
          409,
          'Khóa idempotency đã được sử dụng cho một giao dịch khác',
          'IDEMPOTENCY_KEY_CONFLICT',
        )
      }
      await connection.commit()
      return {
        idempotentReplay: true,
        pending: existingIntentRows[0].status === 'pending',
        intent: toPaymentIntentDto(existingIntentRows[0]),
        checkoutUrl: existingIntentRows[0].checkout_url || null,
        planTier: normalizePlanTier(userRow.plan_tier),
        effectiveTier: resolveEffectiveTier(userRow.plan_tier, userRow.role),
      }
    }

    const nowDate = now instanceof Date ? now : new Date(now)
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
        'Bạn đang sử dụng gói cao hơn. Vui lòng hủy gia hạn và chờ hết chu kỳ hiện tại để chuyển xuống gói thấp hơn.',
        'DOWNGRADE_NOT_ALLOWED_IMMEDIATELY',
      )
    }

    const isSameTierCycleUpgrade =
      currentSub &&
      normalizePlanTier(currentSub.plan_tier) === nextTier &&
      String(currentSub.billing_cycle || '').toLowerCase() === 'monthly' &&
      nextCycle === 'yearly'

    if (
      currentSub &&
      normalizePlanTier(currentSub.plan_tier) === nextTier &&
      !isSameTierCycleUpgrade &&
      (!currentSub.current_period_end || new Date(currentSub.current_period_end).getTime() > nowDate.getTime())
    ) {
      await connection.rollback()
      const endDateStr = formatPeriodEndDdMmYyyy(currentSub.current_period_end)
      throw createHttpError(
        409,
        endDateStr
          ? `Bạn đang sử dụng gói ${nextTier.toUpperCase()} còn hiệu lực đến ngày ${endDateStr}. Không thể đăng ký trùng gói cùng loại khi chưa hết chu kỳ hiện tại.`
          : `Bạn đang sử dụng gói ${nextTier.toUpperCase()} vĩnh viễn. Không thể đăng ký trùng gói cùng loại.`,
        'SUBSCRIPTION_ALREADY_ACTIVE',
      )
    }

    const activePromoRows = await fetchActivePromotions(connection, nowDate)
    const trimmedCode = normalizeCouponCode(couponCode)
    const { coupon, usageCount } = trimmedCode
      ? await fetchCouponWithUsage(connection, userId, trimmedCode, { forUpdate: true, includePending: true })
      : { coupon: null, usageCount: 0 }

    if (trimmedCode && !coupon) {
      await connection.rollback()
      throw createHttpError(422, 'Mã giảm giá không tồn tại', 'COUPON_NOT_FOUND')
    }

    if (coupon && coupon.max_uses !== null && coupon.max_uses !== undefined) {
      const [[globalPendingRow]] = await connection.execute(
        `SELECT COUNT(*) AS cnt
         FROM payment_intents
         WHERE coupon_code = ? AND status = 'pending'
           AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)`,
        [coupon.code],
      ).catch(() => [[{ cnt: 0 }]])
      if (Number(coupon.uses_count || 0) + Number(globalPendingRow?.cnt || 0) >= Number(coupon.max_uses)) {
        await connection.rollback()
        throw createHttpError(422, 'Mã giảm giá đã hết lượt sử dụng', 'COUPON_EXHAUSTED')
      }
    }

    const pricing = calculateFinalCheckoutPricing({
      planTier: nextTier,
      billingCycle: nextCycle,
      currentSubscription: currentSub,
      activePromotionRows: activePromoRows,
      coupon,
      couponUserUsageCount: usageCount,
      now: nowDate,
    })

    if (pricing.couponError) {
      await connection.rollback()
      throw createHttpError(422, pricing.couponError.message, pricing.couponError.code)
    }

    // Redirect-based real payment gateways persist the pending intent and commit BEFORE calling the external API
    // so slow gateway calls never hold DB row locks or exhaust the connection pool.
    if (chosenProvider !== 'sandbox' && pricing.finalAmount > 0) {
      const intentPublicId = randomUUID()
      const intentMetadata = JSON.stringify({
        couponDiscount: Number(pricing.couponDiscount || 0),
        promotionDiscount: Number(pricing.promotionDiscount || 0),
      })
      const [intentInsertRes] = await connection.execute(
        `INSERT INTO payment_intents (
          public_id, user_id, provider, status, plan_tier, billing_cycle,
          amount, original_amount, discount_amount, proration_credit, currency,
          promotion_id, promotion_name, coupon_code, idempotency_key,
          external_tx_id, checkout_url, metadata_json, expires_at
        ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 30 MINUTE))`,
        [
          intentPublicId,
          userId,
          chosenProvider,
          nextTier,
          nextCycle,
          pricing.finalAmount,
          pricing.originalAmount,
          pricing.totalDiscount,
          pricing.prorationCredit,
          CURRENCY,
          pricing.promotion ? pricing.promotion.internalId : null,
          pricing.promotionName || null,
          pricing.couponCode || null,
          safeIdempotencyKey,
          intentMetadata,
        ],
      )
      const intentInternalId = intentInsertRes.insertId
      await connection.commit()
      transactionOpen = false
      connection.release()
      connection = null

      let session
      try {
        session = await createGatewayCheckoutSession({
          provider: chosenProvider,
          intent: {
            public_id: intentPublicId,
            plan_tier: nextTier,
            billing_cycle: nextCycle,
            amount: pricing.finalAmount,
          },
          returnUrl: returnUrl || 'http://localhost:5173/billing',
          cancelUrl: cancelUrl || returnUrl || 'http://localhost:5173/billing',
          ipnUrl: ipnUrl || 'http://localhost:4000/api/subscriptions/webhooks/momo',
          customerEmail: userRow.email || null,
          ipAddress,
          fetchImpl,
        })
      } catch (gatewayErr) {
        await pool.execute(
          `UPDATE payment_intents
           SET status = 'failed', failure_reason = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ? AND status = 'pending'`,
          [String(gatewayErr?.message || 'Gateway checkout creation failed').slice(0, 500), intentInternalId],
        ).catch(() => undefined)
        throw gatewayErr
      }

      await pool.execute(
        `UPDATE payment_intents
         SET external_tx_id = ?, checkout_url = ?, expires_at = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND status = 'pending'`,
        [session.externalTxId || null, session.checkoutUrl || null, session.expiresAt || null, intentInternalId],
      )
      const [intentRows] = await pool.execute(
        'SELECT * FROM payment_intents WHERE id = ? LIMIT 1',
        [intentInternalId],
      )
      invalidateSubscriptionSummaryCache(userId)
      return {
        idempotentReplay: false,
        pending: true,
        intent: toPaymentIntentDto(intentRows[0]),
        checkoutUrl: session.checkoutUrl,
        planTier: normalizePlanTier(userRow.plan_tier),
        effectiveTier: resolveEffectiveTier(userRow.plan_tier, userRow.role),
      }
    }

    const { subscriptionRow, transactionRow } = await activateSubscriptionAndRecordTx(connection, {
      userRow,
      currentSub,
      nextTier,
      nextCycle,
      safeIdempotencyKey,
      providerLabel: chosenProvider,
      gatewayProvider: chosenProvider,
      pricing,
      coupon,
      nowDate,
      noteSuffix: pricing.finalAmount === 0 && chosenProvider !== 'sandbox'
        ? `Hoàn tất 0₫ (${chosenProvider.toUpperCase()})`
        : `qua ${chosenProvider === 'sandbox' ? 'Sandbox' : chosenProvider.toUpperCase()}`,
    })

    await connection.commit()
    transactionOpen = false
    invalidateSubscriptionSummaryCache(userId)

    return {
      idempotentReplay: false,
      pending: false,
      userPublicId: userRow.public_id,
      planTier: nextTier,
      effectiveTier: resolveEffectiveTier(nextTier, userRow.role),
      entitlements: { ...getEntitlements(nextTier, userRow.role) },
      subscription: toSubscriptionDto(subscriptionRow),
      transaction: toTransactionDto(transactionRow),
    }
  } catch (error) {
    if (connection && transactionOpen) {
      await connection.rollback().catch(() => undefined)
    }
    throw error
  } finally {
    if (connection) connection.release()
  }
}

async function processPaymentIntentWebhook({
  provider,
  intentPublicId,
  externalTxId = null,
  amountVnd = null,
  succeeded = false,
  failureReason = null,
  pool = defaultPool,
  skipReadiness = false,
  now = new Date(),
}) {
  if (!skipReadiness) await assertSchemaReady(pool)
  if (!intentPublicId) {
    throw createHttpError(400, 'Thiếu mã payment intent', 'MISSING_INTENT_ID')
  }
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [intentRows] = await connection.execute(
      `SELECT * FROM payment_intents WHERE public_id = ? LIMIT 1 FOR UPDATE`,
      [intentPublicId],
    )
    const intent = intentRows[0]
    if (!intent) {
      await connection.rollback()
      throw createHttpError(404, 'Không tìm thấy giao dịch chờ thanh toán', 'INTENT_NOT_FOUND')
    }
    if (String(intent.provider) !== String(provider)) {
      await connection.rollback()
      throw createHttpError(400, 'Sai cổng thanh toán cho giao dịch này', 'PROVIDER_MISMATCH')
    }
    if (intent.status === 'succeeded' || intent.status === 'refunded') {
      await connection.commit()
      return { idempotentReplay: true, status: intent.status, userId: intent.user_id }
    }
    if (!succeeded) {
      await connection.execute(
        `UPDATE payment_intents
         SET status = 'failed', external_tx_id = COALESCE(?, external_tx_id),
             failure_reason = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [externalTxId || null, failureReason ? String(failureReason).slice(0, 500) : 'Payment failed', intent.id],
      )
      await connection.commit()
      invalidateSubscriptionSummaryCache(intent.user_id)
      return { idempotentReplay: false, status: 'failed', userId: intent.user_id }
    }

    if (amountVnd !== null && Number.isFinite(Number(amountVnd)) && Number(amountVnd) !== Number(intent.amount)) {
      await connection.execute(
        `UPDATE payment_intents
         SET status = 'failed', failure_reason = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [`Amount mismatch: expected ${intent.amount}, got ${amountVnd}`, intent.id],
      )
      await connection.commit()
      return { idempotentReplay: false, status: 'failed', reason: 'AMOUNT_MISMATCH', userId: intent.user_id }
    }

    const [userRows] = await connection.execute(
      `SELECT id, public_id, role, plan_tier FROM users WHERE id = ? LIMIT 1 FOR UPDATE`,
      [intent.user_id],
    )
    const userRow = userRows[0]
    if (!userRow) {
      await connection.rollback()
      throw createHttpError(404, 'Không tìm thấy người dùng', 'USER_NOT_FOUND')
    }
    const [currentSubRows] = await connection.execute(
      `SELECT *
       FROM user_subscriptions
       WHERE user_id = ?
         AND status = 'active'
         AND (current_period_end IS NULL OR current_period_end > CURRENT_TIMESTAMP)
       ORDER BY id DESC
       LIMIT 1 FOR UPDATE`,
      [intent.user_id],
    )
    const currentSub = currentSubRows[0] || null
    let coupon = null
    let couponDiscount = 0
    let couponWarningSuffix = ''
    try {
      const parsedMeta = typeof intent.metadata_json === 'string'
        ? JSON.parse(intent.metadata_json)
        : intent.metadata_json
      couponDiscount = Math.max(0, Number(parsedMeta?.couponDiscount || 0) || 0)
    } catch {
      couponDiscount = 0
    }
    const nowDate = now instanceof Date ? now : new Date(now)
    if (intent.coupon_code) {
      const [cRows] = await connection.execute(
        'SELECT * FROM subscription_coupons WHERE code = ? LIMIT 1 FOR UPDATE',
        [intent.coupon_code],
      )
      const candidate = cRows[0] || null
      if (candidate) {
        const withinWindow =
          Number(candidate.is_active) === 1 &&
          (!candidate.starts_at || new Date(candidate.starts_at).getTime() <= nowDate.getTime()) &&
          (!candidate.ends_at || new Date(candidate.ends_at).getTime() >= nowDate.getTime())
        const withinGlobalMax =
          candidate.max_uses === null ||
          candidate.max_uses === undefined ||
          Number(candidate.uses_count || 0) < Number(candidate.max_uses)
        const [[userUsageRow]] = await connection.execute(
          `SELECT COUNT(*) AS cnt FROM subscription_coupon_usages WHERE coupon_id = ? AND user_id = ?`,
          [candidate.id, intent.user_id],
        )
        const withinUserMax =
          candidate.per_user_limit === null ||
          candidate.per_user_limit === undefined ||
          Number(userUsageRow?.cnt || 0) < Number(candidate.per_user_limit)
        if (withinWindow && withinGlobalMax && withinUserMax) {
          coupon = candidate
        } else {
          couponWarningSuffix = 'Lưu ý: Mã giảm giá đã vượt giới hạn/hết hiệu lực khi webhook hoàn tất'
        }
      }
    }
    const { subscriptionRow, transactionRow } = await activateSubscriptionAndRecordTx(connection, {
      userRow,
      currentSub,
      nextTier: normalizePlanTier(intent.plan_tier),
      nextCycle: intent.billing_cycle,
      safeIdempotencyKey: intent.idempotency_key,
      providerLabel: provider,
      gatewayProvider: provider,
      externalTxId: externalTxId || intent.external_tx_id,
      pricing: {
        originalAmount: Number(intent.original_amount || intent.amount),
        promotion: intent.promotion_id ? { internalId: intent.promotion_id } : null,
        promotionName: intent.promotion_name || null,
        couponCode: intent.coupon_code || null,
        couponDiscount,
        totalDiscount: Number(intent.discount_amount || 0),
        prorationCredit: Number(intent.proration_credit || 0),
        finalAmount: Number(intent.amount || 0),
      },
      coupon,
      nowDate,
      noteSuffix: couponWarningSuffix ? `qua ${provider.toUpperCase()} · ${couponWarningSuffix}` : `qua ${provider.toUpperCase()}`,
    })

    await connection.execute(
      `UPDATE payment_intents
       SET status = 'succeeded', external_tx_id = COALESCE(?, external_tx_id),
           transaction_id = ?, completed_at = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [externalTxId || null, transactionRow.id, nowDate, intent.id],
    )
    await connection.commit()
    invalidateSubscriptionSummaryCache(userRow.id)
    return {
      idempotentReplay: false,
      status: 'succeeded',
      userId: userRow.id,
      planTier: normalizePlanTier(intent.plan_tier),
      effectiveTier: resolveEffectiveTier(intent.plan_tier, userRow.role),
      subscription: toSubscriptionDto(subscriptionRow),
      transaction: toTransactionDto(transactionRow),
    }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function refundSubscriptionTransaction({
  transactionPublicId,
  actorUserId,
  reason = null,
  downgradeToFree = true,
  pool = defaultPool,
  skipReadiness = false,
  now = new Date(),
  fetchImpl = fetch,
}) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const txId = String(transactionPublicId || '').trim()
  if (!txId) {
    throw createHttpError(400, 'Mã giao dịch không hợp lệ', 'INVALID_TRANSACTION_ID')
  }

  // Preflight outside the DB lock so real gateway refund HTTP calls never hold row locks.
  const [preRows] = await pool.execute(
    `SELECT id, status, amount, provider, gateway_provider, external_tx_id
     FROM subscription_transactions
     WHERE public_id = ? LIMIT 1`,
    [txId],
  )
  const preTx = preRows[0]
  if (!preTx) {
    throw createHttpError(404, 'Không tìm thấy giao dịch', 'TRANSACTION_NOT_FOUND')
  }
  if (preTx.status === 'refunded') {
    throw createHttpError(409, 'Giao dịch này đã được hoàn tiền trước đó', 'ALREADY_REFUNDED')
  }
  if (preTx.status !== 'succeeded') {
    throw createHttpError(409, 'Chỉ có thể hoàn tiền giao dịch đã thành công', 'INVALID_TX_STATUS')
  }
  const refundProvider = String(preTx.gateway_provider || preTx.provider || 'sandbox').trim().toLowerCase()
  if (!['sandbox', 'manual_admin'].includes(refundProvider)) {
    await issueGatewayRefund({
      provider: refundProvider,
      externalTxId: preTx.external_tx_id,
      amount: preTx.amount,
      reason,
      idempotencyKey: `refund:${txId}`,
      fetchImpl,
    })
  }

  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [txRows] = await connection.execute(
      `SELECT * FROM subscription_transactions WHERE public_id = ? LIMIT 1 FOR UPDATE`,
      [txId],
    )
    const tx = txRows[0]
    if (!tx) {
      await connection.rollback()
      throw createHttpError(404, 'Không tìm thấy giao dịch', 'TRANSACTION_NOT_FOUND')
    }
    if (tx.status === 'refunded') {
      await connection.rollback()
      throw createHttpError(409, 'Giao dịch này đã được hoàn tiền trước đó', 'ALREADY_REFUNDED')
    }
    if (tx.status !== 'succeeded') {
      await connection.rollback()
      throw createHttpError(409, 'Chỉ có thể hoàn tiền giao dịch đã thành công', 'INVALID_TX_STATUS')
    }

    const nowDate = now instanceof Date ? now : new Date(now)
    const safeReason = typeof reason === 'string' ? reason.trim().slice(0, 500) || null : null
    await connection.execute(
      `UPDATE subscription_transactions
       SET status = 'refunded', refunded_at = ?, refunded_by = ?, refund_reason = ?
       WHERE id = ?`,
      [nowDate, actorUserId || null, safeReason, tx.id],
    )
    await connection.execute(
      `UPDATE payment_intents
       SET status = 'refunded', updated_at = CURRENT_TIMESTAMP
       WHERE transaction_id = ? AND status = 'succeeded'`,
      [tx.id],
    )

    let nextPlanTier = null
    let userRole = 'user'
    if (downgradeToFree) {
      const [uRows] = await connection.execute(
        'SELECT id, role, plan_tier FROM users WHERE id = ? LIMIT 1 FOR UPDATE',
        [tx.user_id],
      )
      if (uRows[0]) {
        userRole = uRows[0].role || 'user'
        if (tx.subscription_id) {
          await connection.execute(
            `UPDATE user_subscriptions
             SET status = 'canceled', cancel_at_period_end = 0, canceled_at = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ? AND status = 'active'`,
            [nowDate, tx.subscription_id],
          )
        }
        const [otherActive] = await connection.execute(
          `SELECT plan_tier FROM user_subscriptions
           WHERE user_id = ? AND status = 'active'
             AND (current_period_end IS NULL OR current_period_end > CURRENT_TIMESTAMP)
           ORDER BY id DESC LIMIT 1`,
          [tx.user_id],
        )
        nextPlanTier = otherActive[0] ? normalizePlanTier(otherActive[0].plan_tier) : 'free'
        await connection.execute(
          `UPDATE users SET plan_tier = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [nextPlanTier, tx.user_id],
        )
      }
    }

    const [updatedRows] = await connection.execute(
      `SELECT t.*, u.public_id AS user_public_id,
              COALESCE(u.display_name, u.full_name) AS user_name,
              u.email AS user_email
       FROM subscription_transactions t
       INNER JOIN users u ON u.id = t.user_id
       WHERE t.id = ? LIMIT 1`,
      [tx.id],
    )
    await connection.commit()
    invalidateSubscriptionSummaryCache(tx.user_id)
    return {
      transaction: toTransactionDto(updatedRows[0]),
      userId: tx.user_id,
      userRole,
      nextPlanTier,
    }
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function getTransactionForInvoice({
  transactionPublicId,
  requestUserId,
  isAdmin = false,
  pool = defaultPool,
  skipReadiness = false,
}) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const [rows] = await pool.execute(
    `SELECT t.*, u.public_id AS user_public_id, u.full_name, u.display_name, u.email, u.phone,
            s.public_id AS sub_public_id, s.billing_cycle AS sub_billing_cycle,
            s.status AS sub_status, s.current_period_start, s.current_period_end,
            s.cancel_at_period_end, s.source AS sub_source, s.source_provider AS sub_source_provider
     FROM subscription_transactions t
     INNER JOIN users u ON u.id = t.user_id
     LEFT JOIN user_subscriptions s ON s.id = t.subscription_id
     WHERE t.public_id = ?
     LIMIT 1`,
    [String(transactionPublicId || '').trim()],
  )
  const row = rows[0]
  if (!row) {
    throw createHttpError(404, 'Không tìm thấy hóa đơn giao dịch', 'TRANSACTION_NOT_FOUND')
  }
  if (!isAdmin && Number(row.user_id) !== Number(requestUserId)) {
    throw createHttpError(403, 'Bạn không có quyền tải hóa đơn này', 'FORBIDDEN')
  }
  const [bpRows] = await pool
    .execute(
      `SELECT company_name, tax_id, billing_address, billing_email, updated_at
       FROM user_billing_profiles
       WHERE user_id = ?
       LIMIT 1`,
      [row.user_id],
    )
    .catch(() => [[]])
  const billingProfile = toBillingProfileDto((bpRows || [])[0] || null)

  return {
    transaction: toTransactionDto(row),
    customer: {
      fullName: row.display_name || row.full_name || row.email,
      email: row.email,
      phone: row.phone || null,
      userPublicId: row.user_public_id,
      billingProfile,
    },
    subscription: row.sub_public_id
      ? {
          id: row.sub_public_id,
          planTier: normalizePlanTier(row.plan_tier),
          billingCycle: row.sub_billing_cycle || row.billing_cycle,
          status: row.sub_status || 'active',
          currentPeriodStart: row.current_period_start,
          currentPeriodEnd: row.current_period_end,
          cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
          source: row.sub_source_provider || row.sub_source || row.gateway_provider || row.provider,
        }
      : null,
  }
}

async function listAdminCoupons({ pool = defaultPool, skipReadiness = false, now = new Date() } = {}) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const [rows] = await pool.execute(
    `SELECT * FROM subscription_coupons ORDER BY id DESC LIMIT 100`,
  )
  return (rows || []).map((row) => toCouponDto(row, now))
}

async function createCoupon({ payload, actorUserId, pool = defaultPool, skipReadiness = false, now = new Date() }) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const parsed = validateCouponInput(payload)
  if (parsed.error) throw createHttpError(422, parsed.error, 'INVALID_COUPON')
  const v = parsed.value
  const publicId = randomUUID()
  try {
    await pool.execute(
      `INSERT INTO subscription_coupons (
        public_id, code, description_vi, description_en, discount_type, discount_value,
        max_discount_amount, min_order_amount, target_plans_json, target_cycles_json,
        stackable, max_uses, per_user_limit, starts_at, ends_at, is_active, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        publicId,
        v.code,
        v.descriptionVi,
        v.descriptionEn,
        v.discountType,
        v.discountValue,
        v.maxDiscountAmount,
        v.minOrderAmount,
        JSON.stringify(v.targetPlans),
        JSON.stringify(v.targetCycles),
        v.stackable ? 1 : 0,
        v.maxUses,
        v.perUserLimit,
        v.startsAt,
        v.endsAt,
        v.isActive ? 1 : 0,
        actorUserId || null,
        actorUserId || null,
      ],
    )
  } catch (error) {
    if (error && error.code === 'ER_DUP_ENTRY') {
      throw createHttpError(409, `Mã giảm giá "${v.code}" đã tồn tại`, 'COUPON_DUPLICATE')
    }
    throw error
  }
  const [rows] = await pool.execute('SELECT * FROM subscription_coupons WHERE public_id = ? LIMIT 1', [publicId])
  const coupons = await listAdminCoupons({ pool, skipReadiness: true, now })
  return { coupon: toCouponDto(rows[0], now), coupons }
}

async function updateCoupon({ couponId, payload, actorUserId, pool = defaultPool, skipReadiness = false, now = new Date() }) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const [existingRows] = await pool.execute(
    'SELECT * FROM subscription_coupons WHERE public_id = ? LIMIT 1',
    [String(couponId || '').trim()],
  )
  const existing = existingRows[0]
  if (!existing) throw createHttpError(404, 'Không tìm thấy mã giảm giá', 'COUPON_NOT_FOUND')
  const parsed = validateCouponInput({ ...payload, code: payload.code || existing.code })
  if (parsed.error) throw createHttpError(422, parsed.error, 'INVALID_COUPON')
  const v = parsed.value
  try {
    await pool.execute(
      `UPDATE subscription_coupons
       SET code = ?, description_vi = ?, description_en = ?, discount_type = ?, discount_value = ?,
           max_discount_amount = ?, min_order_amount = ?, target_plans_json = ?, target_cycles_json = ?,
           stackable = ?, max_uses = ?, per_user_limit = ?, starts_at = ?, ends_at = ?, is_active = ?,
           updated_by = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [
        v.code, v.descriptionVi, v.descriptionEn, v.discountType, v.discountValue,
        v.maxDiscountAmount, v.minOrderAmount, JSON.stringify(v.targetPlans), JSON.stringify(v.targetCycles),
        v.stackable ? 1 : 0, v.maxUses, v.perUserLimit, v.startsAt, v.endsAt, v.isActive ? 1 : 0,
        actorUserId || null, existing.id,
      ],
    )
  } catch (error) {
    if (error && error.code === 'ER_DUP_ENTRY') {
      throw createHttpError(409, `Mã giảm giá "${v.code}" đã tồn tại`, 'COUPON_DUPLICATE')
    }
    throw error
  }
  const [rows] = await pool.execute('SELECT * FROM subscription_coupons WHERE id = ? LIMIT 1', [existing.id])
  const coupons = await listAdminCoupons({ pool, skipReadiness: true, now })
  return { coupon: toCouponDto(rows[0], now), coupons }
}

async function toggleCoupon({ couponId, isActive, actorUserId, pool = defaultPool, skipReadiness = false, now = new Date() }) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const [existingRows] = await pool.execute(
    'SELECT * FROM subscription_coupons WHERE public_id = ? LIMIT 1',
    [String(couponId || '').trim()],
  )
  const existing = existingRows[0]
  if (!existing) throw createHttpError(404, 'Không tìm thấy mã giảm giá', 'COUPON_NOT_FOUND')
  const nextActive = typeof isActive === 'boolean' ? isActive : !existing.is_active
  await pool.execute(
    'UPDATE subscription_coupons SET is_active = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [nextActive ? 1 : 0, actorUserId || null, existing.id],
  )
  const [rows] = await pool.execute('SELECT * FROM subscription_coupons WHERE id = ? LIMIT 1', [existing.id])
  const coupons = await listAdminCoupons({ pool, skipReadiness: true, now })
  return { coupon: toCouponDto(rows[0], now), coupons }
}

async function deleteCoupon({ couponId, pool = defaultPool, skipReadiness = false, now = new Date() }) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const [existingRows] = await pool.execute(
    'SELECT id, public_id, code FROM subscription_coupons WHERE public_id = ? LIMIT 1',
    [String(couponId || '').trim()],
  )
  const existing = existingRows[0]
  if (!existing) throw createHttpError(404, 'Không tìm thấy mã giảm giá', 'COUPON_NOT_FOUND')
  await pool.execute('DELETE FROM subscription_coupons WHERE id = ?', [existing.id])
  const coupons = await listAdminCoupons({ pool, skipReadiness: true, now })
  return { deleted: { id: existing.public_id, code: existing.code }, coupons }
}

const ALLOWED_CANCEL_REASONS = new Set([
  'too_expensive',
  'missing_features',
  'switching_service',
  'temporary_pause',
  'bugs_or_quality',
  'other',
])

async function setSubscriptionCancelAtPeriodEnd({
  userId,
  cancelAtPeriodEnd,
  cancelReason = null,
  cancelFeedback = null,
  pool = defaultPool,
  skipReadiness = false,
  now = new Date(),
}) {
  if (!skipReadiness) await assertSchemaReady(pool)

  const normalizedReason =
    cancelAtPeriodEnd && typeof cancelReason === 'string' && ALLOWED_CANCEL_REASONS.has(cancelReason.trim())
      ? cancelReason.trim()
      : null
  const normalizedFeedback =
    cancelAtPeriodEnd && typeof cancelFeedback === 'string'
      ? cancelFeedback.trim().slice(0, 500) || null
      : null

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
      throw createHttpError(404, 'Bạn chưa có gói trả phí đang hoạt động', 'NO_ACTIVE_SUBSCRIPTION')
    }
    if (!activeSub.current_period_end) {
      await connection.rollback()
      throw createHttpError(409, 'Gói vĩnh viễn không cần hủy gia hạn', 'LIFETIME_SUBSCRIPTION')
    }

    const nextFlag = cancelAtPeriodEnd ? 1 : 0
    const nextCanceledAt = cancelAtPeriodEnd ? (now instanceof Date ? now : new Date(now)) : null
    await connection.execute(
      `UPDATE user_subscriptions
       SET cancel_at_period_end = ?, canceled_at = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [nextFlag, nextCanceledAt, activeSub.id],
    )
    if (cancelAtPeriodEnd) {
      try {
        await connection.execute(
          `UPDATE user_subscriptions
           SET cancel_reason = ?,
               cancel_feedback = ?,
               scheduled_plan_tier = NULL,
               scheduled_billing_cycle = NULL
           WHERE id = ?`,
          [normalizedReason, normalizedFeedback, activeSub.id],
        )
      } catch {
        // Optional Phase 2 columns on older schemas/mocks
      }
    }

    const [updatedRows] = await connection.execute(
      'SELECT * FROM user_subscriptions WHERE id = ? LIMIT 1',
      [activeSub.id],
    )
    await connection.commit()
    invalidateSubscriptionSummaryCache(userId)
    return toSubscriptionDto(updatedRows[0])
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function upsertUserBillingProfile({ userId, payload = {}, pool = defaultPool, skipReadiness = false }) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const companyName = typeof payload.companyName === 'string' ? payload.companyName.trim().slice(0, 180) || null : null
  const taxId = typeof payload.taxId === 'string' ? payload.taxId.trim().slice(0, 64) || null : null
  const billingAddress = typeof payload.billingAddress === 'string' ? payload.billingAddress.trim().slice(0, 320) || null : null
  const billingEmail = typeof payload.billingEmail === 'string' ? payload.billingEmail.trim().toLowerCase().slice(0, 190) || null : null

  if (billingEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(billingEmail)) {
    throw createHttpError(422, 'Email nhận hóa đơn không hợp lệ', 'INVALID_BILLING_EMAIL')
  }

  await pool.execute(
    `INSERT INTO user_billing_profiles (user_id, company_name, tax_id, billing_address, billing_email)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       company_name = VALUES(company_name),
       tax_id = VALUES(tax_id),
       billing_address = VALUES(billing_address),
       billing_email = VALUES(billing_email),
       updated_at = CURRENT_TIMESTAMP`,
    [userId, companyName, taxId, billingAddress, billingEmail],
  )
  invalidateSubscriptionSummaryCache(userId)
  const [rows] = await pool.execute(
    `SELECT company_name, tax_id, billing_address, billing_email, updated_at
     FROM user_billing_profiles WHERE user_id = ? LIMIT 1`,
    [userId],
  )
  return toBillingProfileDto(rows[0] || null)
}

async function scheduleSubscriptionPlanChange({
  userId,
  planTier = null,
  billingCycle = null,
  pool = defaultPool,
  skipReadiness = false,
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
      throw createHttpError(404, 'Bạn chưa có gói trả phí đang hoạt động', 'NO_ACTIVE_SUBSCRIPTION')
    }
    if (!activeSub.current_period_end || activeSub.billing_cycle === 'lifetime') {
      await connection.rollback()
      throw createHttpError(409, 'Gói vĩnh viễn không cần lên lịch đổi chu kỳ hoặc hạ gói', 'LIFETIME_SUBSCRIPTION')
    }

    // Clear scheduled change when planTier is null/empty
    if (!planTier) {
      await connection.execute(
        `UPDATE user_subscriptions
         SET scheduled_plan_tier = NULL, scheduled_billing_cycle = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [activeSub.id],
      )
      const [updatedRows] = await connection.execute('SELECT * FROM user_subscriptions WHERE id = ? LIMIT 1', [activeSub.id])
      await connection.commit()
      invalidateSubscriptionSummaryCache(userId)
      return toSubscriptionDto(updatedRows[0])
    }

    const nextTier = String(planTier).trim().toLowerCase()
    const nextCycle = String(billingCycle || activeSub.billing_cycle || 'monthly').trim().toLowerCase()
    if (!PAID_PLAN_TIERS.has(nextTier)) {
      await connection.rollback()
      throw createHttpError(422, 'Gói chuyển đổi phải là Plus hoặc Pro', 'INVALID_PLAN_TIER')
    }
    if (!CHECKOUT_BILLING_CYCLES.has(nextCycle)) {
      await connection.rollback()
      throw createHttpError(422, 'Chu kỳ thanh toán phải là monthly hoặc yearly', 'INVALID_BILLING_CYCLE')
    }

    const currentTier = normalizePlanTier(activeSub.plan_tier)
    const currentCycle = String(activeSub.billing_cycle || 'monthly').toLowerCase()
    if (PLAN_RANK[nextTier] > PLAN_RANK[currentTier]) {
      await connection.rollback()
      throw createHttpError(409, 'Để nâng cấp gói ngay lập tức, vui lòng dùng luồng thanh toán nâng cấp', 'USE_IMMEDIATE_UPGRADE')
    }
    if (nextTier === currentTier && nextCycle === currentCycle) {
      await connection.rollback()
      throw createHttpError(409, 'Gói và chu kỳ bạn chọn trùng với gói đang hoạt động', 'SAME_PLAN_AND_CYCLE')
    }

    await connection.execute(
      `UPDATE user_subscriptions
       SET scheduled_plan_tier = ?,
           scheduled_billing_cycle = ?,
           cancel_at_period_end = 0,
           canceled_at = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [nextTier, nextCycle, activeSub.id],
    )
    const [updatedRows] = await connection.execute('SELECT * FROM user_subscriptions WHERE id = ? LIMIT 1', [activeSub.id])
    await connection.commit()
    invalidateSubscriptionSummaryCache(userId)
    return toSubscriptionDto(updatedRows[0])
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function createRefundRequest({
  userId,
  transactionPublicId,
  reason,
  pool = defaultPool,
  skipReadiness = false,
}) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const cleanedReason = String(reason || '').trim().slice(0, 500)
  if (cleanedReason.length < 5) {
    throw createHttpError(422, 'Vui lòng mô tả lý do yêu cầu hoàn tiền (tối thiểu 5 ký tự)', 'INVALID_REFUND_REASON')
  }

  const [txRows] = await pool.execute(
    `SELECT t.id, t.public_id, t.user_id, t.amount, t.status, t.plan_tier, t.billing_cycle,
            u.full_name, u.display_name, u.email
     FROM subscription_transactions t
     INNER JOIN users u ON u.id = t.user_id
     WHERE t.public_id = ? AND t.user_id = ?
     LIMIT 1`,
    [String(transactionPublicId || '').trim(), userId],
  )
  const tx = txRows[0]
  if (!tx) {
    throw createHttpError(404, 'Không tìm thấy giao dịch', 'TRANSACTION_NOT_FOUND')
  }
  if (tx.status !== 'succeeded') {
    throw createHttpError(409, 'Chỉ có thể yêu cầu hoàn tiền cho giao dịch đã thanh toán thành công', 'TX_NOT_REFUNDABLE')
  }
  if (Number(tx.amount || 0) <= 0) {
    throw createHttpError(409, 'Giao dịch 0đ không thể gửi yêu cầu hoàn tiền', 'ZERO_AMOUNT_TX')
  }

  const [existingRows] = await pool.execute(
    `SELECT id FROM subscription_refund_requests
     WHERE user_id = ? AND transaction_id = ? AND status = 'pending'
     LIMIT 1`,
    [userId, tx.id],
  )
  if (existingRows[0]) {
    throw createHttpError(409, 'Bạn đã có yêu cầu hoàn tiền đang chờ xử lý cho giao dịch này', 'REFUND_REQUEST_EXISTS')
  }

  const publicId = randomUUID()
  await pool.execute(
    `INSERT INTO subscription_refund_requests (public_id, transaction_id, user_id, reason, status)
     VALUES (?, ?, ?, ?, 'pending')`,
    [publicId, tx.id, userId, cleanedReason],
  )

  // Also log a billing support ticket so Admins get immediate visibility in Support alerts
  const ticketCode = `SUP-${randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()}`
  try {
    await pool.execute(
      `INSERT INTO support_tickets (ticket_code, user_id, name, email, category, subject, message, status, priority)
       VALUES (?, ?, ?, ?, 'billing', ?, ?, 'open', 'high')`,
      [
        ticketCode,
        userId,
        tx.display_name || tx.full_name || tx.email || 'User',
        tx.email || '',
        `Yêu cầu hoàn tiền giao dịch ${tx.public_id}`,
        `Giao dịch: ${tx.public_id} (${String(tx.plan_tier).toUpperCase()} / ${tx.billing_cycle} · ${Number(tx.amount).toLocaleString('vi-VN')}đ)\nLý do: ${cleanedReason}`,
      ],
    )
  } catch {
    // Support ticket mirror is best-effort
  }

  invalidateSubscriptionSummaryCache(userId)
  return {
    id: publicId,
    transactionId: tx.public_id,
    reason: cleanedReason,
    status: 'pending',
    ticketCode,
    createdAt: new Date().toISOString(),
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
    throw createHttpError(422, 'Gói đăng ký phải là free, plus hoặc pro', 'INVALID_PLAN_TIER')
  }
  if (nextTier !== 'free' && !ADMIN_BILLING_CYCLES.has(nextCycle)) {
    throw createHttpError(422, 'Chu kỳ cấp gói không hợp lệ', 'INVALID_BILLING_CYCLE')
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
    throw createHttpError(422, 'Số ngày hiệu lực phải từ 1 đến 3650 ngày', 'INVALID_DURATION_DAYS')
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
      throw createHttpError(404, 'Không tìm thấy tài khoản người dùng', 'USER_NOT_FOUND')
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
    invalidateSubscriptionSummaryCache(targetUserId)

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

    const activeUserPlaceholders = userIds.map(() => '?').join(', ')
    const [stillActiveRows] = await connection.execute(
      `SELECT user_id, plan_tier
       FROM user_subscriptions
       WHERE user_id IN (${activeUserPlaceholders})
         AND status = 'active'
         AND (current_period_end IS NULL OR current_period_end > ?)
       ORDER BY id DESC`,
      [...userIds, nowDate],
    )

    const nextTierByUser = new Map()
    for (const row of stillActiveRows || []) {
      const uid = Number(row.user_id)
      if (!nextTierByUser.has(uid)) {
        nextTierByUser.set(uid, normalizePlanTier(row.plan_tier))
      }
    }

    const userIdsByNextTier = new Map()
    const downgradedUsers = []
    for (const uid of userIds) {
      const nextTier = nextTierByUser.get(uid) || 'free'
      if (!userIdsByNextTier.has(nextTier)) {
        userIdsByNextTier.set(nextTier, [])
      }
      userIdsByNextTier.get(nextTier).push(uid)
      downgradedUsers.push({
        userId: uid,
        role: userRoleById.get(uid) || 'user',
        planTier: nextTier,
      })
    }

    for (const [tier, uids] of userIdsByNextTier.entries()) {
      const tierPlaceholders = uids.map(() => '?').join(', ')
      await connection.execute(
        `UPDATE users
         SET plan_tier = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id IN (${tierPlaceholders})`,
        [tier, ...uids],
      )
    }

    await connection.commit()
    for (const uid of userIds) {
      invalidateSubscriptionSummaryCache(uid)
    }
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

  const [[totalRows], [rows], [txRows], promotions] = await Promise.all([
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
         s.source,
         s.source_provider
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
         u.avatar_url AS user_avatar_url,
         t.plan_tier,
         t.billing_cycle,
         t.amount,
         t.original_amount,
         t.discount_amount,
         t.proration_credit,
         t.promotion_name,
         t.coupon_code,
         t.currency,
         t.provider,
         t.gateway_provider,
         t.external_tx_id,
         t.status,
         t.note,
         t.refunded_at,
         t.refund_reason,
         t.created_at
       FROM subscription_transactions t
       INNER JOIN users u ON u.id = t.user_id
       ORDER BY t.id DESC
       LIMIT 30`,
    ),
    listAdminPromotions({ pool: db, skipReadiness: true }),
  ])
  const coupons = await listAdminCoupons({ pool: db, skipReadiness: true }).catch(() => [])

  const total = Number(totalRows[0]?.total || 0)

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
            source: row.source_provider || row.source,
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
    plans: getPublicPlansCatalog(),
    promotions,
    coupons,
  }
}

async function loadPlanOverridesFromDb(pool = defaultPool) {
  try {
    const [rows] = await pool.execute(
      `SELECT plan_tier, display_name_vi, display_name_en, description_vi, description_en,
              price_monthly, price_yearly, yearly_discount_percent, highlighted,
              entitlements_json, updated_at
       FROM subscription_plan_configs`,
    )
    return applyPlanOverrides(rows)
  } catch {
    return getPublicPlansCatalog()
  }
}

async function updatePlanConfig({
  planTier,
  payload,
  actorUserId = null,
  pool = defaultPool,
  skipReadiness = false,
}) {
  if (!skipReadiness) await assertSchemaReady(pool)

  let validated
  try {
    validated = validatePlanConfigUpdate(planTier, payload)
  } catch (err) {
    throw createHttpError(422, err.message || 'Thông tin gói đăng ký không hợp lệ', 'INVALID_PLAN_CONFIG')
  }

  await pool.execute(
    `INSERT INTO subscription_plan_configs (
       plan_tier, display_name_vi, display_name_en, description_vi, description_en,
       price_monthly, price_yearly, yearly_discount_percent, highlighted,
       entitlements_json, updated_by
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       display_name_vi = VALUES(display_name_vi),
       display_name_en = VALUES(display_name_en),
       description_vi = VALUES(description_vi),
       description_en = VALUES(description_en),
       price_monthly = VALUES(price_monthly),
       price_yearly = VALUES(price_yearly),
       yearly_discount_percent = VALUES(yearly_discount_percent),
       highlighted = VALUES(highlighted),
       entitlements_json = VALUES(entitlements_json),
       updated_by = VALUES(updated_by)`,
    [
      validated.planTier,
      validated.displayNameVi,
      validated.displayNameEn,
      validated.descriptionVi,
      validated.descriptionEn,
      validated.priceMonthly,
      validated.priceYearly,
      validated.yearlyDiscountPercent,
      validated.highlighted ? 1 : 0,
      JSON.stringify(validated.entitlements),
      actorUserId ? Number(actorUserId) : null,
    ],
  )

  const plans = await loadPlanOverridesFromDb(pool)
  invalidateSubscriptionSummaryCache()
  const updatedPlan = plans.find((p) => p.id === validated.planTier) || null
  return { plan: updatedPlan, plans }
}

async function resetPlanConfig({
  planTier,
  pool = defaultPool,
  skipReadiness = false,
}) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const tier = String(planTier || '').trim().toLowerCase()
  if (!ALLOWED_PLAN_TIERS.has(tier)) {
    throw createHttpError(422, 'Hạng gói đăng ký không hợp lệ', 'INVALID_PLAN_TIER')
  }
  await pool.execute(`DELETE FROM subscription_plan_configs WHERE plan_tier = ?`, [tier])
  const plans = await loadPlanOverridesFromDb(pool)
  invalidateSubscriptionSummaryCache()
  const resetPlan = plans.find((p) => p.id === tier) || null
  return { plan: resetPlan, plans }
}

async function loadPromotionsFromDb(pool = defaultPool) {
  try {
    const [rows] = await pool.execute(
      `SELECT id, public_id, name_vi, name_en, occasion, discount_type, discount_value,
              target_plans_json, target_cycles_json, starts_at, ends_at, is_active,
              created_at, updated_at
       FROM subscription_promotions
       ORDER BY is_active DESC, starts_at DESC, id DESC`,
    )
    return applyPromotionsOverrides(rows)
  } catch {
    return getPublicPlansCatalog()
  }
}

async function listAdminPromotions({ pool = defaultPool, skipReadiness = false, now = new Date() } = {}) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const [rows] = await pool.execute(
    `SELECT id, public_id, name_vi, name_en, occasion, discount_type, discount_value,
            target_plans_json, target_cycles_json, starts_at, ends_at, is_active,
            created_at, updated_at
     FROM subscription_promotions
     ORDER BY is_active DESC, ends_at DESC, id DESC`,
  )
  return rows.map((row) => toPromotionDto(row, now)).filter(Boolean)
}

async function createPromotion({
  payload,
  actorUserId = null,
  pool = defaultPool,
  skipReadiness = false,
  now = new Date(),
}) {
  if (!skipReadiness) await assertSchemaReady(pool)
  let validated
  try {
    validated = validatePromotionInput(payload)
  } catch (err) {
    throw createHttpError(422, err.message || 'Thông tin khuyến mãi không hợp lệ', 'INVALID_PROMOTION')
  }

  const publicId = randomUUID()
  await pool.execute(
    `INSERT INTO subscription_promotions (
       public_id, name_vi, name_en, occasion, discount_type, discount_value,
       target_plans_json, target_cycles_json, starts_at, ends_at, is_active,
       created_by, updated_by
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      publicId,
      validated.nameVi,
      validated.nameEn,
      validated.occasion,
      validated.discountType,
      validated.discountValue,
      JSON.stringify(validated.targetPlans),
      JSON.stringify(validated.targetCycles),
      validated.startsAt,
      validated.endsAt,
      validated.isActive ? 1 : 0,
      actorUserId ? Number(actorUserId) : null,
      actorUserId ? Number(actorUserId) : null,
    ],
  )

  const [createdRows] = await pool.execute(
    `SELECT id, public_id, name_vi, name_en, occasion, discount_type, discount_value,
            target_plans_json, target_cycles_json, starts_at, ends_at, is_active,
            created_at, updated_at
     FROM subscription_promotions
     WHERE public_id = ?
     LIMIT 1`,
    [publicId],
  )
  const plans = await loadPromotionsFromDb(pool)
  const promotions = await listAdminPromotions({ pool, skipReadiness: true, now })
  return {
    promotion: createdRows[0] ? toPromotionDto(createdRows[0], now) : null,
    promotions,
    plans,
  }
}

async function updatePromotion({
  promotionId,
  payload,
  actorUserId = null,
  pool = defaultPool,
  skipReadiness = false,
  now = new Date(),
}) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const id = String(promotionId || '').trim()
  if (!id) {
    throw createHttpError(400, 'Mã khuyến mãi không hợp lệ', 'INVALID_PROMOTION_ID')
  }

  let validated
  try {
    validated = validatePromotionInput(payload)
  } catch (err) {
    throw createHttpError(422, err.message || 'Thông tin khuyến mãi không hợp lệ', 'INVALID_PROMOTION')
  }

  const [result] = await pool.execute(
    `UPDATE subscription_promotions
     SET name_vi = ?,
         name_en = ?,
         occasion = ?,
         discount_type = ?,
         discount_value = ?,
         target_plans_json = ?,
         target_cycles_json = ?,
         starts_at = ?,
         ends_at = ?,
         is_active = ?,
         updated_by = ?
     WHERE public_id = ?`,
    [
      validated.nameVi,
      validated.nameEn,
      validated.occasion,
      validated.discountType,
      validated.discountValue,
      JSON.stringify(validated.targetPlans),
      JSON.stringify(validated.targetCycles),
      validated.startsAt,
      validated.endsAt,
      validated.isActive ? 1 : 0,
      actorUserId ? Number(actorUserId) : null,
      id,
    ],
  )
  if (!result || Number(result.affectedRows || 0) === 0) {
    throw createHttpError(404, 'Không tìm thấy chương trình khuyến mãi', 'PROMOTION_NOT_FOUND')
  }

  const [updatedRows] = await pool.execute(
    `SELECT id, public_id, name_vi, name_en, occasion, discount_type, discount_value,
            target_plans_json, target_cycles_json, starts_at, ends_at, is_active,
            created_at, updated_at
     FROM subscription_promotions
     WHERE public_id = ?
     LIMIT 1`,
    [id],
  )
  const plans = await loadPromotionsFromDb(pool)
  const promotions = await listAdminPromotions({ pool, skipReadiness: true, now })
  return {
    promotion: updatedRows[0] ? toPromotionDto(updatedRows[0], now) : null,
    promotions,
    plans,
  }
}

async function togglePromotion({
  promotionId,
  isActive,
  actorUserId = null,
  pool = defaultPool,
  skipReadiness = false,
  now = new Date(),
}) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const id = String(promotionId || '').trim()
  const [existingRows] = await pool.execute(
    `SELECT id, public_id, name_vi, is_active
     FROM subscription_promotions
     WHERE public_id = ?
     LIMIT 1`,
    [id],
  )
  const existing = existingRows[0]
  if (!existing) {
    throw createHttpError(404, 'Không tìm thấy chương trình khuyến mãi', 'PROMOTION_NOT_FOUND')
  }
  const nextActive = typeof isActive === 'boolean' ? isActive : !Boolean(existing.is_active)
  await pool.execute(
    `UPDATE subscription_promotions
     SET is_active = ?, updated_by = ?
     WHERE id = ?`,
    [nextActive ? 1 : 0, actorUserId ? Number(actorUserId) : null, existing.id],
  )
  const [updatedRows] = await pool.execute(
    `SELECT id, public_id, name_vi, name_en, occasion, discount_type, discount_value,
            target_plans_json, target_cycles_json, starts_at, ends_at, is_active,
            created_at, updated_at
     FROM subscription_promotions
     WHERE id = ?
     LIMIT 1`,
    [existing.id],
  )
  const plans = await loadPromotionsFromDb(pool)
  const promotions = await listAdminPromotions({ pool, skipReadiness: true, now })
  return {
    promotion: updatedRows[0] ? toPromotionDto(updatedRows[0], now) : null,
    promotions,
    plans,
  }
}

async function deletePromotion({
  promotionId,
  pool = defaultPool,
  skipReadiness = false,
  now = new Date(),
}) {
  if (!skipReadiness) await assertSchemaReady(pool)
  const id = String(promotionId || '').trim()
  const [existingRows] = await pool.execute(
    `SELECT id, public_id, name_vi
     FROM subscription_promotions
     WHERE public_id = ?
     LIMIT 1`,
    [id],
  )
  const existing = existingRows[0]
  if (!existing) {
    throw createHttpError(404, 'Không tìm thấy chương trình khuyến mãi', 'PROMOTION_NOT_FOUND')
  }
  await pool.execute(`DELETE FROM subscription_promotions WHERE id = ?`, [existing.id])
  const plans = await loadPromotionsFromDb(pool)
  const promotions = await listAdminPromotions({ pool, skipReadiness: true, now })
  return {
    deleted: { id: existing.public_id, nameVi: existing.name_vi },
    promotions,
    plans,
  }
}

module.exports = {
  adminAssignSubscription,
  checkoutSubscription,
  createCoupon,
  createPromotion,
  createRefundRequest,
  deleteCoupon,
  deletePromotion,
  expireOverdueSubscriptions,
  getActiveSubscriptionRow,
  getAdminSubscriptionsOverview,
  getMySubscriptionSummary,
  getTransactionForInvoice,
  getUserSubscriptionUsage,
  isSandboxCheckoutEnabled,
  listAdminCoupons,
  listAdminPromotions,
  loadPlanOverridesFromDb,
  loadPromotionsFromDb,
  processPaymentIntentWebhook,
  quoteSubscriptionCheckout,
  refundSubscriptionTransaction,
  resetPlanConfig,
  scheduleSubscriptionPlanChange,
  setSubscriptionCancelAtPeriodEnd,
  toBillingProfileDto,
  toPaymentIntentDto,
  toRefundRequestDto,
  toSubscriptionDto,
  toTransactionDto,
  toggleCoupon,
  togglePromotion,
  updateCoupon,
  updatePlanConfig,
  updatePromotion,
  upsertUserBillingProfile,
}
