import { getNotificationPrefs } from '../storage/notificationPrefs'

let titleFlashInterval: number | null = null
let incomingRingAudio: HTMLAudioElement | null = null
let activeBaseTitle = typeof document !== 'undefined' ? document.title || 'TDuyyMessage' : 'TDuyyMessage'
let cleanupFlashListeners: (() => void) | null = null

let sharedAlertAudio: HTMLAudioElement | null = null

export function playAlertSound() {
  const prefs = getNotificationPrefs()
  if (prefs.doNotDisturb || !prefs.soundEnabled) {
    return
  }
  if (!sharedAlertAudio) {
    sharedAlertAudio = new Audio('/audio/TDuy_Message.mp3')
  }
  sharedAlertAudio.currentTime = 0
  sharedAlertAudio.play().catch(() => {
    // Autoplay blocked by browser policy
  })
}

export function playCallRing() {
  startIncomingRingLoop()
}

export function startIncomingRingLoop() {
  const prefs = getNotificationPrefs()
  if (prefs.doNotDisturb || !prefs.soundEnabled) {
    return
  }
  if (incomingRingAudio) {
    return
  }
  const audio = new Audio('/audio/TDuy.mp3')
  audio.loop = true
  audio.play().catch(() => {
    if (incomingRingAudio === audio) {
      incomingRingAudio = null
    }
  })
  incomingRingAudio = audio
}

export function stopIncomingRingLoop() {
  if (!incomingRingAudio) {
    return
  }
  incomingRingAudio.pause()
  incomingRingAudio.currentTime = 0
  incomingRingAudio = null
}

export function syncBaseDocumentTitle(title: string) {
  activeBaseTitle = title || 'TDuyyMessage'
}

export function flashDocumentTitle(message: string) {
  const prefs = getNotificationPrefs()
  if (prefs.doNotDisturb) {
    return
  }
  if (typeof document === 'undefined') {
    return
  }

  if (!titleFlashInterval) {
    activeBaseTitle = document.title || 'TDuyyMessage'
  } else {
    window.clearInterval(titleFlashInterval)
  }
  if (cleanupFlashListeners) {
    cleanupFlashListeners()
    cleanupFlashListeners = null
  }

  let isOriginal = false
  document.title = message

  titleFlashInterval = window.setInterval(() => {
    document.title = isOriginal ? message : activeBaseTitle
    isOriginal = !isOriginal
  }, 1000)

  const clearFlash = () => {
    if (titleFlashInterval) {
      window.clearInterval(titleFlashInterval)
      titleFlashInterval = null
    }
    document.title = activeBaseTitle
    window.removeEventListener('focus', clearFlash)
    window.removeEventListener('mousemove', clearFlash)
    window.removeEventListener('keydown', clearFlash)
    window.removeEventListener('click', clearFlash)
    cleanupFlashListeners = null
  }

  window.addEventListener('focus', clearFlash)
  window.addEventListener('mousemove', clearFlash)
  window.addEventListener('keydown', clearFlash)
  window.addEventListener('click', clearFlash)
  cleanupFlashListeners = clearFlash
}
