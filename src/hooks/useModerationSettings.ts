import { useState, useEffect, useRef } from 'react'
import { fetchPublicModerationSettings, updateAdminModerationSettings } from '../services/api/adminApi'
import { getRealtimeSocket } from '../services/realtime/realtime'

export type ModerationSettings = {
  bannedWords: string[]
  bannedWordAction: 'mask' | 'block'
  maxAttachmentSizeMB: number
  blockedFileTypes: string[]
  autoModeration: boolean
}

const DEFAULT_SETTINGS: ModerationSettings = {
  bannedWords: ['spam', 'scam', 'lừa đảo'],
  bannedWordAction: 'mask',
  maxAttachmentSizeMB: 10,
  blockedFileTypes: ['.exe', '.bat', '.sh', '.js', '.php', '.msi'],
  autoModeration: true,
}

const STORAGE_KEY = 'inbox_moderation_settings'
const MODERATION_SYNC_EVENT = 'inbox:moderation-settings-sync'

function normalizeHookSettings(raw: Partial<ModerationSettings> & { blockedExtensions?: string[] }): ModerationSettings {
  const blockedRaw = Array.isArray(raw.blockedExtensions)
    ? raw.blockedExtensions
    : Array.isArray(raw.blockedFileTypes)
      ? raw.blockedFileTypes
      : DEFAULT_SETTINGS.blockedFileTypes

  return {
    bannedWords: Array.isArray(raw.bannedWords) ? raw.bannedWords : DEFAULT_SETTINGS.bannedWords,
    bannedWordAction: raw.bannedWordAction === 'block' ? 'block' : 'mask',
    maxAttachmentSizeMB: Math.min(100, Math.max(1, Number(raw.maxAttachmentSizeMB) || DEFAULT_SETTINGS.maxAttachmentSizeMB)),
    blockedFileTypes: blockedRaw.map((ext) => (ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`)),
    autoModeration: raw.autoModeration === undefined ? true : Boolean(raw.autoModeration),
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function useModerationSettings() {
  const [settings, setSettings] = useState<ModerationSettings>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored) {
        return normalizeHookSettings(JSON.parse(stored))
      }
    } catch (e) {
      console.error('Failed to load moderation settings', e)
    }
    return DEFAULT_SETTINGS
  })

  const settingsRef = useRef(settings)
  settingsRef.current = settings

  useEffect(() => {
    const syncHandler = (event: Event) => {
      const detail = (event as CustomEvent<ModerationSettings>).detail
      if (detail) {
        setSettings(normalizeHookSettings(detail))
      }
    }
    window.addEventListener(MODERATION_SYNC_EVENT, syncHandler)

    fetchPublicModerationSettings()
      .then((res) => {
        if (!res?.settings) return
        const next = normalizeHookSettings({
          bannedWords: res.settings.bannedWords,
          bannedWordAction: res.settings.bannedWordAction,
          maxAttachmentSizeMB: res.settings.maxAttachmentSizeMB,
          blockedExtensions: res.settings.blockedExtensions,
          autoModeration: res.settings.autoModeration,
        })
        setSettings(next)
      })
      .catch(() => undefined)

    const socket = getRealtimeSocket()
    const handleRealtimeUpdate = (payload: { settings?: any }) => {
      if (!payload?.settings) return
      const next = normalizeHookSettings(payload.settings)
      setSettings(next)
    }
    socket?.on('moderation:settings-updated', handleRealtimeUpdate)

    return () => {
      window.removeEventListener(MODERATION_SYNC_EVENT, syncHandler)
      socket?.off('moderation:settings-updated', handleRealtimeUpdate)
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch (e) {
      console.error('Failed to save moderation settings', e)
    }
  }, [settings])

  const updateSettings = async (newSettings: Partial<ModerationSettings>) => {
    const previous = settingsRef.current
    const merged = normalizeHookSettings({ ...previous, ...newSettings })
    setSettings(merged)
    window.dispatchEvent(new CustomEvent(MODERATION_SYNC_EVENT, { detail: merged }))

    try {
      const response = await updateAdminModerationSettings({
        bannedWords: merged.bannedWords,
        bannedWordAction: merged.bannedWordAction,
        maxAttachmentSizeMB: merged.maxAttachmentSizeMB,
        blockedExtensions: merged.blockedFileTypes.map((ext) => ext.replace(/^\./, '')),
      })
      if (response?.settings) {
        const synced = normalizeHookSettings(response.settings)
        setSettings(synced)
        window.dispatchEvent(new CustomEvent(MODERATION_SYNC_EVENT, { detail: synced }))
      }
      return true
    } catch (error) {
      setSettings(previous)
      window.dispatchEvent(new CustomEvent(MODERATION_SYNC_EVENT, { detail: previous }))
      throw error
    }
  }

  const applyModerationToText = (text: string): { original: string; modified: string; isBlocked: boolean } => {
    if (!settings.autoModeration) {
      return { original: text, modified: text, isBlocked: false }
    }
    const cleanWords = settings.bannedWords.map((w) => w.trim()).filter(Boolean)
    if (!text || cleanWords.length === 0) {
      return { original: text, modified: text, isBlocked: false }
    }

    const pattern = cleanWords.map(escapeRegExp).join('|')
    const regex = new RegExp(`(?<![\\p{L}\\p{N}_])(${pattern})(?![\\p{L}\\p{N}_])`, 'giu')
    const containsBanned = regex.test(text)
    regex.lastIndex = 0

    if (containsBanned && settings.bannedWordAction === 'block') {
      return { original: text, modified: text, isBlocked: true }
    }

    const modified = text.replace(regex, '***')
    return { original: text, modified, isBlocked: false }
  }

  const isFileBlocked = (fileName: string): boolean => {
    if (!settings.autoModeration || settings.blockedFileTypes.length === 0) return false
    const lastDot = fileName.lastIndexOf('.')
    if (lastDot < 0) return false
    const ext = fileName.slice(lastDot).toLowerCase()
    return settings.blockedFileTypes.includes(ext)
  }

  return { settings, updateSettings, applyModerationToText, isFileBlocked }
}
