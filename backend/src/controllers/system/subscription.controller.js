const { pool } = require('../../config/db')
const logger = require('../../utils/logger')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { emitBroadcast, emitToUsers } = require('../../realtime/socket')
const { logAdminAction } = require('../../services/admin/adminAudit.service')
const { ROLE_RANK } = require('../../services/admin/adminFormatters.service')
const { getPublicPlansCatalog } = require('../../services/subscriptions/subscriptionPlans')
const { sendSubscriptionInvoiceEmail } = require('../../services/mail.service')
const { generateSubscriptionInvoicePdf } = require('../../services/subscriptions/invoicePdf.service')
const {
  createStripeBillingPortalSession,
  getAvailablePaymentProviders,
  verifyMomoWebhook,
  verifyStripeWebhook,
  verifyVnpayWebhook,
} = require('../../services/subscriptions/paymentGateways.service')
const { getAllowedOrigins } = require('../../utils/allowedOrigins')
const {
  adminAssignSubscription,
  checkoutSubscription,
  createCoupon,
  createPromotion,
  createRefundRequest,
  deleteCoupon,
  deletePromotion,
  getAdminSubscriptionsOverview,
  getMySubscriptionSummary,
  getTransactionForInvoice,
  listAdminCoupons,
  listAdminPromotions,
  processPaymentIntentWebhook,
  quoteSubscriptionCheckout,
  refundSubscriptionTransaction,
  resetPlanConfig,
  scheduleSubscriptionPlanChange,
  setSubscriptionCancelAtPeriodEnd,
  toggleCoupon,
  togglePromotion,
  updateCoupon,
  updatePlanConfig,
  updatePromotion,
  upsertUserBillingProfile,
} = require('../../services/subscriptions/subscription.service')

async function listPlans(_request, response, next) {
  try {
    response.json({
      plans: getPublicPlansCatalog(),
      providers: getAvailablePaymentProviders(),
    })
  } catch (error) {
    next(error)
  }
}

async function listPaymentProviders(_request, response, next) {
  try {
    response.json({ providers: getAvailablePaymentProviders() })
  } catch (error) {
    next(error)
  }
}

async function quoteCheckout(request, response, next) {
  try {
    const quote = await quoteSubscriptionCheckout({
      userId: request.user.id,
      planTier: request.body?.planTier,
      billingCycle: request.body?.billingCycle,
      couponCode: request.body?.couponCode || null,
    })
    response.json(quote)
  } catch (error) {
    next(error)
  }
}

async function getMySubscription(request, response, next) {
  try {
    const summary = await getMySubscriptionSummary(request.user.id)
    response.json(summary)
  } catch (error) {
    next(error)
  }
}

function resolveBillingUrl() {
  const origin = getAllowedOrigins().find((item) => item && item !== '*')
  return origin ? `${origin.replace(/\/+$/, '')}/billing` : undefined
}

async function dispatchSubscriptionInvoiceEmail({
  userId,
  transaction,
  subscription,
  eventType = 'checkout',
}) {
  const [rows] = await pool.execute(
    `SELECT public_id, full_name, display_name, email, phone
     FROM users
     WHERE id = ? AND deleted_at IS NULL
     LIMIT 1`,
    [userId],
  )
  const user = rows[0]
  if (!user || !user.email) {
    return { skipped: true }
  }
  return sendSubscriptionInvoiceEmail({
    email: user.email,
    fullName: user.display_name || user.full_name || user.email,
    phone: user.phone || null,
    userPublicId: user.public_id || String(userId),
    transaction,
    subscription,
    eventType,
    billingUrl: resolveBillingUrl(),
  })
}

async function checkout(request, response, next) {
  try {
    const planTier = request.body?.planTier
    const billingCycle = request.body?.billingCycle
    const provider = request.body?.provider || 'sandbox'
    const couponCode = request.body?.couponCode || null
    const idempotencyKey =
      request.get('idempotency-key') || request.body?.idempotencyKey || undefined
    const billingUrl = resolveBillingUrl() || 'http://localhost:5173/billing'
    const apiBase = String(process.env.PUBLIC_API_ORIGIN || '').trim().replace(/\/+$/, '') ||
      `${request.protocol || 'http'}://${request.get('host') || 'localhost:4000'}`

    const result = await checkoutSubscription({
      userId: request.user.id,
      planTier,
      billingCycle,
      provider,
      couponCode,
      idempotencyKey,
      returnUrl: `${billingUrl}?payment=return`,
      cancelUrl: `${billingUrl}?payment=canceled`,
      ipnUrl: `${apiBase}/api/subscriptions/webhooks/${provider}`,
      ipAddress: request.ip || '127.0.0.1',
    })

    if (result.pending) {
      const summary = await getMySubscriptionSummary(request.user.id)
      return response.status(202).json({
        message: 'Đã khởi tạo phiên thanh toán. Vui lòng hoàn tất trên cổng thanh toán.',
        pending: true,
        replayed: Boolean(result.idempotentReplay),
        checkoutUrl: result.checkoutUrl,
        intent: result.intent,
        subscription: summary,
      })
    }

    if (!result.idempotentReplay) {
      invalidateUserSessionCache(request.user.id)
      emitToUsers([request.user.id], 'user:subscription_updated', {
        planTier: result.planTier,
        effectiveTier: result.effectiveTier,
        subscription: result.subscription,
        reason: 'checkout',
      })
      const isRenewal = Boolean(result.transaction?.note && /renew|gia hạn/i.test(result.transaction.note))
      void dispatchSubscriptionInvoiceEmail({
        userId: request.user.id,
        transaction: result.transaction,
        subscription: result.subscription,
        eventType: isRenewal ? 'renewal' : 'checkout',
      })
        .then((mailResult) => {
          if (mailResult?.failed) {
            logger.warn('[SUBSCRIPTION][INVOICE_EMAIL_FAILED]', {
              userId: request.user.id,
              error: mailResult.error?.message || 'MAIL_SEND_FAILED',
            })
          }
        })
        .catch((err) => {
          logger.warn('[SUBSCRIPTION][INVOICE_EMAIL_FAILED]', {
            userId: request.user.id,
            error: err?.message,
          })
        })
    }

    const summary = await getMySubscriptionSummary(request.user.id)

    response.status(result.idempotentReplay ? 200 : 201).json({
      message: result.idempotentReplay
        ? 'Giao dịch này đã được xử lý trước đó'
        : `Đã kích hoạt gói ${result.planTier.toUpperCase()} thành công`,
      pending: false,
      replayed: Boolean(result.idempotentReplay),
      subscription: summary,
      activeRecord: result.subscription,
      transaction: result.transaction,
    })
  } catch (error) {
    next(error)
  }
}

const INVOICE_PDF_CACHE_TTL_MS = 10 * 60 * 1000
const INVOICE_PDF_CACHE_MAX_ENTRIES = 50
const INVOICE_PDF_CACHE_MAX_BYTES = 15 * 1024 * 1024
let invoicePdfCacheBytes = 0
const invoicePdfCache = new Map()

function buildInvoicePdfCacheKey(data) {
  const tx = data?.transaction || {}
  const customer = data?.customer || {}
  const bp = customer?.billingProfile || {}
  return [
    tx.publicId || tx.id || '',
    tx.status || '',
    tx.amount ?? '',
    tx.currency || '',
    customer.userPublicId || '',
    customer.email || '',
    customer.fullName || '',
    bp.companyName || '',
    bp.taxId || '',
    bp.billingAddress || '',
    bp.billingEmail || '',
  ].join('|')
}

function getCachedInvoicePdf(key, now = Date.now()) {
  const entry = invoicePdfCache.get(key)
  if (!entry) return null
  if (entry.expiresAt <= now) {
    invoicePdfCache.delete(key)
    invoicePdfCacheBytes = Math.max(0, invoicePdfCacheBytes - entry.bytes)
    return null
  }
  invoicePdfCache.delete(key)
  invoicePdfCache.set(key, entry)
  return entry.pdf
}

function setCachedInvoicePdf(key, pdf, now = Date.now()) {
  const bytes = Buffer.isBuffer(pdf?.content) ? pdf.content.length : 0
  if (!bytes || bytes > INVOICE_PDF_CACHE_MAX_BYTES) return
  if (invoicePdfCache.has(key)) {
    const prev = invoicePdfCache.get(key)
    invoicePdfCacheBytes = Math.max(0, invoicePdfCacheBytes - prev.bytes)
    invoicePdfCache.delete(key)
  }
  while (
    invoicePdfCache.size > 0 &&
    (invoicePdfCache.size >= INVOICE_PDF_CACHE_MAX_ENTRIES ||
      invoicePdfCacheBytes + bytes > INVOICE_PDF_CACHE_MAX_BYTES)
  ) {
    const oldestKey = invoicePdfCache.keys().next().value
    if (oldestKey === undefined) break
    const oldest = invoicePdfCache.get(oldestKey)
    invoicePdfCache.delete(oldestKey)
    if (oldest) invoicePdfCacheBytes = Math.max(0, invoicePdfCacheBytes - oldest.bytes)
  }
  invoicePdfCache.set(key, { pdf, bytes, expiresAt: now + INVOICE_PDF_CACHE_TTL_MS })
  invoicePdfCacheBytes += bytes
}

async function downloadTransactionInvoicePdf(request, response, next) {
  try {
    const isAdmin = request.user?.role === 'admin' || request.user?.role === 'owner'
    const data = await getTransactionForInvoice({
      transactionPublicId: request.params.transactionId,
      requestUserId: request.user.id,
      isAdmin,
    })
    const cacheKey = buildInvoicePdfCacheKey(data)
    let pdf = getCachedInvoicePdf(cacheKey)
    if (!pdf) {
      pdf = await generateSubscriptionInvoicePdf({
        email: data.customer?.email || '',
        fullName: data.customer?.fullName || '',
        phone: data.customer?.phone || '',
        userPublicId: data.customer?.userPublicId || '',
        billingProfile: data.customer?.billingProfile || null,
        transaction: data.transaction,
        subscription: data.subscription,
        billingUrl: resolveBillingUrl(),
      })
      setCachedInvoicePdf(cacheKey, pdf)
    }
    response.setHeader('Content-Type', pdf.contentType || 'application/pdf')
    response.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`)
    response.setHeader('Cache-Control', 'private, no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    return response.send(pdf.content)
  } catch (error) {
    next(error)
  }
}

async function handlePaymentWebhook(request, response, next) {
  try {
    const provider = String(request.params.provider || '').trim().toLowerCase()
    let verification
    if (provider === 'vnpay') {
      const payload = request.method === 'GET' ? request.query : request.body
      verification = verifyVnpayWebhook(payload)
    } else if (provider === 'momo') {
      verification = verifyMomoWebhook(request.body)
    } else if (provider === 'stripe') {
      verification = verifyStripeWebhook(request.body, request.get('stripe-signature'))
    } else {
      return response.status(400).json({ message: 'Cổng thanh toán không được hỗ trợ' })
    }

    if (!verification.valid) {
      logger.warn('[PAYMENT_WEBHOOK][REJECTED]', { provider, reason: verification.reason })
      return response.status(verification.reason === 'GATEWAY_NOT_CONFIGURED' ? 503 : 400).json({
        message: 'Chữ ký webhook không hợp lệ',
        code: verification.reason,
      })
    }

    if (verification.ignored) {
      return response.json({ received: true, ignored: true })
    }

    const result = await processPaymentIntentWebhook({
      provider,
      intentPublicId: verification.intentPublicId,
      externalTxId: verification.externalTxId,
      amountVnd: verification.amountVnd,
      succeeded: verification.succeeded,
      failureReason: verification.failureReason,
    })

    if (!result.idempotentReplay && result.status === 'succeeded' && result.userId) {
      invalidateUserSessionCache(result.userId)
      emitToUsers([result.userId], 'user:subscription_updated', {
        planTier: result.planTier,
        effectiveTier: result.effectiveTier,
        subscription: result.subscription,
        reason: 'webhook_succeeded',
      })
      void dispatchSubscriptionInvoiceEmail({
        userId: result.userId,
        transaction: result.transaction,
        subscription: result.subscription,
        eventType: 'checkout',
      }).catch(() => undefined)
    }

    if (provider === 'vnpay') {
      return response.json({ RspCode: '00', Message: 'Confirm Success' })
    }
    return response.json({ received: true, status: result.status, replayed: Boolean(result.idempotentReplay) })
  } catch (error) {
    next(error)
  }
}

async function refundAdminTransaction(request, response, next) {
  try {
    const transactionId = String(request.params.transactionId || '').trim()
    const reason = typeof request.body?.reason === 'string' ? request.body.reason : null
    const downgradeToFree = request.body?.downgradeToFree !== false
    const result = await refundSubscriptionTransaction({
      transactionPublicId: transactionId,
      actorUserId: request.user?.id || null,
      reason,
      downgradeToFree,
    })

    invalidateUserSessionCache(result.userId)
    emitToUsers([result.userId], 'user:subscription_updated', {
      planTier: result.nextPlanTier,
      reason: 'refunded',
    })

    await logAdminAction(
      pool,
      request.user,
      'subscription_transaction_refunded',
      'subscription_transaction',
      transactionId,
      {
        reason,
        downgradeToFree,
        nextPlanTier: result.nextPlanTier,
        amount: result.transaction?.amount || 0,
      },
    ).catch((err) => {
      logger.warn('Không thể ghi audit log subscription_transaction_refunded:', err?.message || err)
    })

    response.json({
      message: 'Đã hoàn tiền giao dịch thành công',
      transaction: result.transaction,
      nextPlanTier: result.nextPlanTier,
    })
  } catch (error) {
    next(error)
  }
}

async function getAdminCoupons(_request, response, next) {
  try {
    const coupons = await listAdminCoupons()
    response.json({ coupons })
  } catch (error) {
    next(error)
  }
}

async function createAdminCoupon(request, response, next) {
  try {
    const result = await createCoupon({ payload: request.body || {}, actorUserId: request.user?.id || null })
    await logAdminAction(pool, request.user, 'subscription_coupon_created', 'subscription_coupon', result.coupon?.id, {
      code: result.coupon?.code,
    }).catch(() => undefined)
    response.status(201).json({
      message: `Đã tạo mã giảm giá "${result.coupon?.code}"`,
      coupon: result.coupon,
      coupons: result.coupons,
    })
  } catch (error) {
    next(error)
  }
}

async function updateAdminCoupon(request, response, next) {
  try {
    const couponId = String(request.params.id || '').trim()
    const result = await updateCoupon({ couponId, payload: request.body || {}, actorUserId: request.user?.id || null })
    await logAdminAction(pool, request.user, 'subscription_coupon_updated', 'subscription_coupon', couponId, {
      code: result.coupon?.code,
    }).catch(() => undefined)
    response.json({
      message: `Đã cập nhật mã giảm giá "${result.coupon?.code}"`,
      coupon: result.coupon,
      coupons: result.coupons,
    })
  } catch (error) {
    next(error)
  }
}

async function toggleAdminCoupon(request, response, next) {
  try {
    const couponId = String(request.params.id || '').trim()
    const isActive = typeof request.body?.isActive === 'boolean' ? request.body.isActive : undefined
    const result = await toggleCoupon({ couponId, isActive, actorUserId: request.user?.id || null })
    await logAdminAction(pool, request.user, 'subscription_coupon_toggled', 'subscription_coupon', couponId, {
      code: result.coupon?.code,
      isActive: result.coupon?.isActive,
    }).catch(() => undefined)
    response.json({
      message: result.coupon?.isActive
        ? `Đã bật mã giảm giá "${result.coupon?.code}"`
        : `Đã tạm tắt mã giảm giá "${result.coupon?.code}"`,
      coupon: result.coupon,
      coupons: result.coupons,
    })
  } catch (error) {
    next(error)
  }
}

async function deleteAdminCoupon(request, response, next) {
  try {
    const couponId = String(request.params.id || '').trim()
    const result = await deleteCoupon({ couponId })
    await logAdminAction(pool, request.user, 'subscription_coupon_deleted', 'subscription_coupon', couponId, {
      code: result.deleted?.code,
    }).catch(() => undefined)
    response.json({
      message: `Đã xóa mã giảm giá "${result.deleted?.code}"`,
      coupons: result.coupons,
    })
  } catch (error) {
    next(error)
  }
}

async function cancelSubscription(request, response, next) {
  try {
    const subscription = await setSubscriptionCancelAtPeriodEnd({
      userId: request.user.id,
      cancelAtPeriodEnd: true,
      cancelReason: typeof request.body?.reason === 'string' ? request.body.reason : null,
      cancelFeedback: typeof request.body?.feedback === 'string' ? request.body.feedback : null,
    })
    invalidateUserSessionCache(request.user.id)
    emitToUsers([request.user.id], 'user:subscription_updated', {
      planTier: subscription.planTier,
      effectiveTier:
        request.user.role === 'admin' || request.user.role === 'owner'
          ? 'pro'
          : subscription.planTier,
      subscription,
      reason: 'cancel_scheduled',
    })
    const summary = await getMySubscriptionSummary(request.user.id)
    response.json({
      message: 'Đã hủy gia hạn tự động. Quyền lợi hiện tại vẫn giữ đến hết chu kỳ.',
      subscription: summary,
      activeRecord: subscription,
    })
  } catch (error) {
    next(error)
  }
}

async function resumeSubscription(request, response, next) {
  try {
    const subscription = await setSubscriptionCancelAtPeriodEnd({
      userId: request.user.id,
      cancelAtPeriodEnd: false,
    })
    invalidateUserSessionCache(request.user.id)
    emitToUsers([request.user.id], 'user:subscription_updated', {
      planTier: subscription.planTier,
      effectiveTier:
        request.user.role === 'admin' || request.user.role === 'owner'
          ? 'pro'
          : subscription.planTier,
      subscription,
      reason: 'resumed',
    })
    const summary = await getMySubscriptionSummary(request.user.id)
    const latestTx = Array.isArray(summary?.transactions) ? summary.transactions[0] : null
    if (latestTx) {
      void dispatchSubscriptionInvoiceEmail({
        userId: request.user.id,
        transaction: latestTx,
        subscription,
        eventType: 'resume',
      })
        .then((mailResult) => {
          if (mailResult?.failed) {
            logger.warn('[SUBSCRIPTION][RESUME_INVOICE_EMAIL_FAILED]', {
              userId: request.user.id,
              error: mailResult.error?.message || 'MAIL_SEND_FAILED',
            })
          }
        })
        .catch((err) => {
          logger.warn('[SUBSCRIPTION][RESUME_INVOICE_EMAIL_FAILED]', {
            userId: request.user.id,
            error: err?.message,
          })
        })
    }
    response.json({
      message: 'Đã khôi phục gia hạn tự động cho gói hiện tại',
      subscription: summary,
      activeRecord: subscription,
    })
  } catch (error) {
    next(error)
  }
}

async function getAdminSubscriptions(request, response, next) {
  try {
    const overview = await getAdminSubscriptionsOverview({
      page: request.query.page,
      limit: request.query.limit,
      tier: request.query.tier,
      search: typeof request.query.search === 'string' ? request.query.search.trim().slice(0, 100) : '',
    })
    response.json(overview)
  } catch (error) {
    next(error)
  }
}

async function updateAdminUserSubscription(request, response, next) {
  try {
    const targetPublicId = String(request.params.id || '').trim()
    const [targetRows] = await pool.execute(
      `SELECT id, public_id, role, plan_tier
       FROM users
       WHERE public_id = ? AND deleted_at IS NULL
       LIMIT 1`,
      [targetPublicId],
    )
    const targetUser = targetRows[0]
    if (!targetUser) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng' })
    }

    const isSelf = Number(targetUser.id) === Number(request.user?.id)
    const actorRank = ROLE_RANK[request.user?.role] || 0
    const targetRank = ROLE_RANK[targetUser.role] || 0
    if (!isSelf && targetRank >= actorRank) {
      return response.status(403).json({
        message: 'Bạn không có quyền thay đổi gói của tài khoản ngang hàng hoặc cao hơn',
      })
    }

    const result = await adminAssignSubscription({
      targetUserId: targetUser.id,
      actorUserId: request.user.id,
      planTier: request.body?.planTier,
      billingCycle: request.body?.billingCycle,
      durationDays: request.body?.durationDays,
      note: request.body?.note,
    })

    invalidateUserSessionCache(targetUser.id)
    emitToUsers([targetUser.id], 'user:subscription_updated', {
      planTier: result.planTier,
      effectiveTier: result.effectiveTier,
      subscription: result.subscription,
      reason: 'admin_updated',
    })

    await logAdminAction(
      pool,
      request.user,
      'user_subscription_updated',
      'user',
      targetUser.public_id,
      {
        previousTier: result.previousTier,
        nextTier: result.planTier,
        billingCycle: result.subscription?.billingCycle || null,
        expiresAt: result.subscription?.currentPeriodEnd || null,
      },
    ).catch((err) => {
      logger.warn('Không thể ghi audit log user_subscription_updated:', err?.message || err)
    })

    const summary = await getMySubscriptionSummary(targetUser.id)
    response.json({
      message: `Đã cập nhật gói thành ${result.planTier.toUpperCase()} thành công`,
      subscription: summary,
      activeRecord: result.subscription,
      previousTier: result.previousTier,
      planTier: result.planTier,
      effectiveTier: result.effectiveTier,
    })
  } catch (error) {
    next(error)
  }
}

async function updateAdminSubscriptionPlan(request, response, next) {
  try {
    const tier = String(request.params.tier || '').trim().toLowerCase()
    const result = await updatePlanConfig({
      planTier: tier,
      payload: request.body || {},
      actorUserId: request.user?.id || null,
    })

    emitBroadcast('subscription:plans_updated', {
      plans: result.plans,
      updatedTier: tier,
    })

    await logAdminAction(
      pool,
      request.user,
      'subscription_plan_updated',
      'subscription_plan',
      tier,
      {
        prices: result.plan?.prices || null,
        yearlyDiscountPercent: result.plan?.yearlyDiscountPercent ?? null,
        highlighted: result.plan?.highlighted ?? null,
        changedFields: Object.keys(request.body || {}).filter((k) => request.body[k] !== undefined),
      },
    ).catch((err) => {
      logger.warn('Không thể ghi audit log subscription_plan_updated:', err?.message || err)
    })

    response.json({
      message: `Đã cập nhật cấu hình gói ${tier.toUpperCase()} thành công`,
      plan: result.plan,
      plans: result.plans,
    })
  } catch (error) {
    next(error)
  }
}

async function resetAdminSubscriptionPlan(request, response, next) {
  try {
    const tier = String(request.params.tier || '').trim().toLowerCase()
    const result = await resetPlanConfig({ planTier: tier })

    emitBroadcast('subscription:plans_updated', {
      plans: result.plans,
      updatedTier: tier,
      reset: true,
    })

    await logAdminAction(
      pool,
      request.user,
      'subscription_plan_reset',
      'subscription_plan',
      tier,
      { resetToDefault: true },
    ).catch((err) => {
      logger.warn('Không thể ghi audit log subscription_plan_reset:', err?.message || err)
    })

    response.json({
      message: `Đã khôi phục gói ${tier.toUpperCase()} về mặc định`,
      plan: result.plan,
      plans: result.plans,
    })
  } catch (error) {
    next(error)
  }
}

async function getAdminPromotions(_request, response, next) {
  try {
    const promotions = await listAdminPromotions()
    response.json({ promotions, plans: getPublicPlansCatalog() })
  } catch (error) {
    next(error)
  }
}

async function createAdminPromotion(request, response, next) {
  try {
    const result = await createPromotion({
      payload: request.body || {},
      actorUserId: request.user?.id || null,
    })

    emitBroadcast('subscription:plans_updated', {
      plans: result.plans,
      updatedReason: 'promotion_created',
    })

    await logAdminAction(
      pool,
      request.user,
      'subscription_promotion_created',
      'subscription_promotion',
      result.promotion?.id || null,
      {
        promotionName: result.promotion?.nameVi || null,
        occasion: result.promotion?.occasion || null,
        discountType: result.promotion?.discountType || null,
        discountValue: result.promotion?.discountValue ?? null,
        isActive: result.promotion?.isActive ?? null,
      },
    ).catch((err) => {
      logger.warn('Không thể ghi audit log subscription_promotion_created:', err?.message || err)
    })

    response.status(201).json({
      message: `Đã tạo chương trình khuyến mãi "${result.promotion?.nameVi || ''}" thành công`,
      promotion: result.promotion,
      promotions: result.promotions,
      plans: result.plans,
    })
  } catch (error) {
    next(error)
  }
}

async function updateAdminPromotion(request, response, next) {
  try {
    const promotionId = String(request.params.id || '').trim()
    const result = await updatePromotion({
      promotionId,
      payload: request.body || {},
      actorUserId: request.user?.id || null,
    })

    emitBroadcast('subscription:plans_updated', {
      plans: result.plans,
      updatedReason: 'promotion_updated',
    })

    await logAdminAction(
      pool,
      request.user,
      'subscription_promotion_updated',
      'subscription_promotion',
      promotionId,
      {
        promotionName: result.promotion?.nameVi || null,
        occasion: result.promotion?.occasion || null,
        discountType: result.promotion?.discountType || null,
        discountValue: result.promotion?.discountValue ?? null,
        isActive: result.promotion?.isActive ?? null,
      },
    ).catch((err) => {
      logger.warn('Không thể ghi audit log subscription_promotion_updated:', err?.message || err)
    })

    response.json({
      message: `Đã cập nhật khuyến mãi "${result.promotion?.nameVi || ''}" thành công`,
      promotion: result.promotion,
      promotions: result.promotions,
      plans: result.plans,
    })
  } catch (error) {
    next(error)
  }
}

async function toggleAdminPromotion(request, response, next) {
  try {
    const promotionId = String(request.params.id || '').trim()
    const isActive =
      typeof request.body?.isActive === 'boolean' ? request.body.isActive : undefined
    const result = await togglePromotion({
      promotionId,
      isActive,
      actorUserId: request.user?.id || null,
    })

    emitBroadcast('subscription:plans_updated', {
      plans: result.plans,
      updatedReason: 'promotion_toggled',
    })

    await logAdminAction(
      pool,
      request.user,
      'subscription_promotion_toggled',
      'subscription_promotion',
      promotionId,
      {
        promotionName: result.promotion?.nameVi || null,
        isActive: result.promotion?.isActive ?? null,
      },
    ).catch((err) => {
      logger.warn('Không thể ghi audit log subscription_promotion_toggled:', err?.message || err)
    })

    response.json({
      message: result.promotion?.isActive
        ? `Đã bật khuyến mãi "${result.promotion?.nameVi || ''}"`
        : `Đã tạm tắt khuyến mãi "${result.promotion?.nameVi || ''}"`,
      promotion: result.promotion,
      promotions: result.promotions,
      plans: result.plans,
    })
  } catch (error) {
    next(error)
  }
}

async function deleteAdminPromotion(request, response, next) {
  try {
    const promotionId = String(request.params.id || '').trim()
    const result = await deletePromotion({ promotionId })

    emitBroadcast('subscription:plans_updated', {
      plans: result.plans,
      updatedReason: 'promotion_deleted',
    })

    await logAdminAction(
      pool,
      request.user,
      'subscription_promotion_deleted',
      'subscription_promotion',
      promotionId,
      {
        promotionName: result.deleted?.nameVi || null,
      },
    ).catch((err) => {
      logger.warn('Không thể ghi audit log subscription_promotion_deleted:', err?.message || err)
    })

    response.json({
      message: `Đã xóa khuyến mãi "${result.deleted?.nameVi || ''}"`,
      promotions: result.promotions,
      plans: result.plans,
    })
  } catch (error) {
    next(error)
  }
}

async function updateBillingProfile(request, response, next) {
  try {
    const billingProfile = await upsertUserBillingProfile({
      userId: request.user.id,
      payload: request.body || {},
    })
    const summary = await getMySubscriptionSummary(request.user.id)
    response.json({
      message: 'Đã lưu thông tin xuất hóa đơn VAT',
      billingProfile,
      subscription: summary,
    })
  } catch (error) {
    next(error)
  }
}

async function schedulePlanChange(request, response, next) {
  try {
    const activeRecord = await scheduleSubscriptionPlanChange({
      userId: request.user.id,
      planTier: request.body?.planTier ?? null,
      billingCycle: request.body?.billingCycle ?? null,
    })
    invalidateUserSessionCache(request.user.id)
    const summary = await getMySubscriptionSummary(request.user.id)
    response.json({
      message: activeRecord.scheduledPlanTier
        ? `Đã lên lịch chuyển sang gói ${activeRecord.scheduledPlanTier.toUpperCase()} (${activeRecord.scheduledBillingCycle}) vào cuối chu kỳ hiện tại`
        : 'Đã hủy lịch chuyển đổi gói',
      subscription: summary,
      activeRecord,
    })
  } catch (error) {
    next(error)
  }
}

async function requestTransactionRefund(request, response, next) {
  try {
    const refundRequest = await createRefundRequest({
      userId: request.user.id,
      transactionPublicId: request.params.transactionId,
      reason: request.body?.reason,
    })
    const summary = await getMySubscriptionSummary(request.user.id)
    response.status(201).json({
      message: 'Đã gửi yêu cầu hoàn tiền tới đội ngũ hỗ trợ',
      refundRequest,
      subscription: summary,
    })
  } catch (error) {
    next(error)
  }
}

async function openBillingPortal(request, response, next) {
  try {
    const [rows] = await pool.execute('SELECT email FROM users WHERE id = ? LIMIT 1', [request.user.id])
    const email = rows[0]?.email || request.user.email || ''
    const returnUrl = resolveBillingUrl() || 'http://localhost:5173/billing'
    const session = await createStripeBillingPortalSession({ customerEmail: email, returnUrl })
    response.json({ url: session.url })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  cancelSubscription,
  checkout,
  createAdminCoupon,
  createAdminPromotion,
  deleteAdminCoupon,
  deleteAdminPromotion,
  downloadTransactionInvoicePdf,
  getAdminCoupons,
  getAdminPromotions,
  getAdminSubscriptions,
  getMySubscription,
  handlePaymentWebhook,
  listPaymentProviders,
  listPlans,
  openBillingPortal,
  quoteCheckout,
  refundAdminTransaction,
  requestTransactionRefund,
  resetAdminSubscriptionPlan,
  resumeSubscription,
  schedulePlanChange,
  toggleAdminCoupon,
  toggleAdminPromotion,
  updateAdminCoupon,
  updateAdminPromotion,
  updateAdminSubscriptionPlan,
  updateAdminUserSubscription,
  updateBillingProfile,
}
