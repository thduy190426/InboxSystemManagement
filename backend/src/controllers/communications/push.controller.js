const {
  deletePushSubscription,
  getVapidConfig,
  isSafePushEndpoint,
  savePushSubscription,
} = require('../../services/push.service')

const BASE64URL_P256DH_RE = /^[A-Za-z0-9\-_]{32,200}=*$/
const BASE64URL_AUTH_RE = /^[A-Za-z0-9\-_]{16,100}=*$/

function getPushConfig(_request, response) {
  const config = getVapidConfig()

  response.json({
    enabled: Boolean(config),
    publicKey: config?.publicKey || '',
  })
}

function validateSubscription(subscription) {
  if (!subscription || typeof subscription !== 'object') {
    return false
  }
  if (!isSafePushEndpoint(subscription.endpoint)) {
    return false
  }
  if (!subscription.keys || typeof subscription.keys !== 'object') {
    return false
  }
  const { p256dh, auth } = subscription.keys
  if (typeof p256dh !== 'string' || !BASE64URL_P256DH_RE.test(p256dh)) {
    return false
  }
  if (typeof auth !== 'string' || !BASE64URL_AUTH_RE.test(auth)) {
    return false
  }
  return true
}

async function registerPushSubscription(request, response, next) {
  try {
    const subscription = request.body?.subscription

    if (!validateSubscription(subscription)) {
      return response.status(422).json({
        message: 'Subscription thông báo không hợp lệ!',
      })
    }

    // Optional for older clients. Unknown policy remains generic and silent.
    const preferences = request.body?.preferences
    if (preferences !== undefined && (
      !preferences || typeof preferences !== 'object' || Array.isArray(preferences) ||
      ['webPushEnabled', 'soundEnabled', 'hidePreviewOnLockScreen', 'doNotDisturb']
        .some((key) => typeof preferences[key] !== 'boolean')
    )) {
      return response.status(422).json({ message: 'Cài đặt thông báo không hợp lệ!' })
    }

    const saved = await savePushSubscription(
      request.user.id,
      subscription,
      request.get('user-agent') || '',
      request.user?.session_id || null,
      preferences,
    )
    if (!saved) {
      return response.status(401).json({ message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn!' })
    }

    response.status(204).send()
  } catch (error) {
    next(error)
  }
}

async function unregisterPushSubscription(request, response, next) {
  try {
    const endpoint = typeof request.body?.endpoint === 'string' ? request.body.endpoint.trim() : ''

    if (!endpoint || endpoint.length > 1024) {
      return response.status(422).json({
        message: 'Endpoint thông báo không hợp lệ!',
      })
    }

    await deletePushSubscription(request.user.id, endpoint)

    response.status(204).send()
  } catch (error) {
    next(error)
  }
}

module.exports = {
  getPushConfig,
  registerPushSubscription,
  unregisterPushSubscription,
}
