import { getNotificationPrefs } from '../storage/notificationPrefs'

// Temporarily disable custom MP3 files from /audio/*.mp3 (public/audio -> dist/audio)
// and play built-in Web Audio API default sounds instead. Flip to `true` to restore them.
const USE_CUSTOM_AUDIO_FILES = false

type AudioWindow = Window & {
  AudioContext?: typeof AudioContext
  webkitAudioContext?: typeof AudioContext
}

let titleFlashInterval: number | null = null
let incomingRingAudio: HTMLAudioElement | null = null
let incomingRingTimer: number | null = null
let activeBaseTitle = typeof document !== 'undefined' ? document.title || 'TDuyyMessage' : 'TDuyyMessage'
let cleanupFlashListeners: (() => void) | null = null

let sharedAlertAudio: HTMLAudioElement | null = null
let sharedAudioContext: AudioContext | null = null
let activeRingNodes: Array<{ oscillator: OscillatorNode; gain: GainNode }> = []

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null
  }
  const audioWindow = window as AudioWindow
  const AudioContextCtor = audioWindow.AudioContext || audioWindow.webkitAudioContext
  if (!AudioContextCtor) {
    return null
  }
  try {
    if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
      sharedAudioContext = new AudioContextCtor()
    }
    return sharedAudioContext
  } catch {
    return null
  }
}

function playDefaultMessageTone() {
  const ctx = getAudioContext()
  if (!ctx) {
    return
  }
  const schedule = () => {
    const now = ctx.currentTime
    const notes = [587.33, 880] // Soft ascending chime (D5 -> A5)
    notes.forEach((freq, idx) => {
      const startAt = now + idx * 0.095
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, startAt)
      gain.gain.setValueAtTime(0.0001, startAt)
      gain.gain.exponentialRampToValueAtTime(0.065, startAt + 0.014)
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.19)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(startAt)
      osc.stop(startAt + 0.21)
    })
  }
  try {
    if (ctx.state === 'suspended') {
      ctx.resume().then(schedule).catch(() => undefined)
    } else {
      schedule()
    }
  } catch {
    // Autoplay blocked by browser policy
  }
}

function clearActiveRingNodes(ctx: AudioContext | null) {
  const nodes = activeRingNodes
  activeRingNodes = []
  nodes.forEach(({ oscillator, gain }) => {
    try {
      if (ctx && ctx.state !== 'closed') {
        gain.gain.cancelScheduledValues(ctx.currentTime)
        gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.015)
        oscillator.stop(ctx.currentTime + 0.04)
      } else {
        oscillator.stop()
      }
    } catch {
      // Oscillator already stopped
    }
  })
}

function playDefaultIncomingRingBurst(ctx: AudioContext) {
  clearActiveRingNodes(ctx)
  const now = ctx.currentTime
  const bursts = [0, 0.28]
  const freqs = [440, 554.37] // Gentle major-third ringtone (A4 + C#5)

  bursts.forEach((offset) => {
    const startAt = now + offset
    const endAt = startAt + 0.22
    freqs.forEach((freq) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, startAt)
      gain.gain.setValueAtTime(0.0001, startAt)
      gain.gain.exponentialRampToValueAtTime(0.045, startAt + 0.02)
      gain.gain.setValueAtTime(0.045, startAt + 0.16)
      gain.gain.exponentialRampToValueAtTime(0.0001, endAt)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(startAt)
      osc.stop(endAt + 0.02)
      activeRingNodes.push({ oscillator: osc, gain })
      osc.onended = () => {
        activeRingNodes = activeRingNodes.filter((n) => n.oscillator !== osc)
      }
    })
  })
}

export function playAlertSound() {
  const prefs = getNotificationPrefs()
  if (prefs.doNotDisturb || !prefs.soundEnabled) {
    return
  }
  if (!USE_CUSTOM_AUDIO_FILES) {
    playDefaultMessageTone()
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
  if (!USE_CUSTOM_AUDIO_FILES) {
    if (incomingRingTimer !== null) {
      return
    }
    const ctx = getAudioContext()
    if (!ctx) {
      return
    }
    const triggerBurst = () => {
      try {
        if (ctx.state === 'suspended') {
          ctx.resume().then(() => playDefaultIncomingRingBurst(ctx)).catch(() => undefined)
        } else {
          playDefaultIncomingRingBurst(ctx)
        }
      } catch {
        // Autoplay blocked by browser policy
      }
    }
    triggerBurst()
    incomingRingTimer = window.setInterval(triggerBurst, 2400)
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
  if (incomingRingTimer !== null) {
    window.clearInterval(incomingRingTimer)
    incomingRingTimer = null
  }
  clearActiveRingNodes(sharedAudioContext)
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
