const SUBSCRIPTION_RENEWAL_FAILURE_REASONS = Object.freeze({
  insufficient_funds: Object.freeze({
    code: 'insufficient_funds',
    badgeLabel: 'Không đủ số dư',
    title: 'Số dư không đủ để thanh toán gia hạn',
    description:
      'Thẻ hoặc ví điện tử liên kết không đủ số dư khả dụng để hoàn tất khoản thanh toán cho kỳ gia hạn này.',
    steps: Object.freeze([
      'Nạp thêm tiền vào thẻ hoặc ví điện tử đang liên kết.',
      'Hoặc chọn một phương thức thanh toán khác trong trang Hóa đơn & Thanh toán.',
      'Thực hiện thanh toán lại trước khi hết thời gian giữ quyền lợi.',
    ]),
    ctaLabel: 'Thanh toán lại ngay',
  }),
  no_payment_method: Object.freeze({
    code: 'no_payment_method',
    badgeLabel: 'Chưa có thẻ',
    title: 'Chưa có phương thức thanh toán mặc định',
    description:
      'Tài khoản của bạn chưa liên kết thẻ ngân hàng hoặc ví điện tử hợp lệ để hệ thống thực hiện gia hạn.',
    steps: Object.freeze([
      'Mở trang Hóa đơn & Thanh toán để thêm thẻ hoặc ví điện tử.',
      'Đặt phương thức mới làm mặc định nếu bạn muốn tự động gia hạn.',
      'Hoàn tất thanh toán cho kỳ hiện tại để tránh gián đoạn quyền lợi.',
    ]),
    ctaLabel: 'Thêm phương thức thanh toán',
  }),
  card_expired: Object.freeze({
    code: 'card_expired',
    badgeLabel: 'Thẻ hết hạn',
    title: 'Thẻ thanh toán đã hết hạn sử dụng',
    description:
      'Thẻ thanh toán đang lưu trên hệ thống đã quá thời hạn hiệu lực nên giao dịch gia hạn không thể thực hiện.',
    steps: Object.freeze([
      'Cập nhật ngày hết hạn của thẻ hoặc thêm thẻ thanh toán mới.',
      'Kiểm tra lại thông tin thẻ mặc định cho các kỳ gia hạn tiếp theo.',
      'Thanh toán lại để duy trì liên tục quyền lợi gói đăng ký.',
    ]),
    ctaLabel: 'Cập nhật thẻ thanh toán',
  }),
  card_declined: Object.freeze({
    code: 'card_declined',
    badgeLabel: 'Bị từ chối',
    title: 'Ngân hàng hoặc cổng thanh toán từ chối giao dịch',
    description:
      'Giao dịch gia hạn đã bị ngân hàng phát hành hoặc cổng thanh toán từ chối (có thể do vượt hạn mức hoặc khóa thanh toán trực tuyến).',
    steps: Object.freeze([
      'Kiểm tra hạn mức giao dịch và trạng thái mở thanh toán online trên ứng dụng ngân hàng.',
      'Liên hệ ngân hàng phát hành thẻ nếu không rõ nguyên nhân từ chối.',
      'Hoặc thử gia hạn bằng thẻ/ví điện tử khác.',
    ]),
    ctaLabel: 'Đổi phương thức & thử lại',
  }),
  authentication_required: Object.freeze({
    code: 'authentication_required',
    badgeLabel: 'Cần xác thực',
    title: 'Giao dịch cần xác thực bảo mật (3DS / OTP)',
    description:
      'Ngân hàng yêu cầu bạn xác nhận trực tiếp (OTP hoặc 3D Secure) để phê duyệt khoản thanh toán gia hạn này.',
    steps: Object.freeze([
      'Mở trang thanh toán từ nút bên dưới.',
      'Hoàn tất bước xác thực OTP / 3D Secure theo hướng dẫn của ngân hàng.',
      'Sau khi xác nhận, gói đăng ký của bạn sẽ được gia hạn ngay lập tức.',
    ]),
    ctaLabel: 'Xác thực & hoàn tất thanh toán',
  }),
  gateway_error: Object.freeze({
    code: 'gateway_error',
    badgeLabel: 'Lỗi cổng thanh toán',
    title: 'Tạm thời không thể kết nối tới cổng thanh toán',
    description:
      'Quá trình xử lý gia hạn bị gián đoạn do sự cố tạm thời từ cổng thanh toán. Tài khoản của bạn chưa bị trừ tiền.',
    steps: Object.freeze([
      'Chờ vài phút rồi nhấn thanh toán lại từ trang Hóa đơn & Thanh toán.',
      'Nếu sự cố tiếp diễn, hãy thử một cổng thanh toán khác.',
      'Liên hệ Trung tâm Hỗ trợ nếu bạn cần kiểm tra thêm.',
    ]),
    ctaLabel: 'Thử thanh toán lại',
  }),
  unknown: Object.freeze({
    code: 'unknown',
    badgeLabel: 'Thanh toán lỗi',
    title: 'Không thể hoàn tất giao dịch gia hạn',
    description:
      'Hệ thống không thể xử lý khoản thanh toán cho kỳ gia hạn này. Tài khoản của bạn chưa bị trừ tiền cho giao dịch thất bại.',
    steps: Object.freeze([
      'Kiểm tra lại phương thức thanh toán và số dư khả dụng.',
      'Mở trang Hóa đơn & Thanh toán để thực hiện gia hạn lại.',
      'Liên hệ đội ngũ hỗ trợ nếu cần tra soát giao dịch.',
    ]),
    ctaLabel: 'Kiểm tra & thanh toán lại',
  }),
});

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeActionUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

function resolveRenewalFailureMeta(reasonCode, customDetail = '') {
  const normalized = String(reasonCode || 'unknown').trim().toLowerCase();
  const base = SUBSCRIPTION_RENEWAL_FAILURE_REASONS[normalized] || SUBSCRIPTION_RENEWAL_FAILURE_REASONS.unknown;
  const detail = typeof customDetail === 'string' ? customDetail.trim() : '';
  return {
    ...base,
    detail,
  };
}

function renderKeyValueRows(rows) {
  return rows
    .filter((row) => row && row.value !== undefined && row.value !== null && String(row.value).trim() !== '')
    .map(
      (row, idx) => `
        <tr>
          <td class="email-muted" style="padding:9px 0;color:#64748b;font-size:13px;line-height:19px;${idx > 0 ? 'border-top:1px solid #eef2f7;' : ''}width:44%;vertical-align:top;">
            ${escapeHtml(row.label)}
          </td>
          <td class="${row.highlight ? 'email-value-strong' : 'email-value'}" style="padding:9px 0;color:${row.valueColor || '#0f172a'};font-size:${row.highlight ? '14.5px' : '13px'};font-weight:${row.highlight ? '700' : '600'};line-height:19px;${idx > 0 ? 'border-top:1px solid #eef2f7;' : ''}text-align:right;vertical-align:top;word-break:break-word;">
            ${escapeHtml(row.value)}
          </td>
        </tr>
      `,
    )
    .join('');
}

function renderBaseEmailShell({
  pageTitle,
  topBarGradient,
  kickerText,
  headingText,
  badgeText,
  badgeBg,
  badgeBorder,
  badgeColor,
  bodyHtml,
  footerText,
}) {
  return `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <meta name="color-scheme" content="light dark">
      <meta name="supported-color-schemes" content="light dark">
      <title>${escapeHtml(pageTitle)}</title>
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
      <style>
        * { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif !important; }
        @media (prefers-color-scheme: dark) {
          .email-bg { background-color: #0b0f19 !important; }
          .email-card { background-color: #161b26 !important; border-color: #262e3d !important; }
          .email-heading { color: #f8fafc !important; }
          .email-text { color: #cbd5e1 !important; }
          .email-muted { color: #94a3b8 !important; }
          .email-value { color: #f1f5f9 !important; }
          .email-value-strong { color: #34d399 !important; }
          .email-section { background-color: #1e2534 !important; border-color: #2d374a !important; }
          .email-section td { border-top-color: #2d374a !important; }
          .email-alert-success { background-color: rgba(16, 185, 129, 0.14) !important; border-color: rgba(52, 211, 153, 0.35) !important; color: #a7f3d0 !important; }
          .email-alert-danger { background-color: rgba(239, 68, 68, 0.14) !important; border-color: rgba(248, 113, 113, 0.38) !important; color: #fecaca !important; }
          .email-alert-warn { background-color: rgba(245, 158, 11, 0.14) !important; border-color: rgba(251, 191, 36, 0.38) !important; color: #fde68a !important; }
          .email-alert-info { background-color: rgba(59, 130, 246, 0.14) !important; border-color: rgba(96, 165, 250, 0.35) !important; color: #bfdbfe !important; }
          .divider { border-color: #262e3d !important; }
        }
        @media screen and (max-width: 600px) {
          .container { width: 100% !important; }
          .card-padding { padding: 24px 18px !important; }
          .header-stack { display: block !important; width: 100% !important; text-align: left !important; padding-top: 10px !important; }
        }
      </style>
    </head>
    <body class="email-bg" style="margin:0;padding:0;background-color:#f1f5f9;-webkit-font-smoothing:antialiased;width:100%!important;">
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-bg" style="background-color:#f1f5f9;padding:36px 14px;">
        <tr>
          <td align="center">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="container" style="max-width:560px;">
              <tr>
                <td class="email-card" style="background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 8px 28px rgba(15,23,42,0.08);">
                  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                    <tr>
                      <td style="height:5px;background:${topBarGradient};font-size:0;line-height:5px;">&nbsp;</td>
                    </tr>
                    <tr>
                      <td class="card-padding" style="padding:32px 28px 24px 28px;">
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:20px;">
                          <tr>
                            <td style="vertical-align:top;">
                              <div style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#0f9f8e;">
                                ${escapeHtml(kickerText)}
                              </div>
                              <h1 class="email-heading" style="margin:6px 0 0 0;color:#0f172a;font-size:21px;font-weight:700;line-height:28px;">
                                ${escapeHtml(headingText)}
                              </h1>
                            </td>
                            <td align="right" class="header-stack" style="vertical-align:top;padding-left:10px;">
                              <span style="display:inline-block;padding:5px 11px;border-radius:999px;background-color:${badgeBg};border:1px solid ${badgeBorder};color:${badgeColor};font-size:11.5px;font-weight:700;white-space:nowrap;">
                                ${escapeHtml(badgeText)}
                              </span>
                            </td>
                          </tr>
                        </table>
                        ${bodyHtml}
                      </td>
                    </tr>
                    <tr>
                      <td style="padding:0 28px 24px 28px;">
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="divider" style="border-top:1px solid #eef2f7;">
                          <tr>
                            <td style="padding-top:16px;text-align:center;">
                              <p class="email-muted" style="margin:0 0 4px 0;color:#94a3b8;font-size:12px;line-height:18px;">
                                ${escapeHtml(footerText)}
                              </p>
                              <p class="email-muted" style="margin:0;color:#94a3b8;font-size:11.5px;line-height:16px;">
                                © 2026 Inbox System. All rights reserved.
                              </p>
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

function buildSubscriptionRenewalSuccessEmailHtml({
  fullName,
  email,
  renewalMode = 'auto',
  planName,
  billingCycleLabel,
  invoiceId,
  periodStart,
  periodEnd,
  nextBillingDate,
  paymentMethodLabel,
  originalAmountFormatted,
  discountAmountFormatted,
  promotionName,
  totalAmountFormatted,
  isSandbox = false,
  invoiceFilename,
  billingUrl,
}) {
  const isAuto = String(renewalMode || 'auto').toLowerCase() === 'auto';
  const safeBillingUrl = safeActionUrl(billingUrl);
  const headingText = isAuto
    ? `Tự động gia hạn gói ${planName || ''} thành công`
    : `Gia hạn gói ${planName || ''} thành công`;
  const badgeText = isAuto ? 'Tự động gia hạn thành công' : 'Gia hạn thành công';
  const introText = isAuto
    ? `Hệ thống đã tự động gia hạn thành công gói <strong>${escapeHtml(planName || '')}</strong> của bạn. Toàn bộ quyền lợi tiếp tục hoạt động liên tục mà không bị gián đoạn.`
    : `Cảm ơn bạn đã gia hạn thành công gói <strong>${escapeHtml(planName || '')}</strong>. Toàn bộ quyền lợi đã được cộng nối tiếp cho chu kỳ mới.`;

  const detailRows = [
    { label: 'Tài khoản', value: email || '—' },
    invoiceId ? { label: 'Mã giao dịch', value: invoiceId } : null,
    { label: 'Gói đăng ký', value: planName || '—' },
    { label: 'Chu kỳ thanh toán', value: billingCycleLabel || '—' },
    { label: 'Hình thức', value: isAuto ? 'Tự động gia hạn' : 'Gia hạn thủ công' },
    paymentMethodLabel ? { label: 'Phương thức thanh toán', value: paymentMethodLabel } : null,
    periodStart && periodEnd ? { label: 'Thời hạn hiệu lực mới', value: `${periodStart} – ${periodEnd}` } : null,
    periodEnd && !periodStart ? { label: 'Hiệu lực đến hết ngày', value: periodEnd } : null,
    isAuto && nextBillingDate ? { label: 'Kỳ gia hạn tiếp theo', value: nextBillingDate } : null,
    discountAmountFormatted && originalAmountFormatted
      ? { label: 'Giá gốc', value: originalAmountFormatted }
      : null,
    discountAmountFormatted
      ? {
          label: promotionName ? `Ưu đãi (${promotionName})` : 'Giảm giá',
          value: `-${discountAmountFormatted}`,
          valueColor: '#059669',
        }
      : null,
    {
      label: 'Tổng thanh toán',
      value: totalAmountFormatted || '—',
      highlight: true,
      valueColor: '#047857',
    },
  ];

  const bodyHtml = `
    <p class="email-text" style="margin:0 0 16px 0;color:#475569;font-size:14.5px;line-height:22px;">
      Xin chào <strong>${escapeHtml(fullName || 'bạn')}</strong>, ${introText}
    </p>

    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:18px;">
      <tr>
        <td class="email-alert-success" style="padding:12px 14px;border-radius:10px;background-color:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;font-size:13px;line-height:19px;">
          <strong>Trạng thái hoạt động bình thường:</strong> Gói <strong>${escapeHtml(planName || '')}</strong> đã sẵn sàng sử dụng đến hết ngày <strong>${escapeHtml(periodEnd || '—')}</strong>${isAuto && nextBillingDate ? ` (tự gia hạn tiếp vào <strong>${escapeHtml(nextBillingDate)}</strong>)` : ''}.
        </td>
      </tr>
    </table>

    ${isSandbox ? `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:18px;">
      <tr>
        <td class="email-alert-info" style="padding:10px 14px;border-radius:10px;background-color:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-size:12.5px;line-height:18px;">
          <strong>Chế độ Sandbox:</strong> Giao dịch được xử lý trong môi trường thử nghiệm, không phát sinh trừ tiền thật.
        </td>
      </tr>
    </table>` : ''}

    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-section" style="margin-bottom:20px;padding:14px 16px;border-radius:12px;background-color:#f8fafc;border:1px solid #e2e8f0;">
      <tr>
        <td colspan="2" style="padding-bottom:8px;font-size:11.5px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#64748b;">
          Chi tiết thanh toán &amp; gia hạn
        </td>
      </tr>
      ${renderKeyValueRows(detailRows)}
    </table>

    ${invoiceFilename ? `
    <p class="email-muted" style="margin:0 0 18px 0;color:#64748b;font-size:12.5px;line-height:18px;">
      Hóa đơn PDF đính kèm: <strong>${escapeHtml(invoiceFilename)}</strong>
    </p>` : ''}

    ${safeBillingUrl ? `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
      <tr>
        <td align="center">
          <a href="${escapeHtml(safeBillingUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;border-radius:10px;background-color:#0f9f8e;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">
            Xem hóa đơn &amp; quản lý gói
          </a>
        </td>
      </tr>
    </table>` : ''}
  `;

  return renderBaseEmailShell({
    pageTitle: headingText,
    topBarGradient: 'linear-gradient(90deg, #0f9f8e 0%, #10b981 100%)',
    kickerText: 'TDuyyMessage · Billing',
    headingText,
    badgeText,
    badgeBg: '#ecfdf5',
    badgeBorder: '#a7f3d0',
    badgeColor: '#047857',
    bodyHtml,
    footerText: isAuto
      ? 'Email này được gửi tự động sau khi hệ thống gia hạn thành công gói đăng ký của bạn trên TDuyyMessage.'
      : 'Email xác nhận thanh toán gia hạn gói đăng ký trên TDuyyMessage.',
  });
}

function buildSubscriptionRenewalFailedEmailHtml({
  fullName,
  email,
  renewalMode = 'auto',
  planName,
  billingCycleLabel,
  referenceId,
  amountFormatted,
  paymentMethodLabel,
  reasonCode = 'unknown',
  failureDetail,
  attemptNumber,
  maxAttempts,
  nextRetryAt,
  gracePeriodEndDate,
  isSandbox = false,
  updatePaymentUrl,
  billingUrl,
}) {
  const isAuto = String(renewalMode || 'auto').toLowerCase() === 'auto';
  const reason = resolveRenewalFailureMeta(reasonCode, failureDetail);
  const primaryHref = safeActionUrl(updatePaymentUrl) || safeActionUrl(billingUrl);
  const secondaryHref =
    safeActionUrl(billingUrl) && safeActionUrl(billingUrl) !== primaryHref
      ? safeActionUrl(billingUrl)
      : null;

  const headingText = isAuto
    ? `Tự động gia hạn gói ${planName || ''} không thành công`
    : `Gia hạn gói ${planName || ''} không thành công`;
  const badgeText = reason.badgeLabel;

  const attemptText =
    Number.isInteger(attemptNumber) && attemptNumber > 0
      ? Number.isInteger(maxAttempts) && maxAttempts >= attemptNumber
        ? `Lần ${attemptNumber} / ${maxAttempts}`
        : `Lần ${attemptNumber}`
      : '';

  const stepsHtml = reason.steps
    .map(
      (step, index) => `
        <tr>
          <td style="padding:5px 8px 5px 0;vertical-align:top;width:22px;">
            <span style="display:inline-block;width:18px;height:18px;line-height:18px;text-align:center;border-radius:999px;background-color:#e2e8f0;color:#334155;font-size:11px;font-weight:700;">
              ${index + 1}
            </span>
          </td>
          <td class="email-text" style="padding:5px 0;color:#334155;font-size:13px;line-height:19px;">
            ${escapeHtml(step)}
          </td>
        </tr>
      `,
    )
    .join('');

  const detailRows = [
    { label: 'Tài khoản', value: email || '—' },
    referenceId ? { label: 'Mã tham chiếu', value: referenceId } : null,
    { label: 'Gói đăng ký', value: planName || '—' },
    { label: 'Chu kỳ thanh toán', value: billingCycleLabel || '—' },
    { label: 'Hình thức', value: isAuto ? 'Tự động gia hạn' : 'Gia hạn thủ công' },
    {
      label: 'Phương thức thanh toán',
      value:
        paymentMethodLabel ||
        (reason.code === 'no_payment_method' ? 'Chưa liên kết thẻ/ví' : '—'),
    },
    { label: 'Nguyên nhân', value: reason.badgeLabel, valueColor: '#b91c1c' },
    attemptText ? { label: 'Lần thử thanh toán', value: attemptText } : null,
    isAuto && nextRetryAt ? { label: 'Lần thử lại tự động', value: nextRetryAt } : null,
    gracePeriodEndDate ? { label: 'Giữ quyền lợi đến hết', value: gracePeriodEndDate } : null,
    {
      label: 'Số tiền cần thanh toán',
      value: amountFormatted || '—',
      highlight: true,
      valueColor: '#b91c1c',
    },
  ];

  const bodyHtml = `
    <p class="email-text" style="margin:0 0 16px 0;color:#475569;font-size:14.5px;line-height:22px;">
      Xin chào <strong>${escapeHtml(fullName || 'bạn')}</strong>, rất tiếc ${isAuto ? 'lượt tự động gia hạn' : 'giao dịch gia hạn'} gói <strong>${escapeHtml(planName || '')}</strong> của bạn chưa thể hoàn tất.
    </p>

    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:16px;">
      <tr>
        <td class="email-alert-danger" style="padding:14px 16px;border-radius:10px;background-color:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:13px;line-height:20px;">
          <div style="font-weight:700;font-size:13.5px;margin-bottom:4px;">
            ${escapeHtml(reason.title)}
          </div>
          <div>
            ${escapeHtml(reason.description)}
          </div>
          ${reason.detail ? `<div style="margin-top:6px;font-size:12px;opacity:0.9;">Chi tiết từ cổng thanh toán: ${escapeHtml(reason.detail)}</div>` : ''}
        </td>
      </tr>
    </table>

    ${(gracePeriodEndDate || (isAuto && nextRetryAt)) ? `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:18px;">
      <tr>
        <td class="email-alert-warn" style="padding:11px 14px;border-radius:10px;background-color:#fffbeb;border:1px solid #fde68a;color:#92400e;font-size:13px;line-height:19px;">
          ${gracePeriodEndDate
            ? `Quyền lợi gói <strong>${escapeHtml(planName || '')}</strong> vẫn được giữ tạm thời đến hết <strong>${escapeHtml(gracePeriodEndDate)}</strong>. Sau thời điểm này, nếu chưa thanh toán thành công, tài khoản sẽ tự động chuyển về gói Miễn phí (Free).`
            : ''}
          ${gracePeriodEndDate && isAuto && nextRetryAt ? '<br>' : ''}
          ${isAuto && nextRetryAt
            ? `Hệ thống sẽ tự động thử lại vào <strong>${escapeHtml(nextRetryAt)}</strong>${attemptText ? ` (${escapeHtml(attemptText)})` : ''}.`
            : ''}
        </td>
      </tr>
    </table>` : ''}

    ${isSandbox ? `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:16px;">
      <tr>
        <td class="email-alert-info" style="padding:10px 14px;border-radius:10px;background-color:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-size:12.5px;line-height:18px;">
          <strong>Chế độ Sandbox:</strong> Giao dịch mô phỏng trong môi trường thử nghiệm, không phát sinh trừ tiền thật.
        </td>
      </tr>
    </table>` : ''}

    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-section" style="margin-bottom:18px;padding:14px 16px;border-radius:12px;background-color:#f8fafc;border:1px solid #e2e8f0;">
      <tr>
        <td colspan="2" style="padding-bottom:8px;font-size:11.5px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#64748b;">
          Thông tin giao dịch thất bại
        </td>
      </tr>
      ${renderKeyValueRows(detailRows)}
    </table>

    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:22px;">
      <tr>
        <td colspan="2" style="padding-bottom:6px;font-size:11.5px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#64748b;">
          Cách khắc phục nhanh
        </td>
      </tr>
      ${stepsHtml}
    </table>

    ${primaryHref ? `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
      <tr>
        <td align="center">
          <a href="${escapeHtml(primaryHref)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;border-radius:10px;background-color:#dc2626;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">
            ${escapeHtml(reason.ctaLabel)}
          </a>
        </td>
      </tr>
      ${secondaryHref ? `
      <tr>
        <td align="center" style="padding-top:10px;">
          <a href="${escapeHtml(secondaryHref)}" target="_blank" rel="noopener noreferrer" style="color:#0f9f8e;font-size:13px;font-weight:600;text-decoration:underline;">
            Xem lịch sử hóa đơn &amp; gói đăng ký
          </a>
        </td>
      </tr>` : ''}
    </table>` : ''}
  `;

  return renderBaseEmailShell({
    pageTitle: headingText,
    topBarGradient: 'linear-gradient(90deg, #dc2626 0%, #f59e0b 100%)',
    kickerText: 'TDuyyMessage · Billing Alert',
    headingText,
    badgeText,
    badgeBg: '#fef2f2',
    badgeBorder: '#fecaca',
    badgeColor: '#b91c1c',
    bodyHtml,
    footerText:
      'Bạn nhận được email này do khoản thanh toán gia hạn gói đăng ký trên TDuyyMessage cần được kiểm tra.',
  });
}

module.exports = {
  SUBSCRIPTION_RENEWAL_FAILURE_REASONS,
  buildSubscriptionRenewalFailedEmailHtml,
  buildSubscriptionRenewalSuccessEmailHtml,
  resolveRenewalFailureMeta,
};
