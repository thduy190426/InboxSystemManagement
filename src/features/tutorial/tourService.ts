import type { Driver, DriveStep } from 'driver.js'
import type { TourKey, TourStepDef } from './tourSteps'
import { TOUR_DEFINITIONS } from './tourSteps'
import type { AppView } from '../../types'
import { useTutorialStore } from './tutorialStore'
import { readAppRouteFromLocation, toAppPath } from '../../services/core/appRoutes'
import i18n from '../../i18n'

let activeDriverInstance: Driver | null = null
let scrollLockCleanups: (() => void) | null = null
let activeLaunchId = 0
let suppressCompleteOnStop = false

const COMPACT_BREAKPOINT = 1024
const MOBILE_NAV_BREAKPOINT = 760

function isCompactViewport() {
  return typeof window !== 'undefined' && window.innerWidth <= COMPACT_BREAKPOINT
}

function isMobileNavViewport() {
  return typeof window !== 'undefined' && window.innerWidth <= MOBILE_NAV_BREAKPOINT
}

function setInboxDrawerForTour(open: boolean) {
  if (typeof window === 'undefined' || !isCompactViewport()) return
  window.dispatchEvent(new CustomEvent('app:tour-inbox-drawer', { detail: { open } }))
}

function isElementRenderable(el: Element | null, allowDrawerHidden = false): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false
  const style = window.getComputedStyle(el)
  if (style.display === 'none' || style.visibility === 'hidden') return false
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return false
  if (allowDrawerHidden && el.closest('.inbox-panel')) {
    return true
  }
  if (parseFloat(style.opacity || '1') <= 0) return false
  return rect.right > 0 && rect.left < window.innerWidth
}

export function enableTourScrollLock() {
  if (scrollLockCleanups || typeof window === 'undefined') return

  const preventScrollEvent = (e: Event) => {
    const target = e.target as HTMLElement | null
    if (target?.closest('.driver-popover')) {
      return
    }
    if (e.cancelable) {
      e.preventDefault()
    }
  }

  const preventScrollKeys = (e: KeyboardEvent) => {
    const scrollKeys = ['Space', 'PageUp', 'PageDown', 'End', 'Home', 'ArrowUp', 'ArrowDown']
    if (scrollKeys.includes(e.code)) {
      const target = e.target as HTMLElement | null
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable ||
        target?.closest('.driver-popover') ||
        (e.code === 'Space' && target?.closest('.driver-active-element'))
      ) {
        return
      }
      if (e.cancelable) {
        e.preventDefault()
      }
    }
  }

  const originalBodyOverflow = document.body.style.overflow
  const originalHtmlOverflow = document.documentElement.style.overflow
  const originalBodyOverscroll = document.body.style.overscrollBehavior

  document.body.style.overflow = 'hidden'
  document.documentElement.style.overflow = 'hidden'
  document.body.style.overscrollBehavior = 'none'
  document.body.classList.add('tour-scroll-locked')

  window.addEventListener('wheel', preventScrollEvent, { passive: false, capture: true })
  window.addEventListener('touchmove', preventScrollEvent, { passive: false, capture: true })
  window.addEventListener('keydown', preventScrollKeys, { passive: false, capture: true })

  scrollLockCleanups = () => {
    window.removeEventListener('wheel', preventScrollEvent, { capture: true })
    window.removeEventListener('touchmove', preventScrollEvent, { capture: true })
    window.removeEventListener('keydown', preventScrollKeys, { capture: true })

    document.body.style.overflow = originalBodyOverflow
    document.documentElement.style.overflow = originalHtmlOverflow
    document.body.style.overscrollBehavior = originalBodyOverscroll
    document.body.classList.remove('tour-scroll-locked')
    scrollLockCleanups = null
  }
}

export function disableTourScrollLock() {
  if (scrollLockCleanups) {
    scrollLockCleanups()
  }
}

useTutorialStore.subscribe((state, prevState) => {
  if (state.isRunningTour && !prevState.isRunningTour) {
    enableTourScrollLock()
  } else if (!state.isRunningTour && prevState.isRunningTour) {
    disableTourScrollLock()
  }
})

async function syncDrawerForStep(stepDef: TourStepDef | undefined) {
  if (!stepDef?.drawerState || !isCompactViewport()) return
  setInboxDrawerForTour(stepDef.drawerState === 'open')
  await new Promise((resolve) => setTimeout(resolve, 310))
}

export async function startTour(
  tourKey: TourKey,
  options: { force?: boolean; launchId?: number } = {},
) {
  const launchId = options.launchId ?? ++activeLaunchId
  const store = useTutorialStore.getState()
  if (!options.force && store.isTourCompleted(tourKey)) {
    return false
  }

  const defs = TOUR_DEFINITIONS[tourKey]
  if (!defs || defs.length === 0) return false

  try {
    await i18n.loadNamespaces('translation')
  } catch {
    // proceed with loaded fallback strings if namespace fetch fails
  }
  if (launchId !== activeLaunchId) return false

  if (isCompactViewport() && defs[0]?.drawerState) {
    await syncDrawerForStep(defs[0])
    if (launchId !== activeLaunchId) return false
  }

  const mobileNav = isMobileNavViewport()
  const compact = isCompactViewport()
  const matchedDefs = defs.filter((def) => {
    const el = document.querySelector(def.element)
    return isElementRenderable(el, compact && Boolean(def.drawerState))
  })

  if (matchedDefs.length === 0) {
    return false
  }

  await i18n.loadNamespaces('tutorial')
  if (launchId !== activeLaunchId) return false

  const validSteps: DriveStep[] = matchedDefs.map((def) => ({
    element: def.element,
    popover: {
      title: i18n.t(def.titleKey),
      description: i18n.t(def.descKey),
      side: mobileNav && def.mobileSide ? def.mobileSide : (def.side || 'bottom'),
      align: def.align || 'start',
    },
  }))

  try {
    const [{ driver }] = await Promise.all([
      import('driver.js'),
      import('driver.js/dist/driver.css'),
      import('../../styles/tour.css'),
    ])
    if (launchId !== activeLaunchId) return false

    if (activeDriverInstance) {
      suppressCompleteOnStop = true
      activeDriverInstance.destroy()
      activeDriverInstance = null
      suppressCompleteOnStop = false
    }

    enableTourScrollLock()
    store.setRunningTour(true, tourKey)

    const isEnglish = (i18n.resolvedLanguage || i18n.language || 'vi').toLowerCase().startsWith('en')
    let driverObj: Driver | null = null
    let shouldCompleteOnDestroy = false

    driverObj = driver({
      showProgress: true,
      animate: true,
      allowScroll: false,
      overlayColor: 'rgba(0, 0, 0, 0.65)',
      overlayOpacity: 0.7,
      stagePadding: 6,
      stageRadius: 10,
      popoverClass: 'inbox-tour-popover',
      nextBtnText: i18n.t('tutorial.buttons.next', { defaultValue: isEnglish ? 'Next' : 'Tiếp tục' }),
      prevBtnText: i18n.t('tutorial.buttons.prev', { defaultValue: isEnglish ? 'Back' : 'Quay lại' }),
      doneBtnText: i18n.t('tutorial.buttons.done', { defaultValue: isEnglish ? 'Done' : 'Hoàn tất' }),
      closeBtnLabel: i18n.t('tutorial.buttons.close', { defaultValue: isEnglish ? 'Close' : 'Đóng' }),
      progressText: '{{current}} / {{total}}',
      onNextClick: async (_el, _step, opts) => {
        const nextIndex = (opts.state.activeIndex ?? -1) + 1
        const nextDef = matchedDefs[nextIndex]
        if (!nextDef) {
          shouldCompleteOnDestroy = !suppressCompleteOnStop
          if (isCompactViewport() && matchedDefs.some((d) => d.drawerState === 'open') && tourKey === 'story') {
            setInboxDrawerForTour(false)
          }
          driverObj?.destroy()
          return
        }
        const prevDef = matchedDefs[opts.state.activeIndex ?? -1]
        if (nextDef.drawerState && nextDef.drawerState !== prevDef?.drawerState) {
          await syncDrawerForStep(nextDef)
        }
        driverObj?.moveNext()
        driverObj?.refresh()
      },
      onPrevClick: async (_el, _step, opts) => {
        const prevIndex = (opts.state.activeIndex ?? 0) - 1
        if (prevIndex < 0) return
        const targetDef = matchedDefs[prevIndex]
        const currentDef = matchedDefs[opts.state.activeIndex ?? 0]
        if (targetDef?.drawerState && targetDef.drawerState !== currentDef?.drawerState) {
          await syncDrawerForStep(targetDef)
        }
        driverObj?.movePrevious()
        driverObj?.refresh()
      },
      onDestroyStarted: () => {
        shouldCompleteOnDestroy = !suppressCompleteOnStop
        if (isCompactViewport() && matchedDefs.some((d) => d.drawerState === 'open') && tourKey === 'story') {
          setInboxDrawerForTour(false)
        }
        driverObj?.destroy()
      },
      onDestroyed: () => {
        disableTourScrollLock()
        activeDriverInstance = null
        if (shouldCompleteOnDestroy) {
          useTutorialStore.getState().completeTour(tourKey)
        } else {
          useTutorialStore.getState().setRunningTour(false, null)
        }
      },
      steps: validSteps,
    })

    activeDriverInstance = driverObj
    driverObj.drive()
    return true
  } catch (error) {
    console.error('Failed to initialize Driver.js tour', error)
    disableTourScrollLock()
    useTutorialStore.getState().setRunningTour(false, null)
    return false
  }
}

export function stopActiveTour() {
  activeLaunchId += 1
  suppressCompleteOnStop = true
  disableTourScrollLock()
  if (activeDriverInstance) {
    activeDriverInstance.destroy()
    activeDriverInstance = null
  }
  suppressCompleteOnStop = false
  useTutorialStore.getState().setRunningTour(false, null)
  useTutorialStore.getState().setPendingTour(null)
}

export const TOUR_VIEW_MAP: Record<TourKey, AppView> = {
  chat: 'chat',
  story: 'chat',
  contacts: 'contacts',
  profile: 'profile',
  notifications: 'notifications',
  settings: 'settings',
  admin: 'admin',
}

function waitForTourElements(selectors: string[], timeout = 4000, launchId?: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (!selectors.length) return resolve(false)

    const viewSpecificSelectors = selectors.filter((sel) => sel !== '[data-tour="nav-rail"]')
    const waitSelectors = viewSpecificSelectors.length > 0 ? viewSpecificSelectors : selectors

    const hasReadyTarget = () =>
      waitSelectors.some((sel) => isElementRenderable(document.querySelector(sel), true))

    if (hasReadyTarget()) {
      return resolve(true)
    }

    const startTime = Date.now()
    const checkInterval = setInterval(() => {
      if (launchId !== undefined && launchId !== activeLaunchId) {
        clearInterval(checkInterval)
        resolve(false)
        return
      }
      if (hasReadyTarget()) {
        clearInterval(checkInterval)
        resolve(true)
      } else if (Date.now() - startTime > timeout) {
        clearInterval(checkInterval)
        resolve(false)
      }
    }, 50)
  })
}

export async function navigateToTour(
  tourKey: TourKey,
  navigate?: (view: AppView) => void,
  options: { force?: boolean } = { force: true },
) {
  const launchId = ++activeLaunchId
  const targetView = TOUR_VIEW_MAP[tourKey]
  const currentRoute = readAppRouteFromLocation()
  const isCurrentViewTarget = currentRoute.view === targetView

  useTutorialStore.getState().setPendingTour(tourKey)

  try {
    if (!isCurrentViewTarget) {
      if (navigate) {
        navigate(targetView)
      } else {
        window.history.pushState(null, '', toAppPath({ view: targetView }))
        window.dispatchEvent(new PopStateEvent('popstate'))
      }
    }

    const defs = TOUR_DEFINITIONS[tourKey]
    const selectors = defs ? defs.map((d) => d.element) : []

    if (isCompactViewport() && defs?.[0]?.drawerState) {
      await syncDrawerForStep(defs[0])
      if (launchId !== activeLaunchId) return false
    }

    const isReady = await waitForTourElements(selectors, 4000, launchId)
    if (!isReady || launchId !== activeLaunchId) {
      if (!isReady) {
        console.warn(`[Tour] Elements for tour '${tourKey}' did not mount in time.`)
      }
      return false
    }

    await new Promise((resolve) => setTimeout(resolve, 150))
    if (launchId !== activeLaunchId) return false

    const firstEl = document.querySelector(selectors[0])
    if (firstEl) {
      firstEl.scrollIntoView({ behavior: 'instant', block: 'center' })
      await new Promise((resolve) => setTimeout(resolve, 80))
    }
    if (launchId !== activeLaunchId) return false

    return await startTour(tourKey, { ...options, launchId })
  } finally {
    if (useTutorialStore.getState().pendingTourKey === tourKey) {
      useTutorialStore.getState().setPendingTour(null)
    }
  }
}
