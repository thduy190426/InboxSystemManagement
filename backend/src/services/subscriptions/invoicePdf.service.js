const path = require('node:path')
const PDFDocument = require('pdfkit')
const QRCode = require('qrcode')

const PAGE_WIDTH = 595.28 // ISO A4 width in pt
const PAGE_HEIGHT = 841.89 // ISO A4 height in pt
const MARGIN = 36
const CONTENT_W = PAGE_WIDTH - MARGIN * 2

const FONT_DIR = path.dirname(require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf'))
const FONTS = {
  regular: path.join(FONT_DIR, 'DejaVuSans.ttf'),
  bold: path.join(FONT_DIR, 'DejaVuSans-Bold.ttf'),
  mono: path.join(FONT_DIR, 'DejaVuSansMono.ttf'),
  monoBold: path.join(FONT_DIR, 'DejaVuSansMono-Bold.ttf'),
}

function formatDate(value, withTime = false) {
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

function formatMoney(amount, currency = 'VND') {
  const safe = Number.isFinite(Number(amount)) ? Math.max(0, Math.round(Number(amount))) : 0
  const curr = String(currency || 'VND').toUpperCase()
  if (curr === 'VND') {
    return `${safe.toLocaleString('vi-VN')} ₫`
  }
  return `${safe.toLocaleString('en-US')} ${curr}`
}

function buildInvoicePdfFilename(invoiceId, createdAt) {
  const safeId =
    String(invoiceId || 'receipt')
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

function truncateText(text, maxChars) {
  const clean = String(text || '').trim()
  if (clean.length <= maxChars) return clean
  return `${clean.slice(0, Math.max(1, maxChars - 1))}`
}

function resolveStatusPalette(status) {
  const key = String(status || 'succeeded').toLowerCase()
  if (key === 'failed') {
    return { key: 'failed', label: 'Thất bại', bg: '#3f1519', border: '#ef4444', text: '#fca5a5', dot: '#f87171' }
  }
  if (key === 'refunded') {
    return { key: 'refunded', label: 'Đã hoàn tiền', bg: '#3b2b0e', border: '#f59e0b', text: '#fcd34d', dot: '#fbbf24' }
  }
  if (key === 'pending') {
    return { key: 'pending', label: 'Đang xử lý', bg: '#0c2d42', border: '#38bdf8', text: '#bae6fd', dot: '#38bdf8' }
  }
  return { key: 'succeeded', label: 'Thành công', bg: '#0d3328', border: '#10b981', text: '#6ee7b7', dot: '#34d399' }
}

function resolvePlanPalette(tier) {
  const key = String(tier || 'plus').toLowerCase()
  if (key === 'pro') {
    return { key: 'pro', name: 'Pro', badge: 'PRO', bg: '#fef3c7', border: '#f59e0b', text: '#b45309' }
  }
  if (key === 'free') {
    return { key: 'free', name: 'Miễn phí', badge: 'FREE', bg: '#f1f5f9', border: '#cbd5e1', text: '#475569' }
  }
  return { key: 'plus', name: 'Plus', badge: 'PLUS', bg: '#cffafe', border: '#06b6d4', text: '#0e7490' }
}

function formatProviderLabel(provider) {
  const key = String(provider || 'sandbox').trim().toLowerCase()
  if (key === 'sandbox' || key === 'mock' || key === 'test') return 'Cổng Sandbox (Thử nghiệm)'
  if (key === 'admin' || key === 'admin_grant' || key === 'manual') return 'Cấp bởi Quản trị viên'
  if (key === 'vnpay') return 'VNPay'
  if (key === 'momo') return 'MoMo'
  if (key === 'stripe') return 'Stripe'
  if (key === 'zalopay') return 'ZaloPay'
  return String(provider || 'Sandbox').trim()
}

function drawBrandEmblem(doc, x, y, size) {
  const grad = doc.linearGradient(x, y, x + size, y + size)
  grad.stop(0, '#06b6d4').stop(1, '#0d9488')
  doc.save()
  doc.roundedRect(x, y, size, size, size * 0.28).fill(grad)

  const cx = x + size * 0.5
  const cy = y + size * 0.5
  const s = size / 36
  doc
    .moveTo(cx + 2 * s, cy - 10.5 * s)
    .lineTo(cx - 7.5 * s, cy + 1 * s)
    .lineTo(cx - 0.5 * s, cy + 1 * s)
    .lineTo(cx - 2 * s, cy + 10.5 * s)
    .lineTo(cx + 7.5 * s, cy - 1 * s)
    .lineTo(cx + 0.5 * s, cy - 1 * s)
    .closePath()
    .fill('#ffffff')
  doc.restore()
}

async function generateQrPngBuffer(payload) {
  try {
    return await QRCode.toBuffer(payload, {
      type: 'png',
      width: 180,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
  } catch {
    return null
  }
}

/**
 * Generates a modern A4 vector PDF invoice buffer matching TDuyyMessage's
 * visual identity with full Vietnamese Unicode typography and QR verification.
 */
async function generateSubscriptionInvoicePdf({
  email,
  fullName,
  phone,
  userPublicId,
  billingProfile = null,
  transaction,
  subscription,
  eventType = 'checkout',
}) {
  const eventLabelMap = {
    checkout: 'Đăng ký / Thanh toán mới',
    renewal: 'Gia hạn gói đăng ký',
    resume: 'Khôi phục tự động gia hạn',
    resend: 'Bản sao hóa đơn điện tử',
  }
  const cycleLabelMap = {
    monthly: 'Hàng tháng',
    yearly: 'Hàng năm',
    lifetime: 'Trọn đời',
  }

  const planPalette = resolvePlanPalette(transaction?.planTier || subscription?.planTier || 'plus')
  const statusPalette = resolveStatusPalette(transaction?.status || 'succeeded')
  const billingCycle = String(transaction?.billingCycle || subscription?.billingCycle || 'monthly').toLowerCase()
  const cycleLabel = cycleLabelMap[billingCycle] || billingCycle
  const eventLabel = eventLabelMap[eventType] || eventLabelMap.checkout

  const currency = String(transaction?.currency || 'VND').toUpperCase()
  const totalAmount = Math.max(0, Number(transaction?.amount ?? 0) || 0)
  const rawDiscount = Math.max(0, Number(transaction?.discountAmount ?? 0) || 0)
  const rawOriginal =
    transaction?.originalAmount != null && Number.isFinite(Number(transaction.originalAmount))
      ? Math.max(0, Number(transaction.originalAmount))
      : totalAmount + rawDiscount
  const originalAmount = rawOriginal >= totalAmount ? rawOriginal : totalAmount + rawDiscount
  const discountAmount = Math.min(originalAmount, rawDiscount > 0 ? rawDiscount : Math.max(0, originalAmount - totalAmount))

  const providerRaw = String(transaction?.provider || subscription?.source || 'sandbox')
  const isSandbox = ['sandbox', 'mock', 'test'].includes(providerRaw.toLowerCase())
  const providerLabel = formatProviderLabel(providerRaw)

  const rawTxId = String(transaction?.id || subscription?.id || 'INVOICE').trim()
  const invoiceNumber = rawTxId.toUpperCase().startsWith('INV')
    ? rawTxId.toUpperCase()
    : `INV-${rawTxId.slice(0, 14).toUpperCase()}`
  const issuedIso = transaction?.createdAt || new Date().toISOString()
  const issuedDateTime = formatDate(issuedIso, true)

  let periodLabel = cycleLabel
  if (billingCycle === 'lifetime') {
    periodLabel = 'Không thời hạn (Trọn đời)'
  } else if (subscription?.currentPeriodStart && subscription?.currentPeriodEnd) {
    periodLabel = `${formatDate(subscription.currentPeriodStart)} → ${formatDate(subscription.currentPeriodEnd)}`
  } else if (subscription?.currentPeriodEnd) {
    periodLabel = `Hiệu lực đến ${formatDate(subscription.currentPeriodEnd)}`
  }

  const qrPayload = [
    'TDUYYMESSAGE-INVOICE',
    `ID:${rawTxId}`,
    `PLAN:${planPalette.key.toUpperCase()}`,
    `CYCLE:${billingCycle}`,
    `TOTAL:${totalAmount}${currency}`,
    `STATUS:${statusPalette.key.toUpperCase()}`,
    `DATE:${issuedIso}`,
  ].join('|')
  const qrBuffer = await generateQrPngBuffer(qrPayload)
  const filename = buildInvoicePdfFilename(rawTxId, issuedIso)

  const buffer = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: [PAGE_WIDTH, PAGE_HEIGHT],
      margin: 0,
      bufferPages: true,
      info: {
        Title: `TDuyyMessage Payment Invoice ${invoiceNumber}`,
        Author: 'TDuyyMessage',
        Subject: `${eventLabel} - ${planPalette.name} (${cycleLabel})`,
        Creator: 'TDuyyMessage Billing System',
      },
    })

    const chunks = []
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    doc.registerFont('Regular', FONTS.regular)
    doc.registerFont('Bold', FONTS.bold)
    doc.registerFont('Mono', FONTS.mono)
    doc.registerFont('MonoBold', FONTS.monoBold)

    // 1. White A4 paper backdrop
    doc.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT).fill('#ffffff')

    // 2. Top Brand Accent Ribbon
    const topGrad = doc.linearGradient(0, 0, PAGE_WIDTH, 0)
    topGrad.stop(0, '#06b6d4').stop(0.55, '#0e94a8').stop(1, '#14b8a6')
    doc.rect(0, 0, PAGE_WIDTH, 6).fill(topGrad)

    // 3. Executive Dark-Slate Brand Header Card
    const headerX = MARGIN
    const headerY = 26
    const headerH = 114

    const headerGrad = doc.linearGradient(headerX, headerY, headerX + CONTENT_W, headerY + headerH)
    headerGrad.stop(0, '#0b1623').stop(0.65, '#0f2233').stop(1, '#123142')
    doc.roundedRect(headerX, headerY, CONTENT_W, headerH, 14).fill(headerGrad)
    doc.roundedRect(headerX, headerY, CONTENT_W, headerH, 14).lineWidth(1).strokeColor('#1e3a4c').stroke()

    // Header Left: Brand Emblem + Wordmark + Subtitle + Issued date
    drawBrandEmblem(doc, headerX + 22, headerY + 24, 38)
    doc
      .font('Bold')
      .fontSize(18)
      .fillColor('#ffffff')
      .text('TDuyyMessage', headerX + 72, headerY + 24, { width: 220, lineBreak: false })
    doc
      .font('Regular')
      .fontSize(8)
      .fillColor('#94a3b8')
      .text('Hệ thống Quản lý Hộp thư · Biên lai Thanh toán Điện tử', headerX + 72, headerY + 48, {
        width: 245,
        lineBreak: false,
      })
    doc
      .font('Regular')
      .fontSize(8.2)
      .fillColor('#cbd5e1')
      .text(`Thời gian lập: ${issuedDateTime}`, headerX + 22, headerY + 84, {
        width: 260,
        lineBreak: false,
      })

    // Header Right: Document Title + Invoice # + Status Pill
    const rightColX = headerX + CONTENT_W - 220
    doc
      .font('Bold')
      .fontSize(13.5)
      .fillColor('#f8fafc')
      .text('HÓA ĐƠN THANH TOÁN', rightColX, headerY + 23, { width: 198, align: 'right', lineBreak: false })
    doc
      .font('MonoBold')
      .fontSize(9)
      .fillColor('#38bdf8')
      .text(`#${invoiceNumber}`, rightColX, headerY + 45, { width: 198, align: 'right', lineBreak: false })

    // Status Pill
    doc.font('Bold').fontSize(8.2)
    const statusTextW = doc.widthOfString(statusPalette.label)
    const pillW = statusTextW + 26
    const pillH = 21
    const pillX = headerX + CONTENT_W - 22 - pillW
    const pillY = headerY + 72
    doc
      .roundedRect(pillX, pillY, pillW, pillH, 10.5)
      .fillAndStroke(statusPalette.bg, statusPalette.border)
    doc.circle(pillX + 10, pillY + pillH / 2, 2.5).fill(statusPalette.dot)
    doc
      .font('Bold')
      .fontSize(8.2)
      .fillColor(statusPalette.text)
      .text(statusPalette.label, pillX + 17, pillY + 6, { lineBreak: false })

    let cursorY = headerY + headerH + 14

    // 4. Optional Sandbox Notice
    if (isSandbox) {
      const bannerH = 28
      doc.roundedRect(MARGIN, cursorY, CONTENT_W, bannerH, 8).lineWidth(0.9).fillAndStroke('#f0f9ff', '#bae6fd')
      doc.circle(MARGIN + 15, cursorY + bannerH / 2, 5.5).lineWidth(1).strokeColor('#0284c7').stroke()
      doc.font('Bold').fontSize(7.5).fillColor('#0284c7').text('i', MARGIN + 13.5, cursorY + 10, { lineBreak: false })
      doc
        .font('Regular')
        .fontSize(8)
        .fillColor('#0369a1')
        .text(
          'Giao dịch chế độ Sandbox (Thử nghiệm) — Hóa đơn kiểm thử, không phát sinh thu phí thực tế.',
          MARGIN + 27,
          cursorY + 9.5,
          { width: CONTENT_W - 38, lineBreak: false },
        )
      cursorY += bannerH + 14
    }

    // 5. Two-Column Metadata Cards
    const cardGap = 14
    const cardW = (CONTENT_W - cardGap) / 2
    const cardH = 136

    // Left Card: Customer Info
    doc.roundedRect(MARGIN, cursorY, cardW, cardH, 10).lineWidth(0.9).fillAndStroke('#f8fafc', '#e2e8f0')
    doc
      .font('Bold')
      .fontSize(7.6)
      .fillColor('#0e7490')
      .text('THÔNG TIN KHÁCH HÀNG', MARGIN + 15, cursorY + 13, { lineBreak: false })
    doc
      .moveTo(MARGIN + 15, cursorY + 27)
      .lineTo(MARGIN + cardW - 15, cursorY + 27)
      .lineWidth(0.75)
      .strokeColor('#e2e8f0')
      .stroke()
    const vatCompany = billingProfile?.companyName ? String(billingProfile.companyName).trim() : ''
    const vatTaxId = billingProfile?.taxId ? String(billingProfile.taxId).trim() : ''
    const vatAddress = billingProfile?.billingAddress ? String(billingProfile.billingAddress).trim() : ''
    const vatEmail = billingProfile?.billingEmail ? String(billingProfile.billingEmail).trim() : ''

    doc
      .font('Bold')
      .fontSize(10.8)
      .fillColor('#0f172a')
      .text(truncateText(vatCompany || fullName || email || 'Thành viên TDuyyMessage', 30), MARGIN + 15, cursorY + 35, {
        width: cardW - 30,
        lineBreak: false,
      })

    const leftRows = [
      ...(vatTaxId ? [{ label: 'Mã số thuế', value: truncateText(vatTaxId, 24), mono: true }] : []),
      { label: 'Email', value: truncateText(vatEmail || email || '—', 28) },
      ...(vatAddress
        ? [{ label: 'Địa chỉ', value: truncateText(vatAddress, 28) }]
        : phone
          ? [{ label: 'Số điện thoại', value: truncateText(phone, 24) }]
          : []),
      ...(!vatTaxId ? [{ label: 'Mã tài khoản', value: truncateText(userPublicId || '—', 24), mono: true }] : []),
    ].slice(0, 3)
    let rowY = cursorY + 57
    for (const row of leftRows) {
      doc.font('Regular').fontSize(7.8).fillColor('#64748b').text(row.label, MARGIN + 15, rowY, { lineBreak: false })
      doc
        .font(row.mono ? 'MonoBold' : 'Bold')
        .fontSize(row.mono ? 7.4 : 7.8)
        .fillColor('#334155')
        .text(row.value, MARGIN + 88, rowY, { width: cardW - 103, align: 'right', lineBreak: false })
      rowY += 21
    }

    // Right Card: Invoice Details
    const rightCardX = MARGIN + cardW + cardGap
    doc.roundedRect(rightCardX, cursorY, cardW, cardH, 10).lineWidth(0.9).fillAndStroke('#f8fafc', '#e2e8f0')
    doc
      .font('Bold')
      .fontSize(7.6)
      .fillColor('#0e7490')
      .text('CHI TIẾT HÓA ĐƠN', rightCardX + 15, cursorY + 13, { lineBreak: false })
    doc
      .moveTo(rightCardX + 15, cursorY + 27)
      .lineTo(rightCardX + cardW - 15, cursorY + 27)
      .lineWidth(0.75)
      .strokeColor('#e2e8f0')
      .stroke()

    const rightRows = [
      { label: 'Mã giao dịch', value: truncateText(rawTxId, 24), mono: true },
      { label: 'Loại giao dịch', value: truncateText(eventLabel, 26) },
      { label: 'Kênh thanh toán', value: truncateText(providerLabel, 26) },
      { label: 'Hiệu lực gói', value: truncateText(periodLabel, 26) },
    ]
    let rightRowY = cursorY + 37
    for (const row of rightRows) {
      doc.font('Regular').fontSize(7.8).fillColor('#64748b').text(row.label, rightCardX + 15, rightRowY, { lineBreak: false })
      doc
        .font(row.mono ? 'MonoBold' : 'Bold')
        .fontSize(row.mono ? 7.4 : 7.8)
        .fillColor('#0f172a')
        .text(row.value, rightCardX + 90, rightRowY, { width: cardW - 105, align: 'right', lineBreak: false })
      rightRowY += 22
    }

    cursorY += cardH + 18

    // 6. Itemized Table
    const tableHeaderH = 30
    const mainRowH = 58
    const hasDiscount = discountAmount > 0
    const discountRowH = hasDiscount ? 38 : 0
    const tableH = tableHeaderH + mainRowH + discountRowH

    doc.save()
    doc.roundedRect(MARGIN, cursorY, CONTENT_W, tableH, 10).clip()

    // Table Header
    doc.rect(MARGIN, cursorY, CONTENT_W, tableHeaderH).fill('#f1f5f9')
    doc.font('Bold').fontSize(7.5).fillColor('#475569')
    doc.text('DỊCH VỤ & MÔ TẢ', MARGIN + 15, cursorY + 11, { width: 245, lineBreak: false })
    doc.text('GÓI', MARGIN + 270, cursorY + 11, { width: 70, align: 'center', lineBreak: false })
    doc.text('CHU KỲ', MARGIN + 344, cursorY + 11, { width: 74, align: 'center', lineBreak: false })
    doc.text('THÀNH TIỀN', MARGIN + 422, cursorY + 11, { width: CONTENT_W - 437, align: 'right', lineBreak: false })

    // Main Service Row
    const mainRowY = cursorY + tableHeaderH
    doc.rect(MARGIN, mainRowY, CONTENT_W, mainRowH).fill('#ffffff')
    doc.moveTo(MARGIN, mainRowY).lineTo(MARGIN + CONTENT_W, mainRowY).lineWidth(0.8).strokeColor('#e2e8f0').stroke()

    doc
      .font('Bold')
      .fontSize(9.8)
      .fillColor('#0f172a')
      .text(`Gói dịch vụ TDuyyMessage ${planPalette.name}`, MARGIN + 15, mainRowY + 13, { width: 248, lineBreak: false })
    doc
      .font('Regular')
      .fontSize(8)
      .fillColor('#64748b')
      .text(`${eventLabel} · Chu kỳ ${cycleLabel.toLowerCase()}`, MARGIN + 15, mainRowY + 30, { width: 248 })

    // Plan Pill
    const planPillW = 46
    const planPillH = 20
    const planPillX = MARGIN + 270 + (70 - planPillW) / 2
    const planPillY = mainRowY + 19
    doc.roundedRect(planPillX, planPillY, planPillW, planPillH, 10).lineWidth(0.85).fillAndStroke(planPalette.bg, planPalette.border)
    doc
      .font('Bold')
      .fontSize(7.8)
      .fillColor(planPalette.text)
      .text(planPalette.badge, planPillX, planPillY + 5.5, { width: planPillW, align: 'center', lineBreak: false })

    // Cycle
    doc
      .font('Bold')
      .fontSize(8.5)
      .fillColor('#334155')
      .text(cycleLabel, MARGIN + 344, mainRowY + 24, { width: 74, align: 'center', lineBreak: false })

    // Line Amount
    doc
      .font('Bold')
      .fontSize(9.8)
      .fillColor('#0f172a')
      .text(formatMoney(originalAmount, currency), MARGIN + 422, mainRowY + 23, {
        width: CONTENT_W - 437,
        align: 'right',
        lineBreak: false,
      })

    // Discount Row
    if (hasDiscount) {
      const discY = mainRowY + mainRowH
      doc.rect(MARGIN, discY, CONTENT_W, discountRowH).fill('#f0fdf4')
      doc.moveTo(MARGIN, discY).lineTo(MARGIN + CONTENT_W, discY).lineWidth(0.8).strokeColor('#dcfce7').stroke()
      const promoLabel = transaction?.promotionName
        ? `Ưu đãi / Khuyến mãi: ${truncateText(transaction.promotionName, 44)}`
        : 'Ưu đãi / Khuyến mãi áp dụng'
      doc
        .font('Bold')
        .fontSize(8.4)
        .fillColor('#15803d')
        .text(promoLabel, MARGIN + 15, discY + 13.5, { width: 365, lineBreak: false })
      doc
        .font('Bold')
        .fontSize(9.2)
        .fillColor('#15803d')
        .text(`-${formatMoney(discountAmount, currency)}`, MARGIN + 410, discY + 13, {
          width: CONTENT_W - 425,
          align: 'right',
          lineBreak: false,
        })
    }

    doc.restore()
    doc.roundedRect(MARGIN, cursorY, CONTENT_W, tableH, 10).lineWidth(0.9).strokeColor('#e2e8f0').stroke()

    cursorY += tableH + 18

    // 7. Split Section: Optional Note (Left) + Totals Card (Right)
    const totalsW = 248
    const totalsX = MARGIN + CONTENT_W - totalsW
    const summaryRows = [
      { label: 'Tạm tính', value: formatMoney(originalAmount, currency) },
      ...(hasDiscount ? [{ label: 'Giảm giá', value: `-${formatMoney(discountAmount, currency)}`, accent: '#15803d' }] : []),
      { label: 'Thuế VAT (0%)', value: `${formatMoney(0, currency)} (Đã bao gồm)` },
    ]
    const totalsH = 18 + summaryRows.length * 22 + 12 + 44

    const noteText = typeof transaction?.note === 'string' ? transaction.note.trim() : ''
    if (noteText) {
      const noteW = CONTENT_W - totalsW - 14
      const noteH = Math.min(126, Math.max(76, totalsH))
      doc.roundedRect(MARGIN, cursorY, noteW, noteH, 10).lineWidth(0.9).fillAndStroke('#f8fafc', '#e2e8f0')
      doc
        .font('Bold')
        .fontSize(7.6)
        .fillColor('#0e7490')
        .text('GHI CHÚ GIAO DỊCH', MARGIN + 14, cursorY + 13, { lineBreak: false })
      doc
        .font('Regular')
        .fontSize(8.2)
        .fillColor('#334155')
        .text(truncateText(noteText, 220), MARGIN + 14, cursorY + 29, { width: noteW - 28, height: noteH - 40 })
    }

    doc.roundedRect(totalsX, cursorY, totalsW, totalsH, 10).lineWidth(0.9).fillAndStroke('#f8fafc', '#e2e8f0')
    let sumY = cursorY + 14
    for (const row of summaryRows) {
      doc.font('Regular').fontSize(8.4).fillColor('#64748b').text(row.label, totalsX + 14, sumY, { lineBreak: false })
      doc
        .font('Bold')
        .fontSize(8.6)
        .fillColor(row.accent || '#0f172a')
        .text(row.value, totalsX + 100, sumY, { width: totalsW - 114, align: 'right', lineBreak: false })
      sumY += 22
    }

    // Highlighted Total Paid Band
    const bandX = totalsX + 8
    const bandY = sumY + 4
    const bandW = totalsW - 16
    const bandH = 38
    doc.roundedRect(bandX, bandY, bandW, bandH, 8).lineWidth(0.95).fillAndStroke('#ecfeff', '#a5f3fc')
    doc
      .font('Bold')
      .fontSize(8.2)
      .fillColor('#0e7490')
      .text('TỔNG THANH TOÁN', bandX + 12, bandY + 14, { lineBreak: false })
    doc
      .font('Bold')
      .fontSize(13)
      .fillColor('#0f172a')
      .text(formatMoney(totalAmount, currency), bandX + 102, bandY + 11.5, {
        width: bandW - 114,
        align: 'right',
        lineBreak: false,
      })

    // 8. Verification Card + Micro-Footer anchored cleanly at bottom of A4 page
    const verifyY = PAGE_HEIGHT - 142
    const verifyH = 78
    doc.roundedRect(MARGIN, verifyY, CONTENT_W, verifyH, 10).lineWidth(0.9).fillAndStroke('#f8fafc', '#e2e8f0')

    const qrSize = 58
    const qrX = MARGIN + 12
    const qrY = verifyY + (verifyH - qrSize) / 2
    doc.roundedRect(qrX - 2, qrY - 2, qrSize + 4, qrSize + 4, 6).lineWidth(0.8).fillAndStroke('#ffffff', '#cbd5e1')
    if (qrBuffer) {
      doc.image(qrBuffer, qrX, qrY, { width: qrSize, height: qrSize })
    }

    const verifyTextX = qrX + qrSize + 16
    const verifyTextW = CONTENT_W - (qrSize + 44)
    doc
      .font('Bold')
      .fontSize(9)
      .fillColor('#0f172a')
      .text('Xác thực hóa đơn điện tử', verifyTextX, verifyY + 13, { width: verifyTextW, lineBreak: false })
    doc
      .font('Regular')
      .fontSize(7.8)
      .fillColor('#64748b')
      .text(
        'Quét mã QR để đối chiếu thông tin giao dịch. Biên lai được tạo tự động bởi hệ thống TDuyyMessage.',
        verifyTextX,
        verifyY + 29,
        { width: verifyTextW },
      )
    doc
      .font('MonoBold')
      .fontSize(7.2)
      .fillColor('#0e7490')
      .text(truncateText(`REF: ${rawTxId} · ${issuedDateTime}`, 68), verifyTextX, verifyY + 56, {
        width: verifyTextW,
        lineBreak: false,
      })

    // Bottom Micro-Footer
    const footerLineY = PAGE_HEIGHT - 48
    doc.moveTo(MARGIN, footerLineY).lineTo(MARGIN + CONTENT_W, footerLineY).lineWidth(0.8).strokeColor('#e2e8f0').stroke()
    doc
      .font('Regular')
      .fontSize(7.5)
      .fillColor('#64748b')
      .text(
        'Cảm ơn bạn đã tin dùng TDuyyMessage. Vui lòng lưu giữ tệp PDF này để đối chiếu khi cần.',
        MARGIN,
        footerLineY + 10,
        { width: CONTENT_W - 110, lineBreak: false },
      )
    doc
      .font('Bold')
      .fontSize(7.5)
      .fillColor('#64748b')
      .text('TDuyyMessage · Trang 1 / 1', MARGIN + CONTENT_W - 110, footerLineY + 10, {
        width: 110,
        align: 'right',
        lineBreak: false,
      })

    doc.end()
  })

  return {
    filename,
    content: buffer,
    contentType: 'application/pdf',
  }
}

module.exports = {
  buildInvoicePdfFilename,
  generateSubscriptionInvoicePdf,
}
