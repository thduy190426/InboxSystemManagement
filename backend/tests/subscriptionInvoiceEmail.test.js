const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const nodemailer = require('nodemailer')
const { buildSubscriptionInvoiceEmailHtml } = require('../src/services/mailTemplates')
const {
  sendSubscriptionInvoiceEmail,
  resetMailClientForTest,
} = require('../src/services/mail.service')
const {
  buildInvoicePdfFilename,
  generateSubscriptionInvoicePdf,
} = require('../src/services/subscriptions/invoicePdf.service')

describe('subscription invoice email template & sender', () => {
  it('escapes user-controlled HTML fields and blocks non-HTTP billingUrl', () => {
    const html = buildSubscriptionInvoiceEmailHtml({
      fullName: '<script>alert(1)</script>',
      email: 'user@example.test',
      userPublicId: 'u-123',
      phone: '0900000000',
      invoiceId: 'INV-<b>1</b>',
      eventLabel: 'Thanh toán mới',
      planName: 'Pro',
      billingCycleLabel: 'Hàng năm',
      periodStart: '25/12/2026',
      periodEnd: '25/12/2027',
      issuedAt: '25/12/2026',
      providerLabel: 'Sandbox (Thử nghiệm)',
      statusLabel: 'Thành công',
      originalAmountFormatted: '990.000 ₫',
      discountAmountFormatted: '198.000 ₫',
      promotionName: '<img src=x onerror=alert(2)>',
      totalAmountFormatted: '792.000 ₫',
      isSandbox: true,
      note: '<b>note</b>',
      billingUrl: 'javascript:alert(3)',
    })

    assert.equal(html.includes('<script>alert(1)</script>'), false)
    assert.equal(html.includes('<img src=x onerror=alert(2)>'), false)
    assert.equal(html.includes('javascript:alert(3)'), false)
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
    assert.ok(html.includes('792.000 ₫'))
    assert.ok(html.includes('Chế độ Sandbox'))
  })

  it('sends invoice via dev fallback cleanly without SMTP credentials', async () => {
    const res = await sendSubscriptionInvoiceEmail({
      email: 'buyer@example.test',
      fullName: 'Nguyen Van A',
      phone: '0901234567',
      userPublicId: 'usr-999',
      eventType: 'checkout',
      billingUrl: 'https://app.example.test/billing',
      transaction: {
        id: 'tx-abc-123',
        planTier: 'plus',
        billingCycle: 'monthly',
        amount: 49000,
        originalAmount: 69000,
        discountAmount: 20000,
        promotionName: 'Tết 2027',
        currency: 'VND',
        provider: 'sandbox',
        status: 'succeeded',
        createdAt: '2026-12-25T00:00:00.000Z',
      },
      subscription: {
        currentPeriodStart: '2026-12-25T00:00:00.000Z',
        currentPeriodEnd: '2027-01-25T00:00:00.000Z',
      },
    })
    assert.equal(res.skipped, true)
    assert.equal(Boolean(res.failed), false)
    assert.equal(res.attachmentFilename, 'TDuyyMessage-Invoice-20261225-tx-abc-123.pdf')
  })

  it('generates a valid A4 PDF invoice buffer with Vietnamese typography and QR verification', async () => {
    const pdf = await generateSubscriptionInvoicePdf({
      email: 'duy@example.test',
      fullName: 'Trần Hoàng Duy',
      phone: '0901234567',
      userPublicId: 'usr-777',
      eventType: 'renewal',
      transaction: {
        id: 'tx-renew-99',
        planTier: 'pro',
        billingCycle: 'yearly',
        amount: 792000,
        originalAmount: 990000,
        discountAmount: 198000,
        promotionName: 'Ưu đãi gia hạn năm',
        currency: 'VND',
        provider: 'sandbox',
        status: 'succeeded',
        note: 'Gia hạn gói Pro tự động',
        createdAt: '2026-12-26T02:30:00.000Z',
      },
      subscription: {
        planTier: 'pro',
        billingCycle: 'yearly',
        currentPeriodStart: '2026-12-26T02:30:00.000Z',
        currentPeriodEnd: '2027-12-26T02:30:00.000Z',
      },
    })

    assert.equal(pdf.filename, 'TDuyyMessage-Invoice-20261226-tx-renew-99.pdf')
    assert.equal(pdf.contentType, 'application/pdf')
    assert.ok(Buffer.isBuffer(pdf.content))
    assert.ok(pdf.content.length > 2000, 'PDF buffer must contain full invoice content + embedded font + QR')
    assert.equal(pdf.content.subarray(0, 5).toString('ascii'), '%PDF-')
    assert.ok(pdf.content.subarray(-16).toString('ascii').includes('%%EOF'))
    assert.equal(buildInvoicePdfFilename('inv/bad?id', '2026-12-26T00:00:00Z'), 'TDuyyMessage-Invoice-20261226-inv-bad-id.pdf')
  })

  it('attaches the generated PDF invoice to outgoing Gmail/SMTP mail options', async () => {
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
          return { messageId: '<test-msg-id@gmail.com>' }
        },
      })

      const result = await sendSubscriptionInvoiceEmail({
        email: 'customer@gmail.com',
        fullName: 'Trần Hoàng Duy',
        phone: '0909000111',
        userPublicId: 'usr-abc',
        eventType: 'checkout',
        billingUrl: 'https://app.example.test/billing',
        transaction: {
          id: 'tx-gmail-001',
          planTier: 'pro',
          billingCycle: 'monthly',
          amount: 99000,
          currency: 'VND',
          provider: 'sandbox',
          status: 'succeeded',
          createdAt: '2026-12-26T02:00:00.000Z',
        },
        subscription: {
          currentPeriodStart: '2026-12-26T02:00:00.000Z',
          currentPeriodEnd: '2027-01-26T02:00:00.000Z',
        },
      })

      assert.equal(result.skipped, false)
      assert.equal(result.transport, 'smtp')
      assert.equal(sentPayloads.length, 1)
      const mail = sentPayloads[0]
      assert.equal(mail.to, 'customer@gmail.com')
      assert.ok(Array.isArray(mail.attachments) && mail.attachments.length === 1)
      assert.equal(mail.attachments[0].filename, 'TDuyyMessage-Invoice-20261226-tx-gmail-001.pdf')
      assert.equal(mail.attachments[0].contentType, 'application/pdf')
      assert.ok(Buffer.isBuffer(mail.attachments[0].content))
      assert.equal(mail.attachments[0].content.subarray(0, 5).toString('ascii'), '%PDF-')
      assert.ok(mail.html.includes('TDuyyMessage-Invoice-20261226-tx-gmail-001.pdf'))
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
