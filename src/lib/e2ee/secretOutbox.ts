import type { Message } from '../../types'

export type SecretOutboxSnapshot = { accountId: string; epoch: number }

export type SecretOutboxEntry = {
  recipientId: string
  ciphertext: string
  type: number
  clientMessageId: string
  plaintext: string
  conversationId: string
  userId: string
  message: Message
  parentMessageId?: string
  createdAt?: string
}

export type SecretOutboxEnvelope = Pick<SecretOutboxEntry,
  'recipientId' | 'ciphertext' | 'type' | 'clientMessageId' | 'conversationId' | 'parentMessageId'>

type OutboxTransaction = {
  get<T>(type: string, key: string): Promise<T | undefined>
  set(type: string, key: string, value: unknown): void | Promise<void>
  remove(type: string, key: string): void | Promise<void>
}

export type SecretOutboxVault = {
  assertSnapshot(snapshot: SecretOutboxSnapshot): void
  get<T>(type: string, key: string): Promise<T | undefined>
  list<T>(type: string): Promise<Array<{ key: string; value: T }>>
  transaction<T>(callback: (tx: OutboxTransaction) => Promise<T>): Promise<T>
}

const deliveries = new WeakMap<SecretOutboxVault, Map<string, Promise<Message>>>()

function assertEntry(entry: SecretOutboxEntry, key: string, accountId: string) {
  if (
    !entry || entry.clientMessageId !== key || entry.userId !== accountId ||
    typeof entry.conversationId !== 'string' || !entry.conversationId ||
    typeof entry.recipientId !== 'string' || !entry.recipientId ||
    typeof entry.ciphertext !== 'string' || !entry.ciphertext ||
    ![1, 3].includes(entry.type) || typeof entry.plaintext !== 'string' ||
    entry.message?.id !== key || entry.message.isE2ee !== true ||
    entry.message.text !== entry.plaintext
  ) {
    throw new Error('Invalid encrypted outbox record')
  }
}

export async function getSecretOutboxEntry(
  vault: SecretOutboxVault,
  snapshot: SecretOutboxSnapshot,
  clientMessageId: string,
): Promise<SecretOutboxEntry | undefined> {
  vault.assertSnapshot(snapshot)
  const entry = await vault.get<SecretOutboxEntry>('outbox', clientMessageId)
  vault.assertSnapshot(snapshot)
  if (entry) assertEntry(entry, clientMessageId, snapshot.accountId)
  return entry
}

export async function listSecretOutbox(
  vault: SecretOutboxVault,
  snapshot: SecretOutboxSnapshot,
): Promise<SecretOutboxEntry[]> {
  vault.assertSnapshot(snapshot)
  const records = await vault.list<SecretOutboxEntry>('outbox')
  vault.assertSnapshot(snapshot)
  return records.map(({ key, value }) => {
    assertEntry(value, key, snapshot.accountId)
    return value
  })
}

export function isSecretOutboxSending(
  vault: SecretOutboxVault,
  snapshot: SecretOutboxSnapshot,
  clientMessageId: string,
): boolean {
  return deliveries.get(vault)?.has(`${snapshot.accountId}:${snapshot.epoch}:${clientMessageId}`) ?? false
}

/** Sends only a previously committed envelope; retries never advance the Signal ratchet. */
export function deliverSecretOutbox(
  vault: SecretOutboxVault,
  snapshot: SecretOutboxSnapshot,
  clientMessageId: string,
  send: (entry: SecretOutboxEnvelope) => Promise<Message>,
): Promise<Message> {
  vault.assertSnapshot(snapshot)
  let active = deliveries.get(vault)
  if (!active) {
    active = new Map()
    deliveries.set(vault, active)
  }
  const deliveryKey = `${snapshot.accountId}:${snapshot.epoch}:${clientMessageId}`
  const existing = active.get(deliveryKey)
  if (existing) return existing

  const delivery = (async () => {
    let entry = await getSecretOutboxEntry(vault, snapshot, clientMessageId)
    if (!entry) throw new Error('Encrypted outbox record is missing')
    const envelope: SecretOutboxEnvelope = {
      recipientId: entry.recipientId, ciphertext: entry.ciphertext, type: entry.type,
      clientMessageId: entry.clientMessageId, conversationId: entry.conversationId,
      parentMessageId: entry.parentMessageId,
    }
    // A pending network promise needs only ciphertext, not plaintext or quoted content.
    entry = undefined
    vault.assertSnapshot(snapshot)
    const created = await send(envelope)
    vault.assertSnapshot(snapshot)
    if (!created.id) throw new Error('Secret message acknowledgement is missing')

    // The server ID cache and pending removal must either both commit or neither commit.
    const display = await vault.transaction(async (tx) => {
      vault.assertSnapshot(snapshot)
      const pending = await tx.get<SecretOutboxEntry>('outbox', clientMessageId)
      vault.assertSnapshot(snapshot)
      if (!pending) throw new Error('Encrypted outbox record is missing')
      assertEntry(pending, clientMessageId, snapshot.accountId)
      if (
        pending.ciphertext !== envelope.ciphertext || pending.type !== envelope.type ||
        pending.recipientId !== envelope.recipientId || pending.conversationId !== envelope.conversationId ||
        pending.parentMessageId !== envelope.parentMessageId
      ) {
        throw new Error('Encrypted outbox record changed')
      }
      await tx.set('plaintext', created.id, pending.plaintext)
      if (created.id !== clientMessageId) await tx.remove('plaintext', clientMessageId)
      await tx.remove('outbox', clientMessageId)
      return { text: pending.plaintext, replyTo: pending.message.replyTo }
    })
    vault.assertSnapshot(snapshot)
    return {
      ...created,
      text: display.text,
      isE2ee: true,
      e2eeType: envelope.type,
      replyTo: display.replyTo ?? created.replyTo,
    }
  })().finally(() => {
    active.delete(deliveryKey)
  })
  active.set(deliveryKey, delivery)
  return delivery
}

export async function discardSecretOutbox(
  vault: SecretOutboxVault,
  snapshot: SecretOutboxSnapshot,
  clientMessageId: string,
): Promise<void> {
  vault.assertSnapshot(snapshot)
  if (isSecretOutboxSending(vault, snapshot, clientMessageId)) {
    throw new Error('Secret message is still sending')
  }
  await vault.transaction(async (tx) => {
    vault.assertSnapshot(snapshot)
    const entry = await tx.get<SecretOutboxEntry>('outbox', clientMessageId)
    vault.assertSnapshot(snapshot)
    if (entry) {
      assertEntry(entry, clientMessageId, snapshot.accountId)
      await tx.remove('outbox', clientMessageId)
      await tx.remove('plaintext', clientMessageId)
    }
  })
  vault.assertSnapshot(snapshot)
}
