import '../../styles/core/legal-redesign.css'
import {
  BadgeCheck,
  Database,
  Eye,
  FileText,
  HardDrive,
  Key,
  LifeBuoy,
  LockKeyhole,
  Share2,
  ShieldCheck,
  Target,
  Trash2,
  UserCog,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LegalPageLayout, type LegalSectionItem } from '../../components/legal/LegalPageLayout'

type PrivacyPolicyPageProps = {
  isAuthenticated?: boolean
  onNavigate?: (path: string) => void
}

export function PrivacyPolicyPage({ isAuthenticated = false, onNavigate }: PrivacyPolicyPageProps = {}) {
  const { t } = useTranslation(['privacy', 'terms'])

  const backHref = isAuthenticated ? '/chat' : '/login'
  const backLabel = isAuthenticated
    ? t('backToApp')
    : t('help:backToLogin', { defaultValue: 'Quay lại đăng nhập' })

  const privacySections: LegalSectionItem[] = [
    { id: 'privacy-s1', icon: HardDrive, title: t('s1Title'), body: t('s1Body') },
    { id: 'privacy-s2', icon: Key, title: t('s2Title'), body: t('s2Body') },
    { id: 'privacy-s3', icon: Target, title: t('s3Title'), body: t('s3Body') },
    { id: 'privacy-s4', icon: Share2, title: t('s4Title'), body: t('s4Body') },
    { id: 'privacy-s5', icon: BadgeCheck, title: t('s5Title'), body: t('s5Body') },
    { id: 'privacy-s6', icon: Trash2, title: t('s6Title'), body: t('s6Body') },
    { id: 'privacy-s7', icon: UserCog, title: t('s7Title'), body: t('s7Body') },
    { id: 'privacy-s8', icon: LifeBuoy, title: t('s8Title'), body: t('s8Body') },
  ]

  return (
    <LegalPageLayout
      titleId="privacy-title"
      kicker={t('kicker')}
      title={t('title')}
      description={t('description')}
      heroIcon={<LockKeyhole size={26} />}
      summaryAriaLabel={t('summary')}
      summaryPills={[
        { icon: ShieldCheck, label: t('lastUpdate') },
        { icon: Database, label: t('dataUsage') },
        { icon: Eye, label: t('noSelling') },
      ]}
      sections={privacySections}
      backHref={backHref}
      backLabel={backLabel}
      siblingHref="/terms"
      siblingLabel={t('terms:title')}
      siblingIcon={<FileText size={15} aria-hidden="true" />}
      onNavigate={onNavigate}
    />
  )
}
