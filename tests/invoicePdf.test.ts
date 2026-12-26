import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildInvoiceDocumentData,
  buildInvoicePdfFilename,
  buildSinglePageJpegPdf,
  escapePdfAsciiLiteral,
  formatInvoiceMoney,
} from '../src/utils/invoicePdf.ts'

test('buildSinglePageJpegPdf outputs valid PDF 1.4 structure with exact xref byte offsets', () => {
  // Minimal valid-looking JPEG marker bytes (SOI ... EOI)
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9])
  const pdfBytes = buildSinglePageJpegPdf({
    jpegBytes: fakeJpeg,
    pixelWidth: 1786,
    pixelHeight: 2526,
    metadata: {
      title: 'Hóa đơn thanh toán #INV-001 (Pro)',
      author: 'TDuyyMessage',
      subject: 'Gia hạn gói Pro',
      creationDate: new Date('2026-12-26T02:30:00Z'),
    },
  })

  const latin1 = Buffer.from(pdfBytes).toString('latin1')
  assert.ok(latin1.startsWith('%PDF-1.4\n'), 'PDF header must start with %PDF-1.4')
  assert.ok(latin1.includes('/MediaBox [0 0 595.28 841.89]'), 'Must use ISO A4 MediaBox')
  assert.ok(latin1.includes('/Filter /DCTDecode /Length 12'), 'Must embed exact JPEG byte length')
  assert.ok(latin1.includes('/Title (Hoa don thanh toan #INV-001 \\(Pro\\))'), 'Must escape ASCII metadata safely')
  assert.ok(latin1.includes('/CreationDate (D:20261226023000Z)'), 'Must format UTC PDF creation date')
  assert.ok(latin1.endsWith('%%EOF\n'), 'Must end with %%EOF')

  // Verify startxref points directly to "xref\n"
  const startXrefMatch = latin1.match(/startxref\n(\d+)\n%%EOF\n$/)
  assert.ok(startXrefMatch, 'Must contain startxref offset')
  const xrefPos = Number(startXrefMatch[1])
  assert.equal(latin1.slice(xrefPos, xrefPos + 5), 'xref\n', 'startxref must point to exact xref byte offset')

  // Verify every object entry in xref points to "<id> 0 obj\n"
  const xrefSection = latin1.slice(xrefPos)
  const entries = [...xrefSection.matchAll(/^(\d{10}) 00000 n $/gm)]
  assert.equal(entries.length, 6, 'Must have 6 indirect object offsets')
  entries.forEach((entry, idx) => {
    const objId = idx + 1
    const offset = Number(entry[1])
    assert.equal(
      latin1.slice(offset, offset + `${objId} 0 obj\n`.length),
      `${objId} 0 obj\n`,
      `xref offset for object ${objId} must match exact byte position`,
    )
  })
})

test('buildInvoicePdfFilename sanitizes unsafe characters and includes YYYYMMDD date stamp', () => {
  assert.equal(
    buildInvoicePdfFilename('tx_abc/123?foo=bar', '2026-12-25T10:00:00.000Z'),
    'TDuyyMessage-Invoice-20261225-tx_abc-123-foo-bar.pdf',
  )
  assert.equal(
    buildInvoicePdfFilename('  ', null),
    'TDuyyMessage-Invoice-receipt.pdf',
  )
})

test('buildInvoiceDocumentData formats Vietnamese invoice with discounts, sandbox flag, and validity period', () => {
  const doc = buildInvoiceDocumentData({
    transaction: {
      id: 'subtx-998877',
      planTier: 'pro',
      billingCycle: 'monthly',
      amount: 79000,
      originalAmount: 99000,
      discountAmount: 20000,
      promotionName: 'Ưu đãi tháng 12',
      currency: 'VND',
      status: 'succeeded',
      provider: 'sandbox',
      note: 'Gia hạn tự động kỳ mới',
      createdAt: '2026-12-25T08:30:00.000Z',
    },
    customer: {
      fullName: 'Trần Hoàng Duy',
      email: 'duy@example.com',
      handle: 'hoangduy',
      id: 'usr-001',
    },
    subscription: {
      planTier: 'pro',
      billingCycle: 'monthly',
      currentPeriodStart: '2026-12-25T08:30:00.000Z',
      currentPeriodEnd: '2027-01-25T08:30:00.000Z',
    },
    language: 'vi',
  })

  assert.equal(doc.locale, 'vi')
  assert.equal(doc.documentTitle, 'HÓA ĐƠN THANH TOÁN')
  assert.equal(doc.statusLabel, 'Thành công')
  assert.equal(doc.isSandbox, true)
  assert.equal(doc.customer.name, 'Trần Hoàng Duy')
  assert.equal(doc.customer.handle, '@hoangduy')
  assert.equal(doc.discountAmount, 20000)
  assert.equal(doc.totalAmount, 79000)
  assert.ok(doc.totalAmountFormatted.includes('79'))
  assert.ok(doc.totalAmountFormatted.endsWith('₫'))
  assert.equal(doc.promotionName, 'Ưu đãi tháng 12')
  assert.ok(doc.periodRangeLabel.includes('→'))
  assert.ok(doc.qrPayload.includes('ID:subtx-998877'))
})

test('buildInvoiceDocumentData formats English invoice cleanly', () => {
  const doc = buildInvoiceDocumentData({
    transaction: {
      id: 'INV-2026-42',
      planTier: 'plus',
      billingCycle: 'yearly',
      amount: 490000,
      currency: 'VND',
      status: 'refunded',
      provider: 'stripe',
      createdAt: '2026-12-25T08:30:00.000Z',
    },
    customer: null,
    language: 'en-US',
  })

  assert.equal(doc.locale, 'en')
  assert.equal(doc.documentTitle, 'PAYMENT INVOICE')
  assert.equal(doc.invoiceNumber, 'INV-2026-42')
  assert.equal(doc.statusLabel, 'Refunded')
  assert.equal(doc.cycleLabel, 'Yearly')
  assert.equal(doc.providerLabel, 'Stripe')
  assert.equal(doc.isSandbox, false)
  assert.equal(formatInvoiceMoney(490000, 'VND', 'en'), '490,000 VND')
  assert.equal(escapePdfAsciiLiteral('Hóa đơn Đặng (1)'), 'Hoa don Dang \\(1\\)')
})
