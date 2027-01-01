import '../../styles/core/legal-redesign.css'
import {
  CheckCircle2,
  Cookie,
  Database,
  LockKeyhole,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LegalPageLayout, type LegalSectionItem } from '../../components/legal/LegalPageLayout'

type CookiePolicyPageProps = {
  isAuthenticated?: boolean
  onNavigate?: (path: string) => void
}

export function CookiePolicyPage({ isAuthenticated = false, onNavigate }: CookiePolicyPageProps = {}) {
  const { t } = useTranslation(['common', 'privacy'])

  const backHref = isAuthenticated ? '/chat' : '/'
  const backLabel = isAuthenticated
    ? t('common:pricing.backToApp', { defaultValue: 'Quay lại ứng dụng' })
    : t('common:landing.navHome', { defaultValue: 'Trang chủ' })

  const sections: LegalSectionItem[] = [
    {
      id: 'cookies-s1',
      icon: ShieldCheck,
      title: t('common:cookiePolicy.s1Title', { defaultValue: '1. Cookie xác thực thiết yếu (HttpOnly)' }),
      body: t('common:cookiePolicy.s1Body', {
        defaultValue:
          'TDuyyMessage sử dụng Refresh Cookie dạng HttpOnly, SameSite và cơ chế xoay vòng khóa phiên để duy trì đăng nhập an toàn mà không lưu khóa làm mới vào mã JavaScript phía trình duyệt.',
      }),
    },
    {
      id: 'cookies-s2',
      icon: Settings,
      title: t('common:cookiePolicy.s2Title', { defaultValue: '2. Bộ nhớ cục bộ cho tùy chọn giao diện' }),
      body: t('common:cookiePolicy.s2Body', {
        defaultValue:
          'Chế độ Sáng/Tối, màu nhấn hệ thống, ngôn ngữ hiển thị (Tiếng Việt / English), trạng thái thu gọn thanh điều hướng và lịch sử tìm kiếm gần đây được lưu cục bộ để trải nghiệm liền mạch ngay khi mở trang.',
      }),
    },
    {
      id: 'cookies-s3',
      icon: Database,
      title: t('common:cookiePolicy.s3Title', { defaultValue: '3. IndexedDB cho E2EE Vault & hàng đợi ngoại tuyến' }),
      body: t('common:cookiePolicy.s3Body', {
        defaultValue:
          'Khóa mã hóa đầu cuối (Signal Protocol), bản nháp trò chuyện bí mật và hàng đợi tin nhắn khi mất mạng được lưu trong IndexedDB của trình duyệt dưới dạng đã mã hóa bằng mật khẩu kho riêng trên thiết bị.',
      }),
    },
    {
      id: 'cookies-s4',
      icon: SlidersHorizontal,
      title: t('common:cookiePolicy.s4Title', { defaultValue: '4. Quyền kiểm soát & xóa dữ liệu trình duyệt' }),
      body: t('common:cookiePolicy.s4Body', {
        defaultValue:
          'TDuyyMessage không sử dụng cookie quảng cáo bên thứ ba. Bạn có thể đăng xuất hoặc xóa dữ liệu trang web trong cài đặt trình duyệt bất cứ lúc nào (lưu ý sao lưu Kho E2EE trước khi xóa dữ liệu nếu muốn giữ khóa trò chuyện bí mật).',
      }),
    },
  ]

  return (
    <LegalPageLayout
      titleId="cookies-title"
      kicker={t('common:cookiePolicy.kicker', { defaultValue: 'MINH BẠCH DỮ LIỆU TRÌNH DUYỆT' })}
      title={t('common:cookiePolicy.title', { defaultValue: 'Chính sách Cookie & Bộ nhớ cục bộ' })}
      description={t('common:cookiePolicy.description', {
        defaultValue: 'Giải thích cách TDuyyMessage sử dụng HttpOnly cookie xác thực, bộ nhớ cục bộ và IndexedDB để bảo vệ phiên làm việc của bạn.',
      })}
      heroIcon={<Cookie size={26} />}
      summaryAriaLabel={t('common:cookiePolicy.summary', { defaultValue: 'Tóm tắt chính sách Cookie' })}
      summaryPills={[
        { icon: ShieldCheck, label: t('common:cookiePolicy.pillNoAds', { defaultValue: 'Không cookie quảng cáo bên thứ ba' }) },
        { icon: CheckCircle2, label: t('common:cookiePolicy.pillHttpOnly', { defaultValue: 'HttpOnly Rotating Refresh Cookie' }) },
      ]}
      sections={sections}
      backHref={backHref}
      backLabel={backLabel}
      siblingHref="/privacy"
      siblingLabel={t('privacy:title')}
      siblingIcon={<LockKeyhole size={15} aria-hidden="true" />}
      onNavigate={onNavigate}
    />
  )
}
