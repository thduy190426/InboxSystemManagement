import QRCode from 'qrcode'
import {
  buildInvoiceDocumentData,
  buildInvoicePdfFilename,
  buildSinglePageJpegPdf,
  type InvoiceCustomerInput,
  type InvoiceDocumentData,
  type InvoiceSubscriptionInput,
  type InvoiceTransactionInput,
} from '../../utils/invoicePdf'

const PAGE_WIDTH_PT = 595.28
const PAGE_HEIGHT_PT = 841.89
const RENDER_SCALE = 3 // ~216 DPI print-ready A4
const FONT_FAMILY = "'Inter', 'Plus Jakarta Sans', 'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif"
const MONO_FONT_FAMILY = "'JetBrains Mono', 'Cascadia Code', 'Consolas', monospace"

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text) return ''
  if (ctx.measureText(text).width <= maxWidth) return text
  const ellipsis = '…'
  let low = 0
  let high = text.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (ctx.measureText(text.slice(0, mid) + ellipsis).width <= maxWidth) {
      low = mid
    } else {
      high = mid - 1
    }
  }
  return `${text.slice(0, Math.max(1, low))}${ellipsis}`
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 3,
): string[] {
  const clean = String(text || '').trim().replace(/\s+/g, ' ')
  if (!clean) return []
  const words = clean.split(' ')
  const lines: string[] = []
  let current = ''

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]
    const candidate = current ? `${current} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
    } else {
      if (current) {
        lines.push(current)
        current = word
      } else {
        lines.push(truncateText(ctx, word, maxWidth))
        current = ''
      }
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].filter(Boolean).join(' ')
        if (rest) {
          lines.push(truncateText(ctx, rest, maxWidth))
        }
        return lines
      }
    }
  }
  if (current) lines.push(current)
  return lines.slice(0, maxLines)
}

function drawBrandEmblem(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const grad = ctx.createLinearGradient(x, y, x + size, y + size)
  grad.addColorStop(0, '#06b6d4')
  grad.addColorStop(1, '#0d9488')
  drawRoundedRect(ctx, x, y, size, size, size * 0.28)
  ctx.fillStyle = grad
  ctx.fill()

  // Crisp lightning bolt matching TDuyyMessage emblem
  ctx.save()
  ctx.translate(x + size * 0.5, y + size * 0.5)
  const s = size / 36
  ctx.beginPath()
  ctx.moveTo(2 * s, -10.5 * s)
  ctx.lineTo(-7.5 * s, 1 * s)
  ctx.lineTo(-0.5 * s, 1 * s)
  ctx.lineTo(-2 * s, 10.5 * s)
  ctx.lineTo(7.5 * s, -1 * s)
  ctx.lineTo(0.5 * s, -1 * s)
  ctx.closePath()
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.restore()
}

function getStatusColors(statusKey: InvoiceDocumentData['statusKey']) {
  if (statusKey === 'succeeded') {
    return { bg: 'rgba(16, 185, 129, 0.2)', border: '#10b981', text: '#6ee7b7', dot: '#34d399' }
  }
  if (statusKey === 'failed') {
    return { bg: 'rgba(239, 68, 68, 0.2)', border: '#ef4444', text: '#fca5a5', dot: '#f87171' }
  }
  if (statusKey === 'refunded') {
    return { bg: 'rgba(245, 158, 11, 0.2)', border: '#f59e0b', text: '#fcd34d', dot: '#fbbf24' }
  }
  return { bg: 'rgba(56, 189, 248, 0.2)', border: '#38bdf8', text: '#bae6fd', dot: '#38bdf8' }
}

function getPlanPillColors(tier: InvoiceDocumentData['planTier']) {
  if (tier === 'pro') {
    return { bg: '#fef3c7', border: '#f59e0b', text: '#b45309', label: 'PRO' }
  }
  if (tier === 'plus') {
    return { bg: '#cffafe', border: '#06b6d4', text: '#0e7490', label: 'PLUS' }
  }
  return { bg: '#f1f5f9', border: '#cbd5e1', text: '#475569', label: 'FREE' }
}

async function renderQrCanvas(payload: string): Promise<HTMLCanvasElement | null> {
  try {
    const qrCanvas = document.createElement('canvas')
    await QRCode.toCanvas(qrCanvas, payload, {
      width: 180,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
    return qrCanvas
  } catch {
    return null
  }
}

async function canvasToJpegBytes(canvas: HTMLCanvasElement, quality = 0.94): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', quality)
  })
  if (blob) {
    const buf = await blob.arrayBuffer()
    return new Uint8Array(buf)
  }
  const dataUrl = canvas.toDataURL('image/jpeg', quality)
  const base64 = dataUrl.split(',')[1] || ''
  const binary = window.atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

async function renderInvoiceCanvas(doc: InvoiceDocumentData): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => window.setTimeout(resolve, 400)),
    ])
  }

  const pixelWidth = Math.round(PAGE_WIDTH_PT * RENDER_SCALE)
  const pixelHeight = Math.round(PAGE_HEIGHT_PT * RENDER_SCALE)
  const canvas = document.createElement('canvas')
  canvas.width = pixelWidth
  canvas.height = pixelHeight

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Unable to initialize 2D canvas context')
  }

  ctx.scale(RENDER_SCALE, RENDER_SCALE)
  ctx.textBaseline = 'top'

  const margin = 36
  const contentW = PAGE_WIDTH_PT - margin * 2

  // 1. Clean crisp white A4 paper background
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, PAGE_WIDTH_PT, PAGE_HEIGHT_PT)

  // 2. Top brand gradient ribbon
  const topBarGrad = ctx.createLinearGradient(0, 0, PAGE_WIDTH_PT, 0)
  topBarGrad.addColorStop(0, '#06b6d4')
  topBarGrad.addColorStop(0.55, '#0e94a8')
  topBarGrad.addColorStop(1, '#14b8a6')
  ctx.fillStyle = topBarGrad
  ctx.fillRect(0, 0, PAGE_WIDTH_PT, 6)

  // 3. Executive Dark-Slate Brand Header Card
  const headerX = margin
  const headerY = 26
  const headerH = 114

  const headerGrad = ctx.createLinearGradient(headerX, headerY, headerX + contentW, headerY + headerH)
  headerGrad.addColorStop(0, '#0b1623')
  headerGrad.addColorStop(0.65, '#0f2233')
  headerGrad.addColorStop(1, '#123142')
  drawRoundedRect(ctx, headerX, headerY, contentW, headerH, 14)
  ctx.fillStyle = headerGrad
  ctx.fill()

  // Subtle decorative teal glow orb clipped inside header
  ctx.save()
  drawRoundedRect(ctx, headerX, headerY, contentW, headerH, 14)
  ctx.clip()
  const glow = ctx.createRadialGradient(
    headerX + contentW - 50,
    headerY + 14,
    8,
    headerX + contentW - 50,
    headerY + 14,
    170,
  )
  glow.addColorStop(0, 'rgba(20, 184, 166, 0.24)')
  glow.addColorStop(1, 'rgba(20, 184, 166, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(headerX, headerY, contentW, headerH)
  ctx.restore()

  drawRoundedRect(ctx, headerX, headerY, contentW, headerH, 14)
  ctx.strokeStyle = '#1e3a4c'
  ctx.lineWidth = 1
  ctx.stroke()

  // Header Left: Brand emblem + Wordmark + Subtitle
  drawBrandEmblem(ctx, headerX + 22, headerY + 24, 38)
  ctx.fillStyle = '#ffffff'
  ctx.font = `700 19px ${FONT_FAMILY}`
  ctx.textAlign = 'left'
  ctx.fillText(doc.brandName, headerX + 72, headerY + 24)

  ctx.fillStyle = '#94a3b8'
  ctx.font = `500 8.5px ${FONT_FAMILY}`
  ctx.fillText(truncateText(ctx, doc.brandSubtitle, 235), headerX + 72, headerY + 49)

  // Header Left bottom: Issued date chip
  ctx.fillStyle = '#cbd5e1'
  ctx.font = `500 8.5px ${FONT_FAMILY}`
  ctx.fillText(`${doc.labels.issuedAt}: ${doc.issuedDateTimeFormatted}`, headerX + 22, headerY + 84)

  // Header Right: Document Title + Invoice Number + Status Pill
  const headerRightX = headerX + contentW - 22
  ctx.textAlign = 'right'
  ctx.fillStyle = '#f8fafc'
  ctx.font = `700 14.5px ${FONT_FAMILY}`
  ctx.fillText(doc.documentTitle, headerRightX, headerY + 23)

  ctx.fillStyle = '#38bdf8'
  ctx.font = `600 9.5px ${MONO_FONT_FAMILY}`
  ctx.fillText(`#${doc.invoiceNumber}`, headerRightX, headerY + 45)

  // Status Pill
  const statusPalette = getStatusColors(doc.statusKey)
  ctx.font = `700 8.5px ${FONT_FAMILY}`
  const statusTextW = ctx.measureText(doc.statusLabel).width
  const pillW = statusTextW + 26
  const pillH = 21
  const pillX = headerRightX - pillW
  const pillY = headerY + 72
  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 10.5)
  ctx.fillStyle = statusPalette.bg
  ctx.fill()
  ctx.strokeStyle = statusPalette.border
  ctx.lineWidth = 0.85
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(pillX + 10, pillY + pillH / 2, 2.6, 0, Math.PI * 2)
  ctx.fillStyle = statusPalette.dot
  ctx.fill()

  ctx.textAlign = 'left'
  ctx.fillStyle = statusPalette.text
  ctx.fillText(doc.statusLabel, pillX + 17, pillY + 6.2)

  let cursorY = headerY + headerH + 14

  // 4. Optional Sandbox Banner
  if (doc.isSandbox) {
    const bannerH = 28
    drawRoundedRect(ctx, margin, cursorY, contentW, bannerH, 8)
    ctx.fillStyle = '#f0f9ff'
    ctx.fill()
    ctx.strokeStyle = '#bae6fd'
    ctx.lineWidth = 0.9
    ctx.stroke()

    // Info icon circle
    ctx.beginPath()
    ctx.arc(margin + 15, cursorY + bannerH / 2, 5.5, 0, Math.PI * 2)
    ctx.strokeStyle = '#0284c7'
    ctx.lineWidth = 1.1
    ctx.stroke()
    ctx.fillStyle = '#0284c7'
    ctx.font = `700 7.5px ${FONT_FAMILY}`
    ctx.textAlign = 'center'
    ctx.fillText('i', margin + 15, cursorY + bannerH / 2 - 4)

    ctx.textAlign = 'left'
    ctx.fillStyle = '#0369a1'
    ctx.font = `500 8.3px ${FONT_FAMILY}`
    ctx.fillText(truncateText(ctx, doc.sandboxNotice, contentW - 38), margin + 27, cursorY + 9.5)
    cursorY += bannerH + 14
  }

  // 5. Two-Column Metadata Cards (Customer + Invoice Details)
  const cardGap = 14
  const cardW = (contentW - cardGap) / 2
  const cardH = 132

  // Left card: Billed To
  drawRoundedRect(ctx, margin, cursorY, cardW, cardH, 10)
  ctx.fillStyle = '#f8fafc'
  ctx.fill()
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 0.9
  ctx.stroke()

  ctx.textAlign = 'left'
  ctx.fillStyle = '#0e7490'
  ctx.font = `700 7.8px ${FONT_FAMILY}`
  ctx.fillText(doc.labels.billedTo, margin + 15, cursorY + 13)

  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 0.75
  ctx.beginPath()
  ctx.moveTo(margin + 15, cursorY + 27)
  ctx.lineTo(margin + cardW - 15, cursorY + 27)
  ctx.stroke()

  ctx.fillStyle = '#0f172a'
  ctx.font = `700 11.5px ${FONT_FAMILY}`
  ctx.fillText(truncateText(ctx, doc.customer.name, cardW - 30), margin + 15, cursorY + 36)

  let leftRowY = cursorY + 56
  const leftMetaRows: Array<{ label: string; value: string; mono?: boolean; accent?: boolean }> = [
    { label: doc.labels.customerEmail, value: doc.customer.email },
    ...(doc.customer.handle ? [{ label: doc.labels.customerHandle, value: doc.customer.handle, accent: true }] : []),
    { label: doc.labels.customerId, value: doc.customer.accountId, mono: true },
  ]
  for (const row of leftMetaRows) {
    ctx.textAlign = 'left'
    ctx.fillStyle = '#64748b'
    ctx.font = `500 8.2px ${FONT_FAMILY}`
    ctx.fillText(row.label, margin + 15, leftRowY)

    ctx.textAlign = 'right'
    ctx.fillStyle = row.accent ? '#0891b2' : '#334155'
    ctx.font = row.mono ? `600 7.8px ${MONO_FONT_FAMILY}` : `600 8.3px ${FONT_FAMILY}`
    ctx.fillText(truncateText(ctx, row.value, cardW - 104), margin + cardW - 15, leftRowY)
    leftRowY += 20
  }

  // Right card: Invoice Details
  const rightCardX = margin + cardW + cardGap
  drawRoundedRect(ctx, rightCardX, cursorY, cardW, cardH, 10)
  ctx.fillStyle = '#f8fafc'
  ctx.fill()
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 0.9
  ctx.stroke()

  ctx.textAlign = 'left'
  ctx.fillStyle = '#0e7490'
  ctx.font = `700 7.8px ${FONT_FAMILY}`
  ctx.fillText(doc.labels.invoiceDetails, rightCardX + 15, cursorY + 13)

  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 0.75
  ctx.beginPath()
  ctx.moveTo(rightCardX + 15, cursorY + 27)
  ctx.lineTo(rightCardX + cardW - 15, cursorY + 27)
  ctx.stroke()

  const rightMetaRows: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: doc.labels.invoiceId, value: doc.rawTransactionId, mono: true },
    { label: doc.labels.issuedAt, value: doc.issuedDateTimeFormatted },
    { label: doc.labels.paymentMethod, value: doc.providerLabel },
    { label: doc.labels.validityPeriod, value: doc.periodRangeLabel },
  ]
  let rightRowY = cursorY + 37
  for (const row of rightMetaRows) {
    ctx.textAlign = 'left'
    ctx.fillStyle = '#64748b'
    ctx.font = `500 8.2px ${FONT_FAMILY}`
    ctx.fillText(row.label, rightCardX + 15, rightRowY)

    ctx.textAlign = 'right'
    ctx.fillStyle = '#0f172a'
    ctx.font = row.mono ? `600 7.8px ${MONO_FONT_FAMILY}` : `600 8.3px ${FONT_FAMILY}`
    ctx.fillText(truncateText(ctx, row.value, cardW - 108), rightCardX + cardW - 15, rightRowY)
    rightRowY += 22
  }

  cursorY += cardH + 18

  // 6. Itemized Billing Table
  const tableHeaderH = 30
  const mainRowH = 58
  const hasDiscount = doc.discountAmount > 0
  const discountRowH = hasDiscount ? 40 : 0
  const tableTotalH = tableHeaderH + mainRowH + discountRowH

  ctx.save()
  drawRoundedRect(ctx, margin, cursorY, contentW, tableTotalH, 10)
  ctx.clip()

  // Table Header Bar
  ctx.fillStyle = '#f1f5f9'
  ctx.fillRect(margin, cursorY, contentW, tableHeaderH)

  const colServiceX = margin + 15
  const colPlanCenterX = margin + 305
  const colCycleCenterX = margin + 382
  const colAmountRightX = margin + contentW - 15

  ctx.fillStyle = '#475569'
  ctx.font = `700 7.6px ${FONT_FAMILY}`
  ctx.textAlign = 'left'
  ctx.fillText(doc.labels.colService, colServiceX, cursorY + 11)
  ctx.textAlign = 'center'
  ctx.fillText(doc.labels.colPlan, colPlanCenterX, cursorY + 11)
  ctx.fillText(doc.labels.colCycle, colCycleCenterX, cursorY + 11)
  ctx.textAlign = 'right'
  ctx.fillText(doc.labels.colAmount, colAmountRightX, cursorY + 11)

  // Main Service Row
  const mainRowY = cursorY + tableHeaderH
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(margin, mainRowY, contentW, mainRowH)

  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 0.8
  ctx.beginPath()
  ctx.moveTo(margin, mainRowY)
  ctx.lineTo(margin + contentW, mainRowY)
  ctx.stroke()

  ctx.textAlign = 'left'
  ctx.fillStyle = '#0f172a'
  ctx.font = `700 10.2px ${FONT_FAMILY}`
  ctx.fillText(truncateText(ctx, doc.lineItemTitle, 248), colServiceX, mainRowY + 13)

  ctx.fillStyle = '#64748b'
  ctx.font = `400 8.4px ${FONT_FAMILY}`
  const descLines = wrapTextLines(ctx, doc.lineItemDescription, 248, 2)
  descLines.forEach((line, idx) => {
    ctx.fillText(line, colServiceX, mainRowY + 30 + idx * 12)
  })

  // Plan Badge Pill
  const planPill = getPlanPillColors(doc.planTier)
  const planPillW = 46
  const planPillH = 20
  drawRoundedRect(ctx, colPlanCenterX - planPillW / 2, mainRowY + 19, planPillW, planPillH, 10)
  ctx.fillStyle = planPill.bg
  ctx.fill()
  ctx.strokeStyle = planPill.border
  ctx.lineWidth = 0.85
  ctx.stroke()

  ctx.textAlign = 'center'
  ctx.fillStyle = planPill.text
  ctx.font = `700 8px ${FONT_FAMILY}`
  ctx.fillText(planPill.label, colPlanCenterX, mainRowY + 25.2)

  // Cycle
  ctx.fillStyle = '#334155'
  ctx.font = `600 9px ${FONT_FAMILY}`
  ctx.fillText(doc.cycleLabel, colCycleCenterX, mainRowY + 24)

  // Original / Line Amount
  ctx.textAlign = 'right'
  ctx.fillStyle = '#0f172a'
  ctx.font = `700 10.5px ${FONT_FAMILY}`
  ctx.fillText(doc.originalAmountFormatted, colAmountRightX, mainRowY + 23)

  // Optional Discount Row
  if (hasDiscount) {
    const discRowY = mainRowY + mainRowH
    ctx.fillStyle = '#f0fdf4'
    ctx.fillRect(margin, discRowY, contentW, discountRowH)

    ctx.strokeStyle = '#dcfce7'
    ctx.lineWidth = 0.8
    ctx.beginPath()
    ctx.moveTo(margin, discRowY)
    ctx.lineTo(margin + contentW, discRowY)
    ctx.stroke()

    ctx.textAlign = 'left'
    ctx.fillStyle = '#15803d'
    ctx.font = `600 9px ${FONT_FAMILY}`
    const promoText = doc.promotionName
      ? `${doc.labels.discountRowLabel}: ${doc.promotionName}`
      : doc.labels.discountRowLabel
    ctx.fillText(truncateText(ctx, promoText, 355), colServiceX, discRowY + 14.5)

    ctx.textAlign = 'right'
    ctx.fillStyle = '#15803d'
    ctx.font = `700 9.8px ${FONT_FAMILY}`
    ctx.fillText(doc.discountAmountFormatted, colAmountRightX, discRowY + 14)
  }

  ctx.restore()

  // Outer table border
  drawRoundedRect(ctx, margin, cursorY, contentW, tableTotalH, 10)
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 0.9
  ctx.stroke()

  cursorY += tableTotalH + 18

  // 7. Bottom Split: Left Transaction Note (optional) + Right Totals Summary Card
  const totalsW = 246
  const totalsX = margin + contentW - totalsW
  const summaryRows: Array<{ label: string; value: string; accent?: string }> = [
    { label: doc.labels.subtotal, value: doc.originalAmountFormatted },
    ...(hasDiscount
      ? [{ label: doc.labels.discount, value: doc.discountAmountFormatted, accent: '#15803d' }]
      : []),
    { label: doc.labels.vat, value: `${doc.vatAmountFormatted} (${doc.labels.vatIncludedNote})` },
  ]
  const totalsH = 18 + summaryRows.length * 22 + 12 + 44

  // Note Card (Left column, if transaction has a note)
  if (doc.note) {
    const noteW = contentW - totalsW - 14
    ctx.font = `400 8.5px ${FONT_FAMILY}`
    const noteLines = wrapTextLines(ctx, doc.note, noteW - 28, 5)
    const noteH = Math.max(76, 36 + noteLines.length * 13)
    drawRoundedRect(ctx, margin, cursorY, noteW, noteH, 10)
    ctx.fillStyle = '#f8fafc'
    ctx.fill()
    ctx.strokeStyle = '#e2e8f0'
    ctx.lineWidth = 0.9
    ctx.stroke()

    ctx.textAlign = 'left'
    ctx.fillStyle = '#0e7490'
    ctx.font = `700 7.8px ${FONT_FAMILY}`
    ctx.fillText(doc.labels.noteTitle.toUpperCase(), margin + 14, cursorY + 13)

    ctx.fillStyle = '#334155'
    ctx.font = `400 8.5px ${FONT_FAMILY}`
    noteLines.forEach((line, idx) => {
      ctx.fillText(line, margin + 14, cursorY + 30 + idx * 13)
    })
  }

  // Totals Card (Right column)
  drawRoundedRect(ctx, totalsX, cursorY, totalsW, totalsH, 10)
  ctx.fillStyle = '#f8fafc'
  ctx.fill()
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 0.9
  ctx.stroke()

  let sumY = cursorY + 14
  for (const row of summaryRows) {
    ctx.textAlign = 'left'
    ctx.fillStyle = '#64748b'
    ctx.font = `500 8.8px ${FONT_FAMILY}`
    ctx.fillText(row.label, totalsX + 14, sumY)

    ctx.textAlign = 'right'
    ctx.fillStyle = row.accent || '#0f172a'
    ctx.font = `600 9px ${FONT_FAMILY}`
    ctx.fillText(row.value, totalsX + totalsW - 14, sumY)
    sumY += 22
  }

  // Highlighted Total Band
  const bandX = totalsX + 8
  const bandY = sumY + 4
  const bandW = totalsW - 16
  const bandH = 38
  drawRoundedRect(ctx, bandX, bandY, bandW, bandH, 8)
  ctx.fillStyle = '#ecfeff'
  ctx.fill()
  ctx.strokeStyle = '#a5f3fc'
  ctx.lineWidth = 0.95
  ctx.stroke()

  ctx.textAlign = 'left'
  ctx.fillStyle = '#0e7490'
  ctx.font = `700 8.6px ${FONT_FAMILY}`
  ctx.fillText(doc.labels.totalPaid, bandX + 12, bandY + 14)

  ctx.textAlign = 'right'
  ctx.fillStyle = '#0f172a'
  ctx.font = `800 14px ${FONT_FAMILY}`
  ctx.fillText(doc.totalAmountFormatted, bandX + bandW - 12, bandY + 11)

  // 8. Verification Card + Footer anchored cleanly at bottom of A4 page
  const verifyY = PAGE_HEIGHT_PT - 142
  const verifyH = 78

  drawRoundedRect(ctx, margin, verifyY, contentW, verifyH, 10)
  ctx.fillStyle = '#f8fafc'
  ctx.fill()
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 0.9
  ctx.stroke()

  const qrCanvas = await renderQrCanvas(doc.qrPayload)
  const qrSize = 58
  const qrX = margin + 12
  const qrY = verifyY + (verifyH - qrSize) / 2
  drawRoundedRect(ctx, qrX - 2, qrY - 2, qrSize + 4, qrSize + 4, 6)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.strokeStyle = '#cbd5e1'
  ctx.lineWidth = 0.8
  ctx.stroke()

  if (qrCanvas) {
    ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize)
  }

  const verifyTextX = qrX + qrSize + 16
  const verifyTextW = contentW - (qrSize + 44)
  ctx.textAlign = 'left'
  ctx.fillStyle = '#0f172a'
  ctx.font = `700 9.4px ${FONT_FAMILY}`
  ctx.fillText(doc.labels.verificationTitle, verifyTextX, verifyY + 13)

  ctx.fillStyle = '#64748b'
  ctx.font = `400 8.1px ${FONT_FAMILY}`
  const verifyLines = wrapTextLines(ctx, doc.labels.verificationDesc, verifyTextW, 2)
  verifyLines.forEach((line, idx) => {
    ctx.fillText(line, verifyTextX, verifyY + 29 + idx * 12)
  })

  ctx.fillStyle = '#0e7490'
  ctx.font = `600 7.5px ${MONO_FONT_FAMILY}`
  ctx.fillText(
    truncateText(ctx, `REF: ${doc.rawTransactionId} · ${doc.issuedDateTimeFormatted}`, verifyTextW),
    verifyTextX,
    verifyY + 57,
  )

  // Bottom Micro-Footer
  const footerLineY = PAGE_HEIGHT_PT - 48
  ctx.strokeStyle = '#e2e8f0'
  ctx.lineWidth = 0.8
  ctx.beginPath()
  ctx.moveTo(margin, footerLineY)
  ctx.lineTo(margin + contentW, footerLineY)
  ctx.stroke()

  ctx.textAlign = 'left'
  ctx.fillStyle = '#64748b'
  ctx.font = `400 7.8px ${FONT_FAMILY}`
  ctx.fillText(truncateText(ctx, doc.labels.footerDisclaimer, contentW - 110), margin, footerLineY + 10)

  ctx.textAlign = 'right'
  ctx.fillStyle = '#64748b'
  ctx.font = `600 7.8px ${FONT_FAMILY}`
  ctx.fillText(`${doc.brandName} · ${doc.labels.pageLabel}`, margin + contentW, footerLineY + 10)

  return canvas
}

export async function downloadSubscriptionInvoicePdf(params: {
  transaction: InvoiceTransactionInput
  customer?: InvoiceCustomerInput | null
  subscription?: InvoiceSubscriptionInput | null
  planDisplayName?: string | null
  language?: string | null
}): Promise<string> {
  const doc = buildInvoiceDocumentData(params)
  const canvas = await renderInvoiceCanvas(doc)
  const jpegBytes = await canvasToJpegBytes(canvas, 0.94)
  const pdfBytes = buildSinglePageJpegPdf({
    jpegBytes,
    pixelWidth: canvas.width,
    pixelHeight: canvas.height,
    pageWidthPt: PAGE_WIDTH_PT,
    pageHeightPt: PAGE_HEIGHT_PT,
    metadata: {
      title: `${doc.brandName} ${doc.documentTitle} ${doc.invoiceNumber}`,
      author: doc.brandName,
      subject: `${doc.lineItemTitle} (${doc.cycleLabel})`,
      creator: `${doc.brandName} Billing System`,
      creationDate: params.transaction.createdAt ? new Date(params.transaction.createdAt) : new Date(),
    },
  })

  const filename = buildInvoicePdfFilename(params.transaction.id, params.transaction.createdAt)
  const blob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  return filename
}
