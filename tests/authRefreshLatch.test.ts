import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, it } from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)

function loadApiClientWithFetch(fetchImpl: typeof fetch) {
  let token: string | null = 'stale-token'
  let tokenGeneration = 1

  const fakeStorage = {
    getAccessToken: () => token,
    getAuthTokenGeneration: () => tokenGeneration,
    isAccessTokenExpiringSoon: () => !token,
    isCurrentSessionRemembered: () => true,
    setInMemoryAccessToken: (next: string | null) => {
      if (next && next !== token) tokenGeneration += 1
      token = next
    },
    storeAuthSession: (data: { session?: { accessToken?: string } }) => {
      const next = data?.session?.accessToken ?? null
      if (next && next !== token) tokenGeneration += 1
      token = next
    },
    clearStoredAuthSession: () => {
      token = null
    },
  }

  const dependencies: Record<string, unknown> = {
    '../storage/authStorage': fakeStorage,
    '../realtime/realtime': { disconnectRealtimeSocket: () => {} },
    '../realtime/realtimeDisconnect': { invokeRealtimeDisconnect: () => {} },
    '../../i18n': { default: { t: (k: string) => k } },
    '../../lib/e2ee/vaultSession': {
      captureAuthSnapshot: () => ({ accountId: '1', epoch: 1 }),
      assertAuthSnapshot: () => {},
      invalidateVaultSessionBoundary: () => {},
    },
    '../../utils/localizeServerMessage': {
      localizeFieldErrors: (e: unknown) => e,
      localizeServerMessage: (m: string) => m,
    },
  }

  const rawSource = readFileSync(new URL('../src/services/api/apiClient.ts', import.meta.url), 'utf8')
    .replaceAll('import.meta.env.VITE_API_URL', 'undefined')
    .replaceAll('import.meta.env.DEV', 'true')
  const code = ts.transpileModule(rawSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  }).outputText

  const mod = { exports: {} as Record<string, any> }
  const prevFetch = globalThis.fetch
  const prevWindow = (globalThis as any).window
  ;(globalThis as any).window = {
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  }
  globalThis.fetch = fetchImpl

  try {
    new Function('require', 'exports', 'module', code)(
      (id: string) => (id in dependencies ? dependencies[id] : require(id)),
      mod.exports,
      mod,
    )
  } finally {
    globalThis.fetch = prevFetch
    ;(globalThis as any).window = prevWindow
  }

  const runWithMocks = async <T>(fn: () => Promise<T>): Promise<T> => {
    const savedFetch = globalThis.fetch
    const savedWindow = (globalThis as any).window
    globalThis.fetch = fetchImpl
    ;(globalThis as any).window = {
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    }
    try {
      return await fn()
    } finally {
      globalThis.fetch = savedFetch
      ;(globalThis as any).window = savedWindow
    }
  }

  return { api: mod.exports, fakeStorage, runWithMocks }
}

describe('apiClient refresh failure cooldown', () => {
  it('deduplicates concurrent refreshes, suppresses repeat 401 storms, and resets on new login token', async () => {
    let refreshCalls = 0
    let mode: 'fail401' | 'fail503' | 'ok' = 'fail401'

    const { api, fakeStorage, runWithMocks } = loadApiClientWithFetch(async () => {
      refreshCalls += 1
      await new Promise((r) => setTimeout(r, 10))
      if (mode === 'fail401') {
        return new Response(JSON.stringify({ code: 'SESSION_EXPIRED' }), { status: 401 })
      }
      if (mode === 'fail503') {
        return new Response(JSON.stringify({ code: 'UNAVAILABLE' }), { status: 503 })
      }
      return new Response(
        JSON.stringify({
          user: { id: '1' },
          session: { accessToken: 'fresh-token', expiresAt: '2099-01-01T00:00:00.000Z' },
        }),
        { status: 200 },
      )
    })

    await runWithMocks(async () => {
      // 1) Concurrent calls deduplicate to 1 HTTP request.
      const [a, b] = await Promise.all([api.refreshAccessToken(true), api.refreshAccessToken(true)])
      assert.equal(a, null)
      assert.equal(b, null)
      assert.equal(refreshCalls, 1)

      // 2) Sequential follow-ups after 401 stay blocked by cooldown (0 extra HTTP 401s).
      const c = await api.refreshAccessToken(true)
      const d = await api.ensureAccessToken()
      assert.equal(c, null)
      assert.equal(d, null)
      assert.equal(refreshCalls, 1)

      // 3) Storing a new login token increments authTokenGeneration and lifts the latch immediately.
      fakeStorage.setInMemoryAccessToken('relogin-token')
      mode = 'ok'
      const refreshed = await api.refreshAccessToken(true)
      assert.equal(refreshed, 'fresh-token')
      assert.equal(refreshCalls, 2)

      // 4) Transient 503 does not trigger the 401/403 cooldown latch.
      mode = 'fail503'
      assert.equal(await api.refreshAccessToken(true), null)
      assert.equal(refreshCalls, 3)
      mode = 'ok'
      assert.equal(await api.refreshAccessToken(true), 'fresh-token')
      assert.equal(refreshCalls, 4)
    })
  })

  it('discards stale refresh responses if auth generation changes during logout/re-login', async () => {
    let resolveRefresh!: (value: Response) => void
    const { api, fakeStorage, runWithMocks } = loadApiClientWithFetch(async () => {
      return await new Promise<Response>((resolve) => {
        resolveRefresh = resolve
      })
    })

    await runWithMocks(async () => {
      const pending = api.refreshAccessToken(true)
      fakeStorage.clearStoredAuthSession()
      // Simulate authStorage bumping generation even when clearing to null
      fakeStorage.setInMemoryAccessToken('next-user-token')
      resolveRefresh(
        new Response(
          JSON.stringify({
            user: { id: 'old-user' },
            session: { accessToken: 'old-user-refreshed', expiresAt: '2099-01-01T00:00:00.000Z' },
          }),
          { status: 200 },
        ),
      )
      const result = await pending
      assert.equal(result, null)
      assert.equal(fakeStorage.getAccessToken(), 'next-user-token')
    })
  })

  it('overrides caller-supplied Authorization header with refreshed token on 401 retry', async () => {
    const seenAuthHeaders: Array<string | null> = []
    let callCount = 0
    const { api, runWithMocks } = loadApiClientWithFetch(async (input, init) => {
      const url = String(input)
      callCount += 1
      if (url.includes('/auth/refresh')) {
        return new Response(
          JSON.stringify({
            user: { id: '1' },
            session: { accessToken: 'brand-new-token', expiresAt: '2099-01-01T00:00:00.000Z' },
          }),
          { status: 200 },
        )
      }
      const headers = new Headers(init?.headers)
      seenAuthHeaders.push(headers.get('Authorization'))
      if (seenAuthHeaders.length === 1) {
        return new Response(JSON.stringify({ code: 'TOKEN_EXPIRED' }), { status: 401 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })

    await runWithMocks(async () => {
      const res = await api.apiFetch('/protected', {
        headers: { Authorization: 'Bearer caller-stale-token' },
      })
      assert.deepEqual(await res.json(), { ok: true })
      assert.deepEqual(seenAuthHeaders, ['Bearer caller-stale-token', 'Bearer brand-new-token'])
      assert.equal(callCount, 3)
    })
  })
})
