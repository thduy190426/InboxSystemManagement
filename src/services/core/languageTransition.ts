import { flushSync } from 'react-dom'
import i18n from '../../i18n'

export type SupportedLanguage = 'vi' | 'en'

type SwitchLanguageOptions = {
  clientX?: number
  clientY?: number
  originEl?: HTMLElement | null
}

type ViewTransitionObject = {
  finished: Promise<void>
  ready?: Promise<void>
  updateCallbackDone?: Promise<void>
  skipTransition?: () => void
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => ViewTransitionObject
}

let activeSwitchSeq = 0
let activeTransition: ViewTransitionObject | null = null
let switchCleanupTimer: number | null = null
let bannerTimer: number | null = null
let bannerRemoveTimer: number | null = null
let activeBannerEl: HTMLDivElement | null = null

function getTransitionOrigin(options?: SwitchLanguageOptions): { x: string; y: string } {
  if (
    typeof options?.clientX === 'number' &&
    typeof options?.clientY === 'number' &&
    (options.clientX > 0 || options.clientY > 0)
  ) {
    return {
      x: `${Math.round(options.clientX)}px`,
      y: `${Math.round(options.clientY)}px`,
    }
  }
  const rect = options?.originEl?.getBoundingClientRect()
  if (rect && rect.width > 0 && rect.height > 0) {
    return {
      x: `${Math.round(rect.left + rect.width / 2)}px`,
      y: `${Math.round(rect.top + rect.height / 2)}px`,
    }
  }
  return { x: '50%', y: '28px' }
}

function clearSwitchingFlags(): void {
  if (typeof document === 'undefined') return
  const rootEl = document.documentElement
  delete rootEl.dataset.i18nSwitching
  rootEl.classList.remove('is-i18n-switching')
}

function showFloatingLanguagePill(lang: SupportedLanguage): void {
  if (typeof document === 'undefined') return

  if (bannerTimer !== null) {
    window.clearTimeout(bannerTimer)
    bannerTimer = null
  }
  if (bannerRemoveTimer !== null) {
    window.clearTimeout(bannerRemoveTimer)
    bannerRemoveTimer = null
  }
  if (activeBannerEl) {
    activeBannerEl.remove()
    activeBannerEl = null
  }

  const label = i18n.t(
    lang === 'vi' ? 'langSwitchedVi' : 'langSwitchedEn',
    {
      ns: 'nav',
      lng: lang,
      defaultValue: lang === 'vi' ? 'Đã chuyển sang Tiếng Việt' : 'Switched to English',
    },
  )

  const pill = document.createElement('div')
  pill.className = 'i18n-floating-pill is-visible'
  pill.setAttribute('role', 'status')
  pill.setAttribute('aria-live', 'polite')

  const badge = document.createElement('span')
  badge.className = 'i18n-floating-badge'
  badge.textContent = lang.toUpperCase()

  const text = document.createElement('span')
  text.className = 'i18n-floating-text'
  text.textContent = label

  pill.append(badge, text)
  document.body.appendChild(pill)
  activeBannerEl = pill

  bannerTimer = window.setTimeout(() => {
    pill.classList.remove('is-visible')
    pill.classList.add('is-leaving')
    bannerRemoveTimer = window.setTimeout(() => {
      pill.remove()
      if (activeBannerEl === pill) {
        activeBannerEl = null
      }
    }, 260)
  }, 1450)
}

/**
 * Smoothly switches active application language by preloading target locale chunks,
 * coordinating View Transitions radial dissolve from click origin, and showing a floating pill.
 */
export async function switchAppLanguage(
  targetLang: SupportedLanguage,
  options?: SwitchLanguageOptions,
): Promise<void> {
  const normalizedTarget: SupportedLanguage = targetLang === 'vi' ? 'vi' : 'en'
  const currentLang: SupportedLanguage = (i18n.resolvedLanguage || i18n.language || 'vi').startsWith('vi')
    ? 'vi'
    : 'en'

  if (currentLang === normalizedTarget) return

  const seq = ++activeSwitchSeq
  if (switchCleanupTimer !== null) {
    window.clearTimeout(switchCleanupTimer)
    switchCleanupTimer = null
  }

  if (activeTransition?.skipTransition) {
    try {
      activeTransition.skipTransition()
    } catch {
      // Ignore already-finished transitions
    }
    activeTransition = null
  }

  await i18n.loadLanguages(normalizedTarget)
  if (seq !== activeSwitchSeq) return

  try {
    localStorage.setItem('language', normalizedTarget)
  } catch {
    // Ignore storage errors in restricted environments
  }

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  if (prefersReducedMotion || typeof document === 'undefined') {
    await i18n.changeLanguage(normalizedTarget)
    clearSwitchingFlags()
    return
  }

  const rootEl = document.documentElement
  const { x, y } = getTransitionOrigin(options)
  rootEl.style.setProperty('--i18n-origin-x', x)
  rootEl.style.setProperty('--i18n-origin-y', y)
  rootEl.classList.add('is-i18n-switching')

  const doc = document as ViewTransitionDocument
  if (typeof doc.startViewTransition === 'function') {
    rootEl.dataset.i18nSwitching = normalizedTarget
    let transition: ViewTransitionObject | null = null
    try {
      // Never await requestAnimationFrame inside startViewTransition: Chromium pauses rAF during DOM snapshot!
      transition = doc.startViewTransition(async () => {
        await i18n.changeLanguage(normalizedTarget)
        flushSync(() => {})
      })
      activeTransition = transition
      void transition.updateCallbackDone?.catch(() => undefined)
      void transition.ready?.catch(() => undefined)
      void transition.finished.catch(() => undefined)

      switchCleanupTimer = window.setTimeout(() => {
        if (seq === activeSwitchSeq) {
          clearSwitchingFlags()
        }
      }, 650)

      await transition.finished.catch(() => undefined)
    } finally {
      if (activeTransition === transition) {
        activeTransition = null
      }
      if (seq === activeSwitchSeq) {
        if (switchCleanupTimer !== null) {
          window.clearTimeout(switchCleanupTimer)
          switchCleanupTimer = null
        }
        clearSwitchingFlags()
        showFloatingLanguagePill(normalizedTarget)
      }
    }
    return
  }

  const appRoot = document.getElementById('root')
  appRoot?.classList.remove('is-i18n-fallback-enter')
  await i18n.changeLanguage(normalizedTarget)
  void appRoot?.offsetWidth
  appRoot?.classList.add('is-i18n-fallback-enter')
  showFloatingLanguagePill(normalizedTarget)
  switchCleanupTimer = window.setTimeout(() => {
    if (seq === activeSwitchSeq) {
      clearSwitchingFlags()
      appRoot?.classList.remove('is-i18n-fallback-enter')
    }
  }, 420)
}
