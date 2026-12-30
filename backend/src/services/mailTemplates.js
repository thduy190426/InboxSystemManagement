function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildPasswordResetEmailHtml({ fullName, code }) {
  return `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <meta name="color-scheme" content="light dark">
      <meta name="supported-color-schemes" content="light dark">
      <title>Yêu cầu đặt lại mật khẩu</title>
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
      <!--[if mso]>
      <noscript>
        <xml>
          <o:OfficeDocumentSettings>
            <o:PixelsPerInch>96</o:PixelsPerInch>
          </o:OfficeDocumentSettings>
        </xml>
      </noscript>
      <![endif]-->
      <style>
        * {
          font-family: 'Inter', sans-serif !important;
        }
        @media (prefers-color-scheme: dark) {
          .email-bg { background-color: #0b0f19 !important; }
          .email-card { background-color: #161b26 !important; border-color: #262e3d !important; }
          .email-heading { color: #f3f4f6 !important; }
          .email-text { color: #b0b8c4 !important; }
          .email-footer { color: #6b7280 !important; }
          .code-box { background-color: #1f2937 !important; border-color: #2d374a !important; }
          .code-text { color: #ffffff !important; }
          .divider { border-color: #262e3d !important; }
          .notice-box { background-color: #2a2410 !important; }
          .notice-text { color: #fcd34d !important; }
        }
        @media screen and (max-width: 600px) {
          .container { width: 100% !important; }
          .card-padding { padding: 28px 20px !important; }
          .code-text { font-size: 28px !important; letter-spacing: 4px !important; }
          .heading-text { font-size: 20px !important; }
        }
        body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
        table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
        img { -ms-interpolation-mode: bicubic; border: 0; }
      </style>
    </head>
    <body class="email-bg" style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: 'Inter', sans-serif !important; -webkit-font-smoothing: antialiased; width: 100% !important;">
      <table border="0" cellpadding="0" cellspacing="0" width="100%" class="email-bg" style="background-color: #f3f4f6; padding: 48px 16px;">
        <tr>
          <td align="center">
            <table border="0" cellpadding="0" cellspacing="0" width="100%" class="container" style="max-width: 480px;">

              <tr>
                <td align="center" style="padding-bottom: 24px;">
                  <table border="0" cellpadding="0" cellspacing="0" width="48" height="48" style="width: 48px; height: 48px; border-radius: 14px; background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);">
                    <tr>
                      <td align="center" valign="middle" style="width: 48px; height: 48px;">

                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                          <path d="M12 2L4 5V11C4 16.0 7.4 20.7 12 22C16.6 20.7 20 16.0 20 11V5L12 2Z" stroke="#ffffff" stroke-width="1.6" stroke-linejoin="round" fill="none"/>
                          <path d="M9 12.2L11 14.2L15.2 10" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
                        </svg>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td class="email-card" style="background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.05), 0 10px 30px -10px rgba(0,0,0,0.08); border: 1px solid #eceef1;">

                  <tr><td style="height: 4px; background: linear-gradient(90deg, #6366f1 0%, #8b5cf6 50%, #ec4899 100%); line-height: 4px; font-size: 0;">&nbsp;</td></tr>

                  <tr>
                    <td class="card-padding" style="padding: 36px 32px 32px 32px;">

                      <table border="0" cellpadding="0" cellspacing="0" style="margin: 0 0 16px 0;">
                        <tr>
                          <td valign="middle" style="padding-right: 10px;">

                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                              <rect x="5" y="10.5" width="14" height="10" rx="2.2" stroke="#6366f1" stroke-width="1.7"/>
                              <path d="M8 10.5V7.5C8 5.01 9.79 3 12 3C14.21 3 16 5.01 16 7.5V10.5" stroke="#6366f1" stroke-width="1.7" stroke-linecap="round"/>
                              <circle cx="12" cy="14.8" r="1.4" fill="#6366f1"/>
                              <path d="M12 16.2V18" stroke="#6366f1" stroke-width="1.6" stroke-linecap="round"/>
                            </svg>
                          </td>
                          <td valign="middle">
                            <h2 class="email-heading heading-text" style="margin: 0; color: #111827; font-size: 22px; font-weight: 700; text-align: left; letter-spacing: -0.3px;">
                              Đặt lại mật khẩu
                            </h2>
                          </td>
                        </tr>
                      </table>

                      <p class="email-text" style="margin: 0 0 12px 0; color: #4b5563; font-size: 15px; line-height: 24px;">
                        Xin chào <strong style="color: #1f2937;">${escapeHtml(fullName || 'bạn')}</strong>,
                      </p>

                      <p class="email-text" style="margin: 0 0 28px 0; color: #4b5563; font-size: 15px; line-height: 24px;">
                        Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn. Sử dụng mã xác thực bên dưới để hoàn tất:
                      </p>

                      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 24px;">
                        <tr>
                          <td align="center" class="code-box" style="background: linear-gradient(135deg, #f5f3ff 0%, #fdf4ff 100%); border: 1px dashed #c4b5fd; border-radius: 12px; padding: 20px;">
                            <span class="code-text" style="font-family: 'SF Mono', 'Courier New', Courier, monospace; font-size: 34px; font-weight: 700; color: #111827; letter-spacing: 8px; display: inline-block;">${code}</span>
                          </td>
                        </tr>
                      </table>

                      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 20px;">
                        <tr>
                          <td class="notice-box" style="background-color: #fffbeb; border-radius: 8px; padding: 12px 14px;">
                            <table border="0" cellpadding="0" cellspacing="0">
                              <tr>
                                <td valign="middle" style="padding-right: 8px;">

                                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                    <circle cx="12" cy="12" r="9" stroke="#b45309" stroke-width="1.8"/>
                                    <path d="M12 7.5V12L15.2 14.2" stroke="#b45309" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                                  </svg>
                                </td>
                                <td valign="middle">
                                  <p class="notice-text" style="margin: 0; color: #92400e; font-size: 13px; line-height: 20px;">
                                    Mã này có hiệu lực trong <strong>15 phút</strong>.
                                  </p>
                                </td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                      </table>

                      <p class="email-text" style="margin: 0; color: #9ca3af; font-size: 13px; line-height: 21px;">
                        Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua Email này — tài khoản của bạn vẫn an toàn!
                      </p>

                    </td>
                  </tr>

                  <tr>
                    <td style="padding: 0 32px 28px 32px;">
                      <table border="0" cellpadding="0" cellspacing="0" width="100%" class="divider" style="border-top: 1px solid #f0f1f3; padding-top: 18px;">
                        <tr>
                          <td class="email-footer" style="color: #9ca3af; font-size: 12px; text-align: center; line-height: 18px;">
                            © 2026 Inbox System. All rights reserved.
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>

                </td>
              </tr>

              <tr>
                <td align="center" style="padding-top: 24px;">
                  <p style="margin: 0; color: #9ca3af; font-size: 12px; line-height: 18px;">
                    Email này được gửi tự động, vui lòng không phản hồi lại Email này!
                  </p>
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

function buildEmailVerificationHtml({ fullName, code }) {
  return `
      <!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>Xác thực Email</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style>
    * {
      font-family: 'Inter', sans-serif !important;
    }
    @media (prefers-color-scheme: dark) {
      .email-bg { background-color: #0b0f19 !important; }
      .email-card { background-color: #161b26 !important; border-color: #262e3d !important; }
      .email-heading { color: #f3f4f6 !important; }
      .email-text { color: #b0b8c4 !important; }
      .code-box { background-color: #0d2420 !important; border-color: #14463c !important; }
      .code-text { color: #5eead4 !important; }
      .divider { border-color: #262e3d !important; }
    }
    @media screen and (max-width: 600px) {
      .container { width: 100% !important; }
      .card-padding { padding: 28px 20px !important; }
      .code-text { font-size: 28px !important; letter-spacing: 4px !important; }
      .heading-text { font-size: 20px !important; }
    }
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; }
  </style>
</head>
<body class="email-bg" style="margin: 0; padding: 0; background-color: #f3f4f6; font-family: 'Inter', sans-serif !important; -webkit-font-smoothing: antialiased; width: 100% !important;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" class="email-bg" style="background-color: #f3f4f6; padding: 48px 16px;">
    <tr>
      <td align="center">
        <table border="0" cellpadding="0" cellspacing="0" width="100%" class="container" style="max-width: 480px;">

          <tr>
            <td align="center" style="padding-bottom: 24px;">
              <table border="0" cellpadding="0" cellspacing="0" width="48" height="48" style="width: 48px; height: 48px; border-radius: 14px; background: linear-gradient(135deg, #0f9f8e 0%, #0d7d70 100%);">
                <tr>
                  <td align="center" valign="middle" style="width: 48px; height: 48px;">

                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <rect x="3" y="5.5" width="18" height="13" rx="2.2" stroke="#ffffff" stroke-width="1.6"/>
                      <path d="M4 7L12 13L20 7" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
                    </svg>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td class="email-card" style="background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.05), 0 10px 30px -10px rgba(0,0,0,0.08); border: 1px solid #eceef1;">

              <tr><td style="height: 4px; background: linear-gradient(90deg, #0f9f8e 0%, #14b8a6 50%, #5eead4 100%); line-height: 4px; font-size: 0;">&nbsp;</td></tr>

              <tr>
                <td class="card-padding" style="padding: 36px 32px 32px 32px;">

                  <table border="0" cellpadding="0" cellspacing="0" style="margin: 0 0 16px 0;">
                    <tr>
                      <td valign="middle" style="padding-right: 10px;">

                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                          <path d="M12 2L4 5V11C4 16.0 7.4 20.7 12 22C16.6 20.7 20 16.0 20 11V5L12 2Z" stroke="#0f9f8e" stroke-width="1.7" stroke-linejoin="round" fill="none"/>
                          <path d="M9 12.2L11 14.2L15.2 10" stroke="#0f9f8e" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
                        </svg>
                      </td>
                      <td valign="middle">
                        <h1 class="email-heading heading-text" style="margin: 0; color: #111827; font-size: 22px; font-weight: 700; text-align: left; letter-spacing: -0.3px;">
                          Xác thực Email
                        </h1>
                      </td>
                    </tr>
                  </table>

                  <p class="email-text" style="margin: 0 0 28px 0; color: #4b5563; font-size: 15px; line-height: 24px;">
                    Xin chào <strong style="color: #1f2937;">${escapeHtml(fullName || 'bạn')}</strong>, hãy nhập mã bên dưới để kích hoạt tài khoản <strong style="color: #1f2937;">Inbox System</strong>.
                  </p>

                  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 24px;">
                    <tr>
                      <td align="center" class="code-box" style="background: linear-gradient(135deg, #ecfdf5 0%, #f0fdfa 100%); border: 1px dashed #5eead4; border-radius: 12px; padding: 20px;">
                        <span class="code-text" style="font-family: 'SF Mono', 'Courier New', Courier, monospace; font-size: 34px; font-weight: 700; color: #0d7d70; letter-spacing: 8px; display: inline-block;">${code}</span>
                      </td>
                    </tr>
                  </table>

                  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 4px;">
                    <tr>
                      <td>
                        <table border="0" cellpadding="0" cellspacing="0">
                          <tr>
                            <td valign="middle" style="padding-right: 6px;">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <circle cx="12" cy="12" r="9" stroke="#9ca3af" stroke-width="1.8"/>
                                <path d="M12 7.5V12L15.2 14.2" stroke="#9ca3af" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
                              </svg>
                            </td>
                            <td valign="middle">
                              <p class="email-text" style="margin: 0; color: #6b7280; font-size: 13px; line-height: 20px;">
                                Mã này có hiệu lực trong <strong>30 phút!</strong>.
                              </p>
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>
                  </table>

                  <p class="email-text" style="margin: 8px 0 0 0; color: #9ca3af; font-size: 13px; line-height: 21px;">
                    Nếu bạn không tạo tài khoản, vui lòng bỏ qua Email này!
                  </p>

                </td>
              </tr>

              <tr>
                <td style="padding: 0 32px 28px 32px;">
                  <table border="0" cellpadding="0" cellspacing="0" width="100%" class="divider" style="border-top: 1px solid #f0f1f3; padding-top: 18px;">
                    <tr>
                      <td style="color: #9ca3af; font-size: 12px; text-align: center; line-height: 18px;">
                        © 2026 Inbox System. All rights reserved.
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>

            </td>
          </tr>

          <tr>
            <td align="center" style="padding-top: 24px;">
              <p style="margin: 0; color: #9ca3af; font-size: 12px; line-height: 18px;">
                Email này được gửi tự động, vui lòng không phản hồi lại Email này!
              </p>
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

const SEVERITY_THEME = {
  critical: {
    bar: 'linear-gradient(90deg, #dc2626 0%, #ef4444 55%, #f97316 100%)',
    iconBg: 'linear-gradient(135deg, #dc2626 0%, #b91c1c 100%)',
    badgeBg: '#fef2f2',
    badgeBorder: '#fecaca',
    badgeText: '#b91c1c',
    badgeDarkBg: '#3b1619',
    badgeDarkBorder: '#7f1d1d',
    badgeDarkText: '#fca5a5',
    badgeLabel: 'ƯU TIÊN CAO',
    ctaBg: '#dc2626',
  },
  high: {
    bar: 'linear-gradient(90deg, #ea580c 0%, #f97316 55%, #f59e0b 100%)',
    iconBg: 'linear-gradient(135deg, #ea580c 0%, #c2410c 100%)',
    badgeBg: '#fff7ed',
    badgeBorder: '#fed7aa',
    badgeText: '#c2410c',
    badgeDarkBg: '#3b2112',
    badgeDarkBorder: '#7c2d12',
    badgeDarkText: '#fdba74',
    badgeLabel: 'CẢNH BÁO CAO',
    ctaBg: '#ea580c',
  },
  warning: {
    bar: 'linear-gradient(90deg, #d97706 0%, #f59e0b 55%, #0f9f8e 100%)',
    iconBg: 'linear-gradient(135deg, #0f9f8e 0%, #0d7d70 100%)',
    badgeBg: '#fffbeb',
    badgeBorder: '#fde68a',
    badgeText: '#b45309',
    badgeDarkBg: '#33270d',
    badgeDarkBorder: '#78350f',
    badgeDarkText: '#fcd34d',
    badgeLabel: 'CẢNH BÁO BẢO MẬT',
    ctaBg: '#0f9f8e',
  },
  info: {
    bar: 'linear-gradient(90deg, #0f9f8e 0%, #14b8a6 55%, #5eead4 100%)',
    iconBg: 'linear-gradient(135deg, #0f9f8e 0%, #0d7d70 100%)',
    badgeBg: '#f0fdfa',
    badgeBorder: '#99f6e4',
    badgeText: '#0f766e',
    badgeDarkBg: '#0d2420',
    badgeDarkBorder: '#115e59',
    badgeDarkText: '#5eead4',
    badgeLabel: 'THÔNG BÁO BẢO MẬT',
    ctaBg: '#0f9f8e',
  },
};

function buildSecurityAlertEmailHtml({
  fullName,
  title,
  description,
  severity = 'warning',
  badgeLabel = null,
  details = [],
  reasons = [],
  primaryAction = null,
  secondaryActions = [],
  tips = [],
  footerNote = null,
}) {
  const theme = SEVERITY_THEME[severity] || SEVERITY_THEME.warning;
  const resolvedBadge = badgeLabel || theme.badgeLabel;
  const safeDetails = Array.isArray(details)
    ? details.filter((item) => item && item.label && item.value !== undefined && item.value !== null && String(item.value).trim() !== '')
    : [];
  const safeReasons = Array.isArray(reasons)
    ? reasons.map((r) => String(r || '').trim()).filter(Boolean)
    : [];
  const safeTips = Array.isArray(tips) && tips.length > 0
    ? tips.map((t) => String(t || '').trim()).filter(Boolean)
    : [
        'Mở Cài đặt → Bảo mật → Hoạt động đăng nhập để xác nhận hoặc thu hồi phiên lạ.',
        'Đổi mật khẩu ngay nếu bạn nghi ngờ tài khoản đã bị lộ.',
        'Bật xác thực 2 bước (2FA) để tăng thêm lớp bảo vệ khi đăng nhập.',
      ];

  const primaryHref = primaryAction ? safeActionUrl(primaryAction.url) : null;
  const validSecondaryActions = Array.isArray(secondaryActions)
    ? secondaryActions
        .map((action) => ({ label: String(action?.label || '').trim(), url: safeActionUrl(action?.url) }))
        .filter((action) => action.label && action.url)
    : [];

  const detailsRowsHtml = safeDetails
    .map((item, idx) => {
      const borderTop = idx === 0 ? 'none' : '1px solid #e5e7eb';
      return `
        <tr>
          <td class="detail-row-label" valign="top" style="padding:10px 12px 10px 0;border-top:${borderTop};color:#64748b;font-size:13px;line-height:19px;font-weight:500;width:36%;white-space:nowrap;">${escapeHtml(item.label)}</td>
          <td class="detail-row-value" valign="top" style="padding:10px 0;border-top:${borderTop};color:#0f172a;font-size:13px;line-height:19px;font-weight:600;word-break:break-word;">${escapeHtml(item.value)}</td>
        </tr>`;
    })
    .join('');

  const reasonsHtml = safeReasons.length
    ? `
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 18px 0;">
        <tr>
          <td style="padding:0 0 6px 0;color:#64748b;font-size:12px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;">Lý do phát hiện</td>
        </tr>
        <tr>
          <td>
            ${safeReasons
              .map(
                (reason) =>
                  `<span class="reason-pill" style="display:inline-block;margin:0 6px 6px 0;padding:4px 10px;border-radius:999px;background-color:${theme.badgeBg};border:1px solid ${theme.badgeBorder};color:${theme.badgeText};font-size:12px;font-weight:600;line-height:16px;">${escapeHtml(reason)}</span>`,
              )
              .join('')}
          </td>
        </tr>
      </table>`
    : '';

  const detailsCardHtml = safeDetails.length
    ? `
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="details-card" style="margin:0 0 22px 0;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;">
        <tr>
          <td style="padding:6px 16px;">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
              ${detailsRowsHtml}
            </table>
          </td>
        </tr>
      </table>`
    : '';

  const ctaHtml = primaryHref
    ? `
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 ${validSecondaryActions.length ? '10px' : '22px'} 0;">
        <tr>
          <td align="center" style="border-radius:11px;background-color:${theme.ctaBg};">
            <a href="${escapeHtml(primaryHref)}" target="_blank" rel="noopener noreferrer" class="cta-primary" style="display:block;padding:13px 20px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;text-align:center;border-radius:11px;letter-spacing:0.01em;">
              ${escapeHtml(primaryAction.label || 'Kiểm tra hoạt động đăng nhập')}
            </a>
          </td>
        </tr>
      </table>`
    : '';

  const secondaryHtml = validSecondaryActions.length
    ? `
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 22px 0;">
        <tr>
          ${validSecondaryActions
            .map((action, idx) => {
              const padLeft = idx > 0 ? 'padding-left:6px;' : '';
              const padRight = idx < validSecondaryActions.length - 1 ? 'padding-right:6px;' : '';
              return `
                <td class="secondary-col" width="${Math.floor(100 / validSecondaryActions.length)}%" style="${padLeft}${padRight}">
                  <a href="${escapeHtml(action.url)}" target="_blank" rel="noopener noreferrer" class="cta-secondary" style="display:block;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;background-color:#ffffff;color:#0f172a;font-size:12.5px;font-weight:600;text-decoration:none;text-align:center;">
                    ${escapeHtml(action.label)}
                  </a>
                </td>`;
            })
            .join('')}
        </tr>
      </table>`
    : '';

  const tipsHtml = `
    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="tips-box" style="margin:0 0 4px 0;background-color:#f0fdfa;border:1px solid #ccfbf1;border-radius:12px;">
      <tr>
        <td style="padding:14px 16px;">
          <p class="tips-title" style="margin:0 0 8px 0;color:#0f766e;font-size:13px;font-weight:700;line-height:18px;">
            Nếu đây không phải thao tác của bạn:
          </p>
          <ul class="tips-list" style="margin:0;padding:0 0 0 18px;color:#334155;font-size:12.5px;line-height:20px;">
            ${safeTips.map((tip) => `<li style="margin:0 0 3px 0;">${escapeHtml(tip)}</li>`).join('')}
          </ul>
        </td>
      </tr>
    </table>`;

  return `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <meta name="color-scheme" content="light dark">
      <meta name="supported-color-schemes" content="light dark">
      <title>${escapeHtml(title)}</title>
      <style>
        body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
        table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
        img { -ms-interpolation-mode: bicubic; border: 0; }
        @media (prefers-color-scheme: dark) {
          .email-bg { background-color: #0b111b !important; }
          .email-card { background-color: #131c2a !important; border-color: #243044 !important; }
          .email-heading { color: #f1f5f9 !important; }
          .email-text { color: #cbd5e1 !important; }
          .email-muted { color: #94a3b8 !important; }
          .brand-name { color: #f1f5f9 !important; }
          .severity-badge { background-color: ${theme.badgeDarkBg} !important; border-color: ${theme.badgeDarkBorder} !important; color: ${theme.badgeDarkText} !important; }
          .reason-pill { background-color: ${theme.badgeDarkBg} !important; border-color: ${theme.badgeDarkBorder} !important; color: ${theme.badgeDarkText} !important; }
          .details-card { background-color: #0f172a !important; border-color: #243044 !important; }
          .detail-row-label { color: #94a3b8 !important; border-top-color: #1e293b !important; }
          .detail-row-value { color: #f1f5f9 !important; border-top-color: #1e293b !important; }
          .cta-secondary { background-color: #1e293b !important; border-color: #334155 !important; color: #f1f5f9 !important; }
          .tips-box { background-color: #0d2420 !important; border-color: #115e59 !important; }
          .tips-title { color: #5eead4 !important; }
          .tips-list { color: #cbd5e1 !important; }
          .divider { border-top-color: #1e293b !important; }
        }
        @media screen and (max-width: 600px) {
          .email-wrapper { padding: 20px 10px !important; }
          .card-padding { padding: 24px 18px !important; }
          .heading-text { font-size: 20px !important; line-height: 26px !important; }
          .secondary-col { display: block !important; width: 100% !important; padding: 0 0 8px 0 !important; }
          .detail-row-label { width: 42% !important; font-size: 12.5px !important; }
          .detail-row-value { font-size: 12.5px !important; }
        }
      </style>
    </head>
    <body class="email-bg" style="margin:0;padding:0;background-color:#f3f6fb;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;width:100%!important;">
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-bg" style="background-color:#f3f6fb;">
        <tr>
          <td align="center" class="email-wrapper" style="padding:36px 16px;">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width:520px;margin:0 auto;">

              <tr>
                <td align="center" style="padding-bottom:18px;">
                  <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                    <tr>
                      <td valign="middle" style="padding-right:10px;">
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="40" height="40" style="width:40px;height:40px;border-radius:12px;background:${theme.iconBg};">
                          <tr>
                            <td align="center" valign="middle">
                              <span style="color:#ffffff;font-size:18px;font-weight:800;line-height:1;">&#9889;</span>
                            </td>
                          </tr>
                        </table>
                      </td>
                      <td valign="middle">
                        <span class="brand-name" style="font-size:17px;font-weight:800;color:#0f172a;letter-spacing:-0.02em;">TDuyyMessage</span>
                        <br>
                        <span class="email-muted" style="font-size:11.5px;font-weight:600;color:#64748b;letter-spacing:0.02em;">Inbox System Security</span>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>

              <tr>
                <td class="email-card" style="background-color:#ffffff;border-radius:18px;border:1px solid #e2e8f0;overflow:hidden;box-shadow:0 12px 32px rgba(15,23,42,0.06);">
                  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                    <tr>
                      <td style="height:4px;background:${theme.bar};font-size:0;line-height:4px;">&nbsp;</td>
                    </tr>
                    <tr>
                      <td class="card-padding" style="padding:30px 28px 24px 28px;">
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin:0 0 14px 0;">
                          <tr>
                            <td>
                              <span class="severity-badge" style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:${theme.badgeBg};border:1px solid ${theme.badgeBorder};color:${theme.badgeText};font-size:11px;font-weight:700;letter-spacing:0.05em;">
                                ${escapeHtml(resolvedBadge)}
                              </span>
                            </td>
                          </tr>
                        </table>

                        <h1 class="email-heading heading-text" style="margin:0 0 12px 0;color:#0f172a;font-size:22px;line-height:28px;font-weight:800;letter-spacing:-0.02em;">
                          ${escapeHtml(title)}
                        </h1>

                        <p class="email-text" style="margin:0 0 10px 0;color:#334155;font-size:14.5px;line-height:22px;">
                          Xin chào <strong class="email-heading" style="color:#0f172a;">${escapeHtml(fullName || 'bạn')}</strong>,
                        </p>

                        <p class="email-text" style="margin:0 0 18px 0;color:#475569;font-size:14px;line-height:22px;">
                          ${escapeHtml(description)}
                        </p>

                        ${reasonsHtml}
                        ${detailsCardHtml}
                        ${ctaHtml}
                        ${secondaryHtml}
                        ${tipsHtml}
                      </td>
                    </tr>
                    <tr>
                      <td style="padding:0 28px 24px 28px;">
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="divider" style="border-top:1px solid #eef2f7;">
                          <tr>
                            <td style="padding-top:16px;text-align:center;">
                              <p class="email-muted" style="margin:0 0 4px 0;color:#94a3b8;font-size:12px;line-height:18px;">
                                ${escapeHtml(footerNote || 'Email này được gửi tự động từ hệ thống bảo mật TDuyyMessage · Inbox System.')}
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

              <tr>
                <td align="center" style="padding:16px 8px 0 8px;">
                  <p class="email-muted" style="margin:0;color:#94a3b8;font-size:11.5px;line-height:17px;">
                    Vui lòng không phản hồi trực tiếp email này. Nếu cần hỗ trợ, hãy mở Trung tâm Hỗ trợ trong ứng dụng.
                  </p>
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

function buildSubscriptionInvoiceEmailHtml({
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
  providerLabel,
  statusLabel,
  originalAmountFormatted,
  discountAmountFormatted,
  promotionName,
  totalAmountFormatted,
  isSandbox,
  note,
  billingUrl,
  pdfFilename,
}) {
  const safeHref =
    typeof billingUrl === 'string' && /^https?:\/\//i.test(billingUrl.trim())
      ? billingUrl.trim()
      : '';

  const customerRows = [
    { label: 'Họ và tên', value: fullName || '—' },
    { label: 'Email đăng ký', value: email || '—' },
    ...(userPublicId ? [{ label: 'Mã tài khoản', value: userPublicId }] : []),
    ...(phone ? [{ label: 'Số điện thoại', value: phone }] : []),
  ];

  const invoiceRows = [
    { label: 'Mã hóa đơn', value: invoiceId || '—' },
    { label: 'Loại giao dịch', value: eventLabel || 'Thanh toán gói đăng ký' },
    { label: 'Ngày lập', value: issuedAt || '—' },
    { label: 'Gói dịch vụ', value: planName || '—' },
    { label: 'Chu kỳ', value: billingCycleLabel || '—' },
    ...(periodStart || periodEnd
      ? [{ label: 'Thời hạn hiệu lực', value: `${periodStart || '—'} → ${periodEnd || 'Không thời hạn'}` }]
      : []),
    { label: 'Thanh toán qua', value: providerLabel || 'Sandbox' },
    { label: 'Trạng thái', value: statusLabel || 'Thành công' },
    ...(note ? [{ label: 'Ghi chú', value: note }] : []),
  ];

  const renderRows = (rows) =>
    rows
      .map(
        (row, idx) => `
          <tr>
            <td style="padding:9px 0;color:#64748b;font-size:13px;line-height:19px;${idx > 0 ? 'border-top:1px solid #eef2f7;' : ''}width:42%;vertical-align:top;">
              ${escapeHtml(row.label)}
            </td>
            <td style="padding:9px 0;color:#0f172a;font-size:13px;font-weight:600;line-height:19px;${idx > 0 ? 'border-top:1px solid #eef2f7;' : ''}text-align:right;vertical-align:top;word-break:break-word;">
              ${escapeHtml(row.value)}
            </td>
          </tr>
        `,
      )
      .join('');

  return `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <meta name="color-scheme" content="light dark">
      <meta name="supported-color-schemes" content="light dark">
      <title>Hóa đơn ${escapeHtml(invoiceId || '')}</title>
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
      <style>
        * { font-family: 'Inter', sans-serif !important; }
        @media (prefers-color-scheme: dark) {
          .email-bg { background-color: #0b0f19 !important; }
          .email-card { background-color: #161b26 !important; border-color: #262e3d !important; }
          .email-heading { color: #f8fafc !important; }
          .email-text { color: #cbd5e1 !important; }
          .email-muted { color: #94a3b8 !important; }
          .email-section { background-color: #1e2534 !important; border-color: #2d374a !important; }
          .divider { border-color: #262e3d !important; }
        }
        @media screen and (max-width: 600px) {
          .container { width: 100% !important; }
          .card-padding { padding: 24px 18px !important; }
        }
      </style>
    </head>
    <body class="email-bg" style="margin:0;padding:0;background-color:#f1f5f9;font-family:'Inter',sans-serif;-webkit-font-smoothing:antialiased;width:100%!important;">
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-bg" style="background-color:#f1f5f9;padding:36px 14px;">
        <tr>
          <td align="center">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="container" style="max-width:560px;">
              <tr>
                <td class="email-card" style="background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 8px 28px rgba(15,23,42,0.08);">
                  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                    <tr>
                      <td style="height:5px;background:linear-gradient(90deg,#0f9f8e 0%,#14b8a6 55%,#2563eb 100%);font-size:0;line-height:5px;">&nbsp;</td>
                    </tr>
                    <tr>
                      <td class="card-padding" style="padding:32px 28px 24px 28px;">
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:18px;">
                          <tr>
                            <td style="vertical-align:middle;">
                              <div style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#0f9f8e;">
                                TDuyyMessage · Inbox System
                              </div>
                              <h1 class="email-heading" style="margin:6px 0 0 0;color:#0f172a;font-size:22px;font-weight:700;line-height:28px;">
                                Hóa đơn thanh toán gói dịch vụ
                              </h1>
                            </td>
                            <td align="right" style="vertical-align:top;">
                              <span style="display:inline-block;padding:5px 11px;border-radius:999px;background-color:#ecfdf5;border:1px solid #a7f3d0;color:#047857;font-size:11.5px;font-weight:700;white-space:nowrap;">
                                ${escapeHtml(eventLabel || 'Đã thanh toán')}
                              </span>
                            </td>
                          </tr>
                        </table>

                        <p class="email-text" style="margin:0 0 20px 0;color:#475569;font-size:14.5px;line-height:22px;">
                          Xin chào <strong>${escapeHtml(fullName || 'bạn')}</strong>, cảm ơn bạn đã sử dụng dịch vụ. Dưới đây là thông tin chi tiết hóa đơn đã được ghi nhận cho tài khoản của bạn.
                        </p>

                        ${isSandbox ? `
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:18px;">
                          <tr>
                            <td style="padding:10px 14px;border-radius:10px;background-color:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-size:12.5px;line-height:18px;">
                              <strong>Chế độ Sandbox:</strong> Giao dịch thử nghiệm được kích hoạt tức thời để phục vụ kiểm thử.
                            </td>
                          </tr>
                        </table>` : ''}

                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-section" style="margin-bottom:16px;padding:14px 16px;border-radius:12px;background-color:#f8fafc;border:1px solid #e2e8f0;">
                          <tr>
                            <td colspan="2" style="padding-bottom:8px;font-size:11.5px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#64748b;">
                              Thông tin khách hàng
                            </td>
                          </tr>
                          ${renderRows(customerRows)}
                        </table>

                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-section" style="margin-bottom:16px;padding:14px 16px;border-radius:12px;background-color:#f8fafc;border:1px solid #e2e8f0;">
                          <tr>
                            <td colspan="2" style="padding-bottom:8px;font-size:11.5px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#64748b;">
                              Chi tiết hóa đơn &amp; gói đăng ký
                            </td>
                          </tr>
                          ${renderRows(invoiceRows)}
                        </table>

                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:22px;padding:14px 16px;border-radius:12px;background-color:#f0fdfa;border:1px solid #99f6e4;">
                          ${originalAmountFormatted ? `
                          <tr>
                            <td style="padding-bottom:6px;color:#0f766e;font-size:13px;">Giá gốc</td>
                            <td style="padding-bottom:6px;color:#0f766e;font-size:13px;text-align:right;text-decoration:line-through;">${escapeHtml(originalAmountFormatted)}</td>
                          </tr>` : ''}
                          ${discountAmountFormatted ? `
                          <tr>
                            <td style="padding-bottom:8px;color:#047857;font-size:13px;">
                              Giảm giá${promotionName ? ` (${escapeHtml(promotionName)})` : ''}
                            </td>
                            <td style="padding-bottom:8px;color:#047857;font-size:13px;font-weight:600;text-align:right;">-${escapeHtml(discountAmountFormatted)}</td>
                          </tr>` : ''}
                          <tr>
                            <td style="color:#0f172a;font-size:15px;font-weight:700;${originalAmountFormatted || discountAmountFormatted ? 'border-top:1px solid #99f6e4;padding-top:10px;' : ''}">Tổng thanh toán</td>
                            <td style="color:#0f9f8e;font-size:19px;font-weight:700;text-align:right;${originalAmountFormatted || discountAmountFormatted ? 'border-top:1px solid #99f6e4;padding-top:10px;' : ''}">${escapeHtml(totalAmountFormatted || '0 ₫')}</td>
                          </tr>
                        </table>

                        ${pdfFilename ? `
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:18px;padding:11px 14px;border-radius:10px;background-color:#f8fafc;border:1px solid #e2e8f0;">
                          <tr>
                            <td style="color:#334155;font-size:12.5px;line-height:18px;">
                              <strong style="color:#0e7490;">Đính kèm PDF:</strong> Hóa đơn điện tử <span style="font-family:Consolas,monospace;color:#0f172a;">${escapeHtml(pdfFilename)}</span> đã được đính kèm theo email này để bạn lưu trữ hoặc in ấn.
                            </td>
                          </tr>
                        </table>` : ''}

                        ${safeHref ? `
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                          <tr>
                            <td align="center">
                              <a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 24px;border-radius:10px;background-color:#0f9f8e;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">
                                Xem lịch sử hóa đơn
                              </a>
                            </td>
                          </tr>
                        </table>` : ''}
                      </td>
                    </tr>
                    <tr>
                      <td style="padding:0 28px 24px 28px;">
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="divider" style="border-top:1px solid #eef2f7;">
                          <tr>
                            <td style="padding-top:16px;text-align:center;">
                              <p class="email-muted" style="margin:0 0 4px 0;color:#94a3b8;font-size:12px;line-height:18px;">
                                Email này được gửi tự động sau khi thanh toán / gia hạn gói đăng ký trên TDuyyMessage.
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

function buildSubscriptionRenewalReminderEmailHtml({
  fullName,
  email,
  planName,
  billingCycleLabel,
  renewalDate,
  daysRemainingLabel,
  amountFormatted,
  isSandbox,
  billingUrl,
}) {
  const safeHref =
    typeof billingUrl === 'string' && /^https?:\/\//i.test(billingUrl.trim())
      ? billingUrl.trim()
      : '';

  const detailRows = [
    { label: 'Tài khoản nhận', value: email || '—' },
    { label: 'Gói hiện tại', value: planName || '—' },
    { label: 'Chu kỳ thanh toán', value: billingCycleLabel || '—' },
    { label: 'Ngày hết hạn chu kỳ', value: renewalDate || '—' },
    { label: 'Chi phí gia hạn tham khảo', value: amountFormatted || '—' },
    { label: 'Hình thức gia hạn', value: 'Gia hạn thủ công (không tự trừ tiền)' },
  ];

  const renderRows = detailRows
    .map(
      (row, idx) => `
        <tr>
          <td style="padding:9px 0;color:#64748b;font-size:13px;line-height:19px;${idx > 0 ? 'border-top:1px solid #eef2f7;' : ''}width:44%;vertical-align:top;">
            ${escapeHtml(row.label)}
          </td>
          <td style="padding:9px 0;color:#0f172a;font-size:13px;font-weight:600;line-height:19px;${idx > 0 ? 'border-top:1px solid #eef2f7;' : ''}text-align:right;vertical-align:top;word-break:break-word;">
            ${escapeHtml(row.value)}
          </td>
        </tr>
      `,
    )
    .join('');

  return `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <meta name="color-scheme" content="light dark">
      <meta name="supported-color-schemes" content="light dark">
      <title>Nhắc nhở gia hạn gói ${escapeHtml(planName || '')}</title>
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
      <style>
        * { font-family: 'Inter', sans-serif !important; }
        @media (prefers-color-scheme: dark) {
          .email-bg { background-color: #0b0f19 !important; }
          .email-card { background-color: #161b26 !important; border-color: #262e3d !important; }
          .email-heading { color: #f8fafc !important; }
          .email-text { color: #cbd5e1 !important; }
          .email-muted { color: #94a3b8 !important; }
          .email-section { background-color: #1e2534 !important; border-color: #2d374a !important; }
          .divider { border-color: #262e3d !important; }
        }
        @media screen and (max-width: 600px) {
          .container { width: 100% !important; }
          .card-padding { padding: 24px 18px !important; }
        }
      </style>
    </head>
    <body class="email-bg" style="margin:0;padding:0;background-color:#f1f5f9;font-family:'Inter',sans-serif;-webkit-font-smoothing:antialiased;width:100%!important;">
      <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-bg" style="background-color:#f1f5f9;padding:36px 14px;">
        <tr>
          <td align="center">
            <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="container" style="max-width:560px;">
              <tr>
                <td class="email-card" style="background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 8px 28px rgba(15,23,42,0.08);">
                  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                    <tr>
                      <td style="height:5px;background:linear-gradient(90deg,#f59e0b 0%,#0f9f8e 100%);font-size:0;line-height:5px;">&nbsp;</td>
                    </tr>
                    <tr>
                      <td class="card-padding" style="padding:32px 28px 24px 28px;">
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:18px;">
                          <tr>
                            <td style="vertical-align:middle;">
                              <div style="font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#0f9f8e;">
                                TDuyyMessage · Inbox System
                              </div>
                              <h1 class="email-heading" style="margin:6px 0 0 0;color:#0f172a;font-size:22px;font-weight:700;line-height:28px;">
                                Nhắc nhở gia hạn gói dịch vụ
                              </h1>
                            </td>
                            <td align="right" style="vertical-align:top;">
                              <span style="display:inline-block;padding:5px 11px;border-radius:999px;background-color:#fffbeb;border:1px solid #fde68a;color:#b45309;font-size:11.5px;font-weight:700;white-space:nowrap;">
                                ${escapeHtml(daysRemainingLabel || 'Còn 2 ngày')}
                              </span>
                            </td>
                          </tr>
                        </table>

                        <p class="email-text" style="margin:0 0 16px 0;color:#475569;font-size:14.5px;line-height:22px;">
                          Xin chào <strong>${escapeHtml(fullName || 'bạn')}</strong>, gói đăng ký <strong>${escapeHtml(planName || '')}</strong> của bạn sẽ hết hạn vào ngày <strong>${escapeHtml(renewalDate || '—')}</strong>. Hệ thống không tự động trừ tiền — hãy gia hạn thủ công để tiếp tục sử dụng không gián đoạn.
                        </p>

                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:18px;">
                          <tr>
                            <td style="padding:11px 14px;border-radius:10px;background-color:#f0fdfa;border:1px solid #99f6e4;color:#0f766e;font-size:13px;line-height:19px;">
                              Nếu bạn chưa gia hạn trước ngày <strong>${escapeHtml(renewalDate || '—')}</strong>, toàn bộ quyền lợi hiện tại của gói <strong>${escapeHtml(planName || '')}</strong> vẫn tiếp tục có hiệu lực cho đến hết chu kỳ đã thanh toán và sau đó sẽ chuyển về gói Miễn phí.
                            </td>
                          </tr>
                        </table>

                        ${isSandbox ? `
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom:18px;">
                          <tr>
                            <td style="padding:10px 14px;border-radius:10px;background-color:#eff6ff;border:1px solid #bfdbfe;color:#1d4ed8;font-size:12.5px;line-height:18px;">
                              <strong>Chế độ Sandbox:</strong> Gói này được kích hoạt trong môi trường thử nghiệm.
                            </td>
                          </tr>
                        </table>` : ''}

                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-section" style="margin-bottom:22px;padding:14px 16px;border-radius:12px;background-color:#f8fafc;border:1px solid #e2e8f0;">
                          <tr>
                            <td colspan="2" style="padding-bottom:8px;font-size:11.5px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#64748b;">
                              Thông tin gói đăng ký
                            </td>
                          </tr>
                          ${renderRows}
                        </table>

                        ${safeHref ? `
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                          <tr>
                            <td align="center">
                              <a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:11px 24px;border-radius:10px;background-color:#0f9f8e;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">
                                Gia hạn hoặc quản lý gói
                              </a>
                            </td>
                          </tr>
                        </table>` : ''}
                      </td>
                    </tr>
                    <tr>
                      <td style="padding:0 28px 24px 28px;">
                        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="divider" style="border-top:1px solid #eef2f7;">
                          <tr>
                            <td style="padding-top:16px;text-align:center;">
                              <p class="email-muted" style="margin:0 0 4px 0;color:#94a3b8;font-size:12px;line-height:18px;">
                                Email này được gửi tự động trước 2 ngày khi gói đăng ký trả phí trên TDuyyMessage sắp đến kỳ gia hạn.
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

const {
  SUBSCRIPTION_RENEWAL_FAILURE_REASONS,
  buildSubscriptionRenewalFailedEmailHtml,
  buildSubscriptionRenewalSuccessEmailHtml,
  resolveRenewalFailureMeta,
} = require('./subscriptionRenewalMailTemplates');

module.exports = {
  SUBSCRIPTION_RENEWAL_FAILURE_REASONS,
  buildEmailVerificationHtml,
  buildPasswordResetEmailHtml,
  buildSecurityAlertEmailHtml,
  buildSubscriptionInvoiceEmailHtml,
  buildSubscriptionRenewalFailedEmailHtml,
  buildSubscriptionRenewalReminderEmailHtml,
  buildSubscriptionRenewalSuccessEmailHtml,
  resolveRenewalFailureMeta,
};
