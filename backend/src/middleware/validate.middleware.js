const { z } = require('zod')

function formatZodIssues(issues = []) {
  return issues.map((issue) => ({
    path: Array.isArray(issue.path) ? issue.path.join('.') : '',
    message: issue.message,
  }))
}

function validateRequest(schemas = {}) {
  return function zodValidationMiddleware(request, response, next) {
    const targets = ['params', 'query', 'body']
    for (const target of targets) {
      const schema = schemas[target]
      if (!schema) continue
      const parsed = schema.safeParse(request[target] ?? {})
      if (!parsed.success) {
        const firstMessage = parsed.error.issues[0]?.message || 'Dữ liệu đầu vào không hợp lệ'
        return response.status(422).json({
          code: 'VALIDATION_ERROR',
          message: firstMessage,
          details: formatZodIssues(parsed.error.issues),
        })
      }
      request[target] = parsed.data
    }
    return next()
  }
}

const supportTicketCreateSchema = {
  body: z.object({
    name: z.string().trim().min(2, 'Vui lòng nhập họ tên hợp lệ (2 - 120 ký tự)').max(120, 'Vui lòng nhập họ tên hợp lệ (2 - 120 ký tự)'),
    email: z.string().trim().toLowerCase().email('Vui lòng nhập địa chỉ email hợp lệ').max(190, 'Vui lòng nhập địa chỉ email hợp lệ'),
    category: z.enum(['2fa_recovery', 'e2ee_verify', 'account_appeal', 'bug_report', 'billing', 'other']).optional().default('other'),
    subject: z.string().trim().min(4, 'Tiêu đề cần có từ 4 đến 180 ký tự').max(180, 'Tiêu đề cần có từ 4 đến 180 ký tự'),
    message: z.string().trim().min(10, 'Nội dung chi tiết cần có từ 10 đến 4000 ký tự').max(4000, 'Nội dung chi tiết cần có từ 10 đến 4000 ký tự'),
  }),
}

const supportTicketLookupSchema = {
  query: z.object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^SUP-[A-Z0-9]{4,12}$/, 'Mã phiếu hỗ trợ không hợp lệ (VD: SUP-A1B2C3)'),
    email: z.string().trim().toLowerCase().email('Vui lòng nhập email đã dùng khi gửi phiếu hỗ trợ').max(190),
  }),
}

const adminAnnouncementSchema = {
  body: z.object({
    title: z.string().trim().min(3, 'Tiêu đề thông báo cần có từ 3 đến 140 ký tự').max(140, 'Tiêu đề thông báo cần có từ 3 đến 140 ký tự'),
    body: z.string().trim().min(10, 'Nội dung thông báo cần có ít nhất 10 ký tự').max(20000, 'Nội dung thông báo vượt quá giới hạn cho phép'),
    format: z.enum(['plain', 'markdown', 'html'], { message: 'Định dạng thông báo không hợp lệ' }).optional().default('plain'),
    audience: z.enum(['all', 'online'], { message: 'Đối tượng nhận thông báo không hợp lệ' }).default('all'),
  }),
}

const subscriptionCheckoutSchema = {
  body: z.object({
    planTier: z.enum(['plus', 'pro'], { message: 'Gói nâng cấp phải là plus hoặc pro' }),
    billingCycle: z.enum(['monthly', 'yearly'], { message: 'Chu kỳ thanh toán phải là monthly hoặc yearly' }).default('monthly'),
    provider: z.enum(['sandbox', 'vnpay', 'momo', 'stripe']).optional().default('sandbox'),
    couponCode: z.string().trim().max(40).optional(),
    idempotencyKey: z.string().trim().min(8).max(120).optional(),
  }),
}

const subscriptionQuoteSchema = {
  body: z.object({
    planTier: z.enum(['plus', 'pro'], { message: 'Gói nâng cấp phải là plus hoặc pro' }),
    billingCycle: z.enum(['monthly', 'yearly'], { message: 'Chu kỳ thanh toán phải là monthly hoặc yearly' }).default('monthly'),
    couponCode: z.string().trim().max(40).optional(),
  }),
}

module.exports = {
  z,
  validateRequest,
  supportTicketCreateSchema,
  supportTicketLookupSchema,
  adminAnnouncementSchema,
  subscriptionCheckoutSchema,
  subscriptionQuoteSchema,
}
