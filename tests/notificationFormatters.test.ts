import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import type { AppNotification } from '../src/types/index.ts'
import {
  formatNotificationDisplay,
  parseReportNotificationDetails,
} from '../src/utils/notificationFormatters.ts'

const require = createRequire(import.meta.url)
const viLocale = { notifications: require('../src/locales/vi/notifications.json') as Record<string, string> }
const enLocale = { notifications: require('../src/locales/en/notifications.json') as Record<string, string> }

function resolveKey(dict: Record<string, unknown>, key: string): string | undefined {
  let cur: unknown = dict
  for (const part of key.split('.')) {
    if (cur && typeof cur === 'object' && Object.prototype.hasOwnProperty.call(cur, part)) {
      cur = (cur as Record<string, unknown>)[part]
    } else {
      return undefined
    }
  }
  return typeof cur === 'string' ? cur : undefined
}

function makeTranslator(dict: Record<string, unknown>) {
  return (key: string, options?: Record<string, unknown>) => {
    const template =
      resolveKey(dict, key) ??
      (typeof options?.defaultValue === 'string' ? options.defaultValue : key)
    return template.replace(/\{\{(\w+)\}\}/g, (_match, token) =>
      options && options[token] !== undefined ? String(options[token]) : '',
    )
  }
}

function makeNotif(overrides: Partial<AppNotification>): AppNotification {
  return {
    id: 'n-1',
    type: 'system',
    title: '',
    body: '',
    readAt: null,
    time: '09:00',
    actor: null,
    conversationId: null,
    messageId: null,
    conversationName: null,
    conversationAvatar: null,
    ...overrides,
  }
}

describe('formatNotificationDisplay EN/VI localization', () => {
  const tVi = makeTranslator(viLocale.notifications)
  const tEn = makeTranslator(enLocale.notifications)

  it('localizes post comments and post likes stored in Vietnamese', () => {
    const postComment = makeNotif({
      type: 'system',
      title: 'Minh Anh đã bình luận bài viết của bạn!',
      body: 'Ảnh đẹp quá!',
      actor: { id: 'u2', fullName: 'Minh Anh', avatarUrl: null },
    })
    assert.deepEqual(formatNotificationDisplay(postComment, tEn), {
      actorName: 'Minh Anh',
      title: 'Minh Anh commented on your post',
      body: 'Ảnh đẹp quá!',
      category: 'Profile & Posts',
    })
    assert.equal(formatNotificationDisplay(postComment, tVi).title, 'Minh Anh đã bình luận bài viết của bạn')

    const postLike = makeNotif({
      type: 'reaction',
      title: 'Minh Anh đã thích bài viết của bạn!',
      body: '',
      actor: { id: 'u2', fullName: 'Minh Anh', avatarUrl: null },
    })
    assert.deepEqual(formatNotificationDisplay(postLike, tEn), {
      actorName: 'Minh Anh',
      title: 'Minh Anh liked your post',
      body: 'Liked your post',
      category: 'Profile & Posts',
    })
  })

  it('localizes group join request and approval notifications', () => {
    const req = makeNotif({
      type: 'system',
      title: 'Thanh Tùng yêu cầu tham gia nhóm Team Design',
      body: 'Nhóm chat',
      conversationId: 'c-9',
      conversationName: 'Nhóm chat',
    })
    assert.deepEqual(formatNotificationDisplay(req, tEn), {
      actorName: 'Thanh Tùng',
      title: 'Thanh Tùng requested to join Team Design',
      body: 'Group chat',
      category: 'Group chat',
    })

    const approved = makeNotif({
      type: 'system',
      title: 'Bạn đã được duyệt tham gia Team Design',
      body: 'Nhấn để mở cuộc trò chuyện.',
      conversationId: 'c-9',
      conversationName: 'Team Design',
    })
    assert.deepEqual(formatNotificationDisplay(approved, tEn), {
      actorName: 'Team Design',
      title: 'You were approved to join Team Design',
      body: 'Tap to open the conversation.',
      category: 'Team Design',
    })
  })

  it('localizes missed video/voice calls, message reactions, and story interactions', () => {
    const missedVideo = makeNotif({
      type: 'call',
      title: 'Ai đó — Cuộc gọi video nhỡ',
      body: 'Cuộc gọi nhỡ',
      conversationId: 'c-1',
      conversationName: 'Hội thoại',
    })
    assert.deepEqual(formatNotificationDisplay(missedVideo, tEn), {
      actorName: 'Someone',
      title: 'Someone — Missed video call',
      body: 'Missed video call',
      category: 'Conversation',
    })

    const msgReact = makeNotif({
      type: 'reaction',
      title: 'Lan đã thả cảm xúc vào tin nhắn!',
      body: '❤️',
      conversationId: 'c-2',
      conversationName: 'Design',
      actor: { id: 'u3', fullName: 'Lan', avatarUrl: null },
    })
    assert.deepEqual(formatNotificationDisplay(msgReact, tEn), {
      actorName: 'Lan',
      title: 'Lan reacted to your message',
      body: 'Reacted with ❤️ to your message',
      category: 'Design',
    })

    const storyReply = makeNotif({
      type: 'story_reply',
      title: 'Huy đã trả lời tin của bạn!',
      body: 'Đã phản hồi tin của bạn',
      actor: { id: 'u4', fullName: 'Huy', avatarUrl: null },
    })
    assert.deepEqual(formatNotificationDisplay(storyReply, tEn), {
      actorName: 'Huy',
      title: 'Huy replied to your story',
      body: 'Replied to your story',
      category: 'Story',
    })
  })

  it('localizes birthday and friendship anniversary notifications in EN and VI', () => {
    const bdayToday = makeNotif({
      type: 'birthday',
      leadDays: 0,
      eventDate: '2026-12-15',
      title: 'Hôm nay là sinh nhật của Minh Anh!',
      body: 'Hãy gửi một lời chúc ấm áp tới bạn của bạn ngay nhé.',
      actor: { id: 'u5', fullName: 'Minh Anh', avatarUrl: null },
    })
    assert.deepEqual(formatNotificationDisplay(bdayToday, tEn), {
      actorName: 'Minh Anh',
      title: "Today is Minh Anh's birthday",
      body: 'Send warm wishes to your friend right now.',
      category: 'Events & Milestones',
    })
    assert.equal(formatNotificationDisplay(bdayToday, tVi).title, 'Hôm nay là sinh nhật của Minh Anh')

    const annivSoon = makeNotif({
      type: 'friendship_anniversary',
      leadDays: 1,
      eventDate: '2026-12-16',
      milestoneYear: 2026,
      title: 'Sắp tới kỷ niệm 2 năm kết bạn với Linh!',
      body: 'Còn 1 ngày nữa (16/12) là tròn 2 năm hai bạn kết nối cùng nhau.',
      actor: { id: 'u6', fullName: 'Linh', avatarUrl: null },
    })
    assert.deepEqual(formatNotificationDisplay(annivSoon, tEn), {
      actorName: 'Linh',
      title: 'Upcoming 2-year friendversary with Linh',
      body: 'In 1 day(s) (16/12), it will be 2 years since you connected.',
      category: 'Events & Milestones',
    })
  })

  it('localizes comment replies, support ticket updates, and account security system notifications', () => {
    const commentReply = makeNotif({
      type: 'system',
      title: 'Minh Anh đã phản hồi bình luận của bạn!',
      body: 'Cảm ơn bạn!',
      actor: { id: 'u2', fullName: 'Minh Anh', avatarUrl: null },
    })
    assert.deepEqual(formatNotificationDisplay(commentReply, tEn), {
      actorName: 'Minh Anh',
      title: 'Minh Anh replied to your comment',
      body: 'Cảm ơn bạn!',
      category: 'Profile & Posts',
    })

    const supportUpdate = makeNotif({
      type: 'system',
      title: 'Cập nhật phiếu hỗ trợ SUP-9912',
      body: 'Trạng thái yêu cầu "Lỗi thanh toán" đã chuyển sang: Đã giải quyết. Phản hồi từ hỗ trợ: Đã hoàn tiền thành công.',
    })
    const formattedSupport = formatNotificationDisplay(supportUpdate, tEn)
    assert.equal(formattedSupport.title, 'Support ticket update SUP-9912')
    assert.equal(
      formattedSupport.body,
      'Request "Lỗi thanh toán" status changed to: Resolved. Support reply: Đã hoàn tiền thành công.',
    )

    const pwdReset = makeNotif({
      type: 'system',
      title: 'Mật khẩu tài khoản đã được đặt lại',
      body: 'Mật khẩu tài khoản Inbox System của bạn vừa được đặt lại và tất cả các phiên đăng nhập khác đã được đăng xuất.',
    })
    assert.equal(formatNotificationDisplay(pwdReset, tEn).title, 'Account password reset')
    assert.equal(
      formatNotificationDisplay(pwdReset, tEn).body,
      'Your Inbox System account password was reset and all other active sessions were signed out.',
    )
  })

  it('localizes message, user, and content report updates, moderation notices, note replies, and closed support tickets', () => {
    const msgReportHandled = makeNotif({
      type: 'system',
      title: 'Cập nhật báo cáo tin nhắn',
      body: 'Báo cáo tin nhắn của bạn đã được quản trị viên xử lý.',
    })
    assert.deepEqual(formatNotificationDisplay(msgReportHandled, tEn), {
      actorName: '?',
      title: 'Message report update',
      body: 'Your message report has been handled by an administrator.',
      category: 'System notifications',
    })
    assert.equal(formatNotificationDisplay(msgReportHandled, tVi).title, 'Cập nhật báo cáo tin nhắn')

    const userReportDismissed = makeNotif({
      type: 'system',
      title: 'Cập nhật báo cáo người dùng',
      body: 'Báo cáo người dùng của bạn đã được xem xét và bác bỏ. Ghi chú: Không đủ bằng chứng.',
    })
    assert.equal(formatNotificationDisplay(userReportDismissed, tEn).title, 'User report update')
    assert.equal(
      formatNotificationDisplay(userReportDismissed, tEn).body,
      'Your user report has been reviewed and dismissed. Note: Không đủ bằng chứng.',
    )

    const contentReport = makeNotif({
      type: 'system',
      title: 'Cập nhật báo cáo nội dung',
      body: 'Báo cáo của bạn về một comment đã được quản trị viên xử lý. Ghi chú: Đã ẩn nội dung.',
    })
    assert.equal(formatNotificationDisplay(contentReport, tEn).title, 'Content report update')
    assert.equal(
      formatNotificationDisplay(contentReport, tEn).body,
      'Your report about a comment has been handled by an administrator. Note: Đã ẩn nội dung.',
    )

    const modMute = makeNotif({
      type: 'system',
      title: 'Thông báo kiểm duyệt',
      body: 'Tài khoản tạm bị hạn chế tương tác đến 22:30:00 30/12/2026. Lý do: Spam liên tục.',
    })
    assert.equal(formatNotificationDisplay(modMute, tEn).title, 'Moderation notice')
    assert.equal(
      formatNotificationDisplay(modMute, tEn).body,
      'Your account interactions are temporarily restricted until 22:30:00 30/12/2026. Reason: Spam liên tục.',
    )

    const modDeleteContent = makeNotif({
      type: 'system',
      title: 'Thông báo kiểm duyệt',
      body: 'Một post của bạn đã bị gỡ bỏ do vi phạm tiêu chuẩn cộng đồng. Lý do: Vi phạm quy định.',
    })
    assert.equal(
      formatNotificationDisplay(modDeleteContent, tEn).body,
      'One of your post items was removed for violating community guidelines. Reason: Vi phạm quy định.',
    )

    const noteReply = makeNotif({
      type: 'message',
      title: 'Minh Anh đã trả lời ghi chú của bạn',
      body: 'Hay quá!',
      conversationId: 'c-5',
      conversationName: 'Minh Anh',
      actor: { id: 'u2', fullName: 'Minh Anh', avatarUrl: null },
    })
    assert.equal(formatNotificationDisplay(noteReply, tEn).title, 'Minh Anh replied to your note')
    assert.equal(formatNotificationDisplay(noteReply, tEn).body, 'Hay quá!')

    const closedTicket = makeNotif({
      type: 'system',
      title: 'Cập nhật phiếu hỗ trợ SUP-1234',
      body: 'Trạng thái yêu cầu "Lỗi đăng nhập" đã chuyển sang: Đã đóng.',
    })
    assert.equal(
      formatNotificationDisplay(closedTicket, tEn).body,
      'Request "Lỗi đăng nhập" status changed to: Closed.',
    )
  })

  it('parses and localizes structured report resolution actions, notes, and legacy notifications', () => {
    const warnMsg = makeNotif({
      type: 'system',
      title: 'Cập nhật báo cáo tin nhắn',
      body: 'Báo cáo tin nhắn của bạn đã được quản trị viên xử lý. Hình thức xử lý: Đã cảnh báo người vi phạm. Ghi chú: Nhắc nhở lần đầu.',
    })
    assert.equal(
      formatNotificationDisplay(warnMsg, tEn).body,
      'Your message report has been handled by an administrator. Action taken: Warned the violating account. Note: Nhắc nhở lần đầu.',
    )
    assert.deepEqual(parseReportNotificationDetails(warnMsg, tEn), {
      kind: 'message',
      outcome: 'handled',
      summary: 'Your message report has been handled by an administrator.',
      actionCode: 'warn',
      actionLabel: 'Warned the violating account',
      until: null,
      note: 'Nhắc nhở lần đầu.',
    })

    const muteUser = makeNotif({
      type: 'system',
      title: 'Cập nhật báo cáo người dùng',
      body: 'Báo cáo người dùng của bạn đã được quản trị viên xử lý. Hình thức xử lý: Đã hạn chế tương tác đến 22:30:00 30/12/2026.',
    })
    const muteDetails = parseReportNotificationDetails(muteUser, tEn)
    assert.equal(muteDetails?.kind, 'user')
    assert.equal(muteDetails?.actionCode, 'mute')
    assert.equal(muteDetails?.until, '22:30:00 30/12/2026')
    assert.equal(muteDetails?.actionLabel, 'Temporarily restricted interactions until 22:30:00 30/12/2026')

    const removedContent = makeNotif({
      type: 'system',
      title: 'Cập nhật báo cáo nội dung',
      body: 'Báo cáo của bạn về một post đã được quản trị viên xử lý. Hình thức xử lý: Đã gỡ bỏ nội dung vi phạm.',
    })
    const contentDetails = parseReportNotificationDetails(removedContent, tVi)
    assert.equal(contentDetails?.kind, 'content')
    assert.equal(contentDetails?.target, 'post')
    assert.equal(contentDetails?.actionCode, 'delete_content')
    assert.equal(contentDetails?.actionLabel, 'Đã gỡ bỏ nội dung vi phạm')

    const legacy = makeNotif({
      type: 'system',
      title: 'Cập nhật báo cáo tin nhắn',
      body: 'Báo cáo tin nhắn của bạn đã được quản trị viên xử lý.',
    })
    assert.equal(parseReportNotificationDetails(legacy, tEn)?.actionCode, 'unspecified')

    const dismissed = makeNotif({
      type: 'system',
      title: 'Cập nhật báo cáo người dùng',
      body: 'Báo cáo người dùng của bạn đã được xem xét và bác bỏ. Ghi chú: Không vi phạm.',
    })
    assert.equal(parseReportNotificationDetails(dismissed, tEn)?.outcome, 'dismissed')
    assert.equal(parseReportNotificationDetails(dismissed, tEn)?.actionCode, 'dismissed')
    assert.equal(parseReportNotificationDetails(dismissed, tEn)?.note, 'Không vi phạm.')

    const nonReport = makeNotif({
      type: 'system',
      title: 'Bảo trì hệ thống',
      body: 'Hệ thống sẽ nâng cấp.',
    })
    assert.equal(parseReportNotificationDetails(nonReport, tEn), null)
  })
})
