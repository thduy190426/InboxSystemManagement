import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import type { AppView } from '../../types'

export type ManagedLazyLoader<T extends ComponentType<any>> = {
  Component: LazyExoticComponent<T>
  preload: () => Promise<{ default: T }>
}

/**
 * Wraps dynamic imports with deduplicated preloading and retry-on-failure
 * (if a chunk fetch fails transiently, the cached promise is cleared so the next attempt retries).
 */
export function createLazyLoader<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
): ManagedLazyLoader<T> {
  let inflight: Promise<{ default: T }> | null = null

  const load = () => {
    if (!inflight) {
      inflight = importer().catch((error) => {
        inflight = null
        throw error
      })
    }
    return inflight
  }

  return {
    Component: lazy(load),
    preload: load,
  }
}

export function shouldAllowPrefetch(): boolean {
  if (typeof navigator === 'undefined') return false
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
  if (connection?.saveData) return false
  if (connection?.effectiveType === 'slow-2g' || connection?.effectiveType === '2g') return false
  return true
}

const preloaderRegistry = new Map<AppView, () => Promise<unknown>>()

export function registerAppViewPreloader(view: AppView, preload: () => Promise<unknown>) {
  preloaderRegistry.set(view, preload)
}

export function preloadAppView(view: AppView) {
  if (!shouldAllowPrefetch()) return
  const fn = preloaderRegistry.get(view)
  if (fn) {
    void fn().catch(() => undefined)
  }
}
