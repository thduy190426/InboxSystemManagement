const { Resend } = require('resend');
const nodemailer = require('nodemailer');

const logger = require('../utils/logger');

let resendClient = null;
let nodemailerTransporter = null;
let primaryTransport = null; // 'resend' | 'smtp' | null
let isInitialized = false;

function hasVerifiedResendSender(env = process.env) {
  const sender = String(env?.RESEND_SENDER_EMAIL || '').trim().toLowerCase();
  return Boolean(sender && sender !== 'onboarding@resend.dev');
}

function initMailClient() {
  if (isInitialized) {
    return Boolean(resendClient || nodemailerTransporter);
  }

  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const smtpUser = String(process.env.SMTP_USER || '').trim();
  const smtpPass = String(process.env.SMTP_PASS || '').trim();
  const verifiedResend = hasVerifiedResendSender(process.env);

  if (apiKey) {
    resendClient = new Resend(apiKey);
  }

  if (smtpUser && smtpPass) {
    nodemailerTransporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || '').trim().toLowerCase() === 'true',
      requireTLS: true,
      family: 4,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  }

  if (resendClient && verifiedResend) {
    primaryTransport = 'resend';
    logger.info('[MAIL_SERVICE] Khởi tạo kết nối Resend API (sender đã xác thực) thành công.');
  } else if (nodemailerTransporter) {
    primaryTransport = 'smtp';
    if (resendClient && !verifiedResend) {
      logger.info('[MAIL_SERVICE] RESEND_SENDER_EMAIL chưa cấu hình sender xác thực — tự động ưu tiên Gmail/SMTP.');
    } else {
      logger.info('[MAIL_SERVICE] Khởi tạo kết nối Nodemailer (SMTP) thành công.');
    }
  } else if (resendClient) {
    primaryTransport = 'resend';
    logger.warn('[MAIL_SERVICE] Đang dùng Resend với sender mặc định onboarding@resend.dev (chế độ sandbox — không gửi được tới người nhận ngoài).');
  } else {
    primaryTransport = null;
    logger.warn('[MAIL_SERVICE] Chưa cấu hình dịch vụ gửi Email (SMTP hoặc Resend)!');
  }

  isInitialized = true;
  return Boolean(primaryTransport);
}

function resetMailClientForTest() {
  resendClient = null;
  nodemailerTransporter = null;
  primaryTransport = null;
  isInitialized = false;
}

const {
  buildEmailVerificationHtml,
  buildPasswordResetEmailHtml,
  buildSecurityAlertEmailHtml,
  buildSubscriptionInvoiceEmailHtml,
  buildSubscriptionRenewalFailedEmailHtml,
  buildSubscriptionRenewalReminderEmailHtml,
  buildSubscriptionRenewalSuccessEmailHtml,
  resolveRenewalFailureMeta,
} = require('./mailTemplates');
const { generateSubscriptionInvoicePdf } = require('./subscriptions/invoicePdf.service');

function getSender(transport = primaryTransport) {
  const senderName = process.env.MAIL_SENDER_NAME || 'Inbox System';
  if (transport === 'smtp') {
    return `"${senderName}" <${process.env.SMTP_USER}>`;
  }
  return `"${senderName}" <${process.env.RESEND_SENDER_EMAIL || 'onboarding@resend.dev'}>`;
}

async function sendViaTransport(transport, mailOptions, maskedRecipient) {
  const preparedOptions = { ...mailOptions, from: getSender(transport) };
  if (transport === 'smtp') {
    const info = await nodemailerTransporter.sendMail(preparedOptions);
    logger.info('[MAIL_SERVICE] Đã gửi email thành công', {
      transport: 'smtp',
      to: maskedRecipient,
      messageId: info.messageId,
    });
    return { skipped: false, transport: 'smtp' };
  }
  const RESEND_TIMEOUT_MS = Math.max(3_000, Number(process.env.RESEND_TIMEOUT_MS || 15_000))
  let timeoutId = null
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      const err = new Error('Resend API request timed out')
      err.code = 'ETIMEDOUT'
      reject(err)
    }, RESEND_TIMEOUT_MS)
    if (timeoutId.unref) timeoutId.unref()
  })
  let result
  try {
    result = await Promise.race([resendClient.emails.send(preparedOptions), timeoutPromise])
  } finally {
    if (timeoutId) clearTimeout(timeoutId)
  }
  const { data, error } = result || {}
  if (error) {
    logger.error('[MAIL_SERVICE] Resend API trả về lỗi', error);
    throw error;
  }
  logger.info('[MAIL_SERVICE] Đã gửi email thành công', {
    transport: 'resend',
    to: maskedRecipient,
    id: data?.id,
  });
  return { skipped: false, transport: 'resend' };
}

async function sendMailWrapper(mailOptions, devMeta = null) {
  if (!initMailClient()) {
    if (process.env.NODE_ENV === 'production') {
      logger.warn('[MAIL_SERVICE] Hủy gửi email do không có dịch vụ nào được cấu hình.');
      const error = new Error('Dịch vụ gửi Email chưa được cấu hình');
      error.statusCode = 503;
      throw error;
    }

    const kind = devMeta?.kind || mailOptions.subject || 'Email';
    const otpLine = devMeta?.otpCode ? `Mã OTP     : ${devMeta.otpCode}` : `Nội dung   : ${mailOptions.text || '(trống)'}`;
    const attachmentLine =
      Array.isArray(mailOptions.attachments) && mailOptions.attachments.length > 0
        ? `Đính kèm   : ${mailOptions.attachments.map((att) => `${att.filename} (${Math.round((att.content?.length || 0) / 1024)} KB)`).join(', ')}`
        : null;
    console.info(
      [
        '',
        '================ [DEV MAIL FALLBACK - CHƯA CẤU HÌNH SMTP/RESEND] ================',
        `Loại       : ${kind}`,
        `Người nhận : ${mailOptions.to}`,
        otpLine,
        ...(attachmentLine ? [attachmentLine] : []),
        '=================================================================================',
        '',
      ].join('\n'),
    );
    return { skipped: true };
  }

  const maskedRecipient = typeof logger.maskEmail === 'function'
    ? logger.maskEmail(mailOptions.to)
    : '[REDACTED_EMAIL]';
  logger.debug('[MAIL_SERVICE] Chuẩn bị gửi email', {
    to: maskedRecipient,
    transport: primaryTransport,
  });

  try {
    return await sendViaTransport(primaryTransport, mailOptions, maskedRecipient);
  } catch (primaryError) {
    // Automatic fallback: if Resend fails and SMTP is configured, fall back to SMTP seamlessly.
    if (primaryTransport === 'resend' && nodemailerTransporter) {
      logger.warn('[MAIL_SERVICE] Resend gửi thất bại, chuyển dự phòng sang Gmail/SMTP.');
      try {
        return await sendViaTransport('smtp', mailOptions, maskedRecipient);
      } catch (fallbackError) {
        logger.error('[MAIL_SERVICE] Cả Resend và SMTP dự phòng đều gửi thất bại', fallbackError);
        return { skipped: false, failed: true, error: fallbackError };
      }
    }
    logger.error('[MAIL_SERVICE] Lỗi hệ thống khi gửi Email', primaryError);
    return { skipped: false, failed: true, error: primaryError };
  }
}

async function sendPasswordResetCode({ email, fullName, code }) {
  return await sendMailWrapper(
    {
      from: getSender(),
      to: email,
      subject: 'Mã đặt lại mật khẩu của bạn',
      text: `Mã đặt lại mật khẩu của bạn là: ${code}`,
      html: buildPasswordResetEmailHtml({ fullName, code }),
    },
    { kind: 'Đặt lại mật khẩu', otpCode: code },
  );
}

async function sendEmailVerificationCode({ email, fullName, code }) {
  return await sendMailWrapper(
    {
      from: getSender(),
      to: email,
      subject: 'Mã xác thực Email của bạn',
      text: `Mã xác thực Email của bạn là: ${code}`,
      html: buildEmailVerificationHtml({ fullName, code }),
    },
    { kind: 'Xác thực Email', otpCode: code },
  );
}

async function sendSecurityAlertEmail({
  email,
  fullName,
  subject,
  title,
  description,
  severity,
  badgeLabel,
  details,
  reasons,
  primaryAction,
  secondaryActions,
  tips,
  footerNote,
  text,
}) {
  const fallbackTextLines = [
    `${title}`,
    `Xin chào ${fullName || 'bạn'},`,
    description,
    ...(Array.isArray(details) ? details.filter((d) => d && d.label && d.value).map((d) => `- ${d.label}: ${d.value}`) : []),
    ...(primaryAction?.url ? [`${primaryAction.label || 'Kiểm tra'}: ${primaryAction.url}`] : []),
  ].filter(Boolean);

  return await sendMailWrapper(
    {
      from: getSender(),
      to: email,
      subject,
      text: text || fallbackTextLines.join('\n'),
      html: buildSecurityAlertEmailHtml({
        fullName,
        title,
        description,
        severity,
        badgeLabel,
        details,
        reasons,
        primaryAction,
        secondaryActions,
        tips,
        footerNote,
      }),
    },
    { kind: title },
  );
}

async function sendSupportTicketStatusEmail({
  email,
  fullName,
  ticketCode,
  subject,
  status,
  adminReply,
  supportUrl,
}) {
  const statusMap = {
    open: {
      label: 'Mới tiếp nhận',
      severity: 'info',
      description: `Yêu cầu hỗ trợ mã ${ticketCode} của bạn đã được chuyển lại về trạng thái Mới tiếp nhận.`,
    },
    in_progress: {
      label: 'Đang xử lý',
      severity: 'warning',
      description: `Đội ngũ hỗ trợ đang xem xét và xử lý yêu cầu mã ${ticketCode} của bạn.`,
    },
    resolved: {
      label: 'Đã giải quyết',
      severity: 'info',
      description: `Yêu cầu hỗ trợ mã ${ticketCode} của bạn đã được giải quyết. Nếu vẫn cần trợ giúp thêm, vui lòng gửi yêu cầu mới tại Trung tâm Hỗ trợ.`,
    },
  };
  const info = statusMap[status] || statusMap.in_progress;
  const emailSubject = `[${ticketCode}] Cập nhật trạng thái phiếu hỗ trợ: ${info.label}`;
  const trimmedReply = typeof adminReply === 'string' ? adminReply.trim() : '';
  const details = [
    { label: 'Mã phiếu', value: ticketCode },
    { label: 'Tiêu đề', value: subject || '—' },
    { label: 'Trạng thái mới', value: info.label },
    ...(trimmedReply ? [{ label: 'Phản hồi từ đội ngũ hỗ trợ', value: trimmedReply }] : []),
  ];
  const primaryAction = supportUrl
    ? { label: 'Theo dõi phiếu hỗ trợ', url: supportUrl }
    : undefined;

  return await sendMailWrapper(
    {
      from: getSender(),
      to: email,
      subject: emailSubject,
      text: `${emailSubject}\n\nXin chào ${fullName || 'bạn'},\n${info.description}\n- Mã phiếu: ${ticketCode}\n- Tiêu đề: ${subject || '—'}\n- Trạng thái: ${info.label}${trimmedReply ? `\n- Phản hồi từ đội ngũ hỗ trợ: ${trimmedReply}` : ''}${supportUrl ? `\n${supportUrl}` : ''}`,
      html: buildSecurityAlertEmailHtml({
        fullName,
        title: 'Cập nhật phiếu hỗ trợ',
        description: info.description,
        severity: info.severity,
        badgeLabel: info.label,
        details,
        primaryAction,
        footerNote: 'Email này được gửi tự động khi quản trị viên cập nhật trạng thái yêu cầu hỗ trợ của bạn.',
      }),
    },
    { kind: 'Cập nhật phiếu hỗ trợ' },
  );
}

function formatInvoiceDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function formatInvoiceCurrency(amount, currency = 'VND') {
  const num = Number(amount || 0);
  if (String(currency || 'VND').toUpperCase() === 'VND') {
    return `${Math.round(num).toLocaleString('vi-VN')} ₫`;
  }
  return `${num.toLocaleString('en-US')} ${String(currency).toUpperCase()}`;
}

async function sendSubscriptionInvoiceEmail({
  email,
  fullName,
  phone,
  userPublicId,
  transaction,
  subscription,
  eventType = 'checkout',
  billingUrl,
}) {
  if (!email) {
    return { skipped: true };
  }

  const eventLabelMap = {
    checkout: 'Thanh toán mới',
    renewal: 'Gia hạn gói',
    resume: 'Khôi phục gia hạn',
    resend: 'Bản sao hóa đơn',
  };
  const cycleLabelMap = {
    monthly: 'Hàng tháng',
    yearly: 'Hàng năm',
    lifetime: 'Trọn đời',
  };
  const statusLabelMap = {
    succeeded: 'Thành công',
    failed: 'Thất bại',
    refunded: 'Đã hoàn tiền',
  };
  const planTier = String(transaction?.planTier || subscription?.planTier || 'plus').toLowerCase();
  const planName = planTier === 'pro' ? 'Pro' : planTier === 'plus' ? 'Plus' : 'Miễn phí';
  const currency = transaction?.currency || 'VND';
  const invoiceId = transaction?.id || subscription?.id || 'INVOICE';
  const billingCycle = transaction?.billingCycle || subscription?.billingCycle || 'monthly';
  const eventLabel = eventLabelMap[eventType] || eventLabelMap.checkout;
  const billingCycleLabel = cycleLabelMap[billingCycle] || billingCycle;
  const statusLabel = statusLabelMap[transaction?.status || 'succeeded'] || 'Thành công';
  const provider = String(transaction?.provider || subscription?.source || 'sandbox');
  const isSandbox = provider.toLowerCase() === 'sandbox';
  const issuedAt = formatInvoiceDate(transaction?.createdAt || new Date().toISOString());
  const periodStart = formatInvoiceDate(subscription?.currentPeriodStart);
  const periodEnd = formatInvoiceDate(subscription?.currentPeriodEnd);

  const totalAmount = Number(transaction?.amount ?? 0);
  const discountAmount = Number(transaction?.discountAmount ?? 0);
  const originalAmount = discountAmount > 0
    ? Number(transaction?.originalAmount ?? totalAmount + discountAmount)
    : null;

  const totalAmountFormatted = formatInvoiceCurrency(totalAmount, currency);
  const originalAmountFormatted = originalAmount !== null ? formatInvoiceCurrency(originalAmount, currency) : '';
  const discountAmountFormatted = discountAmount > 0 ? formatInvoiceCurrency(discountAmount, currency) : '';

  let pdfAttachment = null;
  try {
    pdfAttachment = await generateSubscriptionInvoicePdf({
      email,
      fullName,
      phone,
      userPublicId,
      transaction,
      subscription,
      eventType,
    });
  } catch (pdfError) {
    logger.warn('[MAIL_SERVICE] Không thể tạo tệp hóa đơn PDF đính kèm, tiếp tục gửi email HTML', {
      invoiceId,
      error: pdfError?.message || String(pdfError),
    });
  }

  const emailSubject = `[TDuyyMessage] Hóa đơn ${eventLabel} - Gói ${planName} (${invoiceId})`;
  const textLines = [
    emailSubject,
    '',
    `Xin chào ${fullName || 'bạn'},`,
    'Thông tin khách hàng:',
    `- Họ tên: ${fullName || '—'}`,
    `- Email đăng ký: ${email}`,
    ...(userPublicId ? [`- Mã tài khoản: ${userPublicId}`] : []),
    ...(phone ? [`- Số điện thoại: ${phone}`] : []),
    '',
    'Chi tiết hóa đơn:',
    `- Mã hóa đơn: ${invoiceId}`,
    `- Loại giao dịch: ${eventLabel}`,
    `- Ngày lập: ${issuedAt || '—'}`,
    `- Gói dịch vụ: ${planName} (${billingCycleLabel})`,
    ...(periodStart || periodEnd ? [`- Hiệu lực: ${periodStart || '—'} -> ${periodEnd || 'Không thời hạn'}`] : []),
    ...(originalAmountFormatted ? [`- Giá gốc: ${originalAmountFormatted}`] : []),
    ...(discountAmountFormatted ? [`- Giảm giá${transaction?.promotionName ? ` (${transaction.promotionName})` : ''}: -${discountAmountFormatted}`] : []),
    `- Tổng thanh toán: ${totalAmountFormatted}`,
    `- Trạng thái: ${statusLabel}`,
    ...(pdfAttachment ? ['', `Hóa đơn PDF đính kèm: ${pdfAttachment.filename}`] : []),
    ...(billingUrl ? ['', `Xem lịch sử hóa đơn: ${billingUrl}`] : []),
  ];

  const sendResult = await sendMailWrapper(
    {
      from: getSender(),
      to: email,
      subject: emailSubject,
      text: textLines.join('\n'),
      html: buildSubscriptionInvoiceEmailHtml({
        fullName,
        email,
        userPublicId,
        phone,
        invoiceId,
        eventLabel,
        planName,
        billingCycleLabel,
        periodStart,
        periodEnd,
        issuedAt,
        providerLabel: isSandbox ? 'Sandbox (Thử nghiệm)' : provider,
        statusLabel,
        originalAmountFormatted,
        discountAmountFormatted,
        promotionName: transaction?.promotionName || '',
        totalAmountFormatted,
        isSandbox,
        note: transaction?.note || '',
        billingUrl,
        pdfFilename: pdfAttachment?.filename || '',
      }),
      ...(pdfAttachment ? { attachments: [pdfAttachment] } : {}),
    },
    { kind: `Hóa đơn ${eventLabel}` },
  );

  return {
    ...sendResult,
    attachmentFilename: pdfAttachment?.filename || null,
  };
}

async function sendSubscriptionRenewalReminderEmail({
  email,
  fullName,
  planTier,
  billingCycle,
  renewalAt,
  amount,
  currency = 'VND',
  provider = 'sandbox',
  billingUrl,
  now = new Date(),
}) {
  if (!email) {
    return { skipped: true };
  }

  const normalizedTier = String(planTier || '').toLowerCase();
  const planName = normalizedTier === 'pro' ? 'Pro' : normalizedTier === 'plus' ? 'Plus' : normalizedTier.toUpperCase();
  const cycleLabelMap = {
    monthly: 'Hàng tháng',
    yearly: 'Hàng năm',
  };
  const billingCycleLabel = cycleLabelMap[billingCycle] || billingCycle;
  const renewalDate = formatInvoiceDate(renewalAt);
  const amountFormatted = formatInvoiceCurrency(amount, currency);
  const isSandbox = String(provider || 'sandbox').toLowerCase() === 'sandbox';

  const nowDate = now instanceof Date ? now : new Date(now);
  const endDate = renewalAt instanceof Date ? renewalAt : new Date(renewalAt);
  const hoursLeft = Math.max(1, Math.ceil((endDate.getTime() - nowDate.getTime()) / (60 * 60 * 1000)));
  const daysRemainingLabel = hoursLeft <= 24 ? `Còn ${hoursLeft} giờ` : 'Còn 2 ngày';

  const emailSubject = `[TDuyyMessage] Nhắc nhở gói ${planName} sắp hết hạn vào ngày ${renewalDate}`;
  const textLines = [
    emailSubject,
    '',
    `Xin chào ${fullName || 'bạn'},`,
    `Gói đăng ký ${planName} (${billingCycleLabel}) của bạn sẽ hết hạn vào ngày ${renewalDate || '—'}. Hệ thống không tự động trừ tiền — vui lòng gia hạn thủ công nếu bạn muốn tiếp tục sử dụng không gián đoạn.`,
    `Nếu bạn không gia hạn trước thời điểm trên, mọi quyền lợi gói ${planName} vẫn tiếp tục có hiệu lực đến hết ngày ${renewalDate || '—'} trước khi tự động chuyển về gói Miễn phí (Free).`,
    '',
    `- Gói hiện tại: ${planName}`,
    `- Chu kỳ: ${billingCycleLabel}`,
    `- Ngày hết hạn: ${renewalDate || '—'}`,
    `- Chi phí gia hạn tham khảo: ${amountFormatted}`,
    ...(billingUrl ? ['', `Gia hạn hoặc quản lý gói: ${billingUrl}`] : []),
  ];

  return await sendMailWrapper(
    {
      from: getSender(),
      to: email,
      subject: emailSubject,
      text: textLines.join('\n'),
      html: buildSubscriptionRenewalReminderEmailHtml({
        fullName,
        email,
        planName,
        billingCycleLabel,
        renewalDate,
        daysRemainingLabel,
        amountFormatted,
        isSandbox,
        billingUrl,
      }),
    },
    { kind: `Nhắc nhở gia hạn gói ${planName}` },
  );
}

async function sendSubscriptionRenewalSuccessEmail({
  email,
  fullName,
  renewalMode = 'auto',
  planTier,
  billingCycle,
  invoiceId,
  periodStart,
  periodEnd,
  nextBillingAt,
  paymentMethodLabel,
  amount,
  originalAmount,
  discountAmount = 0,
  promotionName,
  currency = 'VND',
  provider = 'sandbox',
  billingUrl,
  invoiceAttachment,
}) {
  if (!email) {
    return { skipped: true };
  }

  const isAuto = String(renewalMode || 'auto').toLowerCase() === 'auto';
  const normalizedTier = String(planTier || '').toLowerCase();
  const planName = normalizedTier === 'pro' ? 'Pro' : normalizedTier === 'plus' ? 'Plus' : normalizedTier.toUpperCase();
  const cycleLabelMap = {
    monthly: 'Hàng tháng',
    yearly: 'Hàng năm',
  };
  const billingCycleLabel = cycleLabelMap[billingCycle] || billingCycle;
  const periodStartStr = formatInvoiceDate(periodStart);
  const periodEndStr = formatInvoiceDate(periodEnd);
  const nextBillingDate = nextBillingAt ? formatInvoiceDate(nextBillingAt) : '';
  const totalAmountFormatted = formatInvoiceCurrency(amount, currency);
  const discountNum = Number(discountAmount || 0);
  const originalAmountFormatted =
    discountNum > 0 && Number.isFinite(Number(originalAmount))
      ? formatInvoiceCurrency(originalAmount, currency)
      : '';
  const discountAmountFormatted = discountNum > 0 ? formatInvoiceCurrency(discountNum, currency) : '';
  const isSandbox = String(provider || 'sandbox').toLowerCase() === 'sandbox';
  const emailSubject = isAuto
    ? `[TDuyyMessage] Tự động gia hạn gói ${planName} thành công`
    : `[TDuyyMessage] Gia hạn gói ${planName} thành công`;

  const textLines = [
    emailSubject,
    '',
    `Xin chào ${fullName || 'bạn'},`,
    isAuto
      ? `Hệ thống đã tự động gia hạn thành công gói ${planName} (${billingCycleLabel}).`
      : `Cảm ơn bạn đã gia hạn thành công gói ${planName} (${billingCycleLabel}).`,
    ...(invoiceId ? [`- Mã giao dịch: ${invoiceId}`] : []),
    `- Gói đăng ký: ${planName}`,
    `- Chu kỳ: ${billingCycleLabel}`,
    `- Hình thức: ${isAuto ? 'Tự động gia hạn' : 'Gia hạn thủ công'}`,
    ...(paymentMethodLabel ? [`- Phương thức thanh toán: ${paymentMethodLabel}`] : []),
    ...(periodEndStr ? [`- Hiệu lực mới: ${periodStartStr ? `${periodStartStr} – ` : ''}${periodEndStr}`] : []),
    ...(isAuto && nextBillingDate ? [`- Kỳ gia hạn tiếp theo: ${nextBillingDate}`] : []),
    ...(discountAmountFormatted ? [`- Giảm giá: -${discountAmountFormatted}`] : []),
    `- Tổng thanh toán: ${totalAmountFormatted}`,
    ...(billingUrl ? ['', `Xem hóa đơn & quản lý gói: ${billingUrl}`] : []),
  ];

  const attachments = invoiceAttachment && invoiceAttachment.content ? [invoiceAttachment] : undefined;

  return await sendMailWrapper(
    {
      from: getSender(),
      to: email,
      subject: emailSubject,
      text: textLines.join('\n'),
      html: buildSubscriptionRenewalSuccessEmailHtml({
        fullName,
        email,
        renewalMode,
        planName,
        billingCycleLabel,
        invoiceId,
        periodStart: periodStartStr,
        periodEnd: periodEndStr,
        nextBillingDate,
        paymentMethodLabel,
        originalAmountFormatted,
        discountAmountFormatted,
        promotionName,
        totalAmountFormatted,
        isSandbox,
        invoiceFilename: invoiceAttachment?.filename || '',
        billingUrl,
      }),
      ...(attachments ? { attachments } : {}),
    },
    { kind: isAuto ? `Tự động gia hạn gói ${planName} thành công` : `Gia hạn gói ${planName} thành công` },
  );
}

async function sendSubscriptionRenewalFailedEmail({
  email,
  fullName,
  renewalMode = 'auto',
  planTier,
  billingCycle,
  referenceId,
  amount,
  currency = 'VND',
  paymentMethodLabel,
  reasonCode = 'unknown',
  failureDetail,
  attemptNumber,
  maxAttempts,
  nextRetryAt,
  gracePeriodEndAt,
  provider = 'sandbox',
  updatePaymentUrl,
  billingUrl,
}) {
  if (!email) {
    return { skipped: true };
  }

  const isAuto = String(renewalMode || 'auto').toLowerCase() === 'auto';
  const normalizedTier = String(planTier || '').toLowerCase();
  const planName = normalizedTier === 'pro' ? 'Pro' : normalizedTier === 'plus' ? 'Plus' : normalizedTier.toUpperCase();
  const cycleLabelMap = {
    monthly: 'Hàng tháng',
    yearly: 'Hàng năm',
  };
  const billingCycleLabel = cycleLabelMap[billingCycle] || billingCycle;
  const amountFormatted = formatInvoiceCurrency(amount, currency);
  const gracePeriodEndDate = gracePeriodEndAt ? formatInvoiceDate(gracePeriodEndAt) : '';
  const nextRetryDate = nextRetryAt ? formatInvoiceDate(nextRetryAt) : '';
  const isSandbox = String(provider || 'sandbox').toLowerCase() === 'sandbox';
  const reason = resolveRenewalFailureMeta(reasonCode, failureDetail);
  const emailSubject = isAuto
    ? `[TDuyyMessage] Tự động gia hạn gói ${planName} thất bại (${reason.badgeLabel})`
    : `[TDuyyMessage] Gia hạn gói ${planName} thất bại (${reason.badgeLabel})`;

  const textLines = [
    emailSubject,
    '',
    `Xin chào ${fullName || 'bạn'},`,
    `${isAuto ? 'Lượt tự động gia hạn' : 'Giao dịch gia hạn'} gói ${planName} (${billingCycleLabel}) chưa thể hoàn tất.`,
    `- Nguyên nhân: ${reason.title}`,
    `  ${reason.description}`,
    ...(reason.detail ? [`  Chi tiết: ${reason.detail}`] : []),
    ...(referenceId ? [`- Mã tham chiếu: ${referenceId}`] : []),
    `- Số tiền cần thanh toán: ${amountFormatted}`,
    ...(paymentMethodLabel ? [`- Phương thức: ${paymentMethodLabel}`] : []),
    ...(gracePeriodEndDate ? [`- Giữ quyền lợi tạm thời đến hết: ${gracePeriodEndDate}`] : []),
    ...(isAuto && nextRetryDate ? [`- Lần thử lại tự động: ${nextRetryDate}`] : []),
    '',
    'Cách khắc phục:',
    ...reason.steps.map((step, i) => `${i + 1}. ${step}`),
    ...(updatePaymentUrl || billingUrl ? ['', `${reason.ctaLabel}: ${updatePaymentUrl || billingUrl}`] : []),
  ];

  return await sendMailWrapper(
    {
      from: getSender(),
      to: email,
      subject: emailSubject,
      text: textLines.join('\n'),
      html: buildSubscriptionRenewalFailedEmailHtml({
        fullName,
        email,
        renewalMode,
        planName,
        billingCycleLabel,
        referenceId,
        amountFormatted,
        paymentMethodLabel,
        reasonCode,
        failureDetail,
        attemptNumber,
        maxAttempts,
        nextRetryAt: nextRetryDate,
        gracePeriodEndDate,
        isSandbox,
        updatePaymentUrl,
        billingUrl,
      }),
    },
    { kind: isAuto ? `Tự động gia hạn gói ${planName} thất bại` : `Gia hạn gói ${planName} thất bại` },
  );
}

module.exports = {
  resetMailClientForTest,
  sendEmailVerificationCode,
  sendPasswordResetCode,
  sendSecurityAlertEmail,
  sendSupportTicketStatusEmail,
  sendSubscriptionInvoiceEmail,
  sendSubscriptionRenewalFailedEmail,
  sendSubscriptionRenewalReminderEmail,
  sendSubscriptionRenewalSuccessEmail,
};
