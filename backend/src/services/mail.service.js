const { Resend } = require('resend');
const nodemailer = require('nodemailer');

const logger = require('../utils/logger');

let resendClient = null;
let nodemailerTransporter = null;
let useNodemailer = false;
let isInitialized = false;

function initMailClient() {
  if (isInitialized) {
    return Boolean(resendClient || nodemailerTransporter);
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (apiKey) {
    resendClient = new Resend(apiKey);
    isInitialized = true;
    logger.info('[MAIL_SERVICE] Khởi tạo kết nối Resend API thành công.');
    return true;
  }

  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    nodemailerTransporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      requireTLS: true,
      family: 4,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
    useNodemailer = true;
    isInitialized = true;
    logger.info('[MAIL_SERVICE] Khởi tạo kết nối Nodemailer (Gmail) thành công.');
    return true;
  }

  isInitialized = true;
  logger.warn('[MAIL_SERVICE] Chưa cấu hình dịch vụ gửi Email (SMTP hoặc Resend)!');
  return false;
}

const {
  buildEmailVerificationHtml,
  buildPasswordResetEmailHtml,
  buildSecurityAlertEmailHtml,
} = require('./mailTemplates');

function getSender() {
  if (useNodemailer) {
    return `"${process.env.MAIL_SENDER_NAME || 'Inbox System'}" <${process.env.SMTP_USER}>`;
  }
  return `"${process.env.MAIL_SENDER_NAME || 'Inbox System'}" <${process.env.RESEND_SENDER_EMAIL || 'onboarding@resend.dev'}>`;
}

async function sendMailWrapper(mailOptions, devMeta = null) {
  if (!initMailClient()) {
    if (process.env.NODE_ENV === 'production') {
      logger.warn('[MAIL_SERVICE] Hủy gửi email do không có dịch vụ nào được cấu hình.');
      const error = new Error('Dịch vụ gửi Email chưa được cấu hình!');
      error.statusCode = 503;
      throw error;
    }

    const kind = devMeta?.kind || mailOptions.subject || 'Email';
    const otpLine = devMeta?.otpCode ? `Mã OTP     : ${devMeta.otpCode}` : `Nội dung   : ${mailOptions.text || '(trống)'}`;
    console.info(
      [
        '',
        '================ [DEV MAIL FALLBACK - CHƯA CẤU HÌNH SMTP/RESEND] ================',
        `Loại       : ${kind}`,
        `Người nhận : ${mailOptions.to}`,
        otpLine,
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
    transport: useNodemailer ? 'smtp' : 'resend',
  });

  try {
    if (useNodemailer) {
      const info = await nodemailerTransporter.sendMail(mailOptions);
      logger.info('[MAIL_SERVICE] Đã gửi email thành công', {
        transport: 'smtp',
        to: maskedRecipient,
        messageId: info.messageId,
      });
      return { skipped: false };
    } else {
      const { data, error } = await resendClient.emails.send(mailOptions);
      if (error) {
        logger.error('[MAIL_SERVICE] Resend API trả về lỗi', error);
        throw error;
      }
      logger.info('[MAIL_SERVICE] Đã gửi email thành công', {
        transport: 'resend',
        to: maskedRecipient,
        id: data?.id,
      });
      return { skipped: false };
    }
  } catch (error) {
    logger.error('[MAIL_SERVICE] Lỗi hệ thống khi gửi Email', error);
    return { skipped: false, failed: true, error };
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

module.exports = {
  sendEmailVerificationCode,
  sendPasswordResetCode,
  sendSecurityAlertEmail,
};
