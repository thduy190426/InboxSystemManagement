import { useCallback, useEffect, useRef, useState } from 'react'
import type { Conversation } from '../../types'
import { vault } from '../../lib/e2ee/vault'
import { useVaultState } from './useVaultState'

export function useVaultDrafts(userId: string | undefined, conversations: Conversation[], activeId: string) {
  const state = useVaultState()
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const values = useRef(drafts)
  const context = useRef({ userId, conversations, activeId })
  context.current = { userId, conversations, activeId }
  const normalKey = `chat_normal_drafts_v2_${userId ?? ''}`
  const classification = conversations.map(c => `${c.id}:${c.type}`).sort().join('|')

  useEffect(() => {
    let cancelled = false
    const known = new Map(conversations.map(c => [c.id, c.type]))
    const load = async () => {
      const result: Record<string, string> = {}
      // Never re-persist or display unclassified legacy drafts.
      const legacy = JSON.parse(localStorage.getItem(`chat_drafts_by_conversation_${userId}`) ?? '{}')
      const normal = JSON.parse(localStorage.getItem(normalKey) ?? '{}')
      for (const source of [legacy, normal]) {
        if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('Invalid draft storage.')
        for (const [id, value] of Object.entries(source)) {
          const type = known.get(id)
          if ((type === 'direct' || type === 'group') && typeof value === 'string') result[id] = value
        }
      }
      if (state.status === 'unlocked' && state.accountId === userId) {
        const snapshot = vault.snapshot()
        for (const entry of await vault.list<string>('draft')) {
          if (known.get(entry.key) === 'secret' && typeof entry.value === 'string') result[entry.key] = entry.value
        }
        vault.assertSnapshot(snapshot)
      }
      if (!cancelled) {
        values.current = result
        setDrafts(result)
        setError('')
      }
    }
    void load().catch(() => { if (!cancelled) setError('Draft storage could not be read. Existing data was preserved.') })
    return () => { cancelled = true }
  }, [userId, normalKey, classification, state.status, state.accountId])

  useEffect(() => vault.subscribe(() => {
    if (!vault.isUnlocked()) {
      const known = new Map(context.current.conversations.map(c => [c.id, c.type]))
      const normal = Object.fromEntries(Object.entries(values.current).filter(([id]) => known.get(id) !== 'secret'))
      values.current = normal
      setDrafts(normal)
    }
  }), [])

  const persistTimerRef = useRef<number | null>(null)
  const pendingPersistRef = useRef<{ accountId: string; id: string; type: Conversation['type']; value: string } | null>(null)

  const flushPendingPersist = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current)
      persistTimerRef.current = null
    }
    const pending = pendingPersistRef.current
    if (!pending) return
    pendingPersistRef.current = null
    const { accountId, id, type, value } = pending
    const list = context.current.conversations
    if (type === 'secret') {
      if (!vault.isUnlocked() || vault.getState().accountId !== accountId) return
      void vault.set('draft', id, value).catch(() => setError('Secret draft could not be saved. Unlock and retry before leaving.'))
    } else {
      try {
        const normalIds = new Set(list.filter(c => c.type === 'direct' || c.type === 'group').map(c => c.id))
        localStorage.setItem(`chat_normal_drafts_v2_${accountId}`, JSON.stringify(Object.fromEntries(
          Object.entries(values.current).filter(([key]) => normalIds.has(key)),
        )))
      } catch { setError('Draft could not be saved. Existing data was preserved.') }
    }
  }, [])

  useEffect(() => {
    const onPageHide = () => flushPendingPersist()
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      flushPendingPersist()
    }
  }, [flushPendingPersist])

  useEffect(() => {
    flushPendingPersist()
  }, [activeId, flushPendingPersist])

  const setDraft = useCallback((next: string | ((previous: string) => string)) => {
    const { userId: accountId, conversations: list, activeId: id } = context.current
    const type = list.find(c => c.id === id)?.type
    if (!id || !accountId || !type) return
    if (type === 'secret' && (!vault.isUnlocked() || vault.getState().accountId !== accountId)) {
      setError('Unlock the local vault to edit a secret draft.')
      return
    }
    const value = typeof next === 'function' ? next(values.current[id] ?? '') : next
    const updated = { ...values.current }
    if (value) updated[id] = value
    else delete updated[id]
    values.current = updated
    setDrafts(updated)

    pendingPersistRef.current = { accountId, id, type, value }
    if (!value) {
      flushPendingPersist()
      return
    }
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current)
    }
    persistTimerRef.current = window.setTimeout(() => {
      flushPendingPersist()
    }, 300)
  }, [flushPendingPersist])
  const secret = conversations.find(c => c.id === activeId)?.type === 'secret'
  const draft = secret && (state.status !== 'unlocked' || state.accountId !== userId) ? '' : drafts[activeId] ?? ''
  return { draft, setDraft, error }
}
