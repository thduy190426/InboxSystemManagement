import '../../styles/core/legal-redesign.css'
import {
  AlertTriangle,
  BadgeCheck,
  BookOpen,
  CheckCircle2,
  FileText,
  Lock,
  LockKeyhole,
  RefreshCw,
  Scale,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LegalPageLayout, type LegalSectionItem } from '../../components/legal/LegalPageLayout'

type LegalPageProps = {
  isAuthenticated?: boolean
  onNavigate?: (path: string) => void
}

export function TermsPage({ isAuthenticated = false, onNavigate }: LegalPageProps = {}) {
  const { t } = useTranslation(['terms', 'privacy'])

  const backHref = isAuthenticated ? '/chat' : '/login'
  const backLabel = isAuthenticated
    ? t('backToApp')
    : t('help:backToLogin', { defaultValue: 'Quay lại đăng nhập' })

  const termsSections: LegalSectionItem[] = [
    { id: 'terms-s1', icon: BookOpen, title: t('s1Title'), body: t('s1Body') },
    { id: 'terms-s2', icon: Users, title: t('s2Title'), body: t('s2Body') },
    { id: 'terms-s3', icon: ShieldCheck, title: t('s3Title'), body: t('s3Body') },
    { id: 'terms-s4', icon: Lock, title: t('s4Title'), body: t('s4Body') },
    { id: 'terms-s5', icon: BadgeCheck, title: t('s5Title'), body: t('s5Body') },
    { id: 'terms-s6', icon: AlertTriangle, title: t('s6Title'), body: t('s6Body') },
    { id: 'terms-s7', icon: Scale, title: t('s7Title'), body: t('s7Body') },
    { id: 'terms-s8', icon: RefreshCw, title: t('s8Title'), body: t('s8Body') },
  ]

  return (
    <LegalPageLayout
      titleId="terms-title"
      kicker={t('kicker')}
      title={t('title')}
      description={t('description')}
      heroIcon={<FileText size={26} />}
      summaryAriaLabel={t('summary')}
      summaryPills={[
        { icon: ShieldCheck, label: t('lastUpdate') },
        { icon: CheckCircle2, label: t('appliesTo') },
      ]}
      sections={termsSections}
      backHref={backHref}
      backLabel={backLabel}
      siblingHref="/privacy"
      siblingLabel={t('privacy:title')}
      siblingIcon={<LockKeyhole size={15} aria-hidden="true" />}
      onNavigate={onNavigate}
    />
  )
}
