export interface RouteSeoMetadata {
  title: string
  description: string
  robots: 'index, follow' | 'noindex, nofollow'
  canonicalPath: string | null
  lang: 'vi' | 'en'
}

interface ResolveRouteSeoOptions {
  pathname: string
  hash?: string
  isAuthenticated: boolean
  isRouteKnown: boolean
  authScreen?: string
  language?: string
  canAccessAdmin?: boolean
}

const APP_BRAND = 'TDuyyMessage'

const SEO_COPY = {
  vi: {
    defaultDesc:
      'TDuyyMessage — Ứng dụng nhắn tin thời gian thực, gọi video HD, chia sẻ Story và trò chuyện bảo mật đầu cuối (E2EE).',
    loginTitle: 'Đăng nhập · TDuyyMessage',
    loginDesc: 'Đăng nhập vào TDuyyMessage để nhắn tin thời gian thực, gọi video HD và kết nối an toàn.',
    registerTitle: 'Đăng ký tài khoản · TDuyyMessage',
    registerDesc: 'Tạo tài khoản TDuyyMessage miễn phí để bắt đầu trò chuyện, gọi video và chia sẻ khoảnh khắc.',
    termsTitle: 'Điều khoản sử dụng · TDuyyMessage',
    termsDesc: 'Điều khoản sử dụng dịch vụ và quy định cộng đồng của nền tảng nhắn tin TDuyyMessage.',
    privacyTitle: 'Chính sách bảo mật · TDuyyMessage',
    privacyDesc: 'Tìm hiểu cách TDuyyMessage bảo vệ dữ liệu cá nhân, tin nhắn và quyền riêng tư của bạn.',
    cookiesTitle: 'Chính sách Cookie · TDuyyMessage',
    cookiesDesc: 'Cách TDuyyMessage sử dụng HttpOnly cookie xác thực, bộ nhớ cục bộ và IndexedDB E2EE.',
    guidelinesTitle: 'Tiêu chuẩn cộng đồng · TDuyyMessage',
    guidelinesDesc: 'Quy tắc an toàn và tôn trọng cộng đồng trên nền tảng nhắn tin TDuyyMessage.',
    pricingTitle: 'Bảng giá & Gói cước · TDuyyMessage',
    pricingDesc: 'So sánh quyền lợi các gói Free, Plus và Pro trên TDuyyMessage.',
    statusTitle: 'Trạng thái hệ thống · TDuyyMessage',
    statusDesc: 'Theo dõi tình trạng hoạt động thời gian thực của API, cơ sở dữ liệu và dịch vụ nhắn tin TDuyyMessage.',
    appealTitle: 'Kháng nghị khóa tài khoản · TDuyyMessage',
    appealDesc: 'Gửi yêu cầu rà soát và mở khóa tài khoản TDuyyMessage.',
    helpTitle: 'Trung tâm hỗ trợ · TDuyyMessage',
    helpDesc: 'Hướng dẫn sử dụng, câu hỏi thường gặp và hỗ trợ kỹ thuật cho TDuyyMessage.',
    joinTitle: 'Tham gia nhóm trò chuyện · TDuyyMessage',
    joinDesc: 'Mở liên kết mời để tham gia nhóm trò chuyện trên TDuyyMessage.',
    searchTitle: 'Tìm kiếm · TDuyyMessage',
    chatTitle: 'Tin nhắn · TDuyyMessage',
    feedTitle: 'Bảng tin · TDuyyMessage',
    callsTitle: 'Cuộc gọi · TDuyyMessage',
    contactsTitle: 'Danh bạ · TDuyyMessage',
    profileTitle: 'Hồ sơ · TDuyyMessage',
    adminTitle: 'Quản trị · TDuyyMessage',
    forbiddenTitle: 'Không có quyền truy cập · TDuyyMessage',
    notificationsTitle: 'Thông báo · TDuyyMessage',
    settingsTitle: 'Cài đặt · TDuyyMessage',
    mediaTitle: 'Tệp, ảnh & liên kết · TDuyyMessage',
    postTitle: 'Chi tiết bài viết · TDuyyMessage',
    billingTitle: 'Hóa đơn & Gói đăng ký · TDuyyMessage',
    ticketsTitle: 'Theo dõi phiếu hỗ trợ · TDuyyMessage',
    notFoundTitle: 'Không tìm thấy trang · TDuyyMessage',
    offlineTitle: 'Đang ngoại tuyến · TDuyyMessage',
    verifyTitle: 'Xác thực tài khoản · TDuyyMessage',
    resetTitle: 'Đặt lại mật khẩu · TDuyyMessage',
    forgotTitle: 'Quên mật khẩu · TDuyyMessage',
  },
  en: {
    defaultDesc:
      'TDuyyMessage — Real-time messaging, HD video calls, Stories, and end-to-end encrypted secret chats.',
    loginTitle: 'Sign In · TDuyyMessage',
    loginDesc: 'Sign in to TDuyyMessage for fast real-time messaging, HD video calls, and private chats.',
    registerTitle: 'Create Account · TDuyyMessage',
    registerDesc: 'Create a free TDuyyMessage account to message friends, share Stories, and make HD calls.',
    termsTitle: 'Terms of Service · TDuyyMessage',
    termsDesc: 'Terms of Service and community guidelines for using TDuyyMessage.',
    privacyTitle: 'Privacy Policy · TDuyyMessage',
    privacyDesc: 'Learn how TDuyyMessage safeguards your messages, account security, and personal privacy.',
    cookiesTitle: 'Cookie Policy · TDuyyMessage',
    cookiesDesc: 'How TDuyyMessage uses essential HttpOnly auth cookies, local storage, and encrypted E2EE storage.',
    guidelinesTitle: 'Community Guidelines · TDuyyMessage',
    guidelinesDesc: 'Safety rules and community standards for messaging and sharing on TDuyyMessage.',
    pricingTitle: 'Pricing & Plans · TDuyyMessage',
    pricingDesc: 'Compare Free, Plus, and Pro subscription plans on TDuyyMessage.',
    statusTitle: 'System Status · TDuyyMessage',
    statusDesc: 'Live operational status of TDuyyMessage API, database, realtime messaging, and media services.',
    appealTitle: 'Account Ban Appeal · TDuyyMessage',
    appealDesc: 'Submit a review request to appeal an account suspension on TDuyyMessage.',
    helpTitle: 'Help & Support · TDuyyMessage',
    helpDesc: 'Guides, FAQs, and technical support resources for TDuyyMessage.',
    joinTitle: 'Join Group Chat · TDuyyMessage',
    joinDesc: 'Open this invite link to join a group conversation on TDuyyMessage.',
    searchTitle: 'Search · TDuyyMessage',
    chatTitle: 'Chat · TDuyyMessage',
    feedTitle: 'Feed · TDuyyMessage',
    callsTitle: 'Calls · TDuyyMessage',
    contactsTitle: 'Contacts · TDuyyMessage',
    profileTitle: 'Profile · TDuyyMessage',
    adminTitle: 'Admin · TDuyyMessage',
    forbiddenTitle: 'Access Denied · TDuyyMessage',
    notificationsTitle: 'Notifications · TDuyyMessage',
    settingsTitle: 'Settings · TDuyyMessage',
    mediaTitle: 'Media, Files & Links · TDuyyMessage',
    postTitle: 'Post Details · TDuyyMessage',
    billingTitle: 'Billing & Invoices · TDuyyMessage',
    ticketsTitle: 'Support Tickets · TDuyyMessage',
    notFoundTitle: 'Page Not Found · TDuyyMessage',
    offlineTitle: 'Offline · TDuyyMessage',
    verifyTitle: 'Verify Account · TDuyyMessage',
    resetTitle: 'Reset Password · TDuyyMessage',
    forgotTitle: 'Forgot Password · TDuyyMessage',
  },
} as const

export function resolveRouteSeo({
  pathname,
  hash = '',
  isAuthenticated,
  isRouteKnown,
  authScreen,
  language = 'vi',
  canAccessAdmin = true,
}: ResolveRouteSeoOptions): RouteSeoMetadata {
  const lang: 'vi' | 'en' = language.toLowerCase().startsWith('en') ? 'en' : 'vi'
  const copy = SEO_COPY[lang]
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/'
  const legacyHash = (hash || '').replace(/^#\/?/, '').trim()

  if (!isRouteKnown) {
    return {
      title: copy.notFoundTitle,
      description: copy.defaultDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (cleanPath === '/terms' || legacyHash === 'terms') {
    return {
      title: copy.termsTitle,
      description: copy.termsDesc,
      robots: 'index, follow',
      canonicalPath: '/terms',
      lang,
    }
  }

  if (cleanPath === '/privacy' || legacyHash === 'privacy') {
    return {
      title: copy.privacyTitle,
      description: copy.privacyDesc,
      robots: 'index, follow',
      canonicalPath: '/privacy',
      lang,
    }
  }

  if (cleanPath === '/cookies' || legacyHash === 'cookies') {
    return {
      title: copy.cookiesTitle,
      description: copy.cookiesDesc,
      robots: 'index, follow',
      canonicalPath: '/cookies',
      lang,
    }
  }

  if (cleanPath === '/guidelines' || legacyHash === 'guidelines') {
    return {
      title: copy.guidelinesTitle,
      description: copy.guidelinesDesc,
      robots: 'index, follow',
      canonicalPath: '/guidelines',
      lang,
    }
  }

  if (cleanPath === '/pricing' || legacyHash === 'pricing') {
    return {
      title: copy.pricingTitle,
      description: copy.pricingDesc,
      robots: 'index, follow',
      canonicalPath: '/pricing',
      lang,
    }
  }

  if (cleanPath === '/status' || legacyHash === 'status') {
    return {
      title: copy.statusTitle,
      description: copy.statusDesc,
      robots: 'index, follow',
      canonicalPath: '/status',
      lang,
    }
  }

  if (cleanPath === '/appeal' || legacyHash === 'appeal') {
    return {
      title: copy.appealTitle,
      description: copy.appealDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (cleanPath === '/help' || cleanPath === '/support' || legacyHash === 'help' || legacyHash === 'support') {
    return {
      title: copy.helpTitle,
      description: copy.helpDesc,
      robots: 'index, follow',
      canonicalPath: '/help',
      lang,
    }
  }

  if (cleanPath === '/support/tickets') {
    return {
      title: copy.ticketsTitle,
      description: copy.helpDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (cleanPath === '/feed' || legacyHash === 'feed') {
    return {
      title: copy.feedTitle,
      description: copy.defaultDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (/^\/chat\/[^/]+\/media\/?$/.test(cleanPath)) {
    return {
      title: copy.mediaTitle,
      description: copy.defaultDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (cleanPath === '/calls' || legacyHash === 'calls') {
    return {
      title: copy.callsTitle,
      description: copy.defaultDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (cleanPath.startsWith('/post/')) {
    return {
      title: copy.postTitle,
      description: copy.defaultDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (cleanPath === '/billing' || legacyHash === 'billing') {
    return {
      title: copy.billingTitle,
      description: copy.defaultDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (cleanPath === '/search' || legacyHash === 'search') {
    return {
      title: copy.searchTitle,
      description: copy.defaultDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (cleanPath === '/offline' || legacyHash === 'offline') {
    return {
      title: copy.offlineTitle,
      description: copy.defaultDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (cleanPath.startsWith('/join/') || legacyHash.startsWith('join/')) {
    return {
      title: copy.joinTitle,
      description: copy.joinDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (isAuthenticated) {
    if (cleanPath === '/contacts' || legacyHash === 'contacts') {
      return {
        title: copy.contactsTitle,
        description: copy.defaultDesc,
        robots: 'noindex, nofollow',
        canonicalPath: null,
        lang,
      }
    }

    if (
      cleanPath === '/profile' ||
      cleanPath.startsWith('/profile/') ||
      cleanPath.startsWith('/u/') ||
      legacyHash === 'profile'
    ) {
      return {
        title: copy.profileTitle,
        description: copy.defaultDesc,
        robots: 'noindex, nofollow',
        canonicalPath: null,
        lang,
      }
    }

    if (cleanPath === '/admin' || legacyHash === 'admin') {
      return {
        title: canAccessAdmin ? copy.adminTitle : copy.forbiddenTitle,
        description: copy.defaultDesc,
        robots: 'noindex, nofollow',
        canonicalPath: null,
        lang,
      }
    }

    if (cleanPath === '/notifications' || legacyHash === 'notifications') {
      return {
        title: copy.notificationsTitle,
        description: copy.defaultDesc,
        robots: 'noindex, nofollow',
        canonicalPath: null,
        lang,
      }
    }

    if (cleanPath === '/settings' || legacyHash === 'settings') {
      return {
        title: copy.settingsTitle,
        description: copy.defaultDesc,
        robots: 'noindex, nofollow',
        canonicalPath: null,
        lang,
      }
    }

    if (
      cleanPath === '/' ||
      cleanPath === '/chat' ||
      cleanPath.startsWith('/chat/') ||
      legacyHash === 'chat'
    ) {
      return {
        title: copy.chatTitle,
        description: copy.defaultDesc,
        robots: 'noindex, nofollow',
        canonicalPath: null,
        lang,
      }
    }

    return {
      title: APP_BRAND,
      description: copy.defaultDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (cleanPath === '/register' || authScreen === 'register') {
    return {
      title: copy.registerTitle,
      description: copy.registerDesc,
      robots: 'index, follow',
      canonicalPath: '/register',
      lang,
    }
  }

  if (cleanPath === '/forgot-password' || authScreen === 'forgot-password') {
    return {
      title: copy.forgotTitle,
      description: copy.defaultDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (cleanPath === '/verify-account' || authScreen === 'verify-account') {
    return {
      title: copy.verifyTitle,
      description: copy.defaultDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  if (cleanPath === '/reset-password' || authScreen === 'reset-password') {
    return {
      title: copy.resetTitle,
      description: copy.defaultDesc,
      robots: 'noindex, nofollow',
      canonicalPath: null,
      lang,
    }
  }

  return {
    title: cleanPath === '/login' ? copy.loginTitle : APP_BRAND,
    description: copy.loginDesc,
    robots: 'index, follow',
    canonicalPath: cleanPath === '/login' ? '/login' : '/',
    lang,
  }
}
