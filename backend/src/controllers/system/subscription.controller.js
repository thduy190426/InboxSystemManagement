const { pool } = require('../../config/db')
const { invalidateUserSessionCache } = require('../../middleware/auth.middleware')
const { emitToUsers } = require('../../realtime/socket')
const { logAdminAction } = require('../../services/admin/adminAudit.service')
const { ROLE_RANK } = require('../../services/admin/adminFormatters.service')
const { getPublicPlansCatalog } = require('../../services/subscriptions/subscriptionPlans')
const {
  adminAssignSubscription,
  checkoutSubscription,
  getAdminSubscriptionsOverview,
  getMySubscriptionSummary,
  setSubscriptionCancelAtPeriodEnd,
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
      search: request.query.search,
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

    await logAdminAction(request, {
      action: 'user_subscription_updated',
      targetType: 'user',
      targetId: targetUser.public_id,
      details: {
        previousTier: result.previousTier,
        nextTier: result.planTier,
        billingCycle: result.subscription?.billingCycle || null,
        expiresAt: result.subscription?.currentPeriodEnd || null,
      },
    }).catch(() => undefined)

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

module.exports = {
  cancelSubscription,
  checkout,
  getAdminSubscriptions,
  getMySubscription,
  listPlans,
  resumeSubscription,
  updateAdminUserSubscription,
}
