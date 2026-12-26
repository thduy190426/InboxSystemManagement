const { pool } = require('../../config/db')
const logger = require('../../utils/logger')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { emitBroadcast, emitToUsers } = require('../../realtime/socket')
const { logAdminAction } = require('../../services/admin/adminAudit.service')
const { ROLE_RANK } = require('../../services/admin/adminFormatters.service')
const { getPublicPlansCatalog } = require('../../services/subscriptions/subscriptionPlans')
const { sendSubscriptionInvoiceEmail } = require('../../services/mail.service')
const { getAllowedOrigins } = require('../../utils/allowedOrigins')
const {
  adminAssignSubscription,
  checkoutSubscription,
  createPromotion,
  deletePromotion,
  getAdminSubscriptionsOverview,
  getMySubscriptionSummary,
  listAdminPromotions,
  resetPlanConfig,
  setSubscriptionCancelAtPeriodEnd,
  togglePromotion,
  updatePlanConfig,
  updatePromotion,
} = require('../../services/subscriptions/subscription.service')

async function listPlans(_request, response, next) {
  try {
    response.json({ plans: getPublicPlansCatalog() })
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
    const idempotencyKey =
      request.get('idempotency-key') || request.body?.idempotencyKey || undefined

    const result = await checkoutSubscription({
      userId: request.user.id,
      planTier,
      billingCycle,
      idempotencyKey,
    })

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
        ? 'Giao dịch này đã được xử lý trước đó!'
        : `Đã kích hoạt gói ${result.planTier.toUpperCase()} thành công!`,
      replayed: Boolean(result.idempotentReplay),
      subscription: summary,
      activeRecord: result.subscription,
      transaction: result.transaction,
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
      message: 'Đã hủy gia hạn tự động. Quyền lợi hiện tại vẫn giữ đến hết chu kỳ!',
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
      message: 'Đã khôi phục gia hạn tự động cho gói hiện tại!',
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
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }

    const isSelf = Number(targetUser.id) === Number(request.user?.id)
    const actorRank = ROLE_RANK[request.user?.role] || 0
    const targetRank = ROLE_RANK[targetUser.role] || 0
    if (!isSelf && targetRank >= actorRank) {
      return response.status(403).json({
        message: 'Bạn không có quyền thay đổi gói của tài khoản ngang hàng hoặc cao hơn!',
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
      message: `Đã cập nhật gói thành ${result.planTier.toUpperCase()} thành công!`,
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
      message: `Đã cập nhật cấu hình gói ${tier.toUpperCase()} thành công!`,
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
      message: `Đã khôi phục gói ${tier.toUpperCase()} về mặc định!`,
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
      message: `Đã tạo chương trình khuyến mãi "${result.promotion?.nameVi || ''}" thành công!`,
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
      message: `Đã cập nhật khuyến mãi "${result.promotion?.nameVi || ''}" thành công!`,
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
        ? `Đã bật khuyến mãi "${result.promotion?.nameVi || ''}"!`
        : `Đã tạm tắt khuyến mãi "${result.promotion?.nameVi || ''}"!`,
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
      message: `Đã xóa khuyến mãi "${result.deleted?.nameVi || ''}"!`,
      promotions: result.promotions,
      plans: result.plans,
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  cancelSubscription,
  checkout,
  createAdminPromotion,
  deleteAdminPromotion,
  getAdminPromotions,
  getAdminSubscriptions,
  getMySubscription,
  listPlans,
  resetAdminSubscriptionPlan,
  resumeSubscription,
  toggleAdminPromotion,
  updateAdminPromotion,
  updateAdminSubscriptionPlan,
  updateAdminUserSubscription,
}
