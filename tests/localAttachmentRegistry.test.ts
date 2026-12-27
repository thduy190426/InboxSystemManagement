import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  getAttachmentDeviceKeys,
  getLocalAttachmentStatus,
  isAttachmentAvailableLocally,
  markAttachmentAvailableLocally,
} from '../src/utils/localAttachmentRegistry.ts'

function createMemoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear() {
      data.clear()
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null
    },
    removeItem(key: string) {
      data.delete(key)
    },
    setItem(key: string, value: string) {
      data.set(key, String(value))
    },
  }
}

describe('localAttachmentRegistry utilities', () => {
  it('builds stable keys from url pathname, id, and name+sizeBytes', () => {
    const keys = getAttachmentDeviceKeys({
      id: 'att_42',
      url: 'http://localhost:5173/uploads/messages/file-123.txt?v=1',
      name: 'OpenXML-LICENSE.txt',
      sizeBytes: 12810,
    })
    assert.deepEqual(keys, [
      'url:/uploads/messages/file-123.txt',
      'id:att_42',
      'ns:openxml-license.txt|12810',
    ])
  })

  it('tracks sent and downloaded files separately per user account', () => {
    const storage = createMemoryStorage()
    const file = {
      id: '99',
      url: '/uploads/messages/doc.txt',
      name: 'doc.txt',
      sizeBytes: 512,
    }

    assert.equal(isAttachmentAvailableLocally('user_a', file, storage), false)
    assert.equal(isAttachmentAvailableLocally('user_b', file, storage), false)

    markAttachmentAvailableLocally('user_a', file, 'sent', storage)
    assert.equal(getLocalAttachmentStatus('user_a', file, storage)?.origin, 'sent')
    assert.equal(isAttachmentAvailableLocally('user_b', file, storage), false)

    // User B downloads the file on their device.
    markAttachmentAvailableLocally('user_b', file, 'downloaded', storage)
    assert.equal(getLocalAttachmentStatus('user_b', file, storage)?.origin, 'downloaded')
  })

  it('matches later server-hydrated attachment by name and size when url differs', () => {
    const storage = createMemoryStorage()
    markAttachmentAvailableLocally(
      'user_a',
      { name: 'License.TXT', sizeBytes: 1024 },
      'sent',
      storage,
    )
    assert.equal(
      isAttachmentAvailableLocally(
        'user_a',
        { url: '/uploads/messages/abc.txt', name: 'license.txt', sizeBytes: 1024 },
        storage,
      ),
      true,
    )
  })
})
