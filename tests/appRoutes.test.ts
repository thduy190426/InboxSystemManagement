import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  readAuthScreenFromLocation,
  readAppRouteFromLocation,
  isAuthRoute,
  isAppRoute,
  isKnownRoute,
  extractGroupJoinToken,
  toAuthPath,
  toAppPath,
} from '../src/services/core/appRoutes.ts'

describe('frontend route helpers (appRoutes.ts)', () => {
  it('recognizes known auth, app, legal, and join routes and rejects unknown paths', () => {
    assert.equal(isAuthRoute({ pathname: '/register', hash: '' }), true)
    assert.equal(isAuthRoute({ pathname: '/verify-account', hash: '' }), true)
    assert.equal(isAppRoute({ pathname: '/chat/42', hash: '' }), true)
    assert.equal(isAppRoute({ pathname: '/notifications', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/terms', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/privacy', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/chat/123', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/join/invite-abc', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/does-not-exist', hash: '' }), false)
    assert.equal(isKnownRoute({ pathname: '/profile/extra-segment', hash: '' }), false)
  })

  it('extracts conversation IDs, auth screens, legacy hashes, and group join tokens', () => {
    assert.equal(readAuthScreenFromLocation({ pathname: '/forgot-password', hash: '' }), 'forgot-password')
    assert.equal(readAuthScreenFromLocation({ pathname: '/', hash: '#/reset-password' }), 'reset-password')
    assert.deepEqual(readAppRouteFromLocation({ pathname: '/chat/conv%201', hash: '' }), {
      view: 'chat',
      conversationId: 'conv 1',
    })
    assert.equal(
      extractGroupJoinToken({ pathname: '/join/token%2D123', search: '' }),
      'token-123',
    )
    assert.equal(
      extractGroupJoinToken({ pathname: '/chat', search: '?join=queryToken99' }),
      'queryToken99',
    )
    assert.equal(toAuthPath('verify-account'), '/verify-account')
    assert.equal(toAppPath({ view: 'chat', conversationId: '99' }), '/chat/99')
    assert.equal(toAppPath({ view: 'settings' }), '/settings')
  })
})
