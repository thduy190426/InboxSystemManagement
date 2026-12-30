const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const nodemailer = require('nodemailer')
const {
  SUBSCRIPTION_RENEWAL_FAILURE_REASONS,
  buildSubscriptionRenewalFailedEmailHtml,
  buildSubscriptionRenewalSuccessEmailHtml,
  resolveRenewalFailureMeta,
} = require('../src/services/mailTemplates')
const {
  resetMailClientForTest,
  sendSubscriptionRenewalFailedEmail,
  sendSubscriptionRenewalSuccessEmail,
} = require('../src/services/mail.service')

describe('subscription renewal success & failure email templates', () => {
  it('renders auto-renewal and manual renewal success emails with discount and escaping', () => {
    const autoHtml = buildSubscriptionRenewalSuccessEmailHtml({
      fullName: '<script>alert(1)</script>',
      email: 'user@example.test',
      renewalMode: 'auto',
      planName: 'Pro',
      billingCycleLabel: 'Hàng tháng',
      invoiceId: 'INV-AUTO-001',
      periodStart: '29/12/2026',
      periodEnd: '29/01/2027',
      nextBillingDate: '29/01/2027',
      paymentMethodLabel: 'Visa •••• 4242',
      originalAmountFormatted: '99.000 ₫',
      discountAmountFormatted: '20.000 ₫',
      promotionName: 'Ưu đãi năm mới',
      totalAmountFormatted: '79.000 ₫',
      isSandbox: false,
      invoiceFilename: 'invoice-auto.pdf',
      billingUrl: 'https://app.example.test/billing',
    })

    assert.equal(autoHtml.includes('<script>alert(1)</script>'), false)
    assert.ok(autoHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
    assert.ok(autoHtml.includes('Tự động gia hạn gói Pro thành công'))
    assert.ok(autoHtml.includes('Visa •••• 4242'))
    assert.ok(autoHtml.includes('-20.000 ₫'))
    assert.ok(autoHtml.includes('79.000 ₫'))
    assert.ok(autoHtml.includes('invoice-auto.pdf'))
    assert.ok(autoHtml.includes('https://app.example.test/billing'))

    const manualHtml = buildSubscriptionRenewalSuccessEmailHtml({
      fullName: 'Trần Hoàng Duy',
      email: 'duy@example.test',
      renewalMode: 'manual',
      planName: 'Plus',
      billingCycleLabel: 'Hàng năm',
      periodStart: '29/12/2026',
      periodEnd: '29/12/2027',
      totalAmountFormatted: '490.000 ₫',
      isSandbox: true,
      billingUrl: 'javascript:alert(2)',
    })

    assert.ok(manualHtml.includes('Gia hạn gói Plus thành công'))
    assert.ok(manualHtml.includes('Gia hạn thủ công'))
    assert.ok(manualHtml.includes('Chế độ Sandbox'))
    assert.equal(manualHtml.includes('javascript:alert(2)'), false)
  })

  it('covers all failure reasons with tailored copy, steps, and safe URL handling', () => {
    for (const code of Object.keys(SUBSCRIPTION_RENEWAL_FAILURE_REASONS)) {
      const meta = resolveRenewalFailureMeta(code)
      assert.equal(meta.code, code)
      assert.ok(meta.title.length > 5)
      assert.ok(meta.steps.length >= 2)
      assert.ok(meta.ctaLabel.length > 3)

      const html = buildSubscriptionRenewalFailedEmailHtml({
        fullName: 'Nguyễn Văn A',
        email: 'a@example.test',
        renewalMode: 'auto',
        planName: 'Pro',
        billingCycleLabel: 'Hàng tháng',
        referenceId: `REF-${code}`,
        amountFormatted: '99.000 ₫',
        reasonCode: code,
        failureDetail: '<b>provider error</b>',
        attemptNumber: 1,
        maxAttempts: 3,
        nextRetryAt: '30/12/2026',
        gracePeriodEndDate: '02/01/2027',
        updatePaymentUrl: 'https://app.example.test/billing/payment-methods',
        billingUrl: 'https://app.example.test/billing',
      })

      assert.ok(html.includes(meta.badgeLabel.replace(/&/g, '&amp;')))
      assert.ok(html.includes(meta.ctaLabel.replace(/&/g, '&amp;')))
      assert.ok(html.includes('02/01/2027'))
      assert.ok(html.includes('Lần 1 / 3'))
      assert.equal(html.includes('<b>provider error</b>'), false)
      assert.ok(html.includes('&lt;b&gt;provider error&lt;/b&gt;'))
      assert.ok(html.includes('https://app.example.test/billing/payment-methods'))
      assert.ok(html.includes('https://app.example.test/billing'))
    }

    const fallback = resolveRenewalFailureMeta('nonexistent_code')
    assert.equal(fallback.code, 'unknown')
  })

  it('sends renewal success & failed emails cleanly via dev fallback and SMTP transport', async () => {
    const devRes = await sendSubscriptionRenewalFailedEmail({
      email: 'retry@example.test',
      fullName: 'User Test',
      renewalMode: 'auto',
      planTier: 'pro',
      billingCycle: 'monthly',
      amount: 99000,
      reasonCode: 'no_payment_method',
      billingUrl: 'https://app.example.test/billing',
    })
    assert.equal(devRes.skipped, true)
    assert.equal(Boolean(devRes.failed), false)

    const prevEnv = {
      SMTP_USER: process.env.SMTP_USER,
      SMTP_PASS: process.env.SMTP_PASS,
      RESEND_API_KEY: process.env.RESEND_API_KEY,
      RESEND_SENDER_EMAIL: process.env.RESEND_SENDER_EMAIL,
    }
    const origCreateTransport = nodemailer.createTransport
    const sentPayloads = []

    try {
      process.env.SMTP_USER = 'billing-test@gmail.com'
      process.env.SMTP_PASS = 'app-password-test'
      delete process.env.RESEND_API_KEY
      delete process.env.RESEND_SENDER_EMAIL
      resetMailClientForTest()

      nodemailer.createTransport = () => ({
        sendMail: async (options) => {
          sentPayloads.push(options)
          return { messageId: '<renewal-test@gmail.com>' }
        },
      })

      const okRes = await sendSubscriptionRenewalSuccessEmail({
        email: 'customer@example.test',
        fullName: 'Trần Hoàng Duy',
        renewalMode: 'auto',
        planTier: 'pro',
        billingCycle: 'monthly',
        invoiceId: 'INV-RENEW-1',
        periodStart: '2026-12-29T00:00:00.000Z',
        periodEnd: '2027-01-29T00:00:00.000Z',
        nextBillingAt: '2027-01-29T00:00:00.000Z',
        paymentMethodLabel: 'Visa •••• 4242',
        amount: 99000,
        billingUrl: 'https://app.example.test/billing',
      })
      assert.equal(okRes.skipped, false)
      assert.equal(okRes.transport, 'smtp')
      assert.match(sentPayloads[0].subject, /Tự động gia hạn gói Pro thành công/)
      assert.match(sentPayloads[0].text, /99\.000/)

      const failRes = await sendSubscriptionRenewalFailedEmail({
        email: 'customer@example.test',
        fullName: 'Trần Hoàng Duy',
        renewalMode: 'auto',
        planTier: 'pro',
        billingCycle: 'monthly',
        referenceId: 'TRY-RENEW-2',
        amount: 99000,
        reasonCode: 'insufficient_funds',
        attemptNumber: 2,
        maxAttempts: 3,
        nextRetryAt: '2026-12-30T00:00:00.000Z',
        gracePeriodEndAt: '2027-01-02T00:00:00.000Z',
        updatePaymentUrl: 'https://app.example.test/billing/payment-methods',
      })
      assert.equal(failRes.skipped, false)
      assert.equal(failRes.transport, 'smtp')
      assert.match(sentPayloads[1].subject, /Không đủ số dư/)
      assert.match(sentPayloads[1].text, /Thanh toán lại ngay/)
    } finally {
      nodemailer.createTransport = origCreateTransport
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
      resetMailClientForTest()
    }
  })
})
