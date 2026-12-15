import type { MouseEvent } from 'react'
import type { i18n as I18nInstance } from 'i18next'
import { switchAppLanguage, type SupportedLanguage } from '../../services/core/languageTransition'
import {
  Activity,
  AlignLeft,
  Calendar,
  Camera,
  CheckCheck,
  Eye,
  EyeOff,
  Globe,
  IdCard,
  MapPin,
  MessageCircle,
  MessageSquareDot,
  Mic,
  Moon,
  Phone,
  Settings,
  Sun,
  UserCheck,
} from 'lucide-react'
import { Card, ToggleRow } from './SettingsPrimitives'

type PrivacyField =
  | 'showActivityStatus'
  | 'showTypingIndicator'
  | 'showReadReceipts'
  | 'showPhone'
  | 'showStatusMessage'
  | 'showAddress'
  | 'showGender'
  | 'showBirthDate'
  | 'showBio'

type PrivacySettingsSectionProps = {
  highlightedSection: string | null
  showActivityStatus: boolean
  showTypingIndicator: boolean
  showReadReceipts: boolean
  isSavingPrivacy: boolean
  handlePrivacyChange: (field: PrivacyField, value: boolean) => void
  allowCamera: boolean
  allowMicrophone: boolean
  handleAllowCameraChange: (value: boolean) => void
  handleAllowMicrophoneChange: (value: boolean) => void
  theme: string
  toggleTheme: () => void
  i18n: I18nInstance
  showPhone: boolean
  showStatusMessage: boolean
  showAddress: boolean
  showGender: boolean
  showBirthDate: boolean
  showBio: boolean
  t: any
}

export function PrivacySettingsSection({
  highlightedSection,
  showActivityStatus,
  showTypingIndicator,
  showReadReceipts,
  isSavingPrivacy,
  handlePrivacyChange,
  allowCamera,
  allowMicrophone,
  handleAllowCameraChange,
  handleAllowMicrophoneChange,
  theme,
  toggleTheme,
  i18n,
  showPhone,
  showStatusMessage,
  showAddress,
  showGender,
  showBirthDate,
  showBio,
  t,
}: PrivacySettingsSectionProps) {
  return (
    <>
      <Card
        id="privacy-activity"
        isHighlighted={highlightedSection === 'privacy-activity'}
        icon={showActivityStatus ? <Eye size={16} /> : <EyeOff size={16} />}
        title={t('privacyActivity')}
        description={t('privacyActivityDesc')}
      >
        <div className="sp-toggle-group">
          <ToggleRow
            icon={<Activity size={15} />}
            label={t('showOnline')}
            description={showActivityStatus ? t('showOnlineDesc') : t('showOnlineDescOff')}
            checked={showActivityStatus}
            disabled={isSavingPrivacy}
            onChange={(v) => handlePrivacyChange('showActivityStatus', v)}
          />
          <ToggleRow
            icon={<MessageSquareDot size={15} />}
            label={t('showTyping')}
            description={showTypingIndicator ? t('showTypingDesc') : t('showTypingDescOff')}
            checked={showTypingIndicator}
            disabled={isSavingPrivacy}
            onChange={(v) => handlePrivacyChange('showTypingIndicator', v)}
          />
          <ToggleRow
            icon={<CheckCheck size={15} />}
            label={t('showRead')}
            description={showReadReceipts ? t('showReadDesc') : t('showReadDescOff')}
            checked={showReadReceipts}
            disabled={isSavingPrivacy}
            onChange={(v) => handlePrivacyChange('showReadReceipts', v)}
          />
        </div>
      </Card>

      <Card
        id="device-settings"
        isHighlighted={highlightedSection === 'device-settings'}
        icon={<Camera size={16} />}
        title={t('deviceTitle')}
        description={t('deviceDesc')}
      >
        <div className="sp-toggle-group">
          <ToggleRow
            icon={<Camera size={15} />}
            label={t('allowCamera')}
            description={allowCamera ? t('allowCameraDesc') : t('allowCameraDescOff')}
            checked={allowCamera}
            onChange={handleAllowCameraChange}
          />
          <ToggleRow
            icon={<Mic size={15} />}
            label={t('allowMicrophone')}
            description={allowMicrophone ? t('allowMicrophoneDesc') : t('allowMicrophoneDescOff')}
            checked={allowMicrophone}
            onChange={handleAllowMicrophoneChange}
          />
        </div>
      </Card>

      <Card
        id="app-settings"
        isHighlighted={highlightedSection === 'app-settings'}
        dataTour="settings-theme"
        icon={<Settings size={16} />}
        title={t('appTitle')}
        description={t('appDesc')}
      >
        <div className="sp-toggle-group">
          <ToggleRow
            icon={theme === 'dark' ? <Moon size={15} /> : <Sun size={15} />}
            label={t('darkMode', { defaultValue: 'Chế độ tối' })}
            description={
              theme === 'dark'
                ? t('darkModeOnDesc', { defaultValue: 'Đang sử dụng giao diện tối giúp dịu mắt.' })
                : t('darkModeOffDesc', { defaultValue: 'Đang sử dụng giao diện sáng rõ nét.' })
            }
            checked={theme === 'dark'}
            onChange={() => toggleTheme()}
          />
          <div className="sp-toggle-row sp-toggle-row--language">
            <div className="sp-toggle-text">
              <strong>
                <span className="sp-label-icon">
                  <Globe size={15} className="sp-label-globe" />
                </span>
                <span>{t('language')}</span>
              </strong>
              <small>{t('languageDesc')}</small>
            </div>
            <div
              aria-label={t('language')}
              className="sp-lang-segmented"
              data-lang={i18n.language?.startsWith('vi') ? 'vi' : 'en'}
              role="radiogroup"
            >
              <span className="sp-lang-thumb" aria-hidden="true" />
              {(['vi', 'en'] as SupportedLanguage[]).map((langOption) => {
                const isSelected = (i18n.language?.startsWith('vi') ? 'vi' : 'en') === langOption
                const optionLabel = langOption === 'vi' ? 'Tiếng Việt' : 'English'
                return (
                  <button
                    key={langOption}
                    aria-checked={isSelected}
                    className={`sp-lang-option${isSelected ? ' is-active' : ''}`}
                    onClick={(event: MouseEvent<HTMLButtonElement>) => {
                      if (!isSelected) {
                        void switchAppLanguage(langOption, {
                          clientX: event.clientX,
                          clientY: event.clientY,
                          originEl: event.currentTarget,
                        })
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                        event.preventDefault()
                        const nextLang: SupportedLanguage = langOption === 'vi' ? 'en' : 'vi'
                        void switchAppLanguage(nextLang, { originEl: event.currentTarget })
                      }
                    }}
                    role="radio"
                    type="button"
                  >
                    <span className="sp-lang-code">{langOption.toUpperCase()}</span>
                    <span>{optionLabel}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </Card>

      <Card
        id="privacy-profile"
        isHighlighted={highlightedSection === 'privacy-profile'}
        icon={<IdCard size={16} />}
        iconVariant="neutral"
        title={t('profileDisplay')}
        description={t('profileDisplayDesc')}
      >
        <div className="sp-toggle-group">
          <ToggleRow icon={<Phone size={15} />} label={t('phone')} description={showPhone ? t('phoneDesc') : t('phoneDescOff')} checked={showPhone} disabled={isSavingPrivacy} onChange={(v) => handlePrivacyChange('showPhone', v)} />
          <ToggleRow icon={<MessageCircle size={15} />} label={t('statusMsg')} description={showStatusMessage ? t('statusMsgDesc') : t('statusMsgDescOff')} checked={showStatusMessage} disabled={isSavingPrivacy} onChange={(v) => handlePrivacyChange('showStatusMessage', v)} />
          <ToggleRow icon={<MapPin size={15} />} label={t('address')} description={showAddress ? t('addressDesc') : t('addressDescOff')} checked={showAddress} disabled={isSavingPrivacy} onChange={(v) => handlePrivacyChange('showAddress', v)} />
          <ToggleRow icon={<UserCheck size={15} />} label={t('gender')} checked={showGender} disabled={isSavingPrivacy} onChange={(v) => handlePrivacyChange('showGender', v)} />
          <ToggleRow icon={<Calendar size={15} />} label={t('birthDate')} checked={showBirthDate} disabled={isSavingPrivacy} onChange={(v) => handlePrivacyChange('showBirthDate', v)} />
          <ToggleRow icon={<AlignLeft size={15} />} label={t('bio')} description={showBio ? t('bioDesc') : t('bioDescOff')} checked={showBio} disabled={isSavingPrivacy} onChange={(v) => handlePrivacyChange('showBio', v)} />
        </div>
      </Card>
    </>
  )
}
