import { useEffect, useRef, useState } from 'react'
import type { TFunction } from 'i18next'
import {
  fetchSessions,
  revokeOtherSessions,
  revokeSession,
  type UserSession,
} from '../../services/api/userApi'
import type { ConfirmDialogState } from '../../components/ui/ConfirmDialog'
import type { SessionViewModel } from '../../utils/settingsValidation'

const RECENT_SESSION_DISPLAY_LIMIT = 5
const REFRESH_COOLDOWN_SECONDS = 10

interface UseSettingsSessionsProps {
  t: TFunction<'settings'>
  pushToast: (message: string, tone?: 'info' | 'error') => void
  setConfirmDialog: (dialog: ConfirmDialogState | null) => void
  onSessionRevoked?: () => void
  onLogout?: () => void
}

export function useSettingsSessions({
  t,
  pushToast,
  setConfirmDialog,
  onSessionRevoked,
  onLogout,
}: UseSettingsSessionsProps) {
  const [isLoadingSessions, setIsLoadingSessions] = useState(false)
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null)
  const [isRevokingOtherSessions, setIsRevokingOtherSessions] = useState(false)
  const [sessions, setSessions] = useState<UserSession[]>([])
  const [showAllSessions, setShowAllSessions] = useState(false)
  const [renderExpandedSessions, setRenderExpandedSessions] = useState(false)
  const [expandedSessionHeight, setExpandedSessionHeight] = useState(0)
  const expandedSessionsRef = useRef<HTMLDivElement | null>(null)
  const cooldownIntervalRef = useRef<number | null>(null)
  const [refreshCooldown, setRefreshCooldown] = useState(0)

  const sortedSessions = [...sessions].sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1
    if (Boolean(a.revokedAt) !== Boolean(b.revokedAt)) return a.revokedAt ? 1 : -1
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  })
  const currentSession = sortedSessions.find((s) => s.isCurrent)
  const activeSessions = sortedSessions.filter((s) => !s.isCurrent && !s.revokedAt)
  const historySessions = sortedSessions.filter((s) => !s.isCurrent && s.revokedAt)
  const historyPreviewCount = Math.max(0, RECENT_SESSION_DISPLAY_LIMIT - activeSessions.length)
  const otherRecentSessions = [
    ...activeSessions,
    ...historySessions.slice(0, Math.max(4, historyPreviewCount)),
  ]
  const hiddenSessionCount = otherRecentSessions.length
  const sessionSummaryParts = [
    t('activeSessionsSummary', { count: activeSessions.length + (currentSession ? 1 : 0) }),
    historySessions.length ? t('revokedSessionsSummary', { count: historySessions.length }) : '',
  ].filter(Boolean)
  const sessionItems: SessionViewModel[] = [
    ...(currentSession ? [{ ...currentSession, viewGroup: 'current' as const }] : []),
  ]
  const expandedSessionItems: SessionViewModel[] = otherRecentSessions.map((s) => ({
    ...s,
    viewGroup: s.revokedAt ? ('history' as const) : ('active' as const),
    isCollapsible: true,
  }))

  useEffect(() => {
    void loadSessions(false)
    return () => {
      if (cooldownIntervalRef.current) {
        window.clearInterval(cooldownIntervalRef.current)
        cooldownIntervalRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (showAllSessions) {
      setRenderExpandedSessions(true)
      return undefined
    }
    const timer = window.setTimeout(() => setRenderExpandedSessions(false), 340)
    return () => window.clearTimeout(timer)
  }, [showAllSessions])

  useEffect(() => {
    if (!renderExpandedSessions) {
      setExpandedSessionHeight(0)
      return
    }
    const el = expandedSessionsRef.current
    if (!el) return
    const update = () => setExpandedSessionHeight(el.scrollHeight)
    update()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [renderExpandedSessions, sessions])

  function startRefreshCooldown() {
    if (cooldownIntervalRef.current) window.clearInterval(cooldownIntervalRef.current)
    setRefreshCooldown(REFRESH_COOLDOWN_SECONDS)
    cooldownIntervalRef.current = window.setInterval(() => {
      setRefreshCooldown((prev) => {
        if (prev <= 1) {
          window.clearInterval(cooldownIntervalRef.current!)
          cooldownIntervalRef.current = null
          return 0
        }
        return prev - 1
      })
    }, 1000)
  }

  async function loadSessions(startCooldownAfter = false) {
    let loadedOk = false
    try {
      setIsLoadingSessions(true)
      const res = await fetchSessions()
      setSessions(res.sessions)
      loadedOk = true
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('toastLoadSessionsErr'), 'error')
    } finally {
      setIsLoadingSessions(false)
      if (startCooldownAfter && loadedOk) {
        startRefreshCooldown()
      }
    }
  }

  function handleToggleSessionHistory() {
    if (showAllSessions) {
      setShowAllSessions(false)
      return
    }
    setRenderExpandedSessions(true)
    window.requestAnimationFrame(() => setShowAllSessions(true))
  }

  function confirmRevokeSession(session: UserSession) {
    setConfirmDialog({
      title: session.isCurrent ? t('revokeCurrentTitle') : t('revokeOtherTitle'),
      description: session.isCurrent ? t('revokeCurrentDesc') : t('revokeOtherDesc'),
      confirmLabel: session.isCurrent ? t('revokeCurrentBtn') : t('revokeOtherBtn'),
      tone: 'danger',
      onConfirm: () => revokeOneSession(session.id),
    })
  }

  function confirmRevokeOtherSessions() {
    setConfirmDialog({
      title: t('revokeAllTitle'),
      description: t('revokeAllDesc'),
      confirmLabel: t('revokeAllBtn'),
      tone: 'danger',
      onConfirm: revokeAllOtherSessions,
    })
  }

  async function revokeOneSession(sessionId: string) {
    try {
      setRevokingSessionId(sessionId)
      const res = await revokeSession(sessionId)
      if (res.revokedCurrentSession) {
        pushToast(t('toastRevokeCurrent'), 'info')
        if (onSessionRevoked) {
          onSessionRevoked()
        } else {
          onLogout?.()
        }
        return
      }
      pushToast(res.message || t('toastRevokeSuccess'), 'info')
      await loadSessions()
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('toastRevokeErr'), 'error')
    } finally {
      setRevokingSessionId(null)
    }
  }

  async function revokeAllOtherSessions() {
    try {
      setIsRevokingOtherSessions(true)
      const res = await revokeOtherSessions()
      pushToast(res.message || t('toastRevokeAllSuccess'), 'info')
      await loadSessions()
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('toastRevokeAllErr'), 'error')
    } finally {
      setIsRevokingOtherSessions(false)
    }
  }

  return {
    activeSessions,
    confirmRevokeOtherSessions,
    confirmRevokeSession,
    cooldownIntervalRef,
    currentSession,
    expandedSessionHeight,
    expandedSessionItems,
    expandedSessionsRef,
    handleToggleSessionHistory,
    hiddenSessionCount,
    historySessions,
    isLoadingSessions,
    isRevokingOtherSessions,
    loadSessions,
    otherRecentSessions,
    refreshCooldown,
    renderExpandedSessions,
    revokeAllOtherSessions,
    revokeOneSession,
    revokingSessionId,
    sessionItems,
    sessionSummaryParts,
    sessions,
    setIsLoadingSessions,
    setIsRevokingOtherSessions,
    setRefreshCooldown,
    setRenderExpandedSessions,
    setRevokingSessionId,
    setSessions,
    setShowAllSessions,
    showAllSessions,
    sortedSessions,
    startRefreshCooldown,
  }
}
