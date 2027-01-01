const EXACT_SERVER_MESSAGES: Record<string, string> = {
  // Auth, Login, Register, OTP, Password Reset, OAuth, Maintenance
  'Tài khoản của bạn đã bị khoá bởi Quản trị viên. Vui lòng liên hệ với Quản trị viên để biết thêm chi tiết.':
    'Your account has been locked by an Administrator. Please contact an Administrator for more details.',
  'Tài khoản của bạn đã bị khóa bởi Quản trị viên.':
    'Your account has been locked by an Administrator.',
  'Tài khoản của bạn đã bị khóa sau khi Quản trị viên xử lý báo cáo vi phạm.':
    'Your account has been locked following a moderation report review.',
  'Tài khoản của bạn đã bị xóa bởi Quản trị viên.':
    'Your account has been deleted by an Administrator.',
  'Tài khoản của bạn đã được vô hiệu hoá tạm thời':
    'Your account has been temporarily deactivated',
  'Tài khoản của bạn đã tạm vô hiệu hóa.':
    'Your account has been temporarily deactivated.',
  'Tài khoản đã bị xóa.':
    'Account has been deleted.',
  'Tài khoản đã được xoá':
    'Account has been deleted',
  'Tài khoản chưa xác thực Email. Vui lòng nhập mã OTP để kích hoạt tài khoản.':
    'Your email is not verified yet. Please enter the OTP code to activate your account.',
  'Tài khoản đã tồn tại':
    'An account with this email already exists',
  'Không tìm thấy tài khoản cần xác thực':
    'Account to verify not found',
  'Không tìm thấy tài khoản':
    'Account not found',
  'Email hoặc mật khẩu không đúng':
    'Incorrect email or password',
  'Email này đã được sử dụng':
    'This email is already in use',
  'Email này đã được xác thực trước đó':
    'This email has already been verified',
  'Email tài khoản này đã được xác minh trước đó':
    'This account email is already verified',
  'Số điện thoại đã được sử dụng':
    'This phone number is already in use',
  'Số điện thoại này đã được sử dụng':
    'This phone number is already in use',
  'Hệ thống đang bảo trì. Vui lòng quay lại sau.':
    'The system is currently under maintenance. Please come back later.',
  'Hệ thống hiện đang tạm đóng đăng ký tài khoản mới':
    'New account registration is currently paused by the Administrator',
  'Xác minh reCAPTCHA không hợp lệ. Vui lòng thử lại.':
    'Invalid reCAPTCHA verification. Please try again.',
  'Vui lòng hoàn tất xác minh reCAPTCHA trước khi tiếp tục.':
    'Please complete the reCAPTCHA verification before continuing.',
  'Hệ thống xác minh reCAPTCHA chưa được cấu hình đầy đủ. Vui lòng thử lại sau.':
    'reCAPTCHA verification is not fully configured on the server. Please try again later.',
  'Không thể kết nối dịch vụ xác minh reCAPTCHA. Vui lòng thử lại sau.':
    'Unable to reach the reCAPTCHA verification service. Please try again later.',
  'Đăng nhập thành công':
    'Signed in successfully',
  'Đăng xuất thành công':
    'Signed out successfully',
  'Xác thực Email thành công. Bạn có thể đăng nhập ngay.':
    'Email verified successfully. You can sign in now.',
  'Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.':
    'Password reset successfully. Please sign in with your new password.',
  'Chưa gửi được Email chứa mã xác thực. Vui lòng thử lại sau ít phút.':
    'Could not send the verification email yet. Please try again in a few minutes.',
  'Chưa gửi được email đặt lại mật khẩu. Vui lòng thử lại sau ít phút.':
    'Could not send the password reset email yet. Please try again in a few minutes.',
  'Đăng nhập bằng Google chưa được cấu hình trên máy chủ':
    'Google Sign-In is not configured on the server',
  'Đăng nhập bằng Facebook chưa được cấu hình trên máy chủ':
    'Facebook Sign-In is not configured on the server',
  'Google token không khớp ứng dụng đã cấu hình':
    'Google token does not match the configured application',
  'Facebook token không khớp ứng dụng đã cấu hình':
    'Facebook token does not match the configured application',
  'Token Google không hợp lệ':
    'Invalid Google token',
  'Token Facebook không hợp lệ':
    'Invalid Facebook token',
  'Thiếu mã xác thực Google':
    'Missing Google authorization code',
  'Thiếu mã xác thực Facebook':
    'Missing Facebook authorization code',
  'Tài khoản Google chưa có Email hoặc chưa được xác thực':
    'This Google account has no email or is not verified',
  'Dữ liệu đăng ký không hợp lệ':
    'Invalid registration details',
  'Dữ liệu đăng nhập không hợp lệ':
    'Invalid login details',
  'Dữ liệu đặt lại mật khẩu không hợp lệ':
    'Invalid password reset details',
  'Dữ liệu đổi mật khẩu không hợp lệ':
    'Invalid change password details',
  'Dữ liệu gửi lại mã không hợp lệ':
    'Invalid resend code request',
  'Dữ liệu quên mật khẩu không hợp lệ':
    'Invalid forgot password request',
  'Dữ liệu xác thực không hợp lệ':
    'Invalid verification details',
  'Mã xác thực không đúng':
    'Incorrect verification code',
  'Mã xác thực không hợp lệ':
    'Invalid verification code',
  'Mã xác thực không hợp lệ hoặc đã hết hạn':
    'Verification code is invalid or has expired',
  'Mã xác thực 6 số không đúng':
    'Incorrect 6-digit verification code',
  'Mã đặt lại mật khẩu không đúng':
    'Incorrect password reset code',
  'Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn':
    'Password reset code is invalid or has expired',
  'Giao dịch này đã được xử lý trước đó':
    'This transaction has already been processed',
  'Đã hủy gia hạn tự động. Quyền lợi hiện tại vẫn giữ đến hết chu kỳ.':
    'Auto-renewal canceled. Your current benefits remain active until the end of the billing period.',
  'Đã khôi phục gia hạn tự động cho gói hiện tại':
    'Auto-renewal resumed for your current plan',
  'Bạn đang sử dụng gói cao hơn. Vui lòng hủy gia hạn và chờ hết chu kỳ hiện tại để chuyển xuống gói thấp hơn.':
    'You are currently on a higher plan. Please cancel auto-renewal and wait until the end of the current billing period to switch to a lower plan.',
  'Gói đăng ký cần chọn là Plus hoặc Pro':
    'Please select the Plus or Pro plan',
  'Chu kỳ thanh toán phải là tháng (monthly) hoặc năm (yearly)':
    'Billing cycle must be monthly or yearly',
  'Không tìm thấy tài khoản người dùng':
    'User account not found',
  'Khóa idempotency đã được sử dụng cho một giao dịch khác':
    'This idempotency key has already been used for another transaction',
  'Bạn chưa có gói trả phí đang hoạt động':
    'You do not have an active paid subscription',
  'Gói vĩnh viễn không cần hủy gia hạn':
    'Lifetime plans do not require canceling auto-renewal',
  'Gói đăng ký phải là free, plus hoặc pro':
    'Subscription plan must be free, plus, or pro',
  'Chu kỳ cấp gói không hợp lệ':
    'Invalid subscription billing cycle',
  'Số ngày hiệu lực phải từ 1 đến 3650 ngày':
    'Duration must be between 1 and 3650 days',
  'Thông tin gói đăng ký không hợp lệ':
    'Invalid subscription plan details',
  'Hạng gói đăng ký không hợp lệ':
    'Invalid subscription plan tier',
  'Thông tin khuyến mãi không hợp lệ':
    'Invalid promotion details',
  'Mã khuyến mãi không hợp lệ':
    'Invalid promotion ID',
  'Không tìm thấy chương trình khuyến mãi':
    'Promotion not found',
  'Bạn không có quyền thay đổi gói của tài khoản ngang hàng hoặc cao hơn':
    'You do not have permission to change the plan of an equal or higher-role account',
  'Bạn đã nhập sai mã xác thực quá 5 lần. Vui lòng yêu cầu gửi lại mã mới.':
    'Too many incorrect verification attempts (5). Please request a new code.',
  'Bạn đã nhập sai mã xác thực quá nhiều lần. Vui lòng yêu cầu gửi lại mã mới.':
    'Too many incorrect verification attempts. Please request a new code.',
  'Bạn đã nhập sai mã đặt lại mật khẩu quá 5 lần. Vui lòng yêu cầu mã mới.':
    'Too many incorrect password reset attempts (5). Please request a new code.',
  'Bạn đã nhập sai mã đặt lại mật khẩu quá nhiều lần. Vui lòng yêu cầu gửi lại mã mới.':
    'Too many incorrect password reset attempts. Please request a new code.',

  // 2FA & Sessions & Auth Middleware
  'Yêu cầu xác thực 2 bước.':
    'Two-factor authentication is required.',
  'Tài khoản chưa kích hoạt xác thực 2 bước':
    'Two-factor authentication is not enabled for this account',
  'Tài khoản này chưa bật xác thực 2 bước (2FA)':
    'This account does not have Two-Factor Auth (2FA) enabled',
  'Đã bật 2FA thành công':
    'Two-Factor Auth (2FA) enabled successfully',
  'Đã tắt 2FA thành công':
    'Two-Factor Auth (2FA) disabled successfully',
  'Đã tạo lại bộ mã dự phòng mới':
    'New backup recovery codes generated',
  'Phiên thiết lập 2FA đã hết hạn. Vui lòng tạo lại mã QR.':
    '2FA setup session expired. Please generate a new QR code.',
  'Bạn đã nhập sai mã 2FA quá 5 lần. Vui lòng đăng nhập lại.':
    'Too many incorrect 2FA attempts (5). Please sign in again.',
  'Bạn đã nhập sai mã 2FA quá 5 lần. Vui lòng tạo lại mã QR.':
    'Too many incorrect 2FA attempts (5). Please generate a new QR code.',
  'Bạn đã nhập sai mã 2FA quá nhiều lần. Vui lòng tạo lại mã QR.':
    'Too many incorrect 2FA attempts. Please generate a new QR code.',
  'Nhập sai mã 2FA quá nhiều lần. Vui lòng đăng nhập lại.':
    'Too many incorrect 2FA attempts. Please sign in again.',
  'Vui lòng nhập mã xác thực 2FA hoặc mã dự phòng':
    'Please enter your 2FA code or a backup recovery code',
  'Vui lòng nhập mã xác thực 6 số':
    'Please enter the 6-digit verification code',
  'Vui lòng nhập mật khẩu hiện tại':
    'Please enter your current password',
  'Mật khẩu hiện tại không đúng':
    'Current password is incorrect',
  'Mật khẩu không đúng':
    'Incorrect password',
  'Mật khẩu đã thay đổi trên thiết bị khác.':
    'Your password was changed on another device.',
  'Lỗi xác thực':
    'Authentication error',
  'Bạn cần đăng nhập để tiếp tục':
    'Please sign in to continue',
  'Vui lòng đăng nhập':
    'Please sign in',
  'Phiên đăng nhập đã hết hạn':
    'Your session has expired',
  'Phiên đăng nhập không còn hợp lệ':
    'Session is no longer valid',
  'Phiên đăng nhập không hợp lệ hoặc đã hết hạn':
    'Session is invalid or has expired',
  'Phiên đăng nhập không hợp lệ':
    'Invalid session',
  'Phiên đăng nhập không tồn tại hoặc đã bị thu hồi':
    'Session not found or already revoked',
  'Phiên đăng nhập đã bị đăng xuất từ xa.':
    'This session was signed out remotely.',
  'Phiên đăng nhập này đã bị thu hồi.':
    'This session has been revoked.',
  'Phiên đăng nhập này đã được đăng xuất.':
    'This session has been logged out.',
  'Phiên đăng nhập này đã bị Quản trị viên thu hồi.':
    'This session has been revoked by an Administrator.',
  'Tất cả phiên đăng nhập của bạn đã bị Quản trị viên thu hồi.':
    'All of your sessions have been revoked by an Administrator.',
  'Không tìm thấy phiên đăng nhập':
    'Session not found',
  'Đã thu hồi phiên đăng nhập':
    'Session revoked',
  'Đã đăng xuất khỏi các thiết bị khác':
    'Signed out of all other devices',
  'Đã đăng xuất toàn bộ phiên đăng nhập của người dùng':
    'All user sessions have been signed out',
  'Đã gỡ xác thực 2 bước (2FA) và thu hồi các phiên hiện có':
    'Two-Factor Auth (2FA) removed and active sessions revoked',
  'Xác thực 2 bước (2FA) của bạn đã được Quản trị viên đặt lại. Vui lòng đăng nhập lại.':
    'Your Two-Factor Auth (2FA) was reset by an Administrator. Please sign in again.',

  // Validation Errors (Auth, Profile, Safety, Settings)
  'Email là bắt buộc': 'Email is required',
  'Email không hợp lệ': 'Please enter a valid email address',
  'Email không được vượt quá 190 ký tự': 'Email must not exceed 190 characters',
  'Họ và tên là bắt buộc': 'Full name is required',
  'Họ và tên phải có ít nhất 2 ký tự': 'Full name must be at least 2 characters',
  'Họ và tên không được vượt quá 120 ký tự': 'Full name must not exceed 120 characters',
  'Họ và tên chỉ được chứa chữ cái, khoảng trắng, dấu gạch nối hoặc dấu nháy':
    'Full name may only contain letters, spaces, hyphens, or apostrophes',
  'Họ tên phải có ít nhất 2 ký tự': 'Full name must be at least 2 characters',
  'Giới tính là bắt buộc': 'Gender is required',
  'Giới tính không hợp lệ': 'Invalid gender',
  'Số điện thoại không hợp lệ': 'Invalid phone number',
  'Số điện thoại phải có 9-15 chữ số và có thể bắt đầu bằng dấu +':
    'Phone number must be 9-15 digits and may start with +',
  'Mật khẩu là bắt buộc': 'Password is required',
  'Xác nhận mật khẩu là bắt buộc': 'Password confirmation is required',
  'Mật khẩu xác nhận không khớp': 'Passwords do not match',
  'Mật khẩu hiện tại là bắt buộc': 'Current password is required',
  'Mật khẩu mới là bắt buộc': 'New password is required',
  'Mật khẩu mới phải khác mật khẩu hiện tại': 'New password must differ from current password',
  'Xác nhận mật khẩu mới là bắt buộc': 'Confirm new password is required',
  'Mật khẩu mới xác nhận không khớp': 'New passwords do not match',
  'Kênh xác thực không hợp lệ': 'Invalid verification channel',
  'Mã xác thực là bắt buộc': 'Verification code is required',
  'Mã xác thực phải gồm 6 chữ số': 'Verification code must be 6 digits',
  'Tên hiển thị là bắt buộc': 'Display name is required',
  'Tên hiển thị phải có ít nhất 2 ký tự': 'Display name must be at least 2 characters',
  'Tên hiển thị không được vượt quá 50 ký tự': 'Display name must not exceed 50 characters',
  'Tên hiển thị không được vượt quá 80 ký tự': 'Display name must not exceed 80 characters',
  'Tên định danh đã được sử dụng': 'This @handle is already taken',
  'Tên định danh phải có 3-32 ký tự (chữ thường, số, ., _), không chứa ".." và không trùng từ khóa hệ thống':
    'Handle must be 3-32 characters (lowercase letters, numbers, ., _), without ".." or reserved system names',
  'Địa chỉ không được vượt quá 200 ký tự': 'Address must not exceed 200 characters',
  'Giới thiệu không được vượt quá 300 ký tự': 'Bio must not exceed 300 characters',
  'Trạng thái không được vượt quá 100 ký tự': 'Status message must not exceed 100 characters',
  'Ngày sinh không hợp lệ': 'Invalid birth date',
  'Ngày sinh không được lớn hơn ngày hiện tại': 'Birth date cannot be in the future',
  'Năm sinh không hợp lệ': 'Invalid birth year',
  'Người dùng phải từ 13 tuổi trở lên': 'Users must be at least 13 years old',
  'Thiết lập quyền riêng tư không hợp lệ': 'Invalid privacy setting',
  'Thiết lập trạng thái hoạt động không hợp lệ': 'Invalid activity status setting',
  'Dữ liệu hồ sơ không hợp lệ': 'Invalid profile details',
  'Dữ liệu xác nhận vô hiệu hoá tài khoản không hợp lệ': 'Invalid account deactivation details',
  'Dữ liệu xác nhận xoá tài khoản không hợp lệ': 'Invalid account deletion details',
  'Vui lòng nhập chính xác "XOA TAI KHOAN" hoặc "DELETE ACCOUNT" để xác nhận':
    'Please type "XOA TAI KHOAN" or "DELETE ACCOUNT" exactly to confirm',
  'Tài khoản Quản trị viên không thể tự vô hiệu hóa': 'Administrator accounts cannot self-deactivate',
  'Tài khoản Quản trị viên không thể tự xóa': 'Administrator accounts cannot self-delete',

  // User Profile & Account Safety & Milestones
  'Cập nhật hồ sơ thành công': 'Profile updated successfully',
  'Cập nhật ảnh đại diện thành công': 'Avatar updated successfully',
  'Cập nhật ảnh bìa thành công': 'Cover photo updated successfully',
  'Đã cập nhật thiết lập quyền riêng tư': 'Privacy settings updated',
  'Vui lòng chọn ảnh đại diện': 'Please choose an avatar image',
  'Vui lòng chọn ảnh bìa': 'Please choose a cover image',
  'Không thể lưu ảnh đại diện': 'Could not save avatar',
  'Không thể lưu ảnh bìa': 'Could not save cover photo',
  'Bạn không thể xem trang cá nhân này': 'You cannot view this profile',
  'Bạn không có quyền truy cập vào tài khoản quản trị viên này':
    'You do not have access to this administrator account',
  'Đã chặn người dùng': 'User blocked',
  'Đã bỏ chặn người dùng': 'User unblocked',
  'Cảm ơn bạn, báo cáo đã được gửi tới đội ngũ quản trị viên.':
    'Thank you, your report has been sent to the moderation team.',
  'Bạn đã gửi báo cáo cho người dùng này và đang chờ quản trị viên xử lý':
    'You have already reported this user and the report is pending review',
  'Vui lòng cung cấp lý do báo cáo người dùng': 'Please provide a reason for reporting this user',
  'Lý do báo cáo không được vượt quá 120 ký tự': 'Report reason must not exceed 120 characters',
  'Ghi chú báo cáo không được vượt quá 500 ký tự': 'Report details must not exceed 500 characters',
  'Không tìm thấy người dùng hợp lệ để báo cáo': 'Valid user to report not found',
  'Không tìm thấy người dùng hợp lệ để chặn': 'Valid user to block not found',
  'Không thể tự theo dõi chính mình': 'You cannot follow yourself',
  'Không thể theo dõi người dùng bị chặn': 'Cannot follow a blocked user',
  'Không thể xem danh sách bạn bè này': 'Cannot view this friends list',
  'Không thể xem danh sách đang theo dõi này': 'Cannot view this following list',
  'Không thể xem danh sách người theo dõi này': 'Cannot view this followers list',
  'Đã lưu thiết lập thông báo sự kiện và cột mốc.': 'Milestone and event preferences saved.',
  'Thiết lập thông báo cột mốc không hợp lệ.': 'Invalid milestone notification settings.',
  'Giá trị tùy chỉnh thông báo không hợp lệ.': 'Invalid notification preference value.',
  'Số ngày nhắc trước chỉ hỗ trợ 0, 1, 3 hoặc 7 ngày.': 'Lead days only support 0, 1, 3, or 7 days.',
  'Giờ nhắc nhở phải nằm trong khoảng 0 đến 23.': 'Reminder hour must be between 0 and 23.',
  'Múi giờ không hợp lệ.': 'Invalid timezone.',
  'Cần ít nhất một thiết lập hợp lệ để cập nhật.': 'At least one valid setting is required to update.',

  // Contacts & Friends
  'Không tìm thấy người dùng': 'User not found',
  'Không tìm thấy người dùng phù hợp': 'No matching user found',
  'Không tìm thấy liên hệ phù hợp': 'Contact not found',
  'Không tìm thấy liên hệ phù hợp để chặn': 'Contact to block not found',
  'Không tìm thấy liên hệ phù hợp để bỏ chặn': 'Contact to unblock not found',
  'Không tìm thấy bạn bè phù hợp để hủy kết bạn': 'Friend to unfriend not found',
  'Không tìm thấy lời mời kết bạn': 'Friend request not found',
  'Không tìm thấy lời mời kết bạn phù hợp để hủy': 'Friend request to cancel not found',
  'Không tìm thấy lời mời kết bạn phù hợp để từ chối': 'Friend request to decline not found',
  'Liên hệ không hợp lệ': 'Invalid contact',
  'Thiếu mã người dùng': 'Missing user ID',
  'Lời mời kết bạn đã tồn tại': 'Friend request already sent',
  'Lời mời kết bạn không còn hiệu lực': 'Friend request is no longer active',
  'Hai người đã là bạn bè': 'You are already friends',
  'Không thể gửi lời mời kết bạn cho người dùng này': 'Cannot send a friend request to this user',
  'Không thể chấp nhận lời mời kết bạn khi đang có trạng thái chặn':
    'Cannot accept friend request while a block is active',
  'Bạn không có quyền gửi lời mời kết bạn tới tài khoản quản trị viên':
    'You cannot send friend requests to administrator accounts',
  'Bạn không có quyền kết bạn với tài khoản quản trị viên này':
    'You cannot connect with this administrator account',
  'Người này đã gửi lời mời kết bạn cho bạn. Hãy kiểm tra mục Lời mời kết bạn.':
    'This person already sent you a friend request. Check your Friend Requests tab.',
  'Đã gửi lời mời kết bạn': 'Friend request sent',
  'Đã chấp nhận lời mời kết bạn': 'Friend request accepted',
  'Đã từ chối lời mời kết bạn': 'Friend request declined',
  'Đã hủy lời mời kết bạn': 'Friend request cancelled',
  'Đã hủy kết bạn': 'Unfriended',
  'Biệt danh không được vượt quá 80 ký tự': 'Nickname must not exceed 80 characters',

  // Conversations, Groups, Messages, Polls, Calls, E2EE
  'Không tìm thấy hội thoại': 'Conversation not found',
  'Không tìm thấy hội thoại phù hợp': 'Matching conversation not found',
  'Đường dẫn hội thoại không hợp lệ': 'Invalid conversation link',
  'Hội thoại không hợp lệ': 'Invalid conversation',
  'Hội thoại đã bị chặn': 'This conversation is blocked',
  'Hội thoại đích đã bị chặn': 'Target conversation is blocked',
  'Bạn không thể tự nhắn tin cho chính mình': 'You cannot start a conversation with yourself',
  'Bạn không có quyền nhắn tin trực tiếp cho tài khoản quản trị viên này':
    'You do not have permission to message this administrator directly',
  'Vui lòng chọn người nhận tin nhắn': 'Please select a message recipient',
  'Vui lòng chọn file cần gửi': 'Please select a file to send',
  'Vui lòng chọn ảnh nền để tải lên': 'Please select a background image to upload',
  'Cần chọn thiết lập cần cập nhật': 'Please select a setting to update',
  'Cập nhật emoji thành công': 'Quick emoji updated',
  'Thiếu emoji hợp lệ': 'Valid emoji is required',
  'Mã màu chủ đề không hợp lệ': 'Invalid theme color code',
  'Thời gian tắt thông báo không hợp lệ': 'Invalid mute duration',
  'Đã chấp nhận tin nhắn chờ': 'Message request accepted',
  'Đã từ chối và ẩn tin nhắn chờ': 'Message request declined and hidden',
  'Chỉ quản trị viên nhóm mới có quyền thay đổi ảnh nền':
    'Only group admins can change the chat wallpaper',
  'Chỉ quản trị viên nhóm mới có quyền thay đổi emoji nhanh':
    'Only group admins can change the quick emoji',
  'Chỉ Owner hoặc Admin nhóm mới có quyền đổi chủ đề màu':
    'Only group Owners or Admins can change the theme color',
  'Chỉ Owner hoặc Admin nhóm mới có quyền thay đổi cài đặt nhóm':
    'Only group Owners or Admins can change group settings',
  'Không tìm thấy nhóm': 'Group not found',
  'Tên nhóm là bắt buộc': 'Group name is required',
  'Cần tên nhóm hoặc avatar mới': 'A new group name or avatar is required',
  'Cần chọn ít nhất một thành viên': 'Please select at least one member',
  'Danh sách thành viên không hợp lệ': 'Invalid member list',
  'Không tìm thấy thành viên': 'Member not found',
  'Không tìm thấy thành viên phù hợp': 'Matching member not found',
  'Không tìm thấy thành viên trong nhóm': 'Member not found in group',
  'Không tìm thấy thành viên nhận Owner': 'Target owner member not found',
  'Bạn không có quyền thêm tài khoản quản trị viên này vào nhóm':
    'You cannot add this administrator account to the group',
  'Chỉ Owner hiện tại mới có thể chuyển Owner': 'Only the current Owner can transfer ownership',
  'Chỉ Owner hoặc Admin mới có thể cập nhật nhóm': 'Only Owners or Admins can update group info',
  'Chỉ Owner hoặc Admin mới có thể cập nhật quyền thành viên':
    'Only Owners or Admins can update member roles',
  'Chỉ Owner hoặc Admin mới có thể thêm thành viên': 'Only Owners or Admins can add members',
  'Chỉ Owner hoặc Admin mới có thể xoá thành viên': 'Only Owners or Admins can remove members',
  'Chỉ Owner hoặc Admin mới có thể đổi liên kết mời': 'Only Owners or Admins can reset the invite link',
  'Chỉ Owner hoặc Admin mới có thể tạo liên kết mời': 'Only Owners or Admins can create an invite link',
  'Chỉ Owner hoặc Admin mới có thể xem yêu cầu tham gia': 'Only Owners or Admins can view join requests',
  'Chỉ owner hoặc admin mới có thể duyệt thành viên': 'Only Owners or Admins can review join requests',
  'Chỉ owner nhóm mới có quyền giải tán': 'Only the group Owner can disband the group',
  'Chỉ Owner, Admin hoặc chính thành viên đó mới có thể đổi biệt danh':
    'Only Owners, Admins, or the member themselves can change this nickname',
  'Không thể tự thay đổi quyền của chính bạn': 'You cannot change your own role',
  'Không thể xóa Owner hoặc chính bạn khỏi nhóm': 'Cannot remove the Owner or yourself from the group',
  'Nhóm đã được giải tán': 'Group has been disbanded',
  'Link mời không hợp lệ': 'Invalid invite link',
  'Link mời đã hết hạn hoặc không tồn tại': 'Invite link has expired or does not exist',
  'Không tìm thấy yêu cầu đang chờ': 'Pending join request not found',
  'Yêu cầu duyệt thành viên không hợp lệ': 'Invalid member approval request',
  'Yêu cầu cập nhật biệt danh không hợp lệ': 'Invalid nickname update request',
  'Yêu cầu cập nhật quyền không hợp lệ': 'Invalid role update request',
  'Yêu cầu chuyển quyền Owner không hợp lệ': 'Invalid ownership transfer request',
  'Yêu cầu thêm thành viên không hợp lệ': 'Invalid add-member request',
  'Yêu cầu xóa thành viên không hợp lệ': 'Invalid remove-member request',
  'Nội dung tin nhắn là bắt buộc': 'Message content is required',
  'Nhóm này chỉ cho phép Quản trị viên gửi tin nhắn': 'Only group Admins can send messages in this group',
  'Nhóm đích chỉ cho phép Quản trị viên gửi tin nhắn': 'Target group only allows Admins to send messages',
  'Nội dung chứa từ khóa bị cấm theo quy định của hệ thống':
    'Content contains restricted words prohibited by platform policy',
  'Không tìm thấy tin nhắn': 'Message not found',
  'Không tìm thấy tin nhắn cần báo cáo': 'Message to report not found',
  'Không tìm thấy tin nhắn cần chuyển tiếp': 'Message to forward not found',
  'Không tìm thấy tin nhắn được trả lời.': 'Replied message not found.',
  'Tin nhắn được trả lời không hợp lệ.': 'Invalid replied message.',
  'Đường dẫn tin nhắn không hợp lệ': 'Invalid message link',
  'Đường dẫn báo cáo tin nhắn không hợp lệ': 'Invalid message report link',
  'Đường dẫn GIF hoặc Sticker không được hỗ trợ': 'Unsupported GIF or Sticker URL',
  'Bạn chỉ có thể sửa tin nhắn của mình': 'You can only edit your own messages',
  'Bạn chỉ có thể thu hồi tin nhắn do mình đã gửi': 'You can only unsend your own messages',
  'Bạn không thể báo cáo tin nhắn của chính mình': 'You cannot report your own message',
  'Không thể báo cáo tin nhắn hệ thống': 'Cannot report system messages',
  'Bạn đã báo cáo tin nhắn này trước đó': 'You have already reported this message',
  'Vui lòng chọn hoặc nhập lý do báo cáo tin nhắn': 'Please select or enter a reason to report this message',
  'Lý do báo cáo tin nhắn không hợp lệ': 'Invalid message report reason',
  'Vui lòng nhập lý do báo cáo cụ thể': 'Please enter a specific report reason',
  'Vui lòng mô tả lý do báo cáo tối thiểu 10 ký tự': 'Please describe the report reason with at least 10 characters',
  'Lý do báo cáo tối đa 200 ký tự': 'Report reason must not exceed 200 characters',
  'Lý do báo cáo phải chứa chữ cái hoặc chữ số hợp lệ': 'Report reason must contain valid letters or numbers',
  'Lý do báo cáo tin nhắn quá ngắn': 'Message report reason is too short',
  'Lý do báo cáo không được vượt quá 255 ký tự': 'Report reason must not exceed 255 characters',
  'Chi tiết bổ sung chứa ký tự không hợp lệ': 'Additional details contain invalid characters',
  'Chi tiết bổ sung tối đa 180 ký tự': 'Additional details must not exceed 180 characters',
  'Không thể bày tỏ cảm xúc với tin nhắn hệ thống': 'Cannot react to system messages',
  'Không thể ghim tin nhắn hệ thống': 'Cannot pin system messages',
  'Không thể chuyển tiếp tin nhắn mã hóa đầu cuối': 'End-to-end encrypted messages cannot be forwarded',
  'Đã gửi báo cáo đến Admin': 'Report submitted to Administrators',
  'Biểu cảm không hợp lệ': 'Invalid reaction',
  'Emoji không hợp lệ': 'Invalid emoji',
  'Yêu cầu thu hồi reaction không hợp lệ': 'Invalid reaction removal request',
  'Yêu cầu chuyển tiếp tin nhắn không hợp lệ': 'Invalid forward message request',
  'Yêu cầu xem ảnh một lần không hợp lệ': 'Invalid view-once media request',
  'Không tìm thấy nội dung xem một lần': 'View-once media not found',
  'Nội dung này đã được mở và không còn khả dụng': 'This view-once media has already been opened and expired',
  'Bình chọn cần câu hỏi và ít nhất 2 lựa chọn': 'A poll requires a question and at least 2 options',
  'Bình chọn này đã đóng': 'This poll is closed',
  'Không tìm thấy bình chọn': 'Poll not found',
  'Chỉ người tạo hoặc Quản trị viên mới có thể đóng bình chọn':
    'Only the creator or an Admin can close this poll',
  'Yêu cầu bình chọn không hợp lệ': 'Invalid poll request',
  'Yêu cầu đóng bình chọn không hợp lệ': 'Invalid close-poll request',
  'Chỉ có thể gửi tin nhắn E2EE trong hội thoại bí mật':
    'Encrypted E2EE messages can only be sent in secret chats',
  'Hội thoại bí mật chỉ chấp nhận tin nhắn được mã hóa đầu cuối (E2EE)':
    'Secret chats only accept end-to-end encrypted (E2EE) messages',
  'Hội thoại bí mật E2EE hiện chỉ hỗ trợ tin nhắn văn bản mã hóa đầu cuối':
    'E2EE secret chats currently support encrypted text messages only',
  'Dữ liệu mã hóa E2EE phải là chuỗi Base64 hợp lệ': 'E2EE ciphertext must be valid Base64',
  'Dữ liệu khóa E2EE không hợp lệ': 'Invalid E2EE key bundle',
  'Loại gói mã hóa E2EE không hợp lệ': 'Invalid E2EE envelope type',
  'Bộ khóa mã hóa của người nhận chưa hoàn chỉnh': 'Recipient encryption key bundle is incomplete',
  'Người nhận chưa khởi tạo khóa mã hóa đầu cuối trên thiết bị nào':
    'Recipient has not initialized end-to-end encryption keys on any device yet',
  'Không thể lấy khóa của người dùng đã chặn': 'Cannot fetch encryption keys for a blocked user',
  'Không tìm thấy người dùng nhận khóa E2EE': 'E2EE recipient user not found',
  'Device ID không hợp lệ': 'Invalid device ID',
  'Danh sách prekey không hợp lệ': 'Invalid prekey list',
  'Prekey không đúng định dạng': 'Malformed prekey',
  'Một hoặc nhiều one-time prekey không hợp lệ': 'One or more one-time prekeys are invalid',
  'Số lượng prekey vượt quá giới hạn tối đa (200)': 'Prekey count exceeds the maximum limit (200)',
  'Cuộc gọi không khả dụng': 'Call is unavailable',
  'Bạn đang bị hạn chế nên không thể thực hiện cuộc gọi trong hội thoại này':
    'You are restricted from making calls in this conversation',
  'Bạn đang tham gia một cuộc gọi khác': 'You are already in another call',
  'Bạn không có quyền gọi trong hội thoại này': 'You do not have permission to start a call here',
  'Bạn không thể tham gia cuộc gọi trong hội thoại này': 'You cannot join the call in this conversation',
  'Chỉ quản trị viên nhóm mới có thể bắt đầu cuộc gọi lúc này':
    'Only group admins can start calls right now',
  'Hãy chấp nhận yêu cầu nhắn tin trước khi gọi':
    'Please accept the message request before calling',
  'Hội thoại cần ít nhất 2 thành viên để gọi': 'At least 2 members are required to start a call',
  'Hội thoại này đang có cuộc gọi diễn ra': 'A call is already in progress in this conversation',
  'Không thể gọi trong hội thoại đã bị chặn': 'Cannot place calls in a blocked conversation',
  'Không thể bắt đầu cuộc gọi với người dùng này lúc này': 'Cannot start a call with this user right now',
  'Không thể bắt đầu cuộc gọi': 'Could not start the call',
  'Không thể nhận cuộc gọi': 'Could not accept the call',
  'Người nhận hiện đang bận trong cuộc gọi khác': 'Recipient is currently busy on another call',

  // Timeline, Posts, Comments, Stories, Notes, Highlights, Media, Music, Links
  'Bài viết không tồn tại': 'Post not found',
  'Bài viết không tồn tại hoặc bạn không có quyền chỉnh sửa':
    'Post not found or you do not have permission to edit it',
  'Bài viết phải có nội dung hoặc ít nhất 1 ảnh/video':
    'Post must include text or at least 1 photo/video',
  'Vui lòng nhập nội dung hoặc đính kèm ảnh/video':
    'Please enter text or attach a photo/video',
  'Nội dung bài viết không được vượt quá 2000 ký tự':
    'Post content must not exceed 2000 characters',
  'Chỉ được đính kèm tối đa 10 tệp cho mỗi bài viết':
    'You can attach up to 10 media files per post',
  'Danh sách media bài viết không hợp lệ': 'Invalid post media list',
  'Quyền riêng tư bài viết không hợp lệ': 'Invalid post privacy setting',
  'Bạn không có quyền xem bài viết của người dùng này': 'You do not have permission to view this user\'s posts',
  'Bạn không có quyền xóa bài viết này': 'You do not have permission to delete this post',
  'Bạn không có quyền lưu bài viết này': 'You do not have permission to save this post',
  'Bạn không thể tương tác với bài viết này': 'You cannot react to this post',
  'Bạn không thể bình luận bài viết này': 'You cannot comment on this post',
  'Đã xóa bài viết': 'Post deleted',
  'Bình luận không tồn tại': 'Comment not found',
  'Nội dung bình luận không được để trống': 'Comment cannot be empty',
  'Bình luận không được vượt quá 500 ký tự': 'Comment must not exceed 500 characters',
  'Nội dung bình luận phải từ 1 đến 500 ký tự': 'Comment must be between 1 and 500 characters',
  'Bạn không có quyền sửa bình luận này': 'You do not have permission to edit this comment',
  'Bạn không có quyền xóa bình luận này': 'You do not have permission to delete this comment',
  'Chưa thể đổi quyền riêng tư: media cũ chưa được xác minh thu hồi URL công khai. Tệp gốc được giữ nguyên.':
    'Cannot change privacy yet: legacy media public URL revocation is unverified. Original files were preserved.',
  'Media cũ chưa được xác minh thu hồi quyền truy cập công khai. Tạm chặn hiển thị; không thay đổi hoặc xóa tệp gốc.':
    'Legacy media public access revocation is unverified. Display temporarily blocked without altering original files.',
  'Không tìm thấy media': 'Media not found',
  'Story không khả dụng': 'Story is unavailable',
  'Story không tồn tại hoặc đã bị xóa': 'Story does not exist or has been deleted',
  'Story không tồn tại hoặc đã hết hạn': 'Story does not exist or has expired',
  'Story này chỉ dành cho bạn bè': 'This story is for friends only',
  'Story này chỉ dành cho Bạn thân': 'This story is for Close Friends only',
  'Bạn không có quyền truy cập story này': 'You do not have access to this story',
  'Bạn không có quyền xem story này': 'You do not have permission to view this story',
  'Bạn không có quyền xóa story này': 'You do not have permission to delete this story',
  'Quyền riêng tư Story không hợp lệ': 'Invalid story privacy setting',
  'Dữ liệu chỉnh sửa Story vượt quá kích thước cho phép': 'Story edit payload exceeds allowed size',
  'Vui lòng chọn ảnh hoặc video cho Story': 'Please choose an image or video for your Story',
  'Chỉ hỗ trợ tải lên ảnh hoặc video hợp lệ cho Story':
    'Only valid image or video files are supported for Stories',
  'Chỉ hỗ trợ tải lên tệp âm thanh hợp lệ (MP3, M4A, OGG, WAV, WEBM)':
    'Only valid audio files (MP3, M4A, OGG, WAV, WEBM) are supported',
  'Nội dung tệp âm thanh không hợp lệ hoặc không khớp định dạng':
    'Audio file content is invalid or does not match its format',
  'Nội dung tệp ảnh không hợp lệ hoặc không khớp định dạng':
    'Image file content is invalid or does not match its format',
  'Nội dung tệp ảnh/video không hợp lệ hoặc không khớp định dạng':
    'Image/video file content is invalid or does not match its format',
  'Nội dung tệp ảnh/video không hợp lệ': 'Invalid image/video file content',
  'Chỉ chủ sở hữu mới có thể xem danh sách người xem': 'Only the owner can view the viewers list',
  'Biểu tượng cảm xúc không hợp lệ': 'Invalid emoji',
  'Vui lòng nhập nội dung trả lời hoặc cảm xúc': 'Please enter a reply or choose a reaction',
  'Không thể tự trả lời story của chính mình': 'You cannot reply to your own story',
  'Không thể thêm người dùng đã bị chặn vào Bạn thân': 'Cannot add a blocked user to Close Friends',
  'Ghi chú không tồn tại hoặc đã hết hạn': 'Note not found or expired',
  'Bạn không có quyền phản hồi ghi chú này': 'You do not have permission to reply to this note',
  'Không thể tự trả lời ghi chú của chính mình': 'You cannot reply to your own note',
  'Vui lòng nhập nội dung phản hồi': 'Please enter a reply message',
  'Vui lòng nhập suy nghĩ hoặc chọn nhạc/biểu tượng cảm xúc':
    'Please share a thought or choose music/emoji',
  'Đã gỡ ghi chú': 'Note removed',
  'Không tìm thấy tin nổi bật': 'Highlight not found',
  'Không có quyền xem tin nổi bật này': 'You do not have permission to view this highlight',
  'Tin nổi bật không tồn tại hoặc không có quyền chỉnh sửa':
    'Highlight not found or you do not have permission to edit it',
  'Tin nổi bật không tồn tại hoặc không có quyền xóa':
    'Highlight not found or you do not have permission to delete it',
  'Tin nổi bật này không có nội dung khả dụng': 'This highlight has no available stories',
  'Tin nổi bật cần có ít nhất 1 story': 'A highlight requires at least 1 story',
  'Vui lòng chọn ít nhất 1 story': 'Please select at least 1 story',
  'Không tìm thấy story thuộc sở hữu của bạn': 'No stories owned by you were found',
  'Bạn chỉ có thể thêm các story thuộc sở hữu của mình': 'You can only add your own stories',
  'Bạn chỉ có thể thêm các story thuộc sở hữu của mình vào tin nổi bật':
    'You can only add your own stories to a highlight',
  'Tiêu đề không được để trống': 'Title cannot be empty',
  'Thiếu storyId': 'Missing storyId',
  'userId không hợp lệ': 'Invalid userId',
  'friend_id không hợp lệ': 'Invalid friend_id',
  'Đã xóa tin nổi bật thành công': 'Highlight deleted successfully',
  'Danh mục âm nhạc không hợp lệ': 'Invalid music category',
  'Không thể kết nối kho nhạc trực tuyến lúc này. Vui lòng thử lại hoặc tải nhạc từ thiết bị.':
    'Unable to reach the online music library right now. Please try again or upload from your device.',
  'URL không hợp lệ hoặc không được phép': 'Invalid or disallowed URL',
  'Liên kết không hợp lệ': 'Invalid link',

  // Admin, Moderation, Support, Push, Notifications, Rate Limits, Common
  'Bạn không có quyền truy cập khu vực quản trị': 'You do not have permission to access the Admin Console',
  'Cập nhật người dùng thành công': 'User updated successfully',
  'Tạo người dùng thành công': 'User created successfully',
  'Đã xóa người dùng khỏi hệ thống': 'User deleted from the system',
  'Đã xác minh email cho tài khoản thành công': 'Account email verified successfully',
  'Dữ liệu cập nhật người dùng bị trùng lặp': 'Duplicate user data conflict',
  'Dữ liệu cập nhật người dùng không hợp lệ': 'Invalid user update data',
  'Dữ liệu tạo người dùng không hợp lệ': 'Invalid user creation data',
  'Mã người dùng không hợp lệ': 'Invalid user ID',
  'Vai trò không hợp lệ': 'Invalid role',
  'Vui lòng chọn thông tin cần cập nhật': 'Please provide fields to update',
  'Bạn không có quyền chỉnh sửa tài khoản có vai trò ngang hàng hoặc cao hơn':
    'You cannot edit accounts with an equal or higher role',
  'Bạn không có quyền đăng xuất tài khoản có vai trò ngang hàng hoặc cao hơn':
    'You cannot sign out accounts with an equal or higher role',
  'Bạn không có quyền gán vai trò ngang hàng hoặc cao hơn mình':
    'You cannot assign a role equal to or higher than your own',
  'Bạn không có quyền gỡ 2FA của tài khoản có vai trò ngang hàng hoặc cao hơn':
    'You cannot reset 2FA on accounts with an equal or higher role',
  'Bạn không có quyền khóa tài khoản có vai trò ngang hàng hoặc cao hơn':
    'You cannot lock accounts with an equal or higher role',
  'Bạn không có quyền khóa/mở khóa tài khoản có vai trò ngang hàng hoặc cao hơn':
    'You cannot lock or unlock accounts with an equal or higher role',
  'Bạn không có quyền tạo tài khoản với vai trò ngang hàng hoặc cao hơn mình':
    'You cannot create an account with a role equal to or higher than your own',
  'Bạn không có quyền thu hồi phiên của tài khoản có vai trò ngang hàng hoặc cao hơn':
    'You cannot revoke sessions of accounts with an equal or higher role',
  'Bạn không có quyền xác minh email cho tài khoản có vai trò ngang hàng hoặc cao hơn':
    'You cannot verify email for accounts with an equal or higher role',
  'Bạn không có quyền xóa tài khoản có vai trò ngang hàng hoặc cao hơn':
    'You cannot delete accounts with an equal or higher role',
  'Không thể thu hồi toàn bộ phiên của chính mình từ trang Quản trị':
    'You cannot revoke all of your own sessions from the Admin Console',
  'Không thể tự gỡ 2FA của chính mình từ trang Quản trị. Vui lòng thao tác trong Cài đặt bảo mật.':
    'You cannot remove your own 2FA from the Admin Console. Please use Security Settings.',
  'Không thể tự khóa hoặc mở khóa tài khoản của chính mình':
    'You cannot lock or unlock your own account',
  'Không thể tự thay đổi vai trò của chính mình': 'You cannot change your own role',
  'Không thể tự xóa tài khoản của chính mình': 'You cannot delete your own account',
  'Thông tin phiên đăng nhập không hợp lệ': 'Invalid session information',
  'Không tìm thấy báo cáo': 'Report not found',
  'Không tìm thấy báo cáo người dùng': 'User report not found',
  'Không tìm thấy tài khoản vi phạm': 'Reported account not found',
  'Mã báo cáo không hợp lệ': 'Invalid report ID',
  'Hành động xử lý không hợp lệ': 'Invalid moderation action',
  'Trạng thái báo cáo không hợp lệ': 'Invalid report status',
  'Đã cập nhật báo cáo': 'Report updated',
  'Đã cập nhật báo cáo người dùng': 'User report updated',
  'Đã lưu cấu hình hệ thống': 'System settings saved',
  'Đã lưu cấu hình kiểm duyệt': 'Moderation settings saved',
  'Không tìm thấy phiếu hỗ trợ': 'Support ticket not found',
  'Mã phiếu hỗ trợ không hợp lệ': 'Invalid support ticket ID',
  'Trạng thái phiếu hỗ trợ không hợp lệ. Chỉ chấp nhận open, in_progress hoặc resolved.':
    'Invalid ticket status. Only open, in_progress, or resolved are accepted.',
  'Đã cập nhật trạng thái phiếu hỗ trợ': 'Support ticket status updated',
  'Đã tiếp nhận yêu cầu hỗ trợ của bạn': 'Your support request has been received',
  'Tiêu đề cần có từ 4 đến 180 ký tự': 'Subject must be between 4 and 180 characters',
  'Nội dung chi tiết cần có từ 10 đến 4000 ký tự':
    'Message details must be between 10 and 4000 characters',
  'Vui lòng nhập địa chỉ email hợp lệ': 'Please enter a valid email address',
  'Vui lòng nhập họ tên hợp lệ (2 - 120 ký tự)': 'Please enter a valid full name (2 - 120 characters)',
  'Cài đặt thông báo không hợp lệ': 'Invalid notification settings',
  'Endpoint thông báo không hợp lệ': 'Invalid push notification endpoint',
  'Subscription thông báo không hợp lệ': 'Invalid push notification subscription',
  'Thông báo không hợp lệ': 'Invalid notification',
  'Không tìm thấy tuyến đường được yêu cầu': 'Requested route not found',

  // Rate limits
  'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.':
    'Too many requests. Please try again later.',
  'Đăng nhập quá nhiều lần. Vui lòng thử lại sau.':
    'Too many login attempts. Please try again later.',
  'Đăng nhập mạng xã hội quá nhanh. Vui lòng thử lại sau.':
    'Too many social login attempts. Please try again later.',
  'Đăng ký quá nhiều lần. Vui lòng thử lại sau.':
    'Too many registration attempts. Please try again later.',
  'Thử xác thực quá nhiều lần. Vui lòng thử lại sau.':
    'Too many verification attempts. Please try again later.',
  'Thử mã xác thực 2 bước quá nhiều lần. Vui lòng thử lại sau.':
    'Too many two-factor attempts. Please try again later.',
  'Thử mã xác thực 2FA quá nhiều lần. Vui lòng thử lại sau.':
    'Too many 2FA attempts. Please try again later.',
  'Yêu cầu gửi lại mã quá nhiều lần. Vui lòng thử lại sau.':
    'Too many code resend requests. Please try again later.',
  'Yêu cầu đặt lại mật khẩu quá nhiều lần. Vui lòng thử lại sau.':
    'Too many password reset requests. Please try again later.',
  'Thử đặt lại mật khẩu quá nhiều lần. Vui lòng thử lại sau.':
    'Too many password reset attempts. Please try again later.',
  'Đổi mật khẩu quá nhiều lần. Vui lòng thử lại sau.':
    'Too many password change attempts. Please try again later.',
  'Cập nhật hồ sơ quá nhiều lần. Vui lòng chậm lại.':
    'Too many profile updates. Please slow down.',
  'Bạn thay đổi ảnh đại diện quá nhiều lần. Vui lòng thử lại sau.':
    'Too many avatar updates. Please try again later.',
  'Gửi tin nhắn quá nhanh. Vui lòng thử lại sau.':
    'Sending messages too quickly. Please try again later.',
  'Tạo cuộc trò chuyện quá nhanh. Vui lòng thử lại sau.':
    'Creating conversations too quickly. Please try again later.',
  'Bạn tạo nhóm quá nhiều lần. Vui lòng thử lại sau vài phút.':
    'Too many group creations. Please try again in a few minutes.',
  'Thao tác mời hoặc tham gia nhóm quá nhanh. Vui lòng thử lại sau.':
    'Too many group invite or join actions. Please try again later.',
  'Bạn tải tệp lên quá nhanh. Vui lòng chờ trong giây lát.':
    'Uploading files too fast. Please wait a moment.',
  'Thả cảm xúc quá nhanh. Vui lòng chậm lại một chút.':
    'Reacting too fast. Please slow down a little.',
  'Thao tác gõ phím quá nhanh':
    'Typing indicator updates are too frequent',
  'Bạn thao tác danh bạ quá nhanh. Vui lòng đợi một lát.':
    'Too many contact actions. Please wait a moment.',
  'Tìm kiếm quá nhiều lần. Vui lòng chậm lại một chút.':
    'Too many searches. Please slow down a little.',
  'Tìm kiếm nhạc quá nhanh. Vui lòng thử lại sau.':
    'Too many music searches. Please try again later.',
  'Tải trước liên kết quá nhanh. Vui lòng thử lại sau.':
    'Too many link preview requests. Please try again later.',
  'Bạn gửi báo cáo quá nhiều lần. Vui lòng thử lại sau.':
    'Too many reports submitted. Please try again later.',
  'Bạn đăng story quá nhanh. Vui lòng chờ vài phút rồi thử lại.':
    'Posting stories too fast. Please wait a few minutes and try again.',
  'Cập nhật trạng thái trực tuyến quá thường xuyên':
    'Presence updates are too frequent',
  'Bạn thay đổi đăng ký thông báo đẩy quá nhanh. Vui lòng thử lại sau.':
    'Too many push subscription updates. Please try again later.',
  'Bạn cập nhật khóa E2EE quá nhiều lần. Vui lòng thử lại sau.':
    'Too many E2EE key updates. Please try again later.',
  'Yêu cầu lấy khóa E2EE quá nhanh. Vui lòng chậm lại.':
    'Too many E2EE key lookups. Please slow down.',
  'Bạn thao tác quá nhanh. Vui lòng thử lại sau.':
    'You are performing actions too quickly. Please try again later.',
  'Bạn bình luận quá nhanh. Vui lòng chậm lại một chút.':
    'Commenting too quickly. Please slow down a little.',
  'Bạn đã gửi quá nhiều yêu cầu hỗ trợ. Vui lòng thử lại sau.':
    'Too many support requests submitted. Please try again later.',
  'Bạn gửi lời mời kết bạn quá nhanh. Vui lòng đợi một lát.':
    'Sending friend requests too quickly. Please wait a moment.',
  'Email này đã nhận quá nhiều yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau.':
    'This email has received too many password reset requests. Please try again later.',
  'Email này đã nhận quá nhiều yêu cầu gửi lại mã xác thực. Vui lòng thử lại sau.':
    'This email has received too many verification code resend requests. Please try again later.',
  'Bạn cập nhật ghi chú quá nhanh. Vui lòng thử lại sau.':
    'Updating notes too quickly. Please try again later.',
  'Yêu cầu xem story quá nhanh. Vui lòng chậm lại.':
    'Too many story view requests. Please slow down.',
  'Thao tác gói đăng ký quá nhiều lần. Vui lòng thử lại sau.':
    'Too many subscription actions. Please try again later.',
  'Thao tác quản trị quá nhanh. Vui lòng thử lại sau.':
    'Too many administrative actions. Please try again later.',
  'Bạn gửi thông báo toàn hệ thống quá thường xuyên. Vui lòng chờ vài phút.':
    'Sending system-wide announcements too frequently. Please wait a few minutes.',
  'Bạn thực hiện cuộc gọi quá nhanh. Vui lòng thử lại sau.':
    'Placing calls too quickly. Please try again later.',

  // CORS, Middleware, Uploads, Magic Bytes & Private Media
  'Nguồn gốc không được phép bởi CORS': 'Origin is not allowed by CORS',
  'Tệp đính kèm riêng tư yêu cầu xác thực': 'Private attachment requires authentication',
  'Cloudinary chưa được cấu hình. Vui lòng kiểm tra biến môi trường.':
    'Cloudinary is not configured. Please check environment variables.',
  'Chỉ hỗ trợ upload file ảnh hợp lệ (JPG, PNG, GIF, WEBP, AVIF)':
    'Only valid image files (JPG, PNG, GIF, WEBP, AVIF) are supported',
  'Định dạng tệp không được phép tải lên vì lý do bảo mật':
    'This file type is not allowed for security reasons',
  'Chỉ hỗ trợ gửi ảnh, âm thanh, video hoặc tài liệu hợp lệ trong cuộc trò chuyện':
    'Only valid images, audio, videos, or documents are supported in conversations',
  'Đường dẫn lưu trữ tệp cục bộ không hợp lệ': 'Invalid local file storage path',
  'Không thể xác minh lưu trữ media riêng tư': 'Could not verify private media storage',
  'Không thể lưu media riêng tư. Vui lòng thử lại sau.':
    'Could not save private media. Please try again later.',
  'Chỉ hỗ trợ ảnh hoặc video hợp lệ cho bài viết':
    'Only valid images or videos are supported for posts',
  'Dữ liệu đầu vào không hợp lệ': 'Invalid input data',
  'File tải lên vượt quá dung lượng cho phép': 'Uploaded file exceeds the allowed size limit',
  'Không thể xử lý file tải lên': 'Could not process the uploaded file',
  'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.':
    'A system error occurred. Please try again later.',
  'Chỉ chủ sở hữu hệ thống (owner) mới có quyền thực hiện thao tác này':
    'Only the system owner has permission to perform this action',
  'Nội dung tệp media không hợp lệ hoặc không khớp định dạng':
    'Media file content is invalid or does not match its format',
  'Nội dung tệp PDF không hợp lệ': 'Invalid PDF file content',
  'Nội dung tệp nén hoặc tài liệu Office không hợp lệ':
    'Invalid archive or Office document content',
  'Nội dung tệp RAR không hợp lệ': 'Invalid RAR archive content',
  'Nội dung tệp 7z không hợp lệ': 'Invalid 7z archive content',
  'Nội dung tài liệu Office cũ (OLE2) không hợp lệ':
    'Invalid legacy Office document (OLE2) content',
  'Không thể tải media bài viết': 'Could not load post media',
  'Phiên truy cập media đã thay đổi.': 'Media access session has changed.',
  'Media vượt quá dung lượng cho phép.': 'Media exceeds the maximum allowed size.',
  'Nội dung media không hợp lệ.': 'Invalid media content.',
  'Không thể tải media': 'Could not load media',
  'Media cũ bị chặn; cần tải lại bài viết và xác minh quyền truy cập.':
    'Legacy media is blocked; please reload the post and verify access permissions.',

  // Auth, Register, OTP, OAuth, Sessions & Account Lifecycle
  'Đăng ký tài khoản thành công, nhưng chưa gửi được Email xác thực. Vui lòng thử gửi lại mã OTP.':
    'Account registered, but the verification email could not be sent. Please request a new OTP code.',
  'Đăng ký thành công. Vui lòng nhập mã xác thực Email (đang hiển thị ở môi trường phát triển).':
    'Registration successful. Please enter the Email verification code (shown in development mode).',
  'Đăng ký thành công. Vui lòng kiểm tra Email để nhập mã OTP kích hoạt tài khoản.':
    'Registration successful. Please check your email for the OTP code to activate your account.',
  'Email, số điện thoại hoặc mật khẩu không đúng':
    'Incorrect email, phone number, or password',
  'Đã tạo lại mã xác thực Email. Mã đang hiển thị ở môi trường phát triển.':
    'Email verification code regenerated. Shown in development mode.',
  'Đã gửi lại mã xác thực Email. Vui lòng kiểm tra Email của bạn.':
    'Verification email resent. Please check your inbox.',
  'Đã tạo mã đặt lại mật khẩu. Mã đang hiển thị ở môi trường phát triển.':
    'Password reset code generated. Shown in development mode.',
  'Nếu Email tồn tại, hệ thống đã gửi mã đặt lại mật khẩu':
    'If this email exists, a password reset code has been sent',
  'Đã giữ nguyên trạng thái tài khoản và đăng xuất phiên khôi phục.':
    'Account status kept unchanged and recovery session signed out.',
  'Email này đã gắn với tài khoản chưa xác thực. Vui lòng xác thực email trước khi đăng nhập bằng Facebook.':
    'This email is linked to an unverified account. Please verify your email before signing in with Facebook.',
  'Đổi mật khẩu thành công': 'Password changed successfully',
  'Đã thiết lập mật khẩu đăng nhập thành công': 'Login password set successfully',
  'Phiên đăng nhập của bạn đã bị thu hồi.': 'Your session has been revoked.',
  'Tài khoản cần được người dùng chủ động khôi phục trước khi đăng nhập.':
    'This account must be explicitly recovered by the user before signing in.',
  'Yêu cầu làm mới phiên không hợp lệ': 'Invalid session refresh request',
  'Phát hiện sử dụng lại mã làm mới phiên. Phiên đã bị thu hồi để bảo vệ tài khoản.':
    'Refresh token reuse detected. Your session was revoked to protect your account.',
  'Phiên đăng nhập đã hết hạn hoặc bị thu hồi': 'Session has expired or been revoked',
  'Tài khoản hiện không khả dụng': 'Account is currently unavailable',
  'Phiên đăng nhập đã thay đổi. Vui lòng đăng nhập lại.':
    'Your session has changed. Please sign in again.',
  'Tài khoản đã được ẩn và lên lịch xóa vĩnh viễn.':
    'Account has been hidden and scheduled for permanent deletion.',
  'Tài khoản đang trong lịch chờ xóa. Mốc thời gian xóa không bị gia hạn.':
    'Account is already scheduled for deletion. The deletion deadline was not extended.',
  'Tài khoản đang trong lịch chờ xóa, không thể chuyển sang vô hiệu hóa tạm thời.':
    'Account is scheduled for deletion and cannot be switched to temporary deactivation.',
  'Tài khoản này đang trong thời gian chờ xóa. Bạn có thể hủy yêu cầu xóa và khôi phục trước thời hạn.':
    'This account is pending deletion. You can cancel the deletion request and recover it before the deadline.',
  'Tài khoản của bạn đang tạm vô hiệu hóa. Bạn có thể kích hoạt lại hoặc đăng xuất.':
    'Your account is temporarily deactivated. You can reactivate it or sign out.',
  'Tài khoản này đã bị quản trị viên khóa hoặc ngừng hoạt động.':
    'This account has been locked or suspended by an Administrator.',
  'Tài khoản này đã bị xóa vĩnh viễn.': 'This account has been permanently deleted.',
  'Đã quá thời hạn 30 ngày khôi phục. Tài khoản không thể khôi phục được nữa.':
    'The 30-day recovery window has expired. This account can no longer be recovered.',
  'Thiếu mã xác nhận khôi phục tài khoản.': 'Missing account recovery confirmation token.',
  'Phiên xác nhận khôi phục đã hết hạn hoặc đã được sử dụng. Vui lòng đăng nhập lại.':
    'Recovery confirmation session expired or already used. Please sign in again.',
  'Phiên xác nhận khôi phục đã hết hạn. Vui lòng đăng nhập lại.':
    'Recovery confirmation session has expired. Please sign in again.',
  'Tài khoản đã được lên lịch xóa sau khi tạo phiên khôi phục này. Vui lòng đăng nhập lại để xác nhận hủy lịch xóa.':
    'Account was scheduled for deletion after this recovery session was created. Please sign in again to cancel deletion.',
  'Đã hủy yêu cầu xóa và khôi phục tài khoản thành công':
    'Deletion request canceled and account recovered successfully',
  'Tài khoản của bạn đã được kích hoạt lại thành công':
    'Your account has been reactivated successfully',

  // Login Security & Trusted Devices
  'Vui lòng xác minh lại danh tính qua kênh tin cậy trước khi xử lý':
    'Please re-verify your identity through a trusted channel before proceeding',
  'Tài khoản này chưa thiết lập mật khẩu.': 'This account does not have a password set yet.',
  'Tài khoản chưa bật xác thực 2 bước (2FA).':
    'Two-Factor Authentication (2FA) is not enabled on this account.',
  'Mã xác thực 2FA không đúng': 'Incorrect 2FA verification code',
  'Mã xác minh Email đã hết hạn. Vui lòng gửi mã mới.':
    'Email verification code has expired. Please request a new code.',
  'Bạn đã nhập sai mã xác minh quá nhiều lần. Vui lòng gửi mã mới.':
    'Too many incorrect verification attempts. Please request a new code.',
  'Mã xác minh Email không đúng': 'Incorrect email verification code',
  'Phương thức xác minh lại không hợp lệ': 'Invalid re-verification method',
  'Thiết bị không hợp lệ': 'Invalid device',
  'Không tìm thấy thiết bị tin cậy': 'Trusted device not found',
  'Đã bỏ ghi nhớ thiết bị tin cậy': 'Trusted device removed',
  'Tài khoản chưa có Email đã xác minh để nhận mã xác nhận':
    'Account does not have a verified email to receive verification codes',
  'Chưa gửi được Email xác minh. Vui lòng thử lại sau ít phút.':
    'Could not send verification email yet. Please try again in a few minutes.',
  'Đã tạo mã xác minh bảo mật (môi trường phát triển)':
    'Security verification code generated (development mode)',
  'Đã gửi mã xác minh tới Email đã xác minh của bạn':
    'Verification code sent to your verified email',
  'Sự kiện đăng nhập không hợp lệ': 'Invalid login event',
  'Không tìm thấy sự kiện đăng nhập': 'Login event not found',
  'Chỉ có thể xác nhận "Đây là tôi" cho lần đăng nhập thành công':
    'You can only confirm "This was me" for a successful sign-in',
  'Sự kiện đăng nhập này đã được xử lý trước đó':
    'This login event has already been handled',
  'Đã xác nhận hoạt động, ghi nhận vùng và lưu thiết bị tin cậy. Cài đặt 2FA vẫn được giữ nguyên.':
    'Activity confirmed, region recorded, and device saved as trusted. Your 2FA settings remain unchanged.',
  'Đã xác nhận hoạt động và ghi nhận vùng đăng nhập. Cài đặt 2FA vẫn được giữ nguyên.':
    'Activity confirmed and sign-in region recorded. Your 2FA settings remain unchanged.',
  'Chỉ có thể thu hồi phiên cho sự kiện đăng nhập thành công':
    'Sessions can only be revoked for successful sign-in events',
  'Phiên đăng nhập lạ đã bị thu hồi theo yêu cầu bảo mật của bạn.':
    'Unrecognized session was revoked per your security request.',
  'Đã thu hồi phiên đăng nhập lạ và bỏ ghi nhớ thiết bị. Hãy đổi mật khẩu và kiểm tra các phiên còn lại.':
    'Unrecognized session revoked and device untrusted. Please change your password and review remaining sessions.',
  'Chỉ áp dụng thao tác này cho cảnh báo đăng nhập hoặc xác thực 2FA thất bại':
    'This action only applies to failed login or 2FA alerts',
  'Đã ghi nhận hoạt động thử sai. Các phiên hợp lệ hiện tại vẫn được giữ nguyên.':
    'Failed login activity acknowledged. Your current valid sessions remain active.',

  // Admin, Support, Reports, Subscriptions & Promotions
  'Tiêu đề thông báo cần có từ 3 đến 140 ký tự':
    'Announcement title must be between 3 and 140 characters',
  'Nội dung thông báo cần có từ 10 đến 1500 ký tự':
    'Announcement body must be between 10 and 1500 characters',
  'Đối tượng nhận thông báo không hợp lệ': 'Invalid announcement audience',
  'Nội dung phản hồi quản trị tối đa 2000 ký tự':
    'Admin reply cannot exceed 2000 characters',
  'Email hoặc số điện thoại này đã được sử dụng':
    'This email or phone number is already in use',
  'Đã khóa tài khoản thành công': 'Account locked successfully',
  'Đã mở khóa tài khoản thành công': 'Account unlocked successfully',
  'Bạn không có quyền xem chi tiết phiên đăng nhập hoặc nhật ký của tài khoản cùng cấp hoặc cao hơn':
    'You cannot view sessions or audit logs of an equal or higher-role account',
  'Mã phiếu hỗ trợ không hợp lệ (VD: SUP-A1B2C3)':
    'Invalid support ticket code (e.g. SUP-A1B2C3)',
  'Vui lòng nhập email đã dùng khi gửi phiếu hỗ trợ':
    'Please enter the email address used to submit the support ticket',
  'Không tìm thấy phiếu hỗ trợ khớp với mã và email đã nhập':
    'No support ticket matches the provided code and email',
  'Vui lòng mô tả chi tiết ít nhất 10 ký tự khi chọn lý do khác':
    'Please provide at least 10 characters of details when selecting Other',
  'Không thể báo cáo tài khoản quản trị viên cao nhất của hệ thống':
    'Cannot report the top-level system owner account',
  'Thanh toán Sandbox bị vô hiệu hóa trên môi trường Production. Vui lòng tích hợp cổng thanh toán chính thức.':
    'Sandbox checkout is disabled in production. Please use an official payment gateway.',
  'Gói nâng cấp phải là plus hoặc pro': 'Upgrade plan must be Plus or Pro',
  'Chu kỳ thanh toán phải là monthly hoặc yearly': 'Billing cycle must be monthly or yearly',
  'Tùy chỉnh màu chủ đề cuộc trò chuyện yêu cầu gói Pro':
    'Custom conversation theme colors require the Pro plan',
  'Tính năng Tin nổi bật (Highlights) yêu cầu nâng cấp lên gói Plus hoặc Pro':
    'Story Highlights require upgrading to the Plus or Pro plan',
  'Vui lòng nhập tên chương trình khuyến mãi (Tiếng Việt)':
    'Please enter the promotion name (Vietnamese)',
  'Tên chương trình khuyến mãi (Tiếng Việt) không được vượt quá 120 ký tự':
    'Promotion name (Vietnamese) must not exceed 120 characters',
  'Loại giảm giá phải là phần trăm (percent) hoặc số tiền cố định (fixed)':
    'Discount type must be percentage (percent) or fixed amount (fixed)',
  'Giá trị giảm giá phải là số nguyên': 'Discount value must be a whole number',
  'Phần trăm giảm giá phải từ 1% đến 90%': 'Discount percentage must be between 1% and 90%',
  'Mức giảm cố định phải từ 1.000₫ đến 100.000.000₫':
    'Fixed discount amount must be between 1,000₫ and 100,000,000₫',
  'Vui lòng chọn ít nhất 1 gói áp dụng (Plus hoặc Pro)':
    'Please select at least 1 eligible plan (Plus or Pro)',
  'Vui lòng chọn ít nhất 1 chu kỳ áp dụng (Hàng tháng hoặc Hàng năm)':
    'Please select at least 1 billing cycle (Monthly or Yearly)',
  'Vui lòng chọn thời gian bắt đầu và kết thúc hợp lệ':
    'Please select valid start and end times',
  'Thời gian kết thúc phải sau thời gian bắt đầu':
    'End time must be after start time',

  // Chat, Groups, E2EE Vault Backup, Comments, Notes, Search & Timeline
  'Không có dữ liệu trạng thái cần đồng bộ': 'No client state data to sync',
  'Đã cập nhật biệt danh': 'Nickname updated',
  'Đã xóa biệt danh': 'Nickname removed',
  'Đã xoá ảnh nền hội thoại': 'Conversation wallpaper removed',
  'Cập nhật ảnh nền thành công': 'Wallpaper updated successfully',
  'Bạn cần kết bạn hoặc có hội thoại chung để lấy khóa E2EE của người dùng này':
    'You must be friends or share a conversation to fetch this user\'s E2EE keys',
  'Bạn yêu cầu khóa E2EE của người dùng này quá thường xuyên. Vui lòng thử lại sau.':
    'Requesting this user\'s E2EE keys too frequently. Please try again later.',
  'Gói sao lưu kho mã hóa không hợp lệ': 'Invalid encrypted vault backup package',
  'Phiên bản sao lưu kho mã hóa không được hỗ trợ':
    'Unsupported encrypted vault backup version',
  'Thiếu header của kho mã hóa': 'Missing encrypted vault header',
  'Header kho mã hóa không khớp tài khoản hiện tại':
    'Encrypted vault header does not match the current account',
  'Cấu hình KDF kho mã hóa không hợp lệ': 'Invalid encrypted vault KDF configuration',
  'Số vòng lặp PBKDF2 không hợp lệ': 'Invalid PBKDF2 iteration count',
  'Dữ liệu khóa bọc của kho mã hóa không hợp lệ': 'Invalid encrypted vault wrapped key data',
  'Danh sách bản ghi kho mã hóa phải là mảng': 'Encrypted vault records must be an array',
  'Có bản ghi kho mã hóa không hợp lệ': 'One or more encrypted vault records are invalid',
  'Loại bản ghi kho mã hóa không hợp lệ': 'Invalid encrypted vault record type',
  'Khóa bản ghi kho mã hóa không hợp lệ': 'Invalid encrypted vault record key',
  'Phiên bản bản ghi kho mã hóa không hợp lệ': 'Invalid encrypted vault record version',
  'Nội dung mã hóa của bản ghi không hợp lệ': 'Invalid encrypted record ciphertext',
  'Nhóm chỉ được tối đa 200 thành viên': 'Groups can have at most 200 members',
  'Nhóm đã đạt giới hạn tối đa 200 thành viên': 'Group has reached the maximum of 200 members',
  'Admin chỉ có thể bổ nhiệm hoặc thu hồi quyền Phó nhóm':
    'Admins can only promote or demote Moderators',
  'Không thể thay đổi quyền của Owner': 'Cannot change the Owner\'s role',
  'Admin chỉ có thể xóa Phó nhóm hoặc thành viên thường':
    'Admins can only remove Moderators or regular members',
  'Phó nhóm chỉ có thể xóa thành viên thường': 'Moderators can only remove regular members',
  'Bạn không thuộc hội thoại này': 'You are not a member of this conversation',
  'Bạn không thuộc nhóm này': 'You are not a member of this group',
  'Chỉ Quản trị viên nhóm mới có quyền thay đổi ảnh nhóm':
    'Only group Admins can change the group avatar',
  'Không thể nhắn tin vì một trong hai bên đã chặn liên hệ này':
    'Cannot send messages because one of you has blocked this contact',
  'Tin nhắn vượt quá giới hạn tối đa 4000 ký tự':
    'Message exceeds the maximum limit of 4000 characters',
  'Người nhận hiện không khả dụng do tài khoản đã vô hiệu hóa hoặc đang chờ xóa.':
    'Recipient is currently unavailable because their account is deactivated or scheduled for deletion.',
  'Tham số tệp đính kèm không hợp lệ': 'Invalid attachment parameters',
  'Bạn không có quyền truy cập tệp đính kèm này':
    'You do not have permission to access this attachment',
  'Không tìm thấy tệp đính kèm': 'Attachment not found',
  'Nội dung xem một lần đã hết hạn': 'View-once content has expired',
  'Đường dẫn tệp không hợp lệ': 'Invalid file path',
  'Không thể chỉnh sửa tin nhắn mã hóa đầu cuối':
    'End-to-end encrypted messages cannot be edited',
  'Chỉ có thể chỉnh sửa tin nhắn văn bản': 'Only text messages can be edited',
  'Không thể bình luận tin nhắn hệ thống': 'Cannot comment on system messages',
  'Không hỗ trợ bình luận cho tin nhắn mã hóa đầu cuối':
    'Comments are not supported on end-to-end encrypted messages',
  'Người dùng hiện không khả dụng': 'User is currently unavailable',
  'Mã bình luận cha không hợp lệ': 'Invalid parent comment ID',
  'Con trỏ phân trang không hợp lệ': 'Invalid pagination cursor',
  'Không tìm thấy bình luận cha': 'Parent comment not found',
  'Bình luận cha không thuộc tin nhắn này':
    'Parent comment does not belong to this message',
  'Đường dẫn bình luận không hợp lệ': 'Invalid comment link',
  'Không tìm thấy bình luận': 'Comment not found',
  'Bình luận không thuộc tin nhắn này': 'Comment does not belong to this message',
  'Nội dung ghi chú không phù hợp với chính sách cộng đồng':
    'Note content violates community guidelines',
  'Nội dung phản hồi không phù hợp': 'Reply content violates community guidelines',
  'Mã bài viết không hợp lệ': 'Invalid post ID',
  'Không tìm thấy bài viết': 'Post not found',
  'Bạn không có quyền xem bình luận của bài viết này':
    'You do not have permission to view comments on this post',
  'Bình luận cha không thuộc bài viết này': 'Parent comment does not belong to this post',
  'Bạn không có quyền tương tác bình luận này':
    'You do not have permission to interact with this comment',
  'Bình luận không thuộc bài viết này': 'Comment does not belong to this post',
  'Tab tìm kiếm không hợp lệ': 'Invalid search tab',
  'Không thể tải danh sách mọi người': 'Could not load people list',
  'Không thể tải danh sách bài viết': 'Could not load posts list',
  'Không thể thực hiện tìm kiếm lúc này. Vui lòng thử lại.':
    'Unable to perform search right now. Please try again.',
  'Bạn không có quyền xem bài viết này': 'You do not have permission to view this post',
  'Tệp vượt quá giới hạn dung lượng tối đa (50 MB)':
    'File exceeds the maximum size limit (50 MB)',
  'Địa chỉ email mới không hợp lệ': 'Invalid new email address',
  'Email này đã được sử dụng bởi tài khoản khác':
    'This email is already in use by another account',
  'Số điện thoại mới không hợp lệ': 'Invalid new phone number',
  'Số điện thoại này đã được sử dụng bởi tài khoản khác':
    'This phone number is already in use by another account',
  'Mã xác minh phải gồm đúng 6 chữ số': 'Verification code must be exactly 6 digits',
  'Không tìm thấy yêu cầu xác minh đang chờ': 'No pending verification request found',
  'Mã xác minh đã hết hạn. Vui lòng gửi lại.':
    'Verification code has expired. Please request a new one.',
  'Bạn đã nhập sai quá số lần cho phép. Vui lòng yêu cầu mã mới.':
    'Too many incorrect attempts. Please request a new code.',
  'Mã xác minh không chính xác': 'Incorrect verification code',
  'Nhà cung cấp OAuth không hợp lệ': 'Invalid OAuth provider',
  'Tài khoản chưa liên kết nhà cung cấp này': 'This provider is not linked to your account',
  'Bạn cần đặt mật khẩu trước khi hủy liên kết phương thức đăng nhập cuối cùng':
    'You need to set a password before unlinking your last sign-in method',
  'Mã cuộc gọi không hợp lệ': 'Invalid call ID',
  'Không tìm thấy bản ghi cuộc gọi': 'Call record not found',
  'Đã xóa toàn bộ lịch sử cuộc gọi của bạn': 'Cleared your entire call history',
  'Bạn không thể đổi biệt danh của thành viên có quyền ngang hàng hoặc cao hơn':
    'You cannot change the nickname of a member with an equal or higher role',
  'Người kế nhiệm quyền trưởng nhóm không hợp lệ hoặc không còn trong nhóm':
    'Selected successor is invalid or no longer in the group',
  'Chỉ Owner hoặc Admin mới có thể thu hồi liên kết mời':
    'Only the Owner or Admin can revoke invite links',
  'Đã thu hồi liên kết mời nhóm': 'Group invite link revoked',
  'Bạn không có quyền xem danh sách cấm của nhóm':
    'You do not have permission to view the group ban list',
  'Yêu cầu gỡ cấm không hợp lệ': 'Invalid unban request',
  'Bạn không có quyền gỡ cấm thành viên': 'You do not have permission to unban members',
  'Link mời đã hết hạn, đạt giới hạn lượt dùng hoặc không tồn tại':
    'Invite link has expired, reached its usage limit, or does not exist',
  'Bạn đã bị chặn tham gia lại nhóm này': 'You are blocked from rejoining this group',
  'Người dùng này đang nằm trong danh sách cấm của nhóm':
    'This user is currently banned from the group',
  'Chỉ quản trị viên nhóm mới có thể chỉnh sửa tin nhắn lúc này':
    'Only group admins can edit messages right now',
  'Tin nhắn đã được thu hồi': 'Message has been recalled',
  'Chỉ Owner, Admin hoặc Phó nhóm mới có thể ghim hoặc bỏ ghim tin nhắn':
    'Only the Owner, Admin, or Moderator can pin or unpin messages',
  'Không thể chuyển tiếp tin nhắn đã thu hồi': 'Cannot forward a recalled message',
  'Không thể báo cáo tin nhắn đã thu hồi': 'Cannot report a recalled message',
  'Chỉ quản trị viên nhóm mới có thể gửi hoặc chỉnh sửa bình luận lúc này':
    'Only group admins can send or edit comments right now',
  'Tham số bình luận không hợp lệ': 'Invalid comment parameters',
  'Nội dung bình luận là bắt buộc': 'Comment content is required',
  'Bạn chỉ có thể chỉnh sửa bình luận của chính mình': 'You can only edit your own comments',
  'Vui lòng nhập lý do báo cáo': 'Please enter a reason for the report',
  'Bạn không thể tự báo cáo nội dung của chính mình': 'You cannot report your own content',
  'Bạn đã báo cáo nội dung này trước đó': 'You have already reported this content',
  'Đã gửi báo cáo thành công': 'Report submitted successfully',
  'Mã bình luận không hợp lệ': 'Invalid comment ID',
  'Mã tin không hợp lệ': 'Invalid story ID',
  'Không tìm thấy tin': 'Story not found',
  'Bạn không có quyền áp dụng chế tài với tài khoản ngang hàng hoặc cao hơn':
    'You do not have permission to take action against an account with an equal or higher role',
  'Đã cập nhật báo cáo nội dung': 'Content report updated',
  'Đã khởi tạo phiên thanh toán. Vui lòng hoàn tất trên cổng thanh toán.':
    'Payment session created. Please complete checkout on the payment gateway.',
  'Cổng thanh toán không được hỗ trợ': 'Unsupported payment gateway',
  'Chữ ký webhook không hợp lệ': 'Invalid webhook signature',
  'Đã hoàn tiền giao dịch thành công': 'Transaction refunded successfully',
  'Cổng thanh toán MoMo chưa được cấu hình': 'MoMo payment gateway is not configured',
  'Cổng thanh toán Stripe chưa được cấu hình': 'Stripe payment gateway is not configured',
  'Nội dung phản hồi cần từ 2 đến 2000 ký tự': 'Reply content must be between 2 and 2000 characters',
  'Phiếu hỗ trợ này đã đóng, không thể gửi thêm phản hồi':
    'This support ticket is closed and cannot receive new replies',
  'Đã gửi phản hồi': 'Reply sent',
  'Phiếu hỗ trợ đã đóng.': 'Support ticket closed.',
  'Đã đóng phiếu hỗ trợ': 'Support ticket closed',
  'Chỉ người gọi mới có thể hủy cuộc gọi': 'Only the caller can cancel the call',
  'Bạn không thuộc cuộc gọi này': 'You are not a participant in this call',
  'Cuộc gọi không hợp lệ': 'Invalid call',
  'Không thể cập nhật loại cuộc gọi': 'Unable to update call type',
  'Phát hiện sử dụng lại mã làm mới phiên. Phiên đã bị thu hồi.':
    'Refresh token reuse detected. This session has been revoked.',
  'Mã giảm giá không tồn tại': 'Coupon code does not exist',
  'Mã giảm giá hiện đã bị tạm ngưng': 'This coupon code is currently paused',
  'Mã giảm giá chưa đến thời gian áp dụng': 'This coupon code is not active yet',
  'Mã giảm giá đã hết hạn': 'This coupon code has expired',
  'Mã giảm giá đã hết lượt sử dụng': 'This coupon code has reached its usage limit',
  'Bạn đã dùng hết số lượt cho phép của mã giảm giá này':
    'You have reached the usage limit for this coupon code',
  'Mã giảm giá không áp dụng cho gói đăng ký này':
    'This coupon code does not apply to this subscription plan',
  'Mã giảm giá không áp dụng cho chu kỳ thanh toán này':
    'This coupon code does not apply to this billing cycle',
  'Mã này không được cộng dồn với chương trình khuyến mãi tự động hiện tại':
    'This code cannot be combined with the current automatic promotion',
  'Tệp bị từ chối do phát hiện nội dung thực thi hoặc mã độc tiềm ẩn':
    'File rejected due to detected executable or potentially malicious content',
  'Tệp văn bản chứa nội dung không an toàn hoặc mã thực thi':
    'Text file contains unsafe or executable content',
  'Tệp nén ZIP chứa tệp thực thi hoặc định dạng nguy hiểm bị chặn':
    'ZIP archive contains a blocked executable or dangerous file type',
  'Định dạng thông báo không hợp lệ': 'Invalid announcement format',
  'Nội dung thông báo cần có ít nhất 10 ký tự':
    'Announcement content must be at least 10 characters',
  'Nội dung thông báo vượt quá giới hạn cho phép':
    'Announcement content exceeds the allowed limit',
  'Nội dung HTML không hợp lệ hoặc không có nội dung hiển thị sau khi lọc an toàn':
    'Invalid HTML content or no visible content remains after safety sanitization',
}

const PASSWORD_PART_TRANSLATIONS: Record<string, string> = {
  'ít nhất 8 ký tự': 'be at least 8 characters',
  'không vượt quá 72 ký tự': 'not exceed 72 characters',
  'không chứa khoảng trắng': 'not contain spaces',
  'có chữ thường': 'include a lowercase letter',
  'có chữ hoa': 'include an uppercase letter',
  'có chữ số': 'include a number',
  'có ký tự đặc biệt': 'include a special character',
  'không chứa tên tài khoản Email': 'not contain your email username',
}

function getActiveLocale(explicitLang?: string): string {
  if (explicitLang) return explicitLang.toLowerCase()
  if (typeof document !== 'undefined' && document.documentElement?.lang) {
    return document.documentElement.lang.toLowerCase()
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage?.getItem('i18nextLng')
      if (stored) return stored.toLowerCase()
    } catch {
      // Ignore storage access restrictions
    }
  }
  return 'vi'
}

function translatePasswordRuleList(prefix: string, body: string): string {
  const parts = body
    .replace(/!+$/, '')
    .split(',')
    .map((part) => part.replace(/!+$/, '').trim())
    .filter(Boolean)
    .map((part) => PASSWORD_PART_TRANSLATIONS[`${part}!`] || PASSWORD_PART_TRANSLATIONS[part] || part)
  return `${prefix} ${parts.join(', ')}`
}

export function localizeServerMessage(message?: string | null, lang?: string): string {
  if (typeof message !== 'string') return ''
  const trimmed = message.trim()
  if (!trimmed) return ''

  const locale = getActiveLocale(lang)
  if (locale.startsWith('vi')) {
    return trimmed
  }

  const normalizedFallback = trimmed
    .replace(/!+\s+\(/g, ' (')
    .replace(/!+(\s+)/g, '.$1')
    .replace(/!+$/g, (match) => (trimmed.slice(0, -match.length).includes('. ') ? '.' : ''))
  const exact =
    EXACT_SERVER_MESSAGES[trimmed] ??
    EXACT_SERVER_MESSAGES[normalizedFallback] ??
    EXACT_SERVER_MESSAGES[normalizedFallback.replace(/\.$/, '')] ??
    EXACT_SERVER_MESSAGES[`${normalizedFallback}.`]
  if (exact) {
    return exact
  }

  // Subscription dynamic messages
  const subActivatedMatch = trimmed.match(/^Đã kích hoạt gói\s+([A-Z]+)\s+thành công[!.]?$/i)
  if (subActivatedMatch) {
    return `${subActivatedMatch[1].toUpperCase()} plan activated successfully`
  }

  const subUpdatedMatch = trimmed.match(/^Đã cập nhật gói thành\s+([A-Z]+)\s+thành công[!.]?$/i)
  if (subUpdatedMatch) {
    return `Plan updated to ${subUpdatedMatch[1].toUpperCase()} successfully`
  }

  const subAlreadyActiveUntilMatch = trimmed.match(
    /^Bạn đang sử dụng gói\s+([A-Z]+)\s+còn hiệu lực đến ngày\s+(\d{2}\/\d{2}\/\d{4})\.\s*Không thể đăng ký trùng gói cùng loại khi chưa hết chu kỳ hiện tại[!.]?$/i,
  )
  if (subAlreadyActiveUntilMatch) {
    return `You already have an active ${subAlreadyActiveUntilMatch[1].toUpperCase()} plan until ${subAlreadyActiveUntilMatch[2]}. You cannot subscribe to the same plan again before the current period ends.`
  }

  const subAlreadyActiveLifetimeMatch = trimmed.match(
    /^Bạn đang sử dụng gói\s+([A-Z]+)\s+vĩnh viễn\.\s*Không thể đăng ký trùng gói cùng loại[!.]?$/i,
  )
  if (subAlreadyActiveLifetimeMatch) {
    return `You already have a lifetime ${subAlreadyActiveLifetimeMatch[1].toUpperCase()} plan. You cannot subscribe to the same plan again.`
  }

  const subUpgradeReqMatch = trimmed.match(/^Tính năng này yêu cầu nâng cấp lên gói\s+(Plus|Pro)\s+để tiếp tục sử dụng[!.]?$/i)
  if (subUpgradeReqMatch) {
    return `This feature requires upgrading to the ${subUpgradeReqMatch[1]} plan to continue`
  }

  // Dynamic password rule errors from backend validation.js
  if (trimmed.startsWith('Mật khẩu mới phải ')) {
    return translatePasswordRuleList('New password must', trimmed.slice('Mật khẩu mới phải '.length))
  }
  if (trimmed.startsWith('Mật khẩu phải ')) {
    return translatePasswordRuleList('Password must', trimmed.slice('Mật khẩu phải '.length))
  }

  // Dynamic OTP remaining attempts
  const otpAttemptsMatch = trimmed.match(/^Mã xác thực không đúng[!.]+\s*Bạn còn\s*(\d+)\s*lần thử\.?$/i)
  if (otpAttemptsMatch) {
    const remaining = Number(otpAttemptsMatch[1])
    return `Incorrect verification code. You have ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} left.`
  }

  // Dynamic cooldown messages
  const cooldownMatch = trimmed.match(/^Vui lòng đợi\s*(\d+)\s*giây trước khi yêu cầu (?:gửi lại )?mã mới!?$/i)
  if (cooldownMatch) {
    const seconds = Number(cooldownMatch[1])
    return `Please wait ${seconds} seconds before requesting a new code`
  }

  // Dynamic rate limit wait
  const rateLimitMatch = trimmed.match(/^Bạn thao tác quá nhanh\.?\s*Vui lòng thử lại sau\s*(\d+)\s*giây[!.]?$/i)
  if (rateLimitMatch) {
    const seconds = Number(rateLimitMatch[1])
    return `You are performing actions too quickly. Please retry after ${seconds} seconds.`
  }

  // Dynamic blocked extension & max size from platformSettings.service.js
  const blockedExtMatch = trimmed.match(/^Định dạng tệp\s*\(\.?([^)]+)\)\s*đã bị Quản trị viên chặn tải lên!?$/i)
  if (blockedExtMatch) {
    return `File format (.${blockedExtMatch[1].replace(/^\./, '')}) is blocked by the Administrator`
  }

  const fileTooLargeMatch = trimmed.match(/^Tệp vượt quá giới hạn dung lượng tối đa\s*\(([^)]+)\)!?$/i)
  if (fileTooLargeMatch) {
    return `File exceeds the maximum size limit (${fileTooLargeMatch[1]})`
  }

  // Dynamic join request confirmation
  const joinReqMatch = trimmed.match(/^Đã gửi yêu cầu tham gia\s+(.+?)!?$/i)
  if (joinReqMatch) {
    const target = joinReqMatch[1].trim()
    return `Join request sent to ${target.toLowerCase() === 'nhóm' ? 'the group' : target}`
  }

  // Dynamic search / note length errors
  const searchMaxMatch = trimmed.match(/^Từ khóa tìm kiếm tối đa\s*(\d+)\s*ký tự!?$/i)
  if (searchMaxMatch) {
    return `Search query cannot exceed ${searchMaxMatch[1]} characters`
  }

  const noteMaxMatch = trimmed.match(/^Ghi chú tối đa\s*(\d+)\s*ký tự!?$/i)
  if (noteMaxMatch) {
    return `Note cannot exceed ${noteMaxMatch[1]} characters`
  }

  // Dynamic subscription & promotion admin messages
  const subConfigUpdatedMatch = trimmed.match(/^Đã cập nhật cấu hình gói\s+([A-Z]+)\s+thành công!?$/i)
  if (subConfigUpdatedMatch) {
    return `${subConfigUpdatedMatch[1].toUpperCase()} plan configuration updated successfully`
  }

  const subResetDefaultMatch = trimmed.match(/^Đã khôi phục gói\s+([A-Z]+)\s+về mặc định!?$/i)
  if (subResetDefaultMatch) {
    return `${subResetDefaultMatch[1].toUpperCase()} plan restored to default settings`
  }

  const promoCreatedMatch = trimmed.match(/^Đã tạo chương trình khuyến mãi\s+"(.*)"\s+thành công!?$/i)
  if (promoCreatedMatch) {
    return `Promotion "${promoCreatedMatch[1]}" created successfully`
  }

  const promoUpdatedMatch = trimmed.match(/^Đã cập nhật khuyến mãi\s+"(.*)"\s+thành công!?$/i)
  if (promoUpdatedMatch) {
    return `Promotion "${promoUpdatedMatch[1]}" updated successfully`
  }

  const promoEnabledMatch = trimmed.match(/^Đã bật khuyến mãi\s+"(.*)"!?$/i)
  if (promoEnabledMatch) {
    return `Promotion "${promoEnabledMatch[1]}" enabled`
  }

  const promoPausedMatch = trimmed.match(/^Đã tạm tắt khuyến mãi\s+"(.*)"!?$/i)
  if (promoPausedMatch) {
    return `Promotion "${promoPausedMatch[1]}" paused`
  }

  const promoDeletedMatch = trimmed.match(/^Đã xóa khuyến mãi\s+"(.*)"!?$/i)
  if (promoDeletedMatch) {
    return `Promotion "${promoDeletedMatch[1]}" deleted`
  }

  // Dynamic plan-tier upgrade limit prompts
  const planFileLimitMatch = trimmed.match(
    /^Gói hiện tại hỗ trợ (?:gửi|tải) tệp tối đa\s+(\d+)\s*MB\.\s*Nâng cấp lên gói\s+(Plus|Pro)\s+để (?:gửi|tải) tệp lớn hơn[!.]?$/i,
  )
  if (planFileLimitMatch) {
    return `Your current plan supports files up to ${planFileLimitMatch[1]} MB. Upgrade to ${planFileLimitMatch[2]} to upload larger files.`
  }

  const planPinLimitMatch = trimmed.match(
    /^Gói hiện tại cho phép ghim tối đa\s+(\d+)\s+hội thoại\.\s*Nâng cấp lên gói\s+(Plus|Pro)\s+để ghim thêm[!.]?$/i,
  )
  if (planPinLimitMatch) {
    return `Your current plan allows pinning up to ${planPinLimitMatch[1]} conversation(s). Upgrade to ${planPinLimitMatch[2]} to pin more.`
  }

  const planGroupCreateLimitMatch = trimmed.match(
    /^Gói hiện tại cho phép tạo nhóm tối đa\s+(\d+)\s+thành viên\.\s*Nâng cấp lên gói\s+(Plus|Pro)\s+để mở rộng nhóm[!.]?$/i,
  )
  if (planGroupCreateLimitMatch) {
    return `Your current plan allows creating groups with up to ${planGroupCreateLimitMatch[1]} members. Upgrade to ${planGroupCreateLimitMatch[2]} for larger groups.`
  }

  const planGroupMemberLimitMatch = trimmed.match(
    /^Nhóm đã đạt giới hạn\s+(\d+)\s+thành viên của gói hiện tại\.\s*Nâng cấp lên gói\s+(Plus|Pro)\s+để thêm thành viên[!.]?$/i,
  )
  if (planGroupMemberLimitMatch) {
    return `Group has reached the ${planGroupMemberLimitMatch[1]}-member limit of your current plan. Upgrade to ${planGroupMemberLimitMatch[2]} to add more members.`
  }

  const planPostLenLimitMatch = trimmed.match(
    /^Gói hiện tại giới hạn bài đăng tối đa\s+(\d+)\s+ký tự\.\s*Nâng cấp lên gói\s+(Plus|Pro)\s+để viết dài hơn[!.]?$/i,
  )
  if (planPostLenLimitMatch) {
    return `Your current plan limits posts to ${planPostLenLimitMatch[1]} characters. Upgrade to ${planPostLenLimitMatch[2]} to write longer posts.`
  }

  const planPostMediaLimitMatch = trimmed.match(
    /^Gói hiện tại cho phép đính kèm tối đa\s+(\d+)\s+ảnh\/video mỗi bài\.\s*Nâng cấp lên gói\s+(Plus|Pro)\s+để (?:đăng|đính kèm) thêm[!.]?$/i,
  )
  if (planPostMediaLimitMatch) {
    return `Your current plan allows up to ${planPostMediaLimitMatch[1]} photo/video attachments per post. Upgrade to ${planPostMediaLimitMatch[2]} to attach more.`
  }

  const planHighlightLimitMatch = trimmed.match(
    /^Gói hiện tại cho phép tối đa\s+(\d+)\s+bộ Tin nổi bật\.\s*Nâng cấp lên gói\s+(Plus|Pro)\s+để tạo thêm[!.]?$/i,
  )
  if (planHighlightLimitMatch) {
    return `Your current plan allows up to ${planHighlightLimitMatch[1]} Story Highlights. Upgrade to ${planHighlightLimitMatch[2]} to create more.`
  }

  // Dynamic admin broadcast & account deletion grace period
  const broadcastSentMatch = trimmed.match(/^Đã gửi thông báo tới\s+(\d+)\s+người dùng!?$/i)
  if (broadcastSentMatch) {
    const count = Number(broadcastSentMatch[1])
    return `Announcement sent to ${count} ${count === 1 ? 'user' : 'users'}`
  }

  const accountDeleteGraceMatch = trimmed.match(
    /^Tài khoản đã được ẩn và lên lịch xóa vĩnh viễn sau\s+(\d+)\s+ngày\.?$/i,
  )
  if (accountDeleteGraceMatch) {
    const days = Number(accountDeleteGraceMatch[1])
    return `Account hidden and scheduled for permanent deletion in ${days} ${days === 1 ? 'day' : 'days'}.`
  }

  // Dynamic verification resend cooldown (login security)
  const verifyCooldownMatch = trimmed.match(
    /^Vui lòng đợi\s+(\d+)\s+giây trước khi gửi lại mã xác minh!?$/i,
  )
  if (verifyCooldownMatch) {
    return `Please wait ${verifyCooldownMatch[1]} seconds before resending the verification code`
  }

  // Dynamic vault backup record count limit
  const vaultRecordLimitMatch = trimmed.match(/^Số lượng bản ghi vượt quá giới hạn\s*\((\d+)\)!?$/i)
  if (vaultRecordLimitMatch) {
    return `Record count exceeds the limit (${vaultRecordLimitMatch[1]})`
  }

  // Dynamic comment & text length validation
  const commentMaxMatch = trimmed.match(/^Bình luận không được vượt quá\s+(\d+)\s+ký tự!?$/i)
  if (commentMaxMatch) {
    return `Comment must not exceed ${commentMaxMatch[1]} characters`
  }

  const commentRangeMatch = trimmed.match(/^Nội dung bình luận phải từ 1 đến\s+(\d+)\s+ký tự!?$/i)
  if (commentRangeMatch) {
    return `Comment must be between 1 and ${commentRangeMatch[1]} characters`
  }

  const textMaxLenMatch = trimmed.match(/^Giá trị văn bản không được vượt quá\s+(\d+)\s+ký tự!?$/i)
  if (textMaxLenMatch) {
    return `Text value must not exceed ${textMaxLenMatch[1]} characters`
  }

  const PLAN_LABEL_TRANSLATIONS: Record<string, string> = {
    'Giá tháng (VND)': 'Monthly price (VND)',
    'Giá năm (VND)': 'Yearly price (VND)',
    'Phần trăm giảm giá năm': 'Yearly discount percentage',
    'Số hội thoại ghim': 'Pinned conversations limit',
    'Dung lượng tệp tối đa (MB)': 'Max attachment size (MB)',
    'Số ảnh/video mỗi bài đăng': 'Max photos/videos per post',
    'Số ký tự tối đa mỗi bài': 'Max characters per post',
    'Số thành viên nhóm tối đa': 'Max group members',
    'Số bong bóng chat Desktop': 'Max Desktop chat heads',
    'Số bong bóng chat Mobile': 'Max Mobile chat heads',
    'Số Tin nổi bật (Highlights)': 'Max Story Highlights',
    'Tên chương trình khuyến mãi (English)': 'Promotion name (English)',
    'Tên dịp lễ / sự kiện': 'Holiday / special occasion name',
    'Tin nhắn': 'Message',
    'Bình luận': 'Comment',
  }

  const planIntRangeMatch = trimmed.match(/^(.+?)\s+phải là số nguyên từ\s+(\d+)\s+đến\s+(\d+)!?$/i)
  if (planIntRangeMatch) {
    const label = PLAN_LABEL_TRANSLATIONS[planIntRangeMatch[1].trim()] || planIntRangeMatch[1].trim()
    return `${label} must be an integer between ${planIntRangeMatch[2]} and ${planIntRangeMatch[3]}`
  }

  const fieldMaxLenMatch = trimmed.match(/^(.+?)\s+không được vượt quá\s+(\d+)\s+ký tự!?$/i)
  if (fieldMaxLenMatch) {
    const label = PLAN_LABEL_TRANSLATIONS[fieldMaxLenMatch[1].trim()] || fieldMaxLenMatch[1].trim()
    return `${label} must not exceed ${fieldMaxLenMatch[2]} characters`
  }

  // Dynamic unlink OAuth provider, group hard cap, message/pin/comment caps, coupons & min order
  const unlinkProviderMatch = trimmed.match(/^Đã hủy liên kết\s+(.+?)!?$/i)
  if (unlinkProviderMatch) {
    return `Unlinked ${unlinkProviderMatch[1]}`
  }

  const groupHardMaxMatch = trimmed.match(/^Nhóm đã đạt giới hạn tối đa\s+(\d+)\s+thành viên!?$/i)
  if (groupHardMaxMatch) {
    return `Group has reached the maximum of ${groupHardMaxMatch[1]} members`
  }

  const maxPinnedMsgMatch = trimmed.match(
    /^Mỗi cuộc trò chuyện chỉ có thể ghim tối đa\s+(\d+)\s+tin nhắn!?$/i,
  )
  if (maxPinnedMsgMatch) {
    return `Each conversation can pin at most ${maxPinnedMsgMatch[1]} messages`
  }

  const commentShortMaxMatch = trimmed.match(/^Bình luận tối đa\s+(\d+)\s+ký tự!?$/i)
  if (commentShortMaxMatch) {
    return `Comment must not exceed ${commentShortMaxMatch[1]} characters`
  }

  const couponCreatedMatch = trimmed.match(/^Đã tạo mã giảm giá\s+"(.*)"!?$/i)
  if (couponCreatedMatch) {
    return `Coupon "${couponCreatedMatch[1]}" created`
  }

  const couponUpdatedMatch = trimmed.match(/^Đã cập nhật mã giảm giá\s+"(.*)"!?$/i)
  if (couponUpdatedMatch) {
    return `Coupon "${couponUpdatedMatch[1]}" updated`
  }

  const couponDeletedMatch = trimmed.match(/^Đã xóa mã giảm giá\s+"(.*)"!?$/i)
  if (couponDeletedMatch) {
    return `Coupon "${couponDeletedMatch[1]}" deleted`
  }

  const minOrderMatch = trimmed.match(
    /^Đơn hàng tối thiểu\s+(.+?)\s*để áp dụng mã này!?$/i,
  )
  if (minOrderMatch) {
    return `Minimum order of ${minOrderMatch[1].trim()} required to apply this code`
  }

  const annRangeMatch = trimmed.match(
    /^Nội dung thông báo cần có từ\s+(\d+)\s+đến\s+(\d+)\s+ký tự!?$/i,
  )
  if (annRangeMatch) {
    return `Announcement content must be between ${annRangeMatch[1]} and ${annRangeMatch[2]} characters`
  }

  // Reaction prefix
  const reactionMatch = trimmed.match(/^Cảm xúc:\s*(.+)$/i)
  if (reactionMatch) {
    return `Reacted: ${reactionMatch[1]}`
  }

  return trimmed
}

export function localizeFieldErrors(
  errors?: Record<string, string>,
  lang?: string,
): Record<string, string> | undefined {
  if (!errors || typeof errors !== 'object') return errors
  const locale = getActiveLocale(lang)
  if (locale.startsWith('vi')) return errors

  const next: Record<string, string> = {}
  for (const [key, val] of Object.entries(errors)) {
    next[key] = typeof val === 'string' ? localizeServerMessage(val, lang) : val
  }
  return next
}
