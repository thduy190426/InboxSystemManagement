import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  readAuthScreenFromLocation,
  readAppRouteFromLocation,
  isAuthRoute,
  isAppRoute,
  isAdminRoute,
  isPrivilegedAdminRole,
  isKnownRoute,
  isValidConversationRouteId,
  extractGroupJoinToken,
  resolvePostAuthPath,
  sanitizeReturnPath,
  toAuthPath,
  toAppPath,
} from '../src/services/core/appRoutes.ts'

describe('frontend route helpers (appRoutes.ts)', () => {
  it('recognizes known auth, app, legal, and join routes and rejects unknown paths', () => {
    assert.equal(isAuthRoute({ pathname: '/register', hash: '' }), true)
    assert.equal(isAuthRoute({ pathname: '/verify-account', hash: '' }), true)
    assert.equal(isAppRoute({ pathname: '/chat/42', hash: '' }), true)
    assert.equal(isAppRoute({ pathname: '/notifications', hash: '' }), true)
    assert.equal(isAppRoute({ pathname: '/search', search: '?q=da+lat&tab=posts', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/search', search: '?q=da+lat&tab=posts', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/terms', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/privacy', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/cookies', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/guidelines', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/pricing', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/status', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/appeal', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/welcome', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/help', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/support', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/offline', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/chat/123', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/chat/123/media', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/chat', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/chat/xxxxx', hash: '' }), false)
    assert.equal(isKnownRoute({ pathname: '/chat/xxxxx/media', hash: '' }), false)
    assert.equal(isKnownRoute({ pathname: '/chat/0', hash: '' }), false)
    assert.equal(isKnownRoute({ pathname: '/chat/-1', hash: '' }), false)
    assert.equal(isKnownRoute({ pathname: '/chat/1.5', hash: '' }), false)
    assert.equal(isKnownRoute({ pathname: '/chat/012', hash: '' }), false)
    assert.equal(isKnownRoute({ pathname: '/chat/1e5', hash: '' }), false)
    assert.equal(isKnownRoute({ pathname: '/chat/99999999999999999999999', hash: '' }), false)
    assert.equal(isValidConversationRouteId('1'), true)
    assert.equal(isValidConversationRouteId('12345'), true)
    assert.equal(isValidConversationRouteId('xxxxx'), false)
    assert.equal(isValidConversationRouteId('0'), false)
    assert.equal(isValidConversationRouteId('01'), false)
    assert.equal(isValidConversationRouteId(''), false)
    assert.equal(isKnownRoute({ pathname: '/join/invite-abc', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/profile/123', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/feed', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/calls', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/post/post-1', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/billing', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/billing/result', hash: '' }), false)
    assert.equal(isKnownRoute({ pathname: '/support/tickets', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/u/alex_nguyen', hash: '' }), true)
    assert.equal(isKnownRoute({ pathname: '/u', hash: '' }), false)
    assert.equal(isKnownRoute({ pathname: '/does-not-exist', hash: '' }), false)
    assert.equal(isKnownRoute({ pathname: '/profile/extra-segment/too-deep', hash: '' }), false)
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
    assert.equal(sanitizeReturnPath('/post/abc-123'), '/post/abc-123')
    assert.equal(sanitizeReturnPath('/search?q=da+lat&tab=posts'), '/search?q=da+lat&tab=posts')
    assert.equal(sanitizeReturnPath('/billing'), '/billing')
    assert.equal(sanitizeReturnPath('//evil.example/phish'), null)
    assert.equal(sanitizeReturnPath('https://evil.example/chat'), null)
    assert.equal(sanitizeReturnPath('/login'), null)
    assert.equal(sanitizeReturnPath('/billing/result'), null)
    assert.equal(sanitizeReturnPath('/chat/xxxxx'), null)
    assert.equal(sanitizeReturnPath('/chat/123'), '/chat/123')
    assert.deepEqual(readAppRouteFromLocation({ pathname: '/profile/42', hash: '' }), {
      view: 'profile',
      profileUserId: '42',
    })
    assert.deepEqual(readAppRouteFromLocation({ pathname: '/u/@alex_dev', hash: '' }), {
      view: 'profile',
      profileUserId: 'alex_dev',
    })
    assert.equal(toAuthPath('verify-account'), '/verify-account')
    assert.equal(toAppPath({ view: 'chat', conversationId: '99' }), '/chat/99')
    assert.equal(toAppPath({ view: 'profile', profileUserId: 'alex_dev' }), '/profile/alex_dev')
    assert.equal(toAppPath({ view: 'profile' }), '/profile')
    assert.equal(toAppPath({ view: 'feed' }), '/feed')
    assert.equal(toAppPath({ view: 'calls' }), '/calls')
    assert.equal(toAppPath({ view: 'post', postId: 'p1' }), '/post/p1')
    assert.equal(toAppPath({ view: 'billing' }), '/billing')
    assert.deepEqual(readAppRouteFromLocation({ pathname: '/post/abc%201', hash: '' }), {
      view: 'post',
      postId: 'abc 1',
    })
    assert.equal(toAppPath({ view: 'settings' }), '/settings')
    assert.deepEqual(
      readAppRouteFromLocation({ pathname: '/search', search: '?q=da+lat&tab=posts', hash: '' }),
      { view: 'search', searchQuery: 'da lat', searchTab: 'posts' },
    )
    assert.deepEqual(
      readAppRouteFromLocation({ pathname: '/search', search: '?q=  an  &tab=invalid', hash: '' }),
      { view: 'search', searchQuery: 'an', searchTab: 'all' },
    )
    assert.equal(
      toAppPath({ view: 'search', searchQuery: 'da lat', searchTab: 'posts' }),
      '/search?q=da+lat&tab=posts',
    )
    assert.equal(
      toAppPath({ view: 'search', searchQuery: 'an', searchTab: 'all' }),
      '/search?q=an',
    )
  })

  it('guards /admin return and post-auth paths by role', () => {
    assert.equal(isAdminRoute({ pathname: '/admin', hash: '' }), true)
    assert.equal(isAdminRoute({ pathname: '/', hash: '#/admin' }), true)
    assert.equal(isAdminRoute({ pathname: '/settings', hash: '' }), false)
    assert.equal(isPrivilegedAdminRole('admin'), true)
    assert.equal(isPrivilegedAdminRole('owner'), true)
    assert.equal(isPrivilegedAdminRole('user'), false)
    assert.equal(isPrivilegedAdminRole(null), false)

    assert.equal(
      resolvePostAuthPath({
        role: 'user',
        pendingReturnPath: '/admin',
        currentLocation: { pathname: '/login', hash: '' },
      }),
      '/chat',
    )
    assert.equal(
      resolvePostAuthPath({
        role: 'admin',
        pendingReturnPath: '/admin',
        currentLocation: { pathname: '/login', hash: '' },
      }),
      '/admin',
    )
    assert.equal(
      resolvePostAuthPath({
        role: 'owner',
        pendingReturnPath: '/admin',
        currentLocation: { pathname: '/login', hash: '' },
      }),
      '/admin',
    )
    assert.equal(
      resolvePostAuthPath({
        role: 'user',
        pendingReturnPath: '/settings',
        currentLocation: { pathname: '/login', hash: '' },
      }),
      '/settings',
    )
    assert.equal(
      resolvePostAuthPath({
        role: 'user',
        currentLocation: { pathname: '/admin', hash: '' },
      }),
      '/chat',
    )
    assert.equal(
      resolvePostAuthPath({
        role: 'user',
        currentLocation: { pathname: '/', hash: '#/admin' },
      }),
      '/chat',
    )
    assert.equal(
      resolvePostAuthPath({
        role: 'user',
        pendingJoinToken: 'grp-123',
        pendingReturnPath: '/admin',
        currentLocation: { pathname: '/login', hash: '' },
      }),
      '/join/grp-123',
    )
  })
})
