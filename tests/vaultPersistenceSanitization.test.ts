import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  containsSecretMaterial, isNormalPendingMessage, sanitizeConversationsForPersistence,
  sanitizeMessageForPersistence, sanitizePersistedQueryClient, QUERY_CACHE_BUSTER,
} from '../src/lib/e2ee/secretPersistence.ts'

const marker = 'SECRET-FIXTURE-PLAINTEXT'
const message = { id: 'm1', author: 'me', text: 'normal text', time: '10:00' }
const conversation = { id: 'c1', type: 'direct', name: 'Fixture', messages: [message] }

describe('secret-safe persistence boundary', () => {
  it('reconstructs secret previews without optimistic text, nested quotes or drafts', () => {
    const input = [{ ...conversation, type: 'secret', lastMessage: marker,
      messages: [{ ...message, text: marker, replyTo: { text: marker } }],
      draft: marker, metadata: { nested: { draft: marker } }, attachments: [{ name: marker }] }]
    const output = sanitizeConversationsForPersistence(input)
    assert.equal(output.length, 1)
    assert.equal(output[0].type, 'secret')
    assert.equal(JSON.stringify(output).includes(marker), false)
    assert.equal(input[0].lastMessage, marker)
  })
  it('fails closed for unknown conversation classification even without an E2EE flag', () => {
    assert.deepEqual(sanitizeConversationsForPersistence([{ ...conversation, type: undefined }]), [])
    assert.equal(sanitizeMessageForPersistence(message, undefined), null)
    assert.equal(sanitizeMessageForPersistence({ ...message, isE2ee: false }, 'secret'), null)
  })
  it('preserves normal messages and drops nested secret replies or ciphertext', () => {
    assert.deepEqual(sanitizeMessageForPersistence(message, 'direct'), message)
    assert.equal(sanitizeMessageForPersistence({ ...message, replyTo: { text: marker, isE2ee: true } }, 'direct'), null)
    assert.equal(sanitizeMessageForPersistence({ ...message, metadata: { ciphertext: marker } }, 'direct'), null)
    assert.equal(sanitizeMessageForPersistence({ ...message, e2eeType: 3 }, 'group'), null)
  })
  it('strips draft/decrypted extensions even inside a normal message metadata object', () => {
    const output = sanitizeMessageForPersistence({ ...message, metadata: { label: 'normal', draft: marker,
      nested: { decryptedText: marker } }, optimisticDraft: marker }, 'direct')
    assert.equal(JSON.stringify(output).includes(marker), false)
    assert.equal(output?.text, 'normal text')
  })
  it('requires explicit owner and normal conversation type for ordinary pending rows', () => {
    const row = { conversationId: 'c1', conversationType: 'direct', userId: 'u1', message }
    assert.equal(isNormalPendingMessage(row), true)
    for (const bad of [{ ...row, conversationType: 'secret' }, { ...row, conversationType: undefined },
      { ...row, userId: '' }, { ...row, message: { ...message, isE2ee: true } },
      { ...row, message: { ...message, replyTo: { isE2ee: true, text: marker } } },
      { ...row, ciphertext: marker }, { version: 1, iv: 'x', ciphertext: marker }]) {
      assert.equal(isNormalPendingMessage(bad), false)
    }
  })
  it('does not hydrate legacy, mutations, unknown queries, or secret nested content', () => {
    const state = { timestamp: 1, buster: QUERY_CACHE_BUSTER, clientState: {
      mutations: [{ variables: marker }], queries: [
        { queryKey: ['conversations'], state: { data: [{ ...conversation, type: 'secret', lastMessage: marker }] } },
        { queryKey: ['notifications'], state: { data: marker } },
        { queryKey: ['linkPreview', marker], state: { data: marker } },
      ] } }
    assert.equal(sanitizePersistedQueryClient({ ...state, buster: '' }), null)
    const output = sanitizePersistedQueryClient(state)
    assert.equal(JSON.stringify(output).includes(marker), false)
    assert.deepEqual((output?.clientState as { mutations: unknown[] }).mutations, [])
    assert.equal(((output?.clientState as { queries: unknown[] }).queries).length, 1)
  })
  it('rejects cyclic/overdeep unexpected content instead of recursing forever', () => {
    const cycle: Record<string, unknown> = {}; cycle.self = cycle
    assert.equal(containsSecretMaterial(cycle), true)
  })
})
