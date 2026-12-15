import type { MouseEvent } from 'react'
import { Globe, Moon, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../providers/ThemeProvider'
import { switchAppLanguage, type SupportedLanguage } from '../../services/core/languageTransition'

type AuthLanguageSwitcherProps = {
  className?: string
}

export function AuthLanguageSwitcher({ className = '' }: AuthLanguageSwitcherProps) {
  const { t, i18n } = useTranslation('nav')
  const { theme, toggleTheme } = useTheme()
  const currentLang: SupportedLanguage = i18n.language?.startsWith('vi') ? 'vi' : 'en'

  const handleSelectLanguage = (
    lang: SupportedLanguage,
    event?: MouseEvent<HTMLButtonElement>,
  ) => {
    if (currentLang === lang) return
    void switchAppLanguage(lang, {
      clientX: event?.clientX,
      clientY: event?.clientY,
      originEl: event?.currentTarget,
    })
  }

  return (
    <aside
      aria-label={t('languageSwitcher')}
      className={`auth-lang-switcher ${className}`.trim()}
    >
      <button
        aria-label={theme === 'dark' ? t('switchToLight') : t('switchToDark')}
        aria-pressed={theme === 'dark'}
        className="auth-theme-btn"
        onClick={toggleTheme}
        title={theme === 'dark' ? t('lightMode') : t('darkMode')}
        type="button"
      >
        {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
      </button>
      <div
        aria-label={t('language')}
        className="auth-lang-pill"
        data-lang={currentLang}
        role="radiogroup"
      >
        <span className="auth-lang-icon" title={t('language')}>
          <Globe size={14} className="auth-lang-globe" />
        </span>
        <div className="auth-lang-options">
          <span className="auth-lang-thumb" aria-hidden="true" />
          <button
            aria-checked={currentLang === 'vi'}
            aria-label="Tiếng Việt"
            className={`auth-lang-btn${currentLang === 'vi' ? ' auth-lang-btn--active' : ''}`}
            onClick={(e) => handleSelectLanguage('vi', e)}
            role="radio"
            type="button"
          >
            VI
          </button>
          <button
            aria-checked={currentLang === 'en'}
            aria-label="English"
            className={`auth-lang-btn${currentLang === 'en' ? ' auth-lang-btn--active' : ''}`}
            onClick={(e) => handleSelectLanguage('en', e)}
            role="radio"
            type="button"
          >
            EN
          </button>
        </div>
      </div>
    </aside>
  )
}
