import { useEffect } from 'react'
import type { TourKey } from '../../stores/tutorialStore'
import { useTutorialStore } from '../../stores/tutorialStore'
import { startTour } from '../../services/tutorial/tourService'

function isVisibleElement(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.getAttribute('aria-hidden') === 'true') return false
  if (el.closest('[aria-hidden="true"]')) return false
  const mobileSheetOverlay = el.closest('.nav-mobile-sheet-overlay')
  if (mobileSheetOverlay && !mobileSheetOverlay.classList.contains('is-open')) return false
  const style = window.getComputedStyle(el)
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false
  return el.getClientRects().length > 0
}

function hasBlockingOverlayOpen(): boolean {
  if (typeof document === 'undefined') return false
  const candidates = document.querySelectorAll(
    '[role="dialog"], .call-overlay, .story-viewer-overlay, .nav-mobile-sheet-overlay.is-open, .modal-backdrop',
  )
  return Array.from(candidates).some((el) => isVisibleElement(el))
}

export function useAutoTour(
  tourKey: TourKey,
  isActive: boolean,
  userId: string | number | null | undefined,
) {
  const initForUser = useTutorialStore((state) => state.initForUser)
  const isTourCompleted = useTutorialStore((state) => state.isTourCompleted)
  const isRunningTour = useTutorialStore((state) => state.isRunningTour)
  const pendingTourKey = useTutorialStore((state) => state.pendingTourKey)

  useEffect(() => {
    if (userId) {
      initForUser(userId)
    }
  }, [userId, initForUser])

  useEffect(() => {
    if (!isActive || !userId || isRunningTour || pendingTourKey !== null) return
    if (isTourCompleted(tourKey)) return

    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      const state = useTutorialStore.getState()
      if (state.isRunningTour || state.pendingTourKey !== null || state.isTourCompleted(tourKey)) {
        return
      }
      if (hasBlockingOverlayOpen()) {
        return
      }
      void startTour(tourKey)
    }, 700)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [tourKey, isActive, userId, isTourCompleted, isRunningTour, pendingTourKey])
}
