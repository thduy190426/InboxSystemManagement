const crypto = require('node:crypto')

const GATEWAY_FETCH_TIMEOUT_MS = 12000

function isSandboxEnabled(env = process.env) {
  if (String(env?.NODE_ENV || '').trim().toLowerCase() !== 'production') {
    return true
  }
  return String(env?.ALLOW_SANDBOX_CHECKOUT || '').trim().toLowerCase() === 'true'
}

function isVnpayConfigured(env = process.env) {
  return Boolean(
    String(env?.VNPAY_TMN_CODE || '').trim() &&
      String(env?.VNPAY_HASH_SECRET || '').trim() &&
      String(env?.VNPAY_URL || '').trim(),
  )
}

function isMomoConfigured(env = process.env) {
  return Boolean(
    String(env?.MOMO_PARTNER_CODE || '').trim() &&
      String(env?.MOMO_ACCESS_KEY || '').trim() &&
      String(env?.MOMO_SECRET_KEY || '').trim() &&
      String(env?.MOMO_ENDPOINT || '').trim(),
  )
}

function isStripeConfigured(env = process.env) {
  return Boolean(String(env?.STRIPE_SECRET_KEY || '').trim())
}

function getAvailablePaymentProviders(env = process.env) {
  const providers = []
  if (isSandboxEnabled(env)) {
    providers.push({ id: 'sandbox', label: 'Sandbox', mode: 'instant', configured: true })
  }
  if (isVnpayConfigured(env)) {
    providers.push({ id: 'vnpay', label: 'VNPay', mode: 'redirect', configured: true })
  }
  if (isMomoConfigured(env)) {
    providers.push({ id: 'momo', label: 'MoMo', mode: 'redirect', configured: true })
  }
  if (isStripeConfigured(env)) {
    providers.push({ id: 'stripe', label: 'Stripe', mode: 'redirect', configured: true })
  }
  return providers
}

function safeTimingEqualHex(a, b) {
  const cleanA = String(a || '').trim().toLowerCase()
  const cleanB = String(b || '').trim().toLowerCase()
  if (!cleanA || !cleanB || cleanA.length !== cleanB.length) return false
  if (!/^[0-9a-f]+$/.test(cleanA) || !/^[0-9a-f]+$/.test(cleanB)) return false
  return crypto.timingSafeEqual(Buffer.from(cleanA, 'hex'), Buffer.from(cleanB, 'hex'))
}

function formatVnpayDate(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  )
}

function sortAndEncodeVnpayParams(params) {
  const sortedKeys = Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== null && params[key] !== '')
    .sort()
  return sortedKeys
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(String(params[key])).replace(/%20/g, '+')}`)
    .join('&')
}

function buildVnpayCheckoutUrl({ intent, returnUrl, ipAddress = '127.0.0.1', env = process.env, now = new Date() }) {
  const tmnCode = String(env.VNPAY_TMN_CODE || '').trim()
  const hashSecret = String(env.VNPAY_HASH_SECRET || '').trim()
  const baseUrl = String(env.VNPAY_URL || '').trim()
  if (!tmnCode || !hashSecret || !baseUrl) {
    const err = new Error('Cổng thanh toán VNPay chưa được cấu hình')
    err.statusCode = 503
    err.code = 'GATEWAY_NOT_CONFIGURED'
    throw err
  }
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000)
  const params = {
    vnp_Version: '2.1.0',
    vnp_Command: 'pay',
    vnp_TmnCode: tmnCode,
    vnp_Locale: 'vn',
    vnp_CurrCode: 'VND',
    vnp_TxnRef: intent.public_id,
    vnp_OrderInfo: `TDuyyMessage ${String(intent.plan_tier || '').toUpperCase()} ${intent.billing_cycle}`,
    vnp_OrderType: 'other',
    vnp_Amount: String(Math.round(Number(intent.amount || 0)) * 100),
    vnp_ReturnUrl: returnUrl,
    vnp_IpAddr: String(ipAddress || '127.0.0.1').slice(0, 45),
    vnp_CreateDate: formatVnpayDate(now),
    vnp_ExpireDate: formatVnpayDate(expiresAt),
  }
  const signData = sortAndEncodeVnpayParams(params)
  const signature = crypto.createHmac('sha512', hashSecret).update(signData, 'utf8').digest('hex')
  const separator = baseUrl.includes('?') ? '&' : '?'
  return {
    checkoutUrl: `${baseUrl}${separator}${signData}&vnp_SecureHash=${signature}`,
    externalTxId: intent.public_id,
    expiresAt,
  }
}

function verifyVnpayWebhook(query = {}, env = process.env) {
  const hashSecret = String(env.VNPAY_HASH_SECRET || '').trim()
  if (!hashSecret) return { valid: false, reason: 'GATEWAY_NOT_CONFIGURED' }
  const receivedHash = String(query.vnp_SecureHash || '').trim()
  if (!receivedHash) return { valid: false, reason: 'MISSING_SIGNATURE' }
  const copy = { ...query }
  delete copy.vnp_SecureHash
  delete copy.vnp_SecureHashType
  const signData = sortAndEncodeVnpayParams(copy)
  const expectedHash = crypto.createHmac('sha512', hashSecret).update(signData, 'utf8').digest('hex')
  if (!safeTimingEqualHex(receivedHash, expectedHash)) {
    return { valid: false, reason: 'INVALID_SIGNATURE' }
  }
  const responseCode = String(query.vnp_ResponseCode || '')
  const transactionStatus = String(query.vnp_TransactionStatus || responseCode)
  return {
    valid: true,
    intentPublicId: String(query.vnp_TxnRef || '').trim(),
    externalTxId: String(query.vnp_TransactionNo || query.vnp_TxnRef || '').trim(),
    amountVnd: Math.round(Number(query.vnp_Amount || 0) / 100),
    succeeded: responseCode === '00' && transactionStatus === '00',
    failureReason: responseCode === '00' ? null : `VNPay code ${responseCode || 'unknown'}`,
  }
}

async function createMomoCheckoutSession({ intent, returnUrl, ipnUrl, env = process.env, fetchImpl = fetch }) {
  const partnerCode = String(env.MOMO_PARTNER_CODE || '').trim()
  const accessKey = String(env.MOMO_ACCESS_KEY || '').trim()
  const secretKey = String(env.MOMO_SECRET_KEY || '').trim()
  const endpoint = String(env.MOMO_ENDPOINT || '').trim()
  if (!partnerCode || !accessKey || !secretKey || !endpoint) {
    const err = new Error('Cổng thanh toán MoMo chưa được cấu hình')
    err.statusCode = 503
    err.code = 'GATEWAY_NOT_CONFIGURED'
    throw err
  }
  const requestId = `req-${intent.public_id}`
  const orderId = intent.public_id
  const amount = String(Math.round(Number(intent.amount || 0)))
  const orderInfo = `TDuyyMessage ${String(intent.plan_tier || '').toUpperCase()} ${intent.billing_cycle}`
  const requestType = 'captureWallet'
  const extraData = ''
  const rawSig =
    `accessKey=${accessKey}&amount=${amount}&extraData=${extraData}&ipnUrl=${ipnUrl}` +
    `&orderId=${orderId}&orderInfo=${orderInfo}&partnerCode=${partnerCode}` +
    `&redirectUrl=${returnUrl}&requestId=${requestId}&requestType=${requestType}`
  const signature = crypto.createHmac('sha256', secretKey).update(rawSig, 'utf8').digest('hex')

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), GATEWAY_FETCH_TIMEOUT_MS)
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        partnerCode,
        accessKey,
        requestId,
        amount: Number(amount),
        orderId,
        orderInfo,
        redirectUrl: returnUrl,
        ipnUrl,
        extraData,
        requestType,
        lang: 'vi',
        signature,
      }),
      signal: controller.signal,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.payUrl) {
      const err = new Error(data.message || 'Không thể khởi tạo phiên thanh toán MoMo')
      err.statusCode = 502
      err.code = 'GATEWAY_ERROR'
      throw err
    }
    return {
      checkoutUrl: String(data.payUrl),
      externalTxId: String(data.orderId || orderId),
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    }
  } finally {
    clearTimeout(timeout)
  }
}

function verifyMomoWebhook(body = {}, env = process.env) {
  const accessKey = String(env.MOMO_ACCESS_KEY || '').trim()
  const secretKey = String(env.MOMO_SECRET_KEY || '').trim()
  if (!accessKey || !secretKey) return { valid: false, reason: 'GATEWAY_NOT_CONFIGURED' }
  const receivedSig = String(body.signature || '').trim()
  if (!receivedSig) return { valid: false, reason: 'MISSING_SIGNATURE' }
  const rawSig =
    `accessKey=${accessKey}&amount=${body.amount ?? ''}&extraData=${body.extraData ?? ''}` +
    `&message=${body.message ?? ''}&orderId=${body.orderId ?? ''}&orderInfo=${body.orderInfo ?? ''}` +
    `&orderType=${body.orderType ?? ''}&partnerCode=${body.partnerCode ?? ''}&payType=${body.payType ?? ''}` +
    `&requestId=${body.requestId ?? ''}&responseTime=${body.responseTime ?? ''}` +
    `&resultCode=${body.resultCode ?? ''}&transId=${body.transId ?? ''}`
  const expectedSig = crypto.createHmac('sha256', secretKey).update(rawSig, 'utf8').digest('hex')
  if (!safeTimingEqualHex(receivedSig, expectedSig)) {
    return { valid: false, reason: 'INVALID_SIGNATURE' }
  }
  const resultCode = Number(body.resultCode)
  return {
    valid: true,
    intentPublicId: String(body.orderId || '').trim(),
    externalTxId: String(body.transId || body.orderId || '').trim(),
    amountVnd: Math.round(Number(body.amount || 0)),
    succeeded: resultCode === 0,
    failureReason: resultCode === 0 ? null : String(body.message || `MoMo resultCode ${resultCode}`),
  }
}

async function createStripeCheckoutSession({ intent, returnUrl, cancelUrl, customerEmail, env = process.env, fetchImpl = fetch }) {
  const secretKey = String(env.STRIPE_SECRET_KEY || '').trim()
  if (!secretKey) {
    const err = new Error('Cổng thanh toán Stripe chưa được cấu hình')
    err.statusCode = 503
    err.code = 'GATEWAY_NOT_CONFIGURED'
    throw err
  }
  const useRecurring =
    String(env.STRIPE_RECURRING_ENABLED || '').trim().toLowerCase() === 'true' &&
    ['monthly', 'yearly'].includes(String(intent.billing_cycle || '').toLowerCase())
  const form = new URLSearchParams()
  form.set('mode', useRecurring ? 'subscription' : 'payment')
  form.set('success_url', returnUrl)
  form.set('cancel_url', cancelUrl || returnUrl)
  form.set('client_reference_id', intent.public_id)
  if (customerEmail) form.set('customer_email', customerEmail)
  form.set('line_items[0][quantity]', '1')
  form.set('line_items[0][price_data][currency]', 'vnd')
  form.set('line_items[0][price_data][unit_amount]', String(Math.round(Number(intent.amount || 0))))
  form.set('line_items[0][price_data][product_data][name]', `TDuyyMessage ${String(intent.plan_tier || '').toUpperCase()} (${intent.billing_cycle})`)
  if (useRecurring) {
    form.set(
      'line_items[0][price_data][recurring][interval]',
      String(intent.billing_cycle).toLowerCase() === 'yearly' ? 'year' : 'month',
    )
  }
  form.set('metadata[intentPublicId]', intent.public_id)

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), GATEWAY_FETCH_TIMEOUT_MS)
  try {
    const res = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: controller.signal,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.url) {
      const err = new Error(data?.error?.message || 'Không thể khởi tạo phiên thanh toán Stripe')
      err.statusCode = 502
      err.code = 'GATEWAY_ERROR'
      throw err
    }
    return {
      checkoutUrl: String(data.url),
      externalTxId: String(data.id || intent.public_id),
      expiresAt: data.expires_at ? new Date(Number(data.expires_at) * 1000) : new Date(Date.now() + 30 * 60 * 1000),
    }
  } finally {
    clearTimeout(timeout)
  }
}

function verifyStripeWebhook(rawBody, signatureHeader, env = process.env, nowSec = Math.floor(Date.now() / 1000)) {
  const webhookSecret = String(env.STRIPE_WEBHOOK_SECRET || '').trim()
  if (!webhookSecret) return { valid: false, reason: 'GATEWAY_NOT_CONFIGURED' }
  if (!signatureHeader || !rawBody) return { valid: false, reason: 'MISSING_SIGNATURE' }

  const parts = String(signatureHeader).split(',').map((item) => item.trim())
  const timestampPart = parts.find((p) => p.startsWith('t='))
  const v1Signatures = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3))
  if (!timestampPart || v1Signatures.length === 0) {
    return { valid: false, reason: 'MALFORMED_SIGNATURE' }
  }
  const timestamp = Number(timestampPart.slice(2))
  if (!Number.isFinite(timestamp) || Math.abs(nowSec - timestamp) > 300) {
    return { valid: false, reason: 'SIGNATURE_EXPIRED' }
  }
  const payloadString = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody)
  const signedPayload = `${timestamp}.${payloadString}`
  const expectedSig = crypto.createHmac('sha256', webhookSecret).update(signedPayload, 'utf8').digest('hex')
  const matched = v1Signatures.some((sig) => safeTimingEqualHex(sig, expectedSig))
  if (!matched) {
    return { valid: false, reason: 'INVALID_SIGNATURE' }
  }

  let event
  try {
    event = JSON.parse(payloadString)
  } catch {
    return { valid: false, reason: 'INVALID_JSON' }
  }
  const obj = event?.data?.object || {}
  const eventType = String(event?.type || '')
  const intentPublicId = String(obj?.metadata?.intentPublicId || obj?.client_reference_id || '').trim()
  const succeeded = eventType === 'checkout.session.completed' && obj.payment_status === 'paid'
  const failed = eventType === 'checkout.session.expired' || eventType === 'checkout.session.async_payment_failed'
  return {
    valid: true,
    ignored: !succeeded && !failed,
    intentPublicId,
    externalTxId: String(obj.payment_intent || obj.id || '').trim(),
    amountVnd: Math.round(Number(obj.amount_total || 0)),
    succeeded,
    failureReason: failed ? `Stripe event ${eventType}` : null,
  }
}

async function createGatewayCheckoutSession({ provider, intent, returnUrl, cancelUrl, ipnUrl, customerEmail, ipAddress, env = process.env, fetchImpl = fetch }) {
  if (provider === 'vnpay') {
    return buildVnpayCheckoutUrl({ intent, returnUrl, ipAddress, env })
  }
  if (provider === 'momo') {
    return createMomoCheckoutSession({ intent, returnUrl, ipnUrl, env, fetchImpl })
  }
  if (provider === 'stripe') {
    return createStripeCheckoutSession({ intent, returnUrl, cancelUrl, customerEmail, env, fetchImpl })
  }
  const err = new Error(`Cổng thanh toán không được hỗ trợ: ${provider}`)
  err.statusCode = 400
  err.code = 'UNSUPPORTED_GATEWAY'
  throw err
}

async function issueGatewayRefund({
  provider,
  externalTxId,
  amount,
  reason = null,
  idempotencyKey = null,
  env = process.env,
  fetchImpl = fetch,
}) {
  const normalized = String(provider || '').trim().toLowerCase()
  if (normalized === 'sandbox' || normalized === 'manual_admin') {
    return { refunded: true, skipped: true, refundId: null }
  }
  if (!externalTxId) {
    const err = new Error(`Giao dịch ${normalized.toUpperCase()} thiếu mã giao dịch cổng thanh toán để hoàn tiền`)
    err.statusCode = 409
    err.code = 'MISSING_EXTERNAL_TX_ID'
    throw err
  }
  if (normalized === 'stripe') {
    const secretKey = String(env.STRIPE_SECRET_KEY || '').trim()
    if (!secretKey) {
      const err = new Error('Chưa cấu hình STRIPE_SECRET_KEY để hoàn tiền qua Stripe')
      err.statusCode = 501
      err.code = 'GATEWAY_REFUND_NOT_CONFIGURED'
      throw err
    }
    const body = new URLSearchParams()
    if (String(externalTxId).startsWith('ch_')) {
      body.set('charge', String(externalTxId))
    } else {
      body.set('payment_intent', String(externalTxId))
    }
    if (Number.isFinite(Number(amount)) && Number(amount) > 0) {
      body.set('amount', String(Math.round(Number(amount))))
    }
    if (reason && /duplicate|fraudulent|requested_by_customer/i.test(String(reason))) {
      body.set('reason', String(reason).trim().toLowerCase())
    }
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), GATEWAY_FETCH_TIMEOUT_MS)
    try {
      const res = await fetchImpl('https://api.stripe.com/v1/refunds', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          ...(idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey).slice(0, 128) } : {}),
        },
        body: body.toString(),
        signal: controller.signal,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data?.error || (data?.status && !['succeeded', 'pending'].includes(data.status))) {
        const err = new Error(data?.error?.message || `Hoàn tiền Stripe thất bại (HTTP ${res.status})`)
        err.statusCode = 502
        err.code = 'GATEWAY_REFUND_FAILED'
        throw err
      }
      return { refunded: true, skipped: false, refundId: String(data.id || '') || null, status: data.status || 'succeeded' }
    } finally {
      clearTimeout(timeout)
    }
  }
  const err = new Error(`Cổng ${normalized.toUpperCase()} chưa hỗ trợ hoàn tiền tự động qua API. Vui lòng hoàn tiền trên portal cổng thanh toán trước.`)
  err.statusCode = 501
  err.code = 'GATEWAY_REFUND_NOT_CONFIGURED'
  throw err
}

async function createStripeBillingPortalSession({
  customerEmail,
  returnUrl,
  env = process.env,
  fetchImpl = fetch,
}) {
  const secretKey = String(env.STRIPE_SECRET_KEY || '').trim()
  if (!secretKey) {
    const err = new Error('Cổng quản lý phương thức thanh toán Stripe chưa được cấu hình trên máy chủ')
    err.statusCode = 501
    err.code = 'STRIPE_PORTAL_NOT_CONFIGURED'
    throw err
  }
  const email = String(customerEmail || '').trim().toLowerCase()
  if (!email) {
    const err = new Error('Không tìm thấy email khách hàng để mở cổng thanh toán')
    err.statusCode = 400
    err.code = 'MISSING_CUSTOMER_EMAIL'
    throw err
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), GATEWAY_FETCH_TIMEOUT_MS)
  try {
    const searchRes = await fetchImpl(
      `https://api.stripe.com/v1/customers?email=${encodeURIComponent(email)}&limit=1`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${secretKey}` },
        signal: controller.signal,
      },
    )
    const searchData = await searchRes.json().catch(() => ({}))
    const customerId = searchData?.data?.[0]?.id
    if (!searchRes.ok || !customerId) {
      const err = new Error('Tài khoản chưa có phương thức thanh toán Stripe đã lưu')
      err.statusCode = 404
      err.code = 'STRIPE_CUSTOMER_NOT_FOUND'
      throw err
    }

    const portalBody = new URLSearchParams()
    portalBody.set('customer', customerId)
    portalBody.set('return_url', returnUrl)

    const portalRes = await fetchImpl('https://api.stripe.com/v1/billing_portal/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: portalBody.toString(),
      signal: controller.signal,
    })
    const portalData = await portalRes.json().catch(() => ({}))
    if (!portalRes.ok || !portalData.url) {
      const err = new Error(portalData?.error?.message || 'Không thể khởi tạo phiên Stripe Customer Portal')
      err.statusCode = 502
      err.code = 'STRIPE_PORTAL_ERROR'
      throw err
    }
    return { url: String(portalData.url) }
  } finally {
    clearTimeout(timeout)
  }
}

module.exports = {
  buildVnpayCheckoutUrl,
  createGatewayCheckoutSession,
  createMomoCheckoutSession,
  createStripeBillingPortalSession,
  createStripeCheckoutSession,
  getAvailablePaymentProviders,
  isMomoConfigured,
  isSandboxEnabled,
  isStripeConfigured,
  isVnpayConfigured,
  issueGatewayRefund,
  verifyMomoWebhook,
  verifyStripeWebhook,
  verifyVnpayWebhook,
}
