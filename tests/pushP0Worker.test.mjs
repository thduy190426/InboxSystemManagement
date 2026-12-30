import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../src/push-service-worker.js', import.meta.url), 'utf8')
  .replace(/^import .+\r?\n/gm, '')
  .replace('import.meta.env.VITE_API_URL', 'undefined')
const visible = { webPushEnabled: true, soundEnabled: true, hidePreviewOnLockScreen: false, doNotDisturb: false }
const payload = { title: 'PRIVATE_NAME', body: 'PRIVATE_BODY', icon: '/PRIVATE_ICON', badge: '/PRIVATE_BADGE', url: '/PRIVATE_URL', tag: 'PRIVATE_TAG', conversationId: 'PRIVATE_ID' }

function workerHarness({ preferences = null, entries = [], storageError = false } = {}) {
  const listeners = {}, notifications = [], requests = [], removed = [], stores = []
  const pending = new Map(entries)
  const localforage = { createInstance({ name, storeName }) {
    assert.equal(name, 'inbox_offline_db', 'worker never opens the encrypted vault DB')
    assert.ok(['auth', 'pending_messages', 'notification_prefs'].includes(storeName))
    stores.push(storeName)
    return {
      getItem: async (key) => {
        if (storeName === 'notification_prefs') {
          if (storageError) throw new Error('storage unavailable')
          return preferences
        }
        if (storeName === 'auth' && key === 'session') return { refreshToken: 'unit-token', userId: '1' }
        return null
      },
      iterate: async (visit) => { for (const [key, value] of pending) visit(value, key) },
      removeItem: async (key) => { removed.push(key); pending.delete(key) },
      setItem: async (key, value) => { pending.set(key, value) },
    }
  } }
  const self = {
    __WB_MANIFEST: [], location: { origin: 'https://app.example.com' },
    addEventListener: (type, listener) => { listeners[type] = listener },
    registration: {
      showNotification: async (title, options) => notifications.push({ title, options }),
      getNotifications: async () => [{ close() { removed.push('notification') } }],
    },
    clients: { matchAll: async () => [] }, navigator: {},
  }
  vm.runInNewContext(source, {
    self, localforage, URL, Uint8Array, Set, console,
    cleanupOutdatedCaches() {}, precacheAndRoute() {},
    fetch: async (url, options) => {
      if (String(url).endsWith('/auth/refresh')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ session: { accessToken: 'sw-access-token' }, user: { id: '1' } }),
        }
      }
      requests.push({ url, options })
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => ({ message: { id: 'server-id' } }) }
    },
  }, { filename: 'push-service-worker.js' })
  const dispatch = async (type, event = {}) => {
    const work = []
    listeners[type]({ ...event, waitUntil: (promise) => work.push(promise) })
    await Promise.all(work)
  }
  return { dispatch, notifications, requests, pending, removed, stores }
}

for (const [name, preferences] of [['unknown', null], ['hidden', { ...visible, hidePreviewOnLockScreen: true }]]) {
  test(`closed-tab worker ${name} policy hides sender, body, icons and routing details`, async () => {
    const worker = workerHarness({ preferences })
    await worker.dispatch('push', { data: { json: () => payload } })
    assert.equal(worker.notifications.length, 1)
    assert.equal(worker.notifications[0].title, 'Inbox')
    assert.equal(worker.notifications[0].options.data.url, '/')
    assert.doesNotMatch(JSON.stringify(worker.notifications), /PRIVATE_/)
    if (!preferences) assert.equal(worker.notifications[0].options.silent, true)
  })
}

test('closed-tab worker honors DND and disabled notifications without window clients', async () => {
  for (const preferences of [{ ...visible, doNotDisturb: true }, { ...visible, webPushEnabled: false }]) {
    const worker = workerHarness({ preferences })
    await worker.dispatch('push', { data: { json: () => payload } })
    assert.equal(worker.notifications.length, 0)
  }
})

test('visible device still honors silent server policy and server-enforced redaction', async () => {
  const worker = workerHarness({ preferences: { ...visible, soundEnabled: false } })
  await worker.dispatch('push', { data: { json: () => payload } })
  assert.equal(worker.notifications[0].title, payload.title)
  assert.equal(worker.notifications[0].options.silent, true)
  await worker.dispatch('push', { data: { json: () => ({ ...payload, previewHidden: true }) } })
  assert.equal(worker.notifications[1].title, 'Inbox')
})

test('unavailable worker storage fails closed for preview and sound', async () => {
  const worker = workerHarness({ storageError: true })
  await worker.dispatch('push', { data: { json: () => payload } })
  assert.doesNotMatch(JSON.stringify(worker.notifications), /PRIVATE_/)
  assert.equal(worker.notifications[0].options.silent, true)
})

test('legacy non-JSON push text cannot become a preview', async () => {
  const worker = workerHarness({ preferences: visible })
  await worker.dispatch('push', { data: { json: () => { throw new Error('not JSON') }, text: () => 'PRIVATE_BODY' } })
  assert.doesNotMatch(JSON.stringify(worker.notifications), /PRIVATE_/)
})

test('dismiss control closes existing notification even while device is DND', async () => {
  const worker = workerHarness({ preferences: { ...visible, doNotDisturb: true } })
  await worker.dispatch('push', { data: { json: () => ({ type: 'dismiss', tag: 'call:unit' }) } })
  assert.deepEqual(worker.removed, ['notification'])
  assert.equal(worker.notifications.length, 0)
})

test('worker never syncs, deletes or displays versioned secret vault envelopes', async () => {
  const normal = { conversationId: '2', userId: '1', message: { id: 'normal', text: 'regular', createdAt: '2026-01-01' } }
  const envelope = { ...normal, version: 1, ciphertext: new Uint8Array([1, 2]), message: { id: 'secret', text: 'PRIVATE_BODY' } }
  const futureEnvelope = { ...envelope, version: 99 }
  const legacySecret = { ...normal, conversationType: 'secret', message: { id: 'legacy-secret', text: 'PRIVATE_BODY' } }
  const worker = workerHarness({ entries: [['vault-1', envelope], ['vault-99', futureEnvelope], ['secret', legacySecret], ['queue', [envelope, normal]]] })
  await worker.dispatch('sync', { tag: 'sync-messages' })
  assert.equal(worker.requests.length, 1)
  assert.equal(JSON.parse(worker.requests[0].options.body).text, 'regular')
  assert.equal(worker.pending.has('vault-1'), true)
  assert.equal(worker.pending.has('vault-99'), true)
  assert.equal(worker.pending.has('secret'), true)
  assert.equal(worker.pending.get('queue').length, 1)
  assert.equal(worker.pending.get('queue')[0], envelope)
  await worker.dispatch('push', { data: { json: () => envelope } })
  assert.equal(worker.notifications.length, 0)
})

test('background subscription rotation preserves persisted per-device policy', async () => {
  const worker = workerHarness({ preferences: { ...visible, doNotDisturb: true } })
  await worker.dispatch('pushsubscriptionchange', {
    oldSubscription: { options: { applicationServerKey: new Uint8Array([1, 2]) } },
    newSubscription: { toJSON: () => ({ endpoint: 'https://push.example.com/rotated' }) },
  })
  assert.equal(worker.requests.length, 1)
  assert.equal(JSON.parse(worker.requests[0].options.body).preferences.doNotDisturb, true)
})
