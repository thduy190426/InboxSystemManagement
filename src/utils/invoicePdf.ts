export type InvoicePlanTier = 'free' | 'plus' | 'pro'
export type InvoiceBillingCycle = 'monthly' | 'yearly' | 'lifetime'
export type InvoiceTxStatus = 'succeeded' | 'failed' | 'refunded' | 'pending'

export interface InvoiceTransactionInput {
  id: string
  planTier: InvoicePlanTier
  billingCycle: InvoiceBillingCycle
  amount: number
  originalAmount?: number | null
  discountAmount?: number | null
  promotionName?: string | null
  currency?: string | null
  status: InvoiceTxStatus | string
  provider?: string | null
  note?: string | null
  createdAt?: string | null
}

export interface InvoiceCustomerInput {
  fullName?: string | null
  displayName?: string | null
  email?: string | null
  handle?: string | null
  id?: string | number | null
  phone?: string | null
}

export interface InvoiceSubscriptionInput {
  planTier?: InvoicePlanTier | null
  billingCycle?: InvoiceBillingCycle | null
  currentPeriodStart?: string | null
  currentPeriodEnd?: string | null
  cancelAtPeriodEnd?: boolean
}

export interface InvoiceDocumentData {
  locale: 'vi' | 'en'
  brandName: string
  brandSubtitle: string
  documentTitle: string
  invoiceNumber: string
  rawTransactionId: string
  issuedDateFormatted: string
  issuedDateTimeFormatted: string
  statusKey: InvoiceTxStatus
  statusLabel: string
  isSandbox: boolean
  sandboxNotice: string
  providerLabel: string
  customer: {
    name: string
    email: string
    handle: string
    accountId: string
    phone: string
  }
  planTier: InvoicePlanTier
  planName: string
  cycleLabel: string
  periodRangeLabel: string
  lineItemTitle: string
  lineItemDescription: string
  currency: string
  originalAmount: number
  discountAmount: number
  totalAmount: number
  originalAmountFormatted: string
  discountAmountFormatted: string
  totalAmountFormatted: string
  vatAmountFormatted: string
  promotionName: string | null
  note: string | null
  qrPayload: string
  labels: {
    billedTo: string
    invoiceDetails: string
    customerName: string
    customerEmail: string
    customerHandle: string
    customerId: string
    invoiceId: string
    issuedAt: string
    paymentMethod: string
    validityPeriod: string
    colService: string
    colPlan: string
    colCycle: string
    colAmount: string
    discountRowLabel: string
    subtotal: string
    discount: string
    vat: string
    vatIncludedNote: string
    totalPaid: string
    noteTitle: string
    verificationTitle: string
    verificationDesc: string
    footerDisclaimer: string
    pageLabel: string
  }
}

export interface SinglePagePdfMetadata {
  title?: string
  author?: string
  subject?: string
  creator?: string
  creationDate?: Date
}

function normalizeLocale(language?: string | null): 'vi' | 'en' {
  return String(language || 'vi').toLowerCase().startsWith('en') ? 'en' : 'vi'
}

export function formatInvoiceMoney(amount: number, currency = 'VND', locale: 'vi' | 'en' = 'vi'): string {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0
  const normalizedCurrency = String(currency || 'VND').toUpperCase()
  if (normalizedCurrency === 'VND') {
    const formatted = new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'vi-VN').format(safeAmount)
    return locale === 'en' ? `${formatted} VND` : `${formatted}₫`
  }
  try {
    return new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'vi-VN', {
      style: 'currency',
      currency: normalizedCurrency,
      maximumFractionDigits: 2,
    }).format(safeAmount)
  } catch {
    return `${new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'vi-VN').format(safeAmount)} ${normalizedCurrency}`
  }
}

export function formatInvoiceDate(value?: string | null, withTime = false): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const dd = String(date.getDate()).padStart(2, '0')
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const yyyy = date.getFullYear()
  if (!withTime) return `${dd}/${mm}/${yyyy}`
  const hh = String(date.getHours()).padStart(2, '0')
  const min = String(date.getMinutes()).padStart(2, '0')
  return `${dd}/${mm}/${yyyy} · ${hh}:${min}`
}

export function buildInvoicePdfFilename(transactionId: string, createdAt?: string | null): string {
  const safeId = String(transactionId || 'receipt')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'receipt'

  let datePart = ''
  if (createdAt) {
    const parsed = new Date(createdAt)
    if (!Number.isNaN(parsed.getTime())) {
      const y = parsed.getFullYear()
      const m = String(parsed.getMonth() + 1).padStart(2, '0')
      const d = String(parsed.getDate()).padStart(2, '0')
      datePart = `${y}${m}${d}-`
    }
  }

  return `TDuyyMessage-Invoice-${datePart}${safeId}.pdf`
}

function resolveStatusKey(status?: string | null): InvoiceTxStatus {
  const normalized = String(status || '').toLowerCase()
  if (normalized === 'succeeded') return 'succeeded'
  if (normalized === 'failed') return 'failed'
  if (normalized === 'refunded') return 'refunded'
  return 'pending'
}

function formatProviderLabel(provider: string | null | undefined, locale: 'vi' | 'en'): string {
  const key = String(provider || 'sandbox').trim().toLowerCase()
  if (key === 'sandbox' || key === 'mock' || key === 'test') {
    return locale === 'en' ? 'Sandbox Checkout (Test)' : 'Cổng Sandbox (Thử nghiệm)'
  }
  if (key === 'admin' || key === 'admin_grant' || key === 'manual') {
    return locale === 'en' ? 'Admin Grant' : 'Cấp bởi Quản trị viên'
  }
  if (key === 'vnpay') return 'VNPay'
  if (key === 'momo') return 'MoMo'
  if (key === 'stripe') return 'Stripe'
  if (key === 'zalopay') return 'ZaloPay'
  return provider ? String(provider).trim() : 'Sandbox'
}

function formatPlanLabel(tier: InvoicePlanTier, locale: 'vi' | 'en', customName?: string | null): string {
  if (customName && customName.trim()) return customName.trim()
  if (tier === 'pro') return 'Pro'
  if (tier === 'plus') return 'Plus'
  return locale === 'en' ? 'Free' : 'Miễn phí'
}

export function buildInvoiceDocumentData(params: {
  transaction: InvoiceTransactionInput
  customer?: InvoiceCustomerInput | null
  subscription?: InvoiceSubscriptionInput | null
  planDisplayName?: string | null
  language?: string | null
}): InvoiceDocumentData {
  const { transaction, customer, subscription, planDisplayName, language } = params
  const locale = normalizeLocale(language)
  const isEn = locale === 'en'

  const statusKey = resolveStatusKey(transaction.status)
  const statusLabel =
    statusKey === 'succeeded'
      ? isEn ? 'Paid' : 'Thành công'
      : statusKey === 'failed'
        ? isEn ? 'Failed' : 'Thất bại'
        : statusKey === 'refunded'
          ? isEn ? 'Refunded' : 'Đã hoàn tiền'
          : isEn ? 'Pending' : 'Đang xử lý'

  const planTier: InvoicePlanTier =
    transaction.planTier === 'pro' || transaction.planTier === 'plus' ? transaction.planTier : 'free'
  const planName = formatPlanLabel(planTier, locale, planDisplayName)

  const cycleLabel =
    transaction.billingCycle === 'yearly'
      ? isEn ? 'Yearly' : 'Hàng năm'
      : transaction.billingCycle === 'lifetime'
        ? isEn ? 'Lifetime' : 'Trọn đời'
        : isEn ? 'Monthly' : 'Hàng tháng'

  const currency = String(transaction.currency || 'VND').toUpperCase()
  const totalAmount = Math.max(0, Number(transaction.amount) || 0)
  const rawOriginal =
    transaction.originalAmount != null && Number.isFinite(Number(transaction.originalAmount))
      ? Math.max(0, Number(transaction.originalAmount))
      : totalAmount
  const rawDiscount =
    transaction.discountAmount != null && Number.isFinite(Number(transaction.discountAmount))
      ? Math.max(0, Number(transaction.discountAmount))
      : Math.max(0, rawOriginal - totalAmount)
  const originalAmount = rawOriginal >= totalAmount ? rawOriginal : totalAmount + rawDiscount
  const discountAmount = Math.min(originalAmount, rawDiscount)

  const providerRaw = String(transaction.provider || 'sandbox').toLowerCase()
  const isSandbox = providerRaw === 'sandbox' || providerRaw === 'mock' || providerRaw === 'test'
  const providerLabel = formatProviderLabel(transaction.provider, locale)

  const shortId = String(transaction.id || 'RECEIPT').trim()
  const invoiceNumber = shortId.toUpperCase().startsWith('INV')
    ? shortId.toUpperCase()
    : `INV-${shortId.slice(0, 14).toUpperCase()}`

  let periodRangeLabel = cycleLabel
  if (subscription && subscription.planTier === planTier) {
    if (subscription.billingCycle === 'lifetime') {
      periodRangeLabel = isEn ? 'Lifetime access' : 'Không thời hạn (Trọn đời)'
    } else if (subscription.currentPeriodStart && subscription.currentPeriodEnd) {
      periodRangeLabel = `${formatInvoiceDate(subscription.currentPeriodStart)} → ${formatInvoiceDate(subscription.currentPeriodEnd)}`
    } else if (subscription.currentPeriodEnd) {
      periodRangeLabel = isEn
        ? `Valid until ${formatInvoiceDate(subscription.currentPeriodEnd)}`
        : `Hiệu lực đến ${formatInvoiceDate(subscription.currentPeriodEnd)}`
    }
  }

  const customerName =
    customer?.displayName?.trim() ||
    customer?.fullName?.trim() ||
    (isEn ? 'TDuyyMessage Member' : 'Thành viên TDuyyMessage')
  const customerEmail = customer?.email?.trim() || '—'
  const rawHandle = customer?.handle?.trim() || ''
  const customerHandle = rawHandle ? (rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`) : ''
  const customerAccountId = customer?.id != null && String(customer.id).trim() ? String(customer.id).trim() : '—'
  const customerPhone = customer?.phone?.trim() || ''

  const lineItemTitle = isEn
    ? `TDuyyMessage ${planName} Subscription`
    : `Gói dịch vụ TDuyyMessage ${planName}`
  const lineItemDescription = isEn
    ? `Plan activation / renewal · ${cycleLabel} billing cycle`
    : `Đăng ký / Gia hạn gói · Chu kỳ thanh toán ${cycleLabel.toLowerCase()}`

  const issuedDateFormatted = formatInvoiceDate(transaction.createdAt, false)
  const issuedDateTimeFormatted = formatInvoiceDate(transaction.createdAt, true)

  const qrPayload = [
    'TDUYYMESSAGE-INVOICE',
    `ID:${shortId}`,
    `PLAN:${planTier.toUpperCase()}`,
    `CYCLE:${transaction.billingCycle}`,
    `TOTAL:${totalAmount}${currency}`,
    `STATUS:${statusKey.toUpperCase()}`,
    `DATE:${transaction.createdAt || ''}`,
  ].join('|')

  return {
    locale,
    brandName: 'TDuyyMessage',
    brandSubtitle: isEn
      ? 'Inbox System Management · Official Billing Receipt'
      : 'Hệ thống Quản lý Hộp thư · Biên lai Thanh toán Điện tử',
    documentTitle: isEn ? 'PAYMENT INVOICE' : 'HÓA ĐƠN THANH TOÁN',
    invoiceNumber,
    rawTransactionId: shortId,
    issuedDateFormatted,
    issuedDateTimeFormatted,
    statusKey,
    statusLabel,
    isSandbox,
    sandboxNotice: isEn
      ? 'Sandbox Test Transaction — Issued in test mode; no real financial charge was collected.'
      : 'Giao dịch chế độ Sandbox (Thử nghiệm) — Hóa đơn kiểm thử, không phát sinh thu phí thực tế.',
    providerLabel,
    customer: {
      name: customerName,
      email: customerEmail,
      handle: customerHandle,
      accountId: customerAccountId,
      phone: customerPhone,
    },
    planTier,
    planName,
    cycleLabel,
    periodRangeLabel,
    lineItemTitle,
    lineItemDescription,
    currency,
    originalAmount,
    discountAmount,
    totalAmount,
    originalAmountFormatted: formatInvoiceMoney(originalAmount, currency, locale),
    discountAmountFormatted: `-${formatInvoiceMoney(discountAmount, currency, locale)}`,
    totalAmountFormatted: formatInvoiceMoney(totalAmount, currency, locale),
    vatAmountFormatted: formatInvoiceMoney(0, currency, locale),
    promotionName: transaction.promotionName?.trim() || null,
    note: transaction.note?.trim() || null,
    qrPayload,
    labels: isEn
      ? {
          billedTo: 'BILLED TO',
          invoiceDetails: 'INVOICE DETAILS',
          customerName: 'Account holder',
          customerEmail: 'Email',
          customerHandle: 'Username',
          customerId: 'Account ID',
          invoiceId: 'Transaction ID',
          issuedAt: 'Issued on',
          paymentMethod: 'Payment channel',
          validityPeriod: 'Coverage period',
          colService: 'SERVICE & DESCRIPTION',
          colPlan: 'PLAN',
          colCycle: 'CYCLE',
          colAmount: 'AMOUNT',
          discountRowLabel: 'Promotion / Discount',
          subtotal: 'Subtotal',
          discount: 'Discount',
          vat: 'VAT (0%)',
          vatIncludedNote: 'Included',
          totalPaid: 'TOTAL PAID',
          noteTitle: 'Transaction Note',
          verificationTitle: 'Electronic Receipt Verification',
          verificationDesc:
            'Scan the QR code to inspect transaction metadata. This receipt is generated automatically by TDuyyMessage.',
          footerDisclaimer: 'Thank you for subscribing to TDuyyMessage. Keep this PDF for your billing records.',
          pageLabel: 'Page 1 of 1',
        }
      : {
          billedTo: 'THÔNG TIN KHÁCH HÀNG',
          invoiceDetails: 'CHI TIẾT HÓA ĐƠN',
          customerName: 'Chủ tài khoản',
          customerEmail: 'Email đăng ký',
          customerHandle: 'Tên người dùng',
          customerId: 'Mã tài khoản',
          invoiceId: 'Mã giao dịch',
          issuedAt: 'Thời gian lập',
          paymentMethod: 'Kênh thanh toán',
          validityPeriod: 'Hiệu lực gói',
          colService: 'DỊCH VỤ & MÔ TẢ',
          colPlan: 'GÓI',
          colCycle: 'CHU KỲ',
          colAmount: 'THÀNH TIỀN',
          discountRowLabel: 'Ưu đãi / Khuyến mãi',
          subtotal: 'Tạm tính',
          discount: 'Giảm giá',
          vat: 'Thuế VAT (0%)',
          vatIncludedNote: 'Đã bao gồm',
          totalPaid: 'TỔNG THANH TOÁN',
          noteTitle: 'Ghi chú giao dịch',
          verificationTitle: 'Xác thực hóa đơn điện tử',
          verificationDesc:
            'Quét mã QR để đối chiếu thông tin giao dịch. Biên lai được tạo tự động bởi hệ thống TDuyyMessage.',
          footerDisclaimer: 'Cảm ơn bạn đã tin dùng TDuyyMessage. Vui lòng lưu giữ tệp PDF này để đối chiếu khi cần.',
          pageLabel: 'Trang 1 / 1',
        },
  }
}

/**
 * Escapes printable ASCII string values for PDF literal strings `(...)`.
 * Non-ASCII characters are sanitized to ASCII-safe fallback for `/Info` metadata.
 */
export function escapePdfAsciiLiteral(value: string): string {
  const asciiOnly = String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, (ch) => (ch === 'đ' ? 'd' : 'D'))
    .replace(/[^\x20-\x7e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return asciiOnly
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
}

function formatPdfDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  )
}

/**
 * Builds a standards-compliant single-page A4 PDF 1.4 binary document embedding
 * a JPEG image stream (`/DCTDecode`) with exact byte offsets in the `xref` table.
 */
export function buildSinglePageJpegPdf(params: {
  jpegBytes: Uint8Array
  pixelWidth: number
  pixelHeight: number
  pageWidthPt?: number
  pageHeightPt?: number
  metadata?: SinglePagePdfMetadata
}): Uint8Array {
  const {
    jpegBytes,
    pixelWidth,
    pixelHeight,
    pageWidthPt = 595.28,
    pageHeightPt = 841.89,
    metadata = {},
  } = params

  if (!(jpegBytes instanceof Uint8Array) || jpegBytes.length < 4) {
    throw new Error('Invalid JPEG bytes for PDF generation')
  }
  if (!Number.isFinite(pixelWidth) || pixelWidth <= 0 || !Number.isFinite(pixelHeight) || pixelHeight <= 0) {
    throw new Error('Invalid image dimensions for PDF generation')
  }

  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  let byteOffset = 0
  const offsets: number[] = [0] // index 0 is the free object entry

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes)
    byteOffset += bytes.length
  }

  const pushText = (text: string) => {
    pushBytes(encoder.encode(text))
  }

  const startObject = (id: number) => {
    offsets[id] = byteOffset
    pushText(`${id} 0 obj\n`)
  }

  const wPt = pageWidthPt.toFixed(2)
  const hPt = pageHeightPt.toFixed(2)
  const contentStream = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`
  const contentBytes = encoder.encode(contentStream)

  // Header with binary marker comment per PDF 1.4 spec section 3.4.1
  pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))

  // 1: Catalog
  startObject(1)
  pushText('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')

  // 2: Pages
  startObject(2)
  pushText('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n')

  // 3: Page
  startObject(3)
  pushText(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  )

  // 4: JPEG Image XObject
  startObject(4)
  pushText(
    `<< /Type /XObject /Subtype /Image /Width ${Math.round(pixelWidth)} /Height ${Math.round(pixelHeight)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  )
  pushBytes(jpegBytes)
  pushText('\nendstream\nendobj\n')

  // 5: Page Content Stream
  startObject(5)
  pushText(`<< /Length ${contentBytes.length} >>\nstream\n`)
  pushBytes(contentBytes)
  pushText('endstream\nendobj\n')

  // 6: Document Info
  const title = escapePdfAsciiLiteral(metadata.title || 'TDuyyMessage Payment Invoice')
  const author = escapePdfAsciiLiteral(metadata.author || 'TDuyyMessage')
  const subject = escapePdfAsciiLiteral(metadata.subject || 'Subscription Billing Invoice')
  const creator = escapePdfAsciiLiteral(metadata.creator || 'TDuyyMessage Billing System')
  const creationDate = formatPdfDate(metadata.creationDate || new Date())

  startObject(6)
  pushText(
    `<< /Title (${title}) /Author (${author}) /Subject (${subject}) /Creator (${creator}) /CreationDate (${creationDate}) >>\nendobj\n`,
  )

  // Cross-reference table
  const xrefOffset = byteOffset
  const totalObjects = 7
  pushText(`xref\n0 ${totalObjects}\n0000000000 65535 f \n`)
  for (let id = 1; id < totalObjects; id += 1) {
    const padded = String(offsets[id]).padStart(10, '0')
    pushText(`${padded} 00000 n \n`)
  }

  pushText(`trailer\n<< /Size ${totalObjects} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`)

  const output = new Uint8Array(byteOffset)
  let cursor = 0
  for (const chunk of chunks) {
    output.set(chunk, cursor)
    cursor += chunk.length
  }
  return output
}
