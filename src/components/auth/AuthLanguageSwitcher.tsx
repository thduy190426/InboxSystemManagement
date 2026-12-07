import { Globe, Moon, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useTheme } from '../providers/ThemeProvider'

type AuthLanguageSwitcherProps = {
  className?: string
}

export function AuthLanguageSwitcher({ className = '' }: AuthLanguageSwitcherProps) {
  const { t, i18n } = useTranslation('nav')
  const { theme, toggleTheme } = useTheme()
  const currentLang = i18n.language?.startsWith('vi') ? 'vi' : 'en'

  const handleSelectLanguage = (lang: 'vi' | 'en') => {
    if (currentLang === lang) return
    i18n.changeLanguage(lang)
    localStorage.setItem('language', lang)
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
      <div className="auth-lang-pill">
        <span className="auth-lang-icon" title={t('language')}>
          <Globe size={14} />
        </span>
        <button
          aria-label="Tiếng Việt"
          className={`auth-lang-btn${currentLang === 'vi' ? ' auth-lang-btn--active' : ''}`}
          onClick={() => handleSelectLanguage('vi')}
          type="button"
        >
          VI
        </button>
        <button
          aria-label="English"
          className={`auth-lang-btn${currentLang === 'en' ? ' auth-lang-btn--active' : ''}`}
          onClick={() => handleSelectLanguage('en')}
          type="button"
        >
          EN
        </button>
      </div>
    </aside>
  )
}
