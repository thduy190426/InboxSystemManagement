import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { Conversation } from '../src/types.ts'
import {
  buildPostShareUrl,
  filterShareableConversations,
  formatSharedPostMessage,
} from '../src/utils/postShare.ts'

describe('postShare utilities', () => {
  it('builds a clean profile post deep-link URL', () => {
    assert.equal(
      buildPostShareUrl('https://tdmessage.app/', 'tran-hoang-duy', 'post-123'),
      'https://tdmessage.app/profile/tran-hoang-duy?post=post-123',
    )
    assert.equal(
      buildPostShareUrl('', 'user @name', 'p 1'),
      '/profile/user%20%40name?post=p%201',
    )
  })

  it('formats shared post chat messages with optional notes and truncated captions', () => {
    const longContent = 'A'.repeat(130)
    const formatted = formatSharedPostMessage(
      { authorName: 'Trần Hoàng Duy', content: longContent, mediaUrls: [] },
      'https://tdmessage.app/profile/duy?post=p1',
      '  Xem bài này nhé  ',
    )
    const lines = formatted.split('\n')
    assert.equal(lines.length, 3)
    assert.equal(lines[0], 'Xem bài này nhé')
    assert.ok(lines[1].startsWith('Trần Hoàng Duy: "'))
    assert.ok(lines[1].endsWith('..."'))
    assert.equal(lines[2], 'https://tdmessage.app/profile/duy?post=p1')
  })

  it('uses media summary fallback when sharing media-only posts', () => {
    const formatted = formatSharedPostMessage(
      { authorName: 'An', content: '   ', mediaUrls: ['https://cdn/1.jpg'] },
      'https://tdmessage.app/profile/an?post=p2',
      '',
      'Đã đính kèm 1 ảnh/video',
    )
    assert.equal(
      formatted,
      'An • Đã đính kèm 1 ảnh/video\nhttps://tdmessage.app/profile/an?post=p2',
    )
  })

  it('filters out blocked and secret conversations from quick share targets', () => {
    const sampleConversations: Conversation[] = [
      { id: 'c1', type: 'direct', name: 'Nguyễn Văn A', unreadCount: 0, lastMessage: '', lastTime: '' },
      { id: 'c2', type: 'secret', name: 'Secret Peer', unreadCount: 0, lastMessage: '', lastTime: '' },
      { id: 'c3', type: 'group', name: 'Nhóm Thiết Kế', unreadCount: 0, lastMessage: '', lastTime: '' },
      { id: 'c4', type: 'direct', name: 'Blocked User', unreadCount: 0, lastMessage: '', lastTime: '', blocked: true },
    ] as Conversation[]

    const allShareable = filterShareableConversations(sampleConversations, '')
    assert.deepEqual(
      allShareable.map((c) => c.id),
      ['c1', 'c3'],
    )

    const matched = filterShareableConversations(sampleConversations, 'thiết kế')
    assert.deepEqual(
      matched.map((c) => c.id),
      ['c3'],
    )
  })
})
