import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

function loadTs(relativePath, imports, globals = {}) {
  const source = fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8').replaceAll('import.meta.env.DEV', 'false')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const module = { exports: {} }
  vm.runInNewContext(code, {
    module, exports: module.exports, Uint8Array, ...globals,
    require(name) {
      if (Object.hasOwn(imports, name)) return imports[name]
      throw new Error(`Unmocked import: ${name}`)
    },
  })
  return module.exports
}
const visible = { webPushEnabled: true, soundEnabled: true, hidePreviewOnLockScreen: false, doNotDisturb: false }

function browserHarness(preferences = visible, options = {}) {
  const requests = [], policies = [], notifications = []
  let token = 'unit-token'
  const subscription = { toJSON: () => ({ endpoint: 'https://push.example.com/unit' }) }
  const registration = { pushManager: { getSubscription: async () => subscription } }
  function Notification(title, payload) { notifications.push({ title, payload }) }
  Notification.permission = 'granted'
  const window = { Notification, PushManager() {}, atob: (value) => Buffer.from(value, 'base64').toString('binary') }
  const navigator = { serviceWorker: {
    register: async () => {
      if (options.switchAccount) token = 'other-token'
      return registration
    },
    getRegistration: async () => registration,
  } }
  const browser = loadTs('../src/services/core/browserNotifications.ts', {
    '../api/apiClient': { requestJson: async (url, init) => {
      requests.push({ url, init })
      if (init?.method === 'POST') await options.onPost?.(init)
      if (options.serverError && init?.method === 'POST') throw new Error('sync failed')
      return { enabled: true, publicKey: 'AQID' }
    } },
    '../storage/authStorage': { getStoredRefreshToken: () => token },
    '../storage/notificationPrefs': {
      getNotificationPrefs: () => preferences,
      persistWorkerNotificationPrefs: async (prefs) => {
        policies.push(prefs)
        if (options.switchOnPersist) token = 'other-token'
      },
    },
  }, { window, navigator, Notification })
  return { browser, requests, policies, notifications }
}

test('browser registration transmits the actual device policy with the subscription', async () => {
  const prefs = { ...visible, doNotDisturb: true, soundEnabled: false, hidePreviewOnLockScreen: true }
  const { browser, requests, policies } = browserHarness(prefs)
  const result = await browser.registerWebPushSubscription()
  assert.equal(result.enabled, true)
  const post = requests.find((r) => r.init?.method === 'POST')
  assert.deepEqual(JSON.parse(post.init.body).preferences, prefs)
  assert.equal(policies[0], prefs)
})

test('settings policy synchronization updates an existing subscription without requesting permission', async () => {
  const { browser, requests, policies } = browserHarness()
  await browser.syncWebPushPreferences({ ...visible, doNotDisturb: true })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].init.method, 'POST')
  assert.equal(JSON.parse(requests[0].init.body).preferences.doNotDisturb, true)
  assert.equal(policies[0].doNotDisturb, true)
})

test('policy synchronization reports backend failure rather than fake success', async () => {
  const { browser } = browserHarness(visible, { serverError: true })
  await assert.rejects(browser.syncWebPushPreferences(), /sync failed/)
})

test('account change during worker registration cannot bind subscription to the new account', async () => {
  const { browser, requests, policies } = browserHarness(visible, { switchAccount: true })
  await assert.rejects(browser.registerWebPushSubscription(), /Phiên đăng nhập đã thay đổi/)
  assert.equal(requests.filter((r) => r.init?.method === 'POST').length, 0)
  assert.equal(policies.length, 0)
})

test('rapid policy changes serialize backend writes so an older response cannot win', async () => {
  let release, started
  const firstStarted = new Promise((resolve) => { started = resolve })
  const gate = new Promise((resolve) => { release = resolve })
  let posts = 0
  const { browser, requests } = browserHarness(visible, { onPost: async () => {
    if (++posts === 1) { started(); await gate }
  } })
  const first = browser.syncWebPushPreferences({ ...visible, doNotDisturb: true })
  const second = browser.syncWebPushPreferences({ ...visible, doNotDisturb: false })
  await firstStarted
  assert.equal(requests.length, 1)
  release()
  await Promise.all([first, second])
  assert.deepEqual(requests.map((r) => JSON.parse(r.init.body).preferences.doNotDisturb), [true, false])
})

test('account switch during policy persistence prevents a backend update', async () => {
  const { browser, requests } = browserHarness(visible, { switchOnPersist: true })
  await assert.rejects(browser.syncWebPushPreferences(), /Phiên đăng nhập đã thay đổi/)
  assert.equal(requests.length, 0)
})

test('foreground notification fallback also hides title and honors device DND/silent', () => {
  const hidden = browserHarness({ ...visible, soundEnabled: false, hidePreviewOnLockScreen: true })
  hidden.browser.showBrowserNotification('PRIVATE_NAME', { body: 'PRIVATE_BODY' })
  assert.equal(hidden.notifications[0].title, 'Inbox')
  assert.equal(hidden.notifications[0].payload.silent, true)
  assert.doesNotMatch(JSON.stringify(hidden.notifications), /PRIVATE_/)
  const dnd = browserHarness({ ...visible, doNotDisturb: true })
  dnd.browser.showBrowserNotification('PRIVATE_NAME')
  assert.equal(dnd.notifications.length, 0)
})

test('preference defaults are private and worker storage contains only policy fields', async () => {
  const persisted = []
  let stored = null
  const prefs = loadTs('../src/services/storage/notificationPrefs.ts', {
    localforage: { createInstance: (config) => {
      assert.equal(config.name, 'inbox_offline_db')
      assert.equal(config.storeName, 'notification_prefs')
      return { setItem: async (key, value) => persisted.push({ key, value }) }
    } },
  }, { localStorage: { getItem: () => stored } })
  assert.equal(prefs.getNotificationPrefs().hidePreviewOnLockScreen, true)
  stored = '{broken'
  assert.equal(prefs.getNotificationPrefs().hidePreviewOnLockScreen, true)
  stored = 'null'
  assert.equal(prefs.getNotificationPrefs().hidePreviewOnLockScreen, true)
  stored = JSON.stringify({ ...visible, extra: 'do not persist' })
  assert.equal(prefs.getNotificationPrefs().hidePreviewOnLockScreen, false)
  await prefs.persistWorkerNotificationPrefs({ ...visible, extra: 'do not persist' })
  assert.deepEqual(Object.keys(persisted[0].value).sort(), Object.keys(visible).sort())
  assert.equal(persisted[0].key, 'device')
})
