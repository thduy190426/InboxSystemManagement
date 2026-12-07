import { useState, useEffect, useRef } from 'react'
import { fetchPublicModerationSettings, updateAdminModerationSettings } from '../services/api/adminApi'

export type ModerationSettings = {
  bannedWords: string[]
  bannedWordAction: 'mask' | 'block'
  blockedFileTypes: string[]
}

const DEFAULT_SETTINGS: ModerationSettings = {
  bannedWords: ['vl', 'đm', 'dm', 'fuck', 'shit'],
  bannedWordAction: 'mask',
  blockedFileTypes: ['.exe', '.bat', '.sh', '.cmd', '.msi'],
}

const STORAGE_KEY = 'inbox_moderation_settings'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function useModerationSettings() {
  const [settings, setSettings] = useState<ModerationSettings>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored) {
        return JSON.parse(stored)
      }
    } catch (e) {
      console.error('Failed to load moderation settings', e)
    }
    return DEFAULT_SETTINGS
  })

  const settingsRef = useRef(settings)
  settingsRef.current = settings

  useEffect(() => {
    fetchPublicModerationSettings()
      .then((res) => {
        if (!res?.settings) return
        setSettings((prev) => ({
          ...prev,
          bannedWords: Array.isArray(res.settings.bannedWords) ? res.settings.bannedWords : prev.bannedWords,
          blockedFileTypes: Array.isArray(res.settings.blockedExtensions)
            ? res.settings.blockedExtensions.map((ext) => (ext.startsWith('.') ? ext : `.${ext}`))
            : prev.blockedFileTypes,
        }))
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch (e) {
      console.error('Failed to save moderation settings', e)
    }
  }, [settings])

  const updateSettings = (newSettings: Partial<ModerationSettings>) => {
    const merged = { ...settingsRef.current, ...newSettings }
    setSettings(merged)
    void updateAdminModerationSettings({
      bannedWords: merged.bannedWords,
      blockedExtensions: merged.blockedFileTypes.map((ext) => ext.replace(/^\./, '')),
    }).catch(() => undefined)
  }

  const applyModerationToText = (text: string): { original: string, modified: string, isBlocked: boolean } => {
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
    if (settings.blockedFileTypes.length === 0) return false
    const lastDot = fileName.lastIndexOf('.')
    if (lastDot < 0) return false
    const ext = fileName.slice(lastDot).toLowerCase()
    return settings.blockedFileTypes.includes(ext)
  }

  return { settings, updateSettings, applyModerationToText, isFileBlocked }
}
