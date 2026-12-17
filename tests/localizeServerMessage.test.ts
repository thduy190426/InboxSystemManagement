import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { localizeFieldErrors, localizeServerMessage } from '../src/utils/localizeServerMessage.ts'

describe('localizeServerMessage & localizeFieldErrors', () => {
  it('preserves original Vietnamese messages when active locale is vi', () => {
    const lockedMsg =
      'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết!'
    assert.equal(localizeServerMessage(lockedMsg, 'vi'), lockedMsg)
    assert.equal(localizeServerMessage('Email hoặc mật khẩu không đúng!', 'vi-VN'), 'Email hoặc mật khẩu không đúng!')
  })

  it('translates static backend lock, auth, privacy, and admin messages to English', () => {
    assert.equal(
      localizeServerMessage(
        'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết!',
        'en',
      ),
      'Your account has been locked by an Administrator. Please contact an Administrator for more details!',
    )
    assert.equal(localizeServerMessage('Email hoặc mật khẩu không đúng!', 'en'), 'Incorrect email or password!')
    assert.equal(
      localizeServerMessage('Mật khẩu hiện tại không đúng!', 'en-US'),
      'Current password is incorrect!',
    )
    assert.equal(
      localizeServerMessage('Đã cập nhật trạng thái phiếu hỗ trợ!', 'en'),
      'Support ticket status updated!',
    )
  })

  it('translates parameterized OTP, cooldown, upload, and password validation messages', () => {
    assert.equal(
      localizeServerMessage('Mã xác thực không đúng! Bạn còn 4 lần thử.', 'en'),
      'Incorrect verification code! You have 4 attempts left.',
    )
    assert.equal(
      localizeServerMessage('Mã xác thực không đúng! Bạn còn 1 lần thử.', 'en'),
      'Incorrect verification code! You have 1 attempt left.',
    )
    assert.equal(
      localizeServerMessage('Vui lòng đợi 45 giây trước khi yêu cầu gửi lại mã mới!', 'en'),
      'Please wait 45 seconds before requesting a new code!',
    )
    assert.equal(
      localizeServerMessage('Định dạng tệp (.exe) đã bị Quản trị viên chặn tải lên!', 'en'),
      'File format (.exe) is blocked by the Administrator!',
    )
    assert.equal(
      localizeServerMessage('Tệp vượt quá giới hạn dung lượng tối đa (25 MB)!', 'en'),
      'File exceeds the maximum size limit (25 MB)!',
    )
    assert.equal(
      localizeServerMessage('Mật khẩu phải ít nhất 8 ký tự!, có chữ hoa!, có ký tự đặc biệt!!', 'en'),
      'Password must be at least 8 characters, include an uppercase letter, include a special character!',
    )
  })

  it('translates nested validation error maps cleanly', () => {
    const localized = localizeFieldErrors(
      {
        email: 'Email không hợp lệ!',
        password: 'Mật khẩu mới phải không chứa khoảng trắng!, có chữ số!!'.replace('!!', '!'),
        handle: 'Tên định danh đã được sử dụng!',
      },
      'en',
    )
    assert.deepEqual(localized, {
      email: 'Please enter a valid email address!',
      password: 'New password must not contain spaces, include a number!',
      handle: 'This @handle is already taken!',
    })
  })
})
