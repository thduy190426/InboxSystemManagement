import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const EPOCH_KEY = 'ism_auth_epoch_v1'
const LOCK_NAME = 'fixture-origin-vault-lock'
type Session = { user: { id: string }; refreshToken: string } | null

function fixture(options: { unsupportedLocks?: boolean; requestError?: Error } = {}) {
  let session: Session = { user: { id: 'account-a' }, refreshToken: 'fixture-token-a' }
  const events: { type: string; value?: unknown; token?: string | null }[] = []
  const storage = new Map<string, string>([[EPOCH_KEY, 'epoch-old']])
  const timers = new Map<number, () => void>()
  const listeners = new Map<string, (event: any) => void>()
  const broadcasts: any[] = []
  let timerId = 0
  let guard: (() => void) | undefined
  let release: (() => void) | undefined
  const calls: { name: string; options: { signal: AbortSignal } }[] = []
  const descriptors = new Map<string, PropertyDescriptor | undefined>()
  function install(name: string, value: unknown) {
    descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })
  }
  const window = {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem(key: string, value: string) { storage.set(key, value); events.push({ type: 'storage', value: { key, value } }) },
    },
    addEventListener(name: string, handler: (event: any) => void) { listeners.set(name, handler) },
    removeEventListener(name: string, handler: (event: any) => void) {
      if (listeners.get(name) === handler) listeners.delete(name)
    },
    setTimeout(callback: () => void) { const id = ++timerId; timers.set(id, callback); return id },
    clearTimeout(id: number) { timers.delete(id) },
  }
  const locks = { request(name: string, options: { signal: AbortSignal }, apply: () => unknown) {
    calls.push({ name, options })
    events.push({ type: 'request-lock' })
    if (options.signal.aborted) return Promise.reject(new Error('Fixture lock aborted'))
    if (fixtureOptions.requestError) return Promise.reject(fixtureOptions.requestError)
    return new Promise((resolve, reject) => {
      const onAbort = () => { release = undefined; reject(new Error('Fixture lock aborted')) }
      options.signal.addEventListener('abort', onAbort, { once: true })
      release = () => {
        options.signal.removeEventListener('abort', onAbort)
        events.push({ type: 'lock-acquired' })
        try { resolve(apply()) } catch (error) { reject(error) }
      }
    })
  } }
  const fixtureOptions = options
  const vault = {
    lock(reason: string) { events.push({ type: 'vault-lock', value: reason }) },
    setAccount(accountId: string | null) {
      events.push({ type: 'vault-account', value: accountId, token: session?.refreshToken ?? null })
    },
    setSessionGuard(next: () => void) { guard = next; events.push({ type: 'vault-guard' }) },
  }
  class FakeBroadcastChannel {
    onmessage: ((event: { data: unknown }) => void) | null = null
    closed = false
    name: string
    constructor(name: string) { this.name = name; broadcasts.push(this) }
    postMessage(value: unknown) { events.push({ type: 'broadcast', value }) }
    close() { this.closed = true }
  }
  install('window', window)
  install('navigator', options.unsupportedLocks ? {} : { locks })
  install('crypto', { randomUUID: () => 'epoch-new' })
  install('BroadcastChannel', FakeBroadcastChannel)
  const source = readFileSync(new URL('../src/lib/e2ee/vaultSession.ts', import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  } }).outputText
  const dependencies: Record<string, unknown> = {
    './vault': { vault, VAULT_LOCK_NAME: LOCK_NAME },
    '../../services/storage/authStorage': { getStoredAuthSession: () => session },
  }
  const module = { exports: {} as any }
  try {
    new Function('require', 'exports', 'module', compiled)((name: string) => {
      if (!(name in dependencies)) throw new Error(`Unexpected fixture dependency: ${name}`)
      return dependencies[name]
    }, module.exports, module)
  } catch (error) {
    restore()
    throw error
  }
  function restore() {
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else Reflect.deleteProperty(globalThis, name)
    }
  }
  return {
    api: module.exports, events, storage, timers, listeners, broadcasts, calls, restore,
    get session() { return session },
    setSession(value: Session) { session = value; events.push({ type: 'credential-change', value: value?.user.id }) },
    checkGuard() { assert.ok(guard); guard() },
    releaseLock() { assert.ok(release, 'Fixture must have a waiting origin lock'); const callback = release; release = undefined; callback() },
    timeout() { assert.equal(timers.size, 1); for (const callback of [...timers.values()]) callback() },
  }
}

describe('vault session boundary with in-process browser fixtures', () => {
  it('locks before credential changes, waits for origin ownership and updates epoch before callback', async () => {
    const f = fixture()
    try {
      f.api.bindVaultSession('account-a')
      const dispose = f.api.initializeVaultSessionBoundary()
      f.events.length = 0
      let callbackCalled = false
      const transition = f.api.withVaultAccountTransition(() => {
        callbackCalled = true
        assert.equal(f.storage.get(EPOCH_KEY), 'epoch-new')
        assert.equal(f.events.find((event) => event.type === 'vault-account')?.value, null)
        assert.equal(f.session?.refreshToken, 'fixture-token-a')
        f.setSession({ user: { id: 'account-b' }, refreshToken: 'fixture-token-b' })
        return 'changed'
      })
      assert.equal(callbackCalled, false)
      assert.equal(f.session?.user.id, 'account-a')
      assert.equal(f.storage.get(EPOCH_KEY), 'epoch-old')
      assert.equal(f.calls.length, 1)
      assert.equal(f.calls[0].name, LOCK_NAME)
      assert.deepEqual(f.events.map((event) => event.type), ['vault-lock', 'broadcast', 'request-lock'])
      assert.deepEqual(f.events[1].value, { type: 'lock' })
      f.releaseLock()
      assert.equal(await transition, 'changed')
      assert.equal(callbackCalled, true)
      assert.equal(f.session?.user.id, 'account-b')
      assert.equal(f.timers.size, 0)
      const credentialIndex = f.events.findIndex((event) => event.type === 'credential-change')
      assert.ok(f.events.findIndex((event) => event.type === 'lock-acquired') < credentialIndex)
      assert.ok(f.events.findIndex((event) => event.type === 'storage') < credentialIndex)
      const accountEvents = f.events.filter((event) => event.type === 'vault-account')
      assert.deepEqual(accountEvents.map((event) => event.value), [null, 'account-b'])
      assert.equal(accountEvents[0].token, 'fixture-token-a')
      assert.doesNotThrow(() => f.checkGuard())
      // Tokens are read for the in-RAM guard only, never passed to vault/storage/broadcast APIs.
      const persistedOrPassed = f.events.filter((event) => ['storage', 'broadcast', 'vault-account'].includes(event.type))
        .map(({ type, value }) => ({ type, value }))
      assert.equal(JSON.stringify(persistedOrPassed).includes('fixture-token'), false)
      dispose()
      assert.equal(f.broadcasts[0].closed, true)
      assert.equal(f.listeners.size, 0)
    } finally { f.restore() }
  })
  it('aborts timed-out lock acquisition without running credential mutation or changing epoch', async () => {
    const f = fixture()
    try {
      let changed = false
      const transition = f.api.withVaultAccountTransition(() => { changed = true; f.setSession(null) })
      const rejection = assert.rejects(transition, /Fixture lock aborted/)
      f.timeout()
      await rejection
      assert.equal(changed, false)
      assert.equal(f.session?.user.id, 'account-a')
      assert.equal(f.storage.get(EPOCH_KEY), 'epoch-old')
      assert.equal(f.timers.size, 0)
      assert.equal(f.calls[0].options.signal.aborted, true)
      assert.equal(f.events.some((event) => event.type === 'vault-account'), false)
    } finally { f.restore() }
  })
  it('propagates lock request failures without changing credentials', async () => {
    const f = fixture({ requestError: new Error('Fixture lock unavailable') })
    try {
      let changed = false
      await assert.rejects(f.api.withVaultAccountTransition(() => { changed = true }), /Fixture lock unavailable/)
      assert.equal(changed, false)
      assert.equal(f.session?.refreshToken, 'fixture-token-a')
      assert.equal(f.storage.get(EPOCH_KEY), 'epoch-old')
      assert.equal(f.timers.size, 0)
    } finally { f.restore() }
  })
  it('fails account binding when the requested account differs from the active credential', () => {
    const f = fixture()
    try {
      assert.throws(() => f.api.bindVaultSession('account-b'), /Account session is not active/)
      assert.deepEqual(f.events.map(({ type, value }) => ({ type, value })), [{ type: 'vault-account', value: null }])
    } finally { f.restore() }
  })
  for (const boundary of ['account', 'same-account-token', 'epoch'] as const) {
    it(`rejects capture and the bound guard after ${boundary} changes`, () => {
      const f = fixture()
      try {
        f.api.bindVaultSession('account-a')
        const captured = f.api.captureAuthSnapshot()
        assert.equal(captured.accountId, 'account-a')
        if (boundary === 'account') f.setSession({ user: { id: 'account-b' }, refreshToken: 'fixture-token-a' })
        if (boundary === 'same-account-token') f.setSession({ user: { id: 'account-a' }, refreshToken: 'fixture-token-b' })
        if (boundary === 'epoch') f.storage.set(EPOCH_KEY, 'epoch-other-tab')
        assert.throws(() => f.api.captureAuthSnapshot(), /Session changed/)
        assert.throws(() => f.checkGuard(), /Session changed/)
        assert.equal(f.events.filter((event) => event.type === 'vault-lock' && event.value === 'session-changed').length, 2)
      } finally { f.restore() }
    })
  }
  for (const boundary of ['account', 'same-account-token', 'epoch'] as const) {
    it(`locks the previous context before rebinding after ${boundary} changes`, () => {
      const f = fixture()
      try {
        f.api.bindVaultSession('account-a')
        f.events.length = 0
        if (boundary === 'account') f.setSession({ user: { id: 'account-b' }, refreshToken: 'fixture-token-a' })
        if (boundary === 'same-account-token') f.setSession({ user: { id: 'account-a' }, refreshToken: 'fixture-token-b' })
        if (boundary === 'epoch') f.storage.set(EPOCH_KEY, 'epoch-other-tab')
        f.api.bindVaultSession(boundary === 'account' ? 'account-b' : 'account-a')
        const reboundLock = f.events.findIndex((event) => event.type === 'vault-lock' && event.value === 'session-rebound')
        const reboundAccount = f.events.findIndex((event) => event.type === 'vault-account')
        assert.ok(reboundLock >= 0, 'Changed binding must lock previous unlocked context')
        assert.ok(reboundLock < reboundAccount, 'Lock must occur before accepting replacement binding')
        assert.doesNotThrow(() => f.checkGuard())
      } finally { f.restore() }
    })
  }
  it('does not invalidate an unchanged binding', () => {
    const f = fixture()
    try {
      f.api.bindVaultSession('account-a')
      f.events.length = 0
      f.api.bindVaultSession('account-a')
      assert.equal(f.events.some((event) => event.type === 'vault-lock'), false)
      assert.doesNotThrow(() => f.checkGuard())
    } finally { f.restore() }
  })
  it('locks and rejects a previously captured snapshot after asynchronous work changes the session', async () => {
    const f = fixture()
    try {
      f.api.bindVaultSession('account-a')
      const captured = f.api.captureAuthSnapshot()
      await Promise.resolve()
      f.setSession(null)
      assert.throws(() => f.api.assertAuthSnapshot(captured), /Session changed/)
      assert.deepEqual(f.events.at(-1), { type: 'vault-lock', value: 'session-changed' })
    } finally { f.restore() }
  })
  it('locks on lifecycle notifications without broadcasting credentials or plaintext', () => {
    const f = fixture()
    try {
      const dispose = f.api.initializeVaultSessionBoundary()
      f.broadcasts[0].onmessage({ data: { type: 'lock' } })
      const storageHandler = f.listeners.get('storage')!
      storageHandler({ key: 'refresh_token' })
      storageHandler({ key: EPOCH_KEY })
      storageHandler({ key: 'unrelated' })
      assert.deepEqual(f.events, [
        { type: 'vault-lock', value: 'other-tab' },
        { type: 'vault-lock', value: 'session-changed' },
        { type: 'vault-lock', value: 'session-changed' },
      ])
      dispose()
    } finally { f.restore() }
  })
  it('allows normal account transition without Web Locks while leaving secret support to core', async () => {
    const f = fixture({ unsupportedLocks: true })
    try {
      const result = await f.api.withVaultAccountTransition(() => {
        assert.equal(f.storage.get(EPOCH_KEY), 'epoch-new')
        f.setSession({ user: { id: 'account-b' }, refreshToken: 'fixture-token-b' })
        return 'normal-login'
      })
      assert.equal(result, 'normal-login')
      assert.equal(f.session?.user.id, 'account-b')
      assert.equal(f.calls.length, 0)
      assert.equal(f.timers.size, 0)
      assert.doesNotThrow(() => f.checkGuard())
    } finally { f.restore() }
  })
})
