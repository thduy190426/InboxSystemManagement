import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { localizeFieldErrors, localizeServerMessage } from '../src/utils/localizeServerMessage.ts'

describe('localizeServerMessage & localizeFieldErrors', () => {
  it('preserves original Vietnamese messages when active locale is vi', () => {
    const lockedMsg =
      'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết.'
    assert.equal(localizeServerMessage(lockedMsg, 'vi'), lockedMsg)
    assert.equal(localizeServerMessage('Email hoặc mật khẩu không đúng', 'vi-VN'), 'Email hoặc mật khẩu không đúng')
  })

  it('translates static backend lock, auth, privacy, and admin messages to English', () => {
    assert.equal(
      localizeServerMessage(
        'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết.',
        'en',
      ),
      'Your account has been locked by an Administrator. Please contact an Administrator for more details.',
    )
    assert.equal(
      localizeServerMessage(
        'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết!',
        'en',
      ),
      'Your account has been locked by an Administrator. Please contact an Administrator for more details.',
    )
    assert.equal(localizeServerMessage('Email hoặc mật khẩu không đúng', 'en'), 'Incorrect email or password')
    assert.equal(
      localizeServerMessage('Mật khẩu hiện tại không đúng', 'en-US'),
      'Current password is incorrect',
    )
    assert.equal(
      localizeServerMessage('Đã cập nhật trạng thái phiếu hỗ trợ', 'en'),
      'Support ticket status updated',
    )
  })

  it('translates parameterized OTP, cooldown, upload, and password validation messages', () => {
    assert.equal(
      localizeServerMessage('Mã xác thực không đúng. Bạn còn 4 lần thử.', 'en'),
      'Incorrect verification code. You have 4 attempts left.',
    )
    assert.equal(
      localizeServerMessage('Mã xác thực không đúng! Bạn còn 1 lần thử.', 'en'),
      'Incorrect verification code. You have 1 attempt left.',
    )
    assert.equal(
      localizeServerMessage('Vui lòng đợi 45 giây trước khi yêu cầu gửi lại mã mới', 'en'),
      'Please wait 45 seconds before requesting a new code',
    )
    assert.equal(
      localizeServerMessage('Định dạng tệp (.exe) đã bị Quản trị viên chặn tải lên', 'en'),
      'File format (.exe) is blocked by the Administrator',
    )
    assert.equal(
      localizeServerMessage('Tệp vượt quá giới hạn dung lượng tối đa (25 MB)', 'en'),
      'File exceeds the maximum size limit (25 MB)',
    )
    assert.equal(
      localizeServerMessage('Mật khẩu phải ít nhất 8 ký tự!, có chữ hoa!, có ký tự đặc biệt!!', 'en'),
      'Password must be at least 8 characters, include an uppercase letter, include a special character',
    )
  })

  it('translates nested validation error maps cleanly', () => {
    const localized = localizeFieldErrors(
      {
        email: 'Email không hợp lệ',
        password: 'Mật khẩu mới phải không chứa khoảng trắng!, có chữ số!!'.replace('!!', '!'),
        handle: 'Tên định danh đã được sử dụng',
      },
      'en',
    )
    assert.deepEqual(localized, {
      email: 'Please enter a valid email address',
      password: 'New password must not contain spaces, include a number',
      handle: 'This @handle is already taken',
    })
  })

  it('translates subscription and billing toast messages cleanly between vi and en', () => {
    const downgradeMsg =
      'Bạn đang sử dụng gói cao hơn. Vui lòng hủy gia hạn và chờ hết chu kỳ hiện tại để chuyển xuống gói thấp hơn.'
    assert.equal(localizeServerMessage(downgradeMsg, 'vi'), downgradeMsg)
    assert.equal(
      localizeServerMessage(downgradeMsg, 'en'),
      'You are currently on a higher plan. Please cancel auto-renewal and wait until the end of the current billing period to switch to a lower plan.',
    )
    assert.equal(
      localizeServerMessage('Đã hủy gia hạn tự động. Quyền lợi hiện tại vẫn giữ đến hết chu kỳ.', 'en'),
      'Auto-renewal canceled. Your current benefits remain active until the end of the billing period.',
    )
    assert.equal(
      localizeServerMessage('Đã khôi phục gia hạn tự động cho gói hiện tại', 'en'),
      'Auto-renewal resumed for your current plan',
    )
    assert.equal(
      localizeServerMessage('Đã kích hoạt gói PRO thành công', 'en'),
      'PRO plan activated successfully',
    )
    assert.equal(
      localizeServerMessage(
        'Bạn đang sử dụng gói PRO còn hiệu lực đến ngày 25/01/2027. Không thể đăng ký trùng gói cùng loại khi chưa hết chu kỳ hiện tại.',
        'en',
      ),
      'You already have an active PRO plan until 25/01/2027. You cannot subscribe to the same plan again before the current period ends.',
    )
    assert.equal(
      localizeServerMessage(
        'Bạn đang sử dụng gói PRO vĩnh viễn. Không thể đăng ký trùng gói cùng loại.',
        'en',
      ),
      'You already have a lifetime PRO plan. You cannot subscribe to the same plan again.',
    )
  })

  it('translates admin promotion, broadcast, plan limits, login security, upload, and rate-limit messages', () => {
    assert.equal(
      localizeServerMessage('Đã gửi thông báo tới 12 người dùng', 'en'),
      'Announcement sent to 12 users',
    )
    assert.equal(
      localizeServerMessage('Đã tạo chương trình khuyến mãi "Tết 2027" thành công', 'en'),
      'Promotion "Tết 2027" created successfully',
    )
    assert.equal(
      localizeServerMessage('Đã bật khuyến mãi "Tết 2027"', 'en'),
      'Promotion "Tết 2027" enabled',
    )
    assert.equal(
      localizeServerMessage('Đã cập nhật cấu hình gói PRO thành công', 'en'),
      'PRO plan configuration updated successfully',
    )
    assert.equal(
      localizeServerMessage(
        'Gói hiện tại hỗ trợ gửi tệp tối đa 15 MB. Nâng cấp lên gói Pro để gửi tệp lớn hơn.',
        'en',
      ),
      'Your current plan supports files up to 15 MB. Upgrade to Pro to upload larger files.',
    )
    assert.equal(
      localizeServerMessage(
        'Gói hiện tại cho phép ghim tối đa 3 hội thoại. Nâng cấp lên gói Pro để ghim thêm.',
        'en',
      ),
      'Your current plan allows pinning up to 3 conversation(s). Upgrade to Pro to pin more.',
    )
    assert.equal(
      localizeServerMessage('Đã bỏ ghi nhớ thiết bị tin cậy', 'en'),
      'Trusted device removed',
    )
    assert.equal(
      localizeServerMessage('Vui lòng đợi 30 giây trước khi gửi lại mã xác minh', 'en'),
      'Please wait 30 seconds before resending the verification code',
    )
    assert.equal(
      localizeServerMessage('Nội dung tệp nén hoặc tài liệu Office không hợp lệ', 'en'),
      'Invalid archive or Office document content',
    )
    assert.equal(
      localizeServerMessage('Bạn bình luận quá nhanh. Vui lòng chậm lại một chút.', 'en'),
      'Commenting too quickly. Please slow down a little.',
    )
    assert.equal(
      localizeServerMessage('Giá tháng (VND) phải là số nguyên từ 0 đến 100000000', 'en'),
      'Monthly price (VND) must be an integer between 0 and 100000000',
    )
    assert.equal(
      localizeServerMessage('Phiên đăng nhập này đã được đăng xuất.', 'en'),
      'This session has been logged out.',
    )
    assert.equal(
      localizeServerMessage('Phiên đăng nhập này đã được đăng xuất.', 'vi'),
      'Phiên đăng nhập này đã được đăng xuất.',
    )
    assert.equal(
      localizeServerMessage('Cổng thanh toán MoMo chưa được cấu hình', 'en'),
      'MoMo payment gateway is not configured',
    )
    assert.equal(
      localizeServerMessage('Đã hủy liên kết google', 'en'),
      'Unlinked google',
    )
    assert.equal(
      localizeServerMessage('Nhóm đã đạt giới hạn tối đa 200 thành viên', 'en'),
      'Group has reached the maximum of 200 members',
    )
    assert.equal(
      localizeServerMessage('Tin nhắn không được vượt quá 4000 ký tự', 'en'),
      'Message must not exceed 4000 characters',
    )
    assert.equal(
      localizeServerMessage('Mỗi cuộc trò chuyện chỉ có thể ghim tối đa 5 tin nhắn', 'en'),
      'Each conversation can pin at most 5 messages',
    )
    assert.equal(
      localizeServerMessage('Đã tạo mã giảm giá "TET2027"', 'en'),
      'Coupon "TET2027" created',
    )
    assert.equal(
      localizeServerMessage('Đã cập nhật mã giảm giá "TET2027"', 'en'),
      'Coupon "TET2027" updated',
    )
    assert.equal(
      localizeServerMessage('Đã xóa mã giảm giá "TET2027"', 'en'),
      'Coupon "TET2027" deleted',
    )
    assert.equal(
      localizeServerMessage('Đơn hàng tối thiểu 50.000₫ để áp dụng mã này', 'en'),
      'Minimum order of 50.000₫ required to apply this code',
    )
  })
})
