import { create } from 'zustand'

export type TourKey = 'chat' | 'story' | 'contacts' | 'profile' | 'notifications' | 'settings' | 'admin'
export type FeatureKey = 'story' | 'emojiReaction' | 'poll' | 'pinnedMessages' | 'linkPreview'

function createDefaultCompletedTours(): Record<TourKey, boolean> {
  return {
    chat: false,
    story: false,
    contacts: false,
    profile: false,
    notifications: false,
    settings: false,
    admin: false,
  }
}

function createDefaultInteractedFeatures(): Record<FeatureKey, boolean> {
  return {
    story: false,
    emojiReaction: false,
    poll: false,
    pinnedMessages: false,
    linkPreview: false,
  }
}

type TutorialState = {
  userId: string | number | null
  completedTours: Record<TourKey, boolean>
  interactedFeatures: Record<FeatureKey, boolean>
  isRunningTour: boolean
  currentTourKey: TourKey | null
  pendingTourKey: TourKey | null

  initForUser: (userId: string | number) => void
  completeTour: (key: TourKey) => void
  resetTour: (key: TourKey) => void
  resetAllTours: () => void
  markFeatureInteracted: (key: FeatureKey) => void
  isTourCompleted: (key: TourKey) => boolean
  isFeatureInteracted: (key: FeatureKey) => boolean
  setRunningTour: (isRunning: boolean, key?: TourKey | null) => void
  setPendingTour: (key: TourKey | null) => void
  clearUserSession: (deleteForUserId?: string | number | null) => void
}

const STORAGE_PREFIX = 'inbox_tutorial_state_'

function loadStateFromStorage(userId: string | number | null) {
  if (!userId) {
    return {
      completedTours: createDefaultCompletedTours(),
      interactedFeatures: createDefaultInteractedFeatures(),
    }
  }

  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${userId}`)
    if (raw) {
      const parsed = JSON.parse(raw)
      return {
        completedTours: {
          ...createDefaultCompletedTours(),
          ...(parsed.completedTours || {}),
        },
        interactedFeatures: {
          ...createDefaultInteractedFeatures(),
          ...(parsed.interactedFeatures || {}),
        },
      }
    }
  } catch (err) {
    console.error('Failed to parse tutorial state from localStorage', err)
  }

  return {
    completedTours: createDefaultCompletedTours(),
    interactedFeatures: createDefaultInteractedFeatures(),
  }
}

function saveStateToStorage(
  userId: string | number | null,
  completedTours: Record<TourKey, boolean>,
  interactedFeatures: Record<FeatureKey, boolean>,
) {
  if (!userId) return
  try {
    localStorage.setItem(
      `${STORAGE_PREFIX}${userId}`,
      JSON.stringify({ completedTours, interactedFeatures }),
    )
  } catch (err) {
    console.error('Failed to save tutorial state to localStorage', err)
  }
}

export const useTutorialStore = create<TutorialState>((set, get) => ({
  userId: null,
  completedTours: createDefaultCompletedTours(),
  interactedFeatures: createDefaultInteractedFeatures(),
  isRunningTour: false,
  currentTourKey: null,
  pendingTourKey: null,
  setPendingTour: (key: TourKey | null) => set({ pendingTourKey: key }),

  initForUser: (userId) => {
    const normalizedId = userId !== null && userId !== undefined ? String(userId) : null
    if (get().userId === normalizedId) return
    const loaded = loadStateFromStorage(normalizedId)
    set({
      userId: normalizedId,
      completedTours: loaded.completedTours,
      interactedFeatures: loaded.interactedFeatures,
      isRunningTour: false,
      currentTourKey: null,
      pendingTourKey: null,
    })
  },

  completeTour: (key) => {
    const { userId, completedTours, interactedFeatures } = get()
    const nextCompleted = { ...completedTours, [key]: true }
    set({ completedTours: nextCompleted, isRunningTour: false, currentTourKey: null })
    saveStateToStorage(userId, nextCompleted, interactedFeatures)
  },

  resetTour: (key) => {
    const { userId, completedTours, interactedFeatures } = get()
    const nextCompleted = { ...completedTours, [key]: false }
    set({ completedTours: nextCompleted })
    saveStateToStorage(userId, nextCompleted, interactedFeatures)
  },

  resetAllTours: () => {
    const { userId } = get()
    const nextCompleted = createDefaultCompletedTours()
    const nextFeatures = createDefaultInteractedFeatures()
    set({
      completedTours: nextCompleted,
      interactedFeatures: nextFeatures,
      isRunningTour: false,
      currentTourKey: null,
    })
    saveStateToStorage(userId, nextCompleted, nextFeatures)
  },

  markFeatureInteracted: (key) => {
    const { userId, completedTours, interactedFeatures } = get()
    if (interactedFeatures[key]) return
    const nextFeatures = { ...interactedFeatures, [key]: true }
    set({ interactedFeatures: nextFeatures })
    saveStateToStorage(userId, completedTours, nextFeatures)
  },

  isTourCompleted: (key) => {
    return Boolean(get().completedTours[key])
  },

  isFeatureInteracted: (key) => {
    return Boolean(get().interactedFeatures[key])
  },

  setRunningTour: (isRunning, key = null) => {
    set({ isRunningTour: isRunning, currentTourKey: key })
  },

  clearUserSession: (deleteForUserId) => {
    if (deleteForUserId) {
      try {
        localStorage.removeItem(`${STORAGE_PREFIX}${deleteForUserId}`)
      } catch {
        // ignore storage removal errors
      }
    }
    set({
      userId: null,
      completedTours: createDefaultCompletedTours(),
      interactedFeatures: createDefaultInteractedFeatures(),
      isRunningTour: false,
      currentTourKey: null,
      pendingTourKey: null,
    })
  },
}))
