import { vault, VAULT_LOCK_NAME } from './vault'
import { getStoredAuthSession } from '../../services/storage/authStorage'

const EPOCH_KEY = 'ism_auth_epoch_v1'
const CHANNEL = 'ism-e2ee-lifecycle-v1'
export type AuthSnapshot = { accountId: string | null; token: string | null; epoch: string }
let bound: AuthSnapshot | null = null
let channel: BroadcastChannel | null = null

function current(): AuthSnapshot {
  const session = getStoredAuthSession()
  return {
    accountId: session ? String(session.user.id) : null,
    token: session?.refreshToken ?? null,
    epoch: window.localStorage.getItem(EPOCH_KEY) ?? '',
  }
}
export function assertAuthSnapshot(snapshot: AuthSnapshot) {
  const active = current()
  if (active.accountId !== snapshot.accountId || active.token !== snapshot.token || active.epoch !== snapshot.epoch) {
    vault.lock('session-changed')
    throw new Error('Session changed; retry from the active account.')
  }
}
export function captureAuthSnapshot(): AuthSnapshot {
  const snapshot = current()
  if (bound) assertAuthSnapshot(bound)
  return snapshot
}
export function bindVaultSession(accountId: string | null) {
  const snapshot = current()
  if (snapshot.accountId !== accountId) {
    vault.setAccount(null)
    throw new Error('Account session is not active.')
  }
  if (bound && (bound.accountId !== snapshot.accountId || bound.token !== snapshot.token || bound.epoch !== snapshot.epoch)) {
    vault.lock('session-rebound')
  }
  bound = snapshot
  vault.setAccount(accountId)
  vault.setSessionGuard(() => {
    if (!bound || !bound.accountId) throw new Error('An active account is required.')
    assertAuthSnapshot(bound)
  })
}
export function initializeVaultSessionBoundary() {
  if (typeof window === 'undefined') return () => undefined
  if (typeof BroadcastChannel !== 'undefined' && !channel) {
    channel = new BroadcastChannel(CHANNEL)
    channel.onmessage = (event) => {
      if (event.data?.type === 'lock') vault.lock('other-tab')
    }
  }
  const onStorage = (event: StorageEvent) => {
    if ([EPOCH_KEY, 'refresh_token', 'auth_user', 'refresh_token_expires_at'].includes(event.key ?? '')) {
      vault.lock('session-changed')
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener('storage', onStorage)
    channel?.close()
    channel = null
  }
}

/** Revocation invalidates work synchronously before any shared credential is removed. */
export function invalidateVaultSessionBoundary() {
  vault.setAccount(null)
  bound = null
  window.localStorage.setItem(EPOCH_KEY, crypto.randomUUID())
  channel?.postMessage({ type: 'lock' })
}

/** The origin-wide owner lock is the barrier, not the asynchronous tab notification. */
export async function withVaultAccountTransition<T>(change: () => T): Promise<T> {
  vault.lock('account-transition')
  channel?.postMessage({ type: 'lock' })
  const apply = () => {
    vault.setAccount(null)
    bound = null
    // Change epoch BEFORE touching the shared credential so stale work cannot commit.
    window.localStorage.setItem(EPOCH_KEY, crypto.randomUUID())
    const result = change()
    const active = current()
    bindVaultSession(active.accountId)
    return result
  }
  if (!navigator.locks?.request) return apply() // Core refuses secret work without Web Locks.
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 10_000)
  try {
    return await navigator.locks.request(VAULT_LOCK_NAME, { signal: controller.signal }, apply)
  } finally {
    window.clearTimeout(timer)
  }
}
