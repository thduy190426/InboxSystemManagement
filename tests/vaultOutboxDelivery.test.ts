import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  deliverSecretOutbox,
  discardSecretOutbox,
  getSecretOutboxEntry,
  listSecretOutbox,
  isSecretOutboxSending,
  type SecretOutboxEntry,
  type SecretOutboxEnvelope,
  type SecretOutboxSnapshot,
  type SecretOutboxVault,
} from '../src/lib/e2ee/secretOutbox.ts'

function fixture(): SecretOutboxEntry {
  return {
    recipientId: '202', ciphertext: 'stable-signal-envelope', type: 3,
    clientMessageId: 'temp-stable', plaintext: 'synthetic private fixture',
    conversationId: 'secret-thread', userId: '101', parentMessageId: 'server-parent',
    message: {
      id: 'temp-stable', author: 'me', text: 'synthetic private fixture', time: 'now',
      isE2ee: true, state: 'sending',
      replyTo: { id: 'server-parent', author: 'them', text: 'synthetic quoted fixture' },
    },
  }
}

function makeVault(entry = fixture()) {
  let records = new Map<string, unknown>([
    ['outbox:temp-stable', structuredClone(entry)], ['plaintext:temp-stable', entry.plaintext],
  ])
  let current: SecretOutboxSnapshot | null = { accountId: '101', epoch: 1 }
  let failCommit = false
  let transactionCount = 0
  const assertSnapshot = (snapshot: SecretOutboxSnapshot) => {
    if (!current || current.accountId !== snapshot.accountId || current.epoch !== snapshot.epoch) {
      throw new Error('Vault session changed')
    }
  }
  const vault: SecretOutboxVault = {
    assertSnapshot,
    async get<T>(kind: string, key: string) {
      return structuredClone(records.get(`${kind}:${key}`)) as T | undefined
    },
    async list<T>(kind: string) {
      return [...records].filter(([key]) => key.startsWith(`${kind}:`)).map(([key, value]) => ({
        key: key.slice(kind.length + 1), value: structuredClone(value) as T,
      }))
    },
    async transaction<T>(callback: Parameters<SecretOutboxVault['transaction']>[0]) {
      transactionCount += 1
      const snapshot = current && { ...current }
      const pending = new Map(records)
      const result = await callback({
        async get<U>(kind: string, key: string) { return structuredClone(pending.get(`${kind}:${key}`)) as U | undefined },
        set(kind, key, value) { pending.set(`${kind}:${key}`, structuredClone(value)) },
        remove(kind, key) { pending.delete(`${kind}:${key}`) },
      })
      if (!snapshot) throw new Error('Locked')
      assertSnapshot(snapshot)
      if (failCommit) throw new Error('Synthetic quota failure')
      records = pending
      return result as T
    },
  }
  return {
    vault,
    snapshot: { accountId: '101', epoch: 1 },
    lock() { current = null },
    switchAccount() { current = { accountId: '202', epoch: 2 } },
    failCommit() { failCommit = true },
    records: () => records,
    transactionCount: () => transactionCount,
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

const acknowledgement = { id: 'server-1', author: 'me' as const, text: 'server ciphertext', time: 'now', state: 'sent' as const }

describe('vault-only secret outbox delivery', () => {
  it('replays the same committed ciphertext and stable ID after a lost response', async () => {
    const state = makeVault()
    const transmitted: Array<[string, number, string]> = []
    const transmit = async (entry: SecretOutboxEnvelope) => {
      assert.equal('plaintext' in entry, false)
      assert.equal('message' in entry, false)
      transmitted.push([entry.ciphertext, entry.type, entry.clientMessageId])
      if (transmitted.length === 1) throw new Error('Synthetic lost response')
      return acknowledgement
    }
    await assert.rejects(deliverSecretOutbox(state.vault, state.snapshot, 'temp-stable', transmit), /lost response/)
    assert.equal(state.records().has('outbox:temp-stable'), true)
    assert.equal(state.transactionCount(), 0)
    const created = await deliverSecretOutbox(state.vault, state.snapshot, 'temp-stable', transmit)
    assert.deepEqual(transmitted, [
      ['stable-signal-envelope', 3, 'temp-stable'], ['stable-signal-envelope', 3, 'temp-stable'],
    ])
    assert.equal(created.text, fixture().plaintext)
    assert.deepEqual(created.replyTo, fixture().message.replyTo)
    assert.equal(state.records().get('plaintext:server-1'), fixture().plaintext)
    assert.equal(state.records().has('outbox:temp-stable'), false)
    assert.equal(state.records().has('plaintext:temp-stable'), false)
    assert.equal(state.transactionCount(), 1)
  })

  it('does not lose the envelope or half-write the cache when the durable commit fails', async () => {
    const state = makeVault()
    state.failCommit()
    await assert.rejects(deliverSecretOutbox(state.vault, state.snapshot, 'temp-stable', async () => acknowledgement), /quota failure/)
    assert.equal(state.records().has('outbox:temp-stable'), true)
    assert.equal(state.records().has('plaintext:server-1'), false)
  })

  for (const boundary of ['lock', 'switchAccount'] as const) {
    it(`rejects a late network acknowledgement after ${boundary} without deleting pending data`, async () => {
      const state = makeVault()
      const response = deferred<typeof acknowledgement>()
      const started = deferred<void>()
      const delivery = deliverSecretOutbox(state.vault, state.snapshot, 'temp-stable', async () => {
        started.resolve()
        return response.promise
      })
      await started.promise
      state[boundary]()
      response.resolve(acknowledgement)
      await assert.rejects(delivery, /Vault session changed/)
      assert.equal(state.records().has('outbox:temp-stable'), true)
      assert.equal(state.records().has('plaintext:server-1'), false)
      assert.equal(state.transactionCount(), 0)
    })
  }

  it('coalesces concurrent flush/retry and prevents discard during network delivery', async () => {
    const state = makeVault()
    const response = deferred<typeof acknowledgement>()
    const started = deferred<void>()
    let sends = 0
    const send = async () => { sends += 1; started.resolve(); return response.promise }
    const first = deliverSecretOutbox(state.vault, state.snapshot, 'temp-stable', send)
    const second = deliverSecretOutbox(state.vault, state.snapshot, 'temp-stable', send)
    assert.equal(first, second)
    assert.equal(isSecretOutboxSending(state.vault, state.snapshot, 'temp-stable'), true)
    await started.promise
    await assert.rejects(discardSecretOutbox(state.vault, state.snapshot, 'temp-stable'), /still sending/)
    response.resolve(acknowledgement)
    await Promise.all([first, second])
    assert.equal(sends, 1)
    assert.equal(isSecretOutboxSending(state.vault, state.snapshot, 'temp-stable'), false)
  })

  it('requires the original envelope instead of manufacturing a replacement on retry', async () => {
    const state = makeVault()
    await discardSecretOutbox(state.vault, state.snapshot, 'temp-stable')
    assert.equal(state.records().has('plaintext:temp-stable'), false)
    let sends = 0
    await assert.rejects(deliverSecretOutbox(state.vault, state.snapshot, 'temp-stable', async () => {
      sends += 1
      return acknowledgement
    }), /record is missing/)
    assert.equal(sends, 0)
  })

  it('does not hydrate or transmit a malformed record owned by another account', async () => {
    const state = makeVault({ ...fixture(), userId: '202' })
    await assert.rejects(listSecretOutbox(state.vault, state.snapshot), /Invalid encrypted outbox/)
    let sends = 0
    await assert.rejects(deliverSecretOutbox(state.vault, state.snapshot, 'temp-stable', async () => {
      sends += 1
      return acknowledgement
    }), /Invalid encrypted outbox/)
    assert.equal(sends, 0)
  })

  it('keeps a concurrently changed envelope pending instead of caching a mismatched acknowledgement', async () => {
    const state = makeVault()
    const response = deferred<typeof acknowledgement>()
    const started = deferred<void>()
    const delivery = deliverSecretOutbox(state.vault, state.snapshot, 'temp-stable', async () => {
      started.resolve()
      return response.promise
    })
    await started.promise
    state.records().set('outbox:temp-stable', { ...fixture(), conversationId: 'different-thread' })
    response.resolve(acknowledgement)
    await assert.rejects(delivery, /record changed/)
    assert.equal(state.records().has('outbox:temp-stable'), true)
    assert.equal(state.records().has('plaintext:server-1'), false)
  })

  it('rejects a non-Signal envelope type before any network call', async () => {
    const state = makeVault({ ...fixture(), type: 999 })
    let sends = 0
    await assert.rejects(deliverSecretOutbox(state.vault, state.snapshot, 'temp-stable', async () => {
      sends += 1
      return acknowledgement
    }), /Invalid encrypted outbox/)
    assert.equal(sends, 0)
  })

  it('never returns pending plaintext from an obsolete or locked snapshot', async () => {
    const state = makeVault()
    assert.equal((await listSecretOutbox(state.vault, state.snapshot))[0].plaintext, fixture().plaintext)
    state.lock()
    await assert.rejects(listSecretOutbox(state.vault, state.snapshot), /Vault session changed/)
    await assert.rejects(getSecretOutboxEntry(state.vault, state.snapshot, 'temp-stable'), /Vault session changed/)
  })
})
