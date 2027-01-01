import '../../styles/core/legal-redesign.css'
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Flag,
  HeartHandshake,
  Lock,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LegalPageLayout, type LegalSectionItem } from '../../components/legal/LegalPageLayout'

type CommunityGuidelinesPageProps = {
  isAuthenticated?: boolean
  onNavigate?: (path: string) => void
}

export function CommunityGuidelinesPage({
  isAuthenticated = false,
  onNavigate,
}: CommunityGuidelinesPageProps = {}) {
  const { t } = useTranslation(['common'])

  const backHref = isAuthenticated ? '/chat' : '/'
  const backLabel = isAuthenticated
    ? t('common:pricing.backToApp', { defaultValue: 'Quay lại ứng dụng' })
    : t('common:landing.navHome', { defaultValue: 'Trang chủ' })

  const sections: LegalSectionItem[] = [
    {
      id: 'guide-s1',
      icon: HeartHandshake,
      title: t('common:guidelines.s1Title', { defaultValue: '1. Tôn trọng & Chống quấy rối' }),
      body: t('common:guidelines.s1Body', {
        defaultValue:
          'Nghiêm cấm mọi hành vi quấy rối, đe dọa, bắt nạt, kích động thù ghét hoặc xúc phạm danh dự cá nhân và tập thể trong tin nhắn, nhóm chat, bài viết, bình luận và Story.',
      }),
    },
    {
      id: 'guide-s2',
      icon: BadgeCheck,
      title: t('common:guidelines.s2Title', { defaultValue: '2. Danh tính trung thực & Chống giả mạo' }),
      body: t('common:guidelines.s2Body', {
        defaultValue:
          'Không mạo danh cá nhân, tổ chức, quản trị viên hệ thống hoặc sử dụng tài khoản tự động để phát tán tin rác, lừa đảo chiếm đoạt tài sản hay đánh cắp thông tin đăng nhập.',
      }),
    },
    {
      id: 'guide-s3',
      icon: AlertTriangle,
      title: t('common:guidelines.s3Title', { defaultValue: '3. An toàn nội dung & Tệp đính kèm' }),
      body: t('common:guidelines.s3Body', {
        defaultValue:
          'Không đăng tải hoặc chia sẻ nội dung bạo lực cực đoan, nội dung nhạy cảm trái phép, mã độc, tệp thực thi nguy hại hay đường dẫn giả mạo (phishing).',
      }),
    },
    {
      id: 'guide-s4',
      icon: Lock,
      title: t('common:guidelines.s4Title', { defaultValue: '4. Quyền riêng tư & Bản quyền' }),
      body: t('common:guidelines.s4Body', {
        defaultValue:
          'Tôn trọng quyền riêng tư của người khác: không tự ý công khai thông tin cá nhân nhạy cảm (doxxing), ảnh riêng tư chưa được đồng ý hoặc nội dung vi phạm bản quyền.',
      }),
    },
    {
      id: 'guide-s5',
      icon: Flag,
      title: t('common:guidelines.s5Title', { defaultValue: '5. Báo cáo vi phạm & Xử lý minh bạch' }),
      body: t('common:guidelines.s5Body', {
        defaultValue:
          'Người dùng có thể báo cáo tin nhắn, tài khoản, bài viết, hình ảnh, bình luận và Story vi phạm trực tiếp trên giao diện. Tùy mức độ, hệ thống áp dụng cảnh cáo, gỡ nội dung, hạn chế tương tác tạm thời hoặc khóa tài khoản.',
      }),
    },
    {
      id: 'guide-s6',
      icon: Scale,
      title: t('common:guidelines.s6Title', { defaultValue: '6. Quyền kháng nghị quyết định kiểm duyệt' }),
      body: t('common:guidelines.s6Body', {
        defaultValue:
          'Mọi trường hợp tài khoản bị hạn chế hoặc khóa do nhầm lẫn đều có quyền gửi đơn kháng nghị tại trang Kháng nghị (/appeal) để đội ngũ quản trị rà soát độc lập trong 24–48 giờ.',
      }),
    },
  ]

  return (
    <LegalPageLayout
      titleId="guidelines-title"
      kicker={t('common:guidelines.kicker', { defaultValue: 'AN TOÀN CỘNG ĐỒNG' })}
      title={t('common:guidelines.title', { defaultValue: 'Tiêu chuẩn cộng đồng' })}
      description={t('common:guidelines.description', {
        defaultValue: 'Bộ quy tắc ứng xử chung nhằm xây dựng môi trường giao tiếp an toàn, tôn trọng và đáng tin cậy trên TDuyyMessage.',
      })}
      heroIcon={<ShieldCheck size={26} />}
      summaryAriaLabel={t('common:guidelines.summary', { defaultValue: 'Tóm tắt tiêu chuẩn cộng đồng' })}
      summaryPills={[
        { icon: CheckCircle2, label: t('common:guidelines.pillApplyAll', { defaultValue: 'Áp dụng cho Chat, Feed, Story & Nhóm' }) },
        { icon: ShieldAlert, label: t('common:guidelines.pillAppeal', { defaultValue: 'Hỗ trợ kháng nghị công khai' }) },
      ]}
      sections={sections}
      backHref={backHref}
      backLabel={backLabel}
      siblingHref="/appeal"
      siblingLabel={t('common:landing.navAppeal', { defaultValue: 'Kháng nghị tài khoản' })}
      siblingIcon={<ShieldAlert size={15} aria-hidden="true" />}
      onNavigate={onNavigate}
    />
  )
}
