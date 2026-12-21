import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { EncryptedVault } from '../src/lib/e2ee/vault.ts'

const require = createRequire(import.meta.url)
const signal = require('@privacyresearch/libsignal-protocol-typescript')
Object.assign(globalThis, { window: globalThis })

// Execute the production TS through the installed compiler so browser-only imports
// can be replaced at their boundary without needing another test runner.
function load(name: string, dependencies: Record<string, unknown>) {
  const source = readFileSync(new URL(`../src/lib/e2ee/${name}.ts`, import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 } }).outputText
  const module = { exports: {} as any }
  new Function('require', 'exports', 'module', code)((id: string) => id in dependencies ? dependencies[id] : require(id), module.exports, module)
  return module.exports
}

function fakeVault(accountId: string) {
  let epoch = 1
  let unlocked = true
  let records = new Map<string, unknown>()
  const listeners = new Set<() => void>()
  const id = (type: string, key: string) => JSON.stringify([type, key])
  const assertCurrent = (s: any) => {
    if (!unlocked || s.accountId !== accountId || s.epoch !== epoch) throw new Error('LOCKED_OR_STALE')
  }
  const access = (data: Map<string, unknown>) => ({
    async get(type: string, key: string) { return structuredClone(data.get(id(type, key))) },
    async list(type: string) { return [...data].filter(([key]) => JSON.parse(key)[0] === type).map(([key, value]) => ({ key: JSON.parse(key)[1], value: structuredClone(value) })) },
    set(type: string, key: string, value: unknown) { data.set(id(type, key), structuredClone(value)) },
    remove(type: string, key: string) { data.delete(id(type, key)) },
  })
  const vault = {
    failCommit: false,
    beforeCommit: undefined as undefined | (() => void),
    snapshot() { const s = { accountId, epoch }; assertCurrent(s); return s },
    assertSnapshot: assertCurrent,
    isUnlocked: () => unlocked,
    subscribe(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn) },
    setAccount(next: string | null) { if (next !== accountId) this.lock() },
    lock() { unlocked = false; epoch++; for (const fn of listeners) fn() },
    unlock() { unlocked = true; epoch++; for (const fn of listeners) fn() },
    async get(type: string, key: string) { this.snapshot(); return access(records).get(type, key) },
    async list(type: string) { this.snapshot(); return access(records).list(type) },
    async set(type: string, key: string, value: unknown) { return this.transaction(async (tx: any) => tx.set(type, key, value)) },
    async remove(type: string, key: string) { return this.transaction(async (tx: any) => tx.remove(type, key)) },
    async transaction<T>(operation: (tx: any) => Promise<T>): Promise<T> {
      const snapshot = this.snapshot()
      const pending = structuredClone(records)
      const result = await operation(access(pending))
      this.beforeCommit?.()
      assertCurrent(snapshot)
      if (this.failCommit) throw new Error('QUOTA')
      records = pending
      return result
    },
  }
  return vault
}

function modules(vault: ReturnType<typeof fakeVault>, requestJson = async (_path: string): Promise<any> => { throw new Error('Unexpected network request') }) {
  const storeModule = load('SignalProtocolStore', { './vault': { vault } })
  const keyManager = { getStore: async () => new storeModule.IndexedDBSignalProtocolStore(vault.snapshot().accountId) }
  const engine = load('E2EEEngine', { './KeyManager': { keyManager }, './SignalProtocolStore': storeModule, '../../services/api/apiClient': { requestJson } }).e2eeEngine
  return { storeModule, engine, store: () => keyManager.getStore() }
}

async function identity(store: any, registration: number) {
  const pair = await signal.KeyHelper.generateIdentityKeyPair()
  const signed = await signal.KeyHelper.generateSignedPreKey(pair, 1)
  const pre = await signal.KeyHelper.generatePreKey(1)
  await store.atomic(async (s: any) => {
    await s.putIdentityKeyPair(pair)
    await s.putLocalRegistrationId(registration)
    await s.storeSignedPreKey(1, signed.keyPair)
    await s.storePreKey(1, pre.keyPair)
  })
  const b64 = (b: ArrayBuffer) => Buffer.from(b).toString('base64')
  return { identityKey: b64(pair.pubKey), registrationId: registration, signedPreKey: { keyId: 1, publicKey: b64(signed.keyPair.pubKey), signature: b64(signed.signature) }, preKey: { keyId: 1, publicKey: b64(pre.keyPair.pubKey) } }
}

async function peers() {
  const aliceVault = fakeVault('alice')
  const bobVault = fakeVault('bob')
  let bobBundle: any
  const alice = modules(aliceVault, async () => bobBundle)
  const bob = modules(bobVault)
  await identity(await alice.store(), 101)
  bobBundle = await identity(await bob.store(), 102)
  return { aliceVault, bobVault, alice, bob }
}

test('Signal adapter preserves binary keys and exact peer session boundaries', async () => {
  const vault = fakeVault('alice')
  const { store } = modules(vault)
  const s = await store()
  const pair = { pubKey: new Uint8Array([0, 255, 7]).buffer, privKey: new Uint8Array([8, 0, 9]).buffer }
  await s.putIdentityKeyPair(pair)
  assert.deepEqual(await s.getIdentityKeyPair(), pair)
  await s.storeSession('7.1', 'session-seven')
  await s.storeSession('70.1', 'session-seventy')
  await s.removeAllSessions('7')
  assert.equal(await s.loadSession('7.1'), undefined)
  assert.equal(await s.loadSession('70.1'), 'session-seventy')
  vault.lock()
  await assert.rejects(s.getIdentityKeyPair(), /LOCKED_OR_STALE/)
  vault.unlock()
  await assert.rejects(s.getIdentityKeyPair(), /LOCKED_OR_STALE/)
})

test('real Signal send commits ratchet and stable encrypted-outbox payload together', async () => {
  const { aliceVault, alice, bob } = await peers()
  aliceVault.failCommit = true
  await assert.rejects(alice.engine.encryptMessage('bob', 'synthetic secret', { clientMessageId: 'operation-1', conversationId: 'chat', outbox: { parentMessageId: 'reply-id' } }), /QUOTA/)
  assert.equal(await aliceVault.get('outbox', 'operation-1'), undefined)
  assert.equal(await (await alice.store()).loadSession('bob.1'), undefined)
  aliceVault.failCommit = false
  const cipher = await alice.engine.encryptMessage('bob', 'synthetic secret', { clientMessageId: 'operation-1', conversationId: 'chat', outbox: { parentMessageId: 'reply-id' } })
  const ratchet = await (await alice.store()).loadSession('bob.1')
  const retry = await alice.engine.encryptMessage('bob', 'synthetic secret', { clientMessageId: 'operation-1', conversationId: 'chat' })
  assert.equal(retry.body, cipher.body)
  assert.deepEqual(await (await alice.store()).loadSession('bob.1'), ratchet)
  const record: any = await aliceVault.get('outbox', 'operation-1')
  assert.equal(record.parentMessageId, 'reply-id')
  assert.equal(record.ciphertext, cipher.body)
  assert.equal(await bob.engine.decryptMessage('alice', cipher.type, cipher.body, 'server-1'), 'synthetic secret')
  await assert.rejects(alice.engine.encryptMessage('bob', 'changed content', 'operation-1'), /conflict/)
})

test('real Signal receive quota failure does not consume a prekey or advance ratchet, replay uses durable receipt', async () => {
  const { alice, bob, bobVault } = await peers()
  const cipher = await alice.engine.encryptMessage('bob', 'receive fixture', 'operation-2')
  bobVault.failCommit = true
  await assert.rejects(bob.engine.decryptMessage('alice', cipher.type, cipher.body, 'server-2'), /QUOTA/)
  assert.notEqual(await (await bob.store()).loadPreKey(1), undefined)
  assert.equal(await (await bob.store()).loadSession('alice.1'), undefined)
  bobVault.failCommit = false
  assert.equal(await bob.engine.decryptMessage('alice', cipher.type, cipher.body, 'server-2'), 'receive fixture')
  const ratchet = await (await bob.store()).loadSession('alice.1')
  assert.equal(await bob.engine.decryptMessage('alice', cipher.type, cipher.body, 'server-2'), 'receive fixture')
  assert.deepEqual(await (await bob.store()).loadSession('alice.1'), ratchet)
  assert.equal(await bobVault.get('plaintext', 'server-2'), 'receive fixture')
  // Reload the application modules while preserving only durable records.
  const reloaded = modules(bobVault)
  assert.equal(await reloaded.engine.decryptMessage('alice', cipher.type, cipher.body, 'server-2'), 'receive fixture')
  const next = await alice.engine.encryptMessage('bob', 'continued ratchet', 'operation-3')
  assert.equal(await reloaded.engine.decryptMessage('alice', next.type, next.body, 'server-3'), 'continued ratchet')
})

test('locking during a Signal operation rejects completion and leaves durable state unchanged', async () => {
  const { aliceVault, alice } = await peers()
  aliceVault.beforeCommit = () => aliceVault.lock()
  await assert.rejects(alice.engine.encryptMessage('bob', 'never committed', 'operation-lock'), /LOCKED_OR_STALE/)
  aliceVault.beforeCommit = undefined
  aliceVault.unlock()
  assert.equal(await aliceVault.get('outbox', 'operation-lock'), undefined)
  assert.equal(await (await alice.store()).loadSession('bob.1'), undefined)
})

test('plaintext RAM cache is exposed only after durable commit and invalidated on lock', async () => {
  const vault = fakeVault('alice')
  const cache = load('e2eePlaintextCache', { './vault': { vault } })
  vault.failCommit = true
  await assert.rejects(cache.saveE2eePlaintext('alice', 'one', 'cache fixture'), /QUOTA/)
  assert.equal(cache.getCachedE2eePlaintextSync('alice', 'one'), undefined)
  vault.failCommit = false
  await cache.saveE2eePlaintext('alice', 'one', 'cache fixture')
  assert.equal(cache.getCachedE2eePlaintextSync('alice', 'one'), 'cache fixture')
  vault.lock()
  assert.equal(cache.getCachedE2eePlaintextSync('alice', 'one'), undefined)
  await assert.rejects(cache.getCachedE2eePlaintext('alice', 'one'), /LOCKED_OR_STALE/)
  vault.unlock()
  assert.equal(cache.getCachedE2eePlaintextSync('alice', 'one'), undefined)
  assert.equal(await cache.getCachedE2eePlaintext('alice', 'one'), 'cache fixture')
  await assert.rejects(cache.getCachedE2eePlaintext('bob', 'one'), /account mismatch/)
})

test('KeyManager blocks legacy or incomplete identities instead of silently replacing keys', async () => {
  for (const partial of [false, true]) {
    const vault = fakeVault('alice')
    const { storeModule } = modules(vault)
    if (partial) await vault.set('signal', 'registrationId', 123)
    let generated = 0
    const { keyManager } = load('KeyManager', {
      './vault': { vault: { ...vault, onSessionReset: () => () => {} } }, './SignalProtocolStore': storeModule,
      './legacyVaultMigration': { hasLegacySignalRecords: async () => true },
      '../../services/api/apiClient': { requestJson: async () => { throw new Error('No network allowed') } },
      '@privacyresearch/libsignal-protocol-typescript': { KeyHelper: { generateRegistrationId: () => { generated++; return 1 } } },
    })
    keyManager.setActiveUser('alice')
    await assert.rejects(keyManager.initializeKeysIfNeeded(), partial ? /Incomplete Signal identity/ : /Legacy Signal records/)
    assert.equal(generated, 0)
    assert.equal(await vault.get('signal', 'identityKey'), undefined)
  }
})

function encryptedMemoryStorage() {
  let savedHeader: any
  const records = new Map<string, any>()
  let failed = false
  return {
    records,
    setFailure(value: boolean) { failed = value },
    storage: {
      async header(_accountId: string) { return structuredClone(savedHeader) },
      async read(accountId: string, type: string, key: string) { return structuredClone(records.get(JSON.stringify([accountId, type, key]))) },
      async records(accountId: string, type: string) { return [...records.values()].filter((record) => record.accountId === accountId && record.type === type).map((record) => structuredClone(record)) },
      async commit(accountId: string, changes: any[], header: any, guard: any) {
        guard.assertCurrent()
        if (failed) throw new Error('QUOTA')
        for (const change of changes) {
          const id = JSON.stringify([accountId, change.type, change.key])
          if (change.record) records.set(id, structuredClone(change.record))
          else records.delete(id)
        }
        if (header) savedHeader = structuredClone(header)
      },
    },
  }
}

test('real encrypted vault + installed Signal survive reload with no plaintext or private key disk records', async () => {
  const disk = encryptedMemoryStorage()
  const receiverDisk = encryptedMemoryStorage()
  const options = { storage: disk.storage, acquireOwnership: async () => () => {} }
  const senderVault = new EncryptedVault(options)
  const receiverVault = new EncryptedVault({ ...options, storage: receiverDisk.storage })
  senderVault.setAccount('alice')
  receiverVault.setAccount('bob')
  await senderVault.create('synthetic-vault-passphrase-A')
  await receiverVault.create('synthetic-vault-passphrase-B')
  let bundle: any
  const sender = modules(senderVault as any, async () => bundle)
  const receiver = modules(receiverVault as any)
  const senderIdentity = await identity(await sender.store(), 210)
  bundle = await identity(await receiver.store(), 211)
  disk.setFailure(true)
  await assert.rejects(sender.engine.encryptMessage('bob', 'encrypted persistent fixture', 'encrypted-op'), /QUOTA/)
  assert.equal(await senderVault.get('outbox', 'encrypted-op'), undefined)
  disk.setFailure(false)
  const cipher = await sender.engine.encryptMessage('bob', 'encrypted persistent fixture', 'encrypted-op')
  assert.equal(await receiver.engine.decryptMessage('alice', cipher.type, cipher.body, 'persistent-message'), 'encrypted persistent fixture')
  for (const record of [...disk.records.values(), ...receiverDisk.records.values()]) {
    assert.equal(record.ciphertext instanceof ArrayBuffer, true)
    assert.equal(record.iv.length, 12)
    assert.deepEqual(Object.keys(record).sort(), ['accountId', 'ciphertext', 'iv', 'key', 'type', 'version'])
    assert.equal(Buffer.from(record.ciphertext).includes(Buffer.from('encrypted persistent fixture')), false)
    assert.equal('privKey' in record, false)
  }
  senderVault.lock()
  receiverVault.lock()
  const reloaded = new EncryptedVault(options)
  reloaded.setAccount('alice')
  await reloaded.unlock('synthetic-vault-passphrase-A')
  const afterReload = modules(reloaded as any, async () => { throw new Error('Established ratchet must not fetch a new bundle') })
  assert.equal(Buffer.from((await (await afterReload.store()).getIdentityKeyPair()).pubKey).toString('base64'), senderIdentity.identityKey)
  const retry = await afterReload.engine.encryptMessage('bob', 'encrypted persistent fixture', 'encrypted-op')
  assert.equal(retry.body, cipher.body)
  const receiverReloaded = new EncryptedVault({ ...options, storage: receiverDisk.storage })
  receiverReloaded.setAccount('bob')
  await receiverReloaded.unlock('synthetic-vault-passphrase-B')
  const received = modules(receiverReloaded as any)
  assert.equal(await receiverReloaded.get('plaintext', 'persistent-message'), 'encrypted persistent fixture')
  const next = await afterReload.engine.encryptMessage('bob', 'post reload continuation', 'encrypted-op-2')
  assert.equal(await received.engine.decryptMessage('alice', next.type, next.body, 'persistent-message-2'), 'post reload continuation')
  reloaded.lock()
  receiverReloaded.lock()
})

test('partially copied or blocked legacy checkpoints never allow ratchet access', async () => {
  const vault = fakeVault('alice')
  const { store } = modules(vault)
  for (const status of ['copying', 'blocked', 'unrecognized']) {
    await vault.set('migration', 'legacy-v1', { accountId: 'alice', status })
    const s = await store()
    await assert.rejects(s.getIdentityKeyPair(), /migration must finish/)
    await assert.rejects(s.atomic(async (txStore: any) => txStore.putLocalRegistrationId(123)), /migration must finish/)
    assert.equal(await vault.get('signal', 'registrationId'), undefined)
  }
})

test('installed Signal ignored receiving-trust promise cannot replace a pinned peer identity', async () => {
  const { alice, bob, bobVault } = await peers()
  const pinned = await signal.KeyHelper.generateIdentityKeyPair()
  await bobVault.set('signal', 'identityKeyalice', pinned.pubKey)
  const cipher = await alice.engine.encryptMessage('bob', 'untrusted sender fixture', 'untrusted-op')
  await assert.rejects(bob.engine.decryptMessage('alice', cipher.type, cipher.body, 'untrusted-message'), /not trusted/)
  assert.deepEqual(await bobVault.get('signal', 'identityKeyalice'), pinned.pubKey)
  assert.equal(await bobVault.get('plaintext', 'untrusted-message'), undefined)
  assert.equal(await (await bob.store()).loadSession('alice.1'), undefined)
  assert.notEqual(await (await bob.store()).loadPreKey(1), undefined)
})

test('installed Signal ignored saveIdentity failure aborts ratchet and outbox before commit', async () => {
  const { alice, aliceVault } = await peers()
  await alice.engine.encryptMessage('bob', 'establish trusted session', 'before-write-failure')
  const before = await (await alice.store()).loadSession('bob.1')
  const transaction = aliceVault.transaction.bind(aliceVault)
  aliceVault.transaction = ((callback: any) => transaction(async (tx: any) => callback({
    ...tx,
    set(type: string, key: string, value: unknown) {
      if (type === 'signal' && key === 'identityKeybob') throw new Error('IDENTITY_WRITE_FAILED')
      tx.set(type, key, value)
    },
  }))) as any
  await assert.rejects(alice.engine.encryptMessage('bob', 'must not half commit', 'write-failure'), /IDENTITY_WRITE_FAILED/)
  assert.equal(await aliceVault.get('outbox', 'write-failure'), undefined)
  assert.deepEqual(await (await alice.store()).loadSession('bob.1'), before)
})
