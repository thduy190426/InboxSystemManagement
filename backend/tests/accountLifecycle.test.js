const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const {
  ACCOUNT_DELETION_GRACE_DAYS,
  getAccountLifecycleState,
  guardAccountLifecycleOnLogin,
  purgeOverdueDeletedAccounts,
  purgeScheduledAccountById,
  recoverAccountWithToken,
  toIsoTimestamp,
} = require('../src/services/user/accountLifecycle.service')
const {
  validateDeactivateAccountPayload,
  validateDeleteAccountPayload,
} = require('../src/utils/userProfileValidation')

function createMockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
}

describe('accountLifecycle.service', () => {
  it('classifies every lifecycle state accurately including exact deadline boundary', () => {
    const now = Date.parse('2026-12-20T00:00:00.000Z')
    assert.equal(getAccountLifecycleState(null, now), 'deleted')
    assert.equal(getAccountLifecycleState({ deleted_at: '2026-12-01T00:00:00.000Z' }, now), 'deleted')
    assert.equal(getAccountLifecycleState({ id: 1, is_active: 1 }, now), 'active')
    assert.equal(
      getAccountLifecycleState({ id: 1, deactivated_at: '2026-12-10T00:00:00.000Z' }, now),
      'deactivated',
    )
    assert.equal(
      getAccountLifecycleState(
        {
          id: 1,
          deactivated_at: '2026-12-10T00:00:00.000Z',
          deletion_scheduled_at: '2026-12-20T00:00:01.000Z',
        },
        now,
      ),
      'pending_deletion',
    )
    // Exact deadline instant blocks recovery even before purge runs
    assert.equal(
      getAccountLifecycleState(
        {
          id: 1,
          deactivated_at: '2026-12-10T00:00:00.000Z',
          deletion_scheduled_at: '2026-12-20T00:00:00.000Z',
        },
        now,
      ),
      'deletion_expired',
    )
    assert.equal(
      getAccountLifecycleState(
        {
          id: 1,
          deactivated_at: '2026-12-10T00:00:00.000Z',
          deletion_scheduled_at: '2027-01-20T00:00:00.000Z',
          is_deletion_expired: 1,
        },
        now,
      ),
      'deletion_expired',
    )
    assert.equal(
      getAccountLifecycleState(
        {
          id: 1,
          deactivated_at: '2026-12-10T00:00:00.000Z',
          deletion_scheduled_at: '2026-12-01T00:00:00.000Z',
          is_deletion_expired: 0,
        },
        now,
      ),
      'pending_deletion',
    )
    assert.equal(ACCOUNT_DELETION_GRACE_DAYS, 30)
  })

  it('guardAccountLifecycleOnLogin never auto-reactivates and preserves admin ban', async () => {
    const executed = []
    const deps = {
      pool: {
        execute: async (sql, params) => {
          executed.push({ sql, params })
          return [{ affectedRows: 1 }]
        },
      },
      ensureTwoFactorChallengesTable: async () => undefined,
      cleanupExpiredTwoFactorChallenges: async () => undefined,
      nowMs: Date.parse('2026-12-20T00:00:00.000Z'),
    }

    // Active account proceeds
    const activeRes = createMockResponse()
    assert.equal(await guardAccountLifecycleOnLogin({ id: 1, is_active: 1 }, activeRes, deps), null)

    // Admin ban returns ACCOUNT_DISABLED without issuing recovery token
    const bannedRes = createMockResponse()
    await guardAccountLifecycleOnLogin({ id: 2, is_active: 0, deactivated_at: '2026-12-01T00:00:00.000Z' }, bannedRes, deps)
    assert.equal(bannedRes.statusCode, 403)
    assert.equal(bannedRes.body.code, 'ACCOUNT_DISABLED')
    assert.equal(executed.length, 0)

    // Expired deletion blocked even when purge job hasn't run
    const expiredRes = createMockResponse()
    await guardAccountLifecycleOnLogin(
      {
        id: 3,
        is_active: 1,
        deactivated_at: '2026-11-10T00:00:00.000Z',
        deletion_scheduled_at: '2026-12-20T00:00:00.000Z',
      },
      expiredRes,
      deps,
    )
    assert.equal(expiredRes.statusCode, 403)
    assert.equal(expiredRes.body.code, 'ACCOUNT_DELETION_EXPIRED')
    assert.equal(expiredRes.body.deletionScheduledAt, toIsoTimestamp('2026-12-20T00:00:00.000Z'))

    // Deactivated issues reactivate challenge
    const deactivatedRes = createMockResponse()
    await guardAccountLifecycleOnLogin(
      {
        id: 4,
        public_id: 'pub-4',
        full_name: 'Alice',
        email: 'alice@example.com',
        is_active: 1,
        deactivated_at: '2026-12-10T00:00:00.000Z',
      },
      deactivatedRes,
      deps,
    )
    assert.equal(deactivatedRes.statusCode, 403)
    assert.equal(deactivatedRes.body.code, 'ACCOUNT_DEACTIVATED')
    assert.equal(deactivatedRes.body.recoveryMode, 'reactivate')
    assert.ok(deactivatedRes.body.recoveryToken)

    // Pending deletion issues cancel_deletion challenge with deadline
    const pendingRes = createMockResponse()
    await guardAccountLifecycleOnLogin(
      {
        id: 5,
        public_id: 'pub-5',
        full_name: 'Bob',
        email: 'bob@example.com',
        is_active: 1,
        deactivated_at: '2026-12-10T00:00:00.000Z',
        deletion_scheduled_at: '2027-01-09T00:00:00.000Z',
        deletion_requested_at: '2026-12-10T00:00:00.000Z',
      },
      pendingRes,
      deps,
    )
    assert.equal(pendingRes.statusCode, 403)
    assert.equal(pendingRes.body.code, 'ACCOUNT_PENDING_DELETION')
    assert.equal(pendingRes.body.recoveryMode, 'cancel_deletion')
    assert.equal(pendingRes.body.deletionScheduledAt, '2027-01-09T00:00:00.000Z')
  })

  it('recoverAccountWithToken clears old schedule and issues session only before deadline', async () => {
    const queries = []
    let loginPayload = null
    let invalidatedUserId = null
    const now = Date.parse('2026-12-20T00:00:00.000Z')

    function makePool(userRow, challengeRow) {
      const connection = {
        beginTransaction: async () => undefined,
        commit: async () => undefined,
        rollback: async () => undefined,
        release: () => undefined,
        execute: async (sql, params) => {
          queries.push({ sql, params })
          if (sql.includes('FROM account_recovery_challenges') && sql.includes('FOR UPDATE')) {
            return [challengeRow ? [challengeRow] : []]
          }
          if (sql.includes('FROM users') && sql.includes('FOR UPDATE')) {
            return [userRow ? [userRow] : []]
          }
          return [{ affectedRows: 1 }]
        },
      }
      return {
        getConnection: async () => connection,
      }
    }

    // Reject expired deadline
    const expiredRes = createMockResponse()
    await recoverAccountWithToken(
      'tok-expired',
      {},
      expiredRes,
      {
        pool: makePool(
          {
            id: 9,
            is_active: 1,
            deleted_at: null,
            deactivated_at: '2026-11-01T00:00:00.000Z',
            deletion_scheduled_at: '2026-12-20T00:00:00.000Z',
            is_deletion_expired: 1,
          },
          { challenge_key: 'tok-expired', kind: 'cancel_deletion', user_id: 9, is_expired: 0 },
        ),
        ensureTwoFactorChallengesTable: async () => undefined,
        invalidateUserSessionCache: (id) => { invalidatedUserId = id },
        completeAuthenticatedLogin: async () => { throw new Error('Should not log in expired user') },
        nowMs: now,
      },
    )
    assert.equal(expiredRes.statusCode, 403)
    assert.equal(expiredRes.body.code, 'ACCOUNT_DELETION_EXPIRED')

    // Reject admin-banned user
    const bannedRes = createMockResponse()
    await recoverAccountWithToken(
      'tok-banned',
      {},
      bannedRes,
      {
        pool: makePool(
          {
            id: 10,
            is_active: 0,
            deleted_at: null,
            deactivated_at: '2026-12-10T00:00:00.000Z',
          },
          { challenge_key: 'tok-banned', kind: 'reactivate', user_id: 10, is_expired: 0 },
        ),
        ensureTwoFactorChallengesTable: async () => undefined,
        invalidateUserSessionCache: (id) => { invalidatedUserId = id },
        completeAuthenticatedLogin: async () => { throw new Error('Should not log in banned user') },
        nowMs: now,
      },
    )
    assert.equal(bannedRes.statusCode, 403)
    assert.equal(bannedRes.body.code, 'ACCOUNT_DISABLED')

    // Reject stale reactivate token when account has since been scheduled for deletion
    const mismatchRes = createMockResponse()
    await recoverAccountWithToken(
      'tok-stale-reactivate',
      {},
      mismatchRes,
      {
        pool: makePool(
          {
            id: 10,
            is_active: 1,
            deleted_at: null,
            deactivated_at: '2026-12-10T00:00:00.000Z',
            deletion_scheduled_at: '2027-01-09T00:00:00.000Z',
            is_deletion_expired: 0,
          },
          { challenge_key: 'tok-stale-reactivate', kind: 'reactivate', user_id: 10, is_expired: 0 },
        ),
        ensureTwoFactorChallengesTable: async () => undefined,
        invalidateUserSessionCache: (id) => { invalidatedUserId = id },
        completeAuthenticatedLogin: async () => { throw new Error('Should not cancel deletion with stale reactivate token') },
        nowMs: now,
      },
    )
    assert.equal(mismatchRes.statusCode, 409)
    assert.equal(mismatchRes.body.code, 'ACCOUNT_RECOVERY_MISMATCH')

    // Restore valid pending_deletion user
    queries.length = 0
    const okRes = createMockResponse()
    await recoverAccountWithToken(
      'tok-ok',
      {},
      okRes,
      {
        pool: makePool(
          {
            id: 11,
            full_name: 'Charlie',
            email: 'charlie@example.com',
            is_active: 1,
            deleted_at: null,
            deactivated_at: '2026-12-10T00:00:00.000Z',
            deletion_scheduled_at: '2027-01-09T00:00:00.000Z',
            is_deletion_expired: 0,
          },
          { challenge_key: 'tok-ok', kind: 'cancel_deletion', user_id: 11, is_expired: 0 },
        ),
        ensureTwoFactorChallengesTable: async () => undefined,
        invalidateUserSessionCache: (id) => { invalidatedUserId = id },
        completeAuthenticatedLogin: async (user, _req, res, opts) => {
          loginPayload = { user, opts }
          return res.status(200).json({ ok: true, recoveryMode: opts.recoveryMode })
        },
        nowMs: now,
      },
    )
    assert.equal(okRes.statusCode, 200)
    assert.equal(invalidatedUserId, 11)
    assert.equal(loginPayload.user.deletion_scheduled_at, null)
    assert.equal(loginPayload.user.deactivated_at, null)
    assert.equal(loginPayload.opts.recoveryMode, 'cancel_deletion')
    assert.ok(queries.some((q) => q.sql.includes('UPDATE users') && q.sql.includes('deletion_scheduled_at = NULL')))
  })

  it('purgeScheduledAccountById re-checks schedule FOR UPDATE, skips restored accounts, and isolates batch errors', async () => {
    const removedMedia = []
    const executed = []
    let failUser22 = true

    const fakePool = {
      execute: async (sql) => {
        if (sql.includes('SELECT id')) {
          return [[{ id: 21 }, { id: 22 }, { id: 23 }]]
        }
        return [[]]
      },
      getConnection: async () => {
        let currentId = null
        return {
          beginTransaction: async () => undefined,
          commit: async () => undefined,
          rollback: async () => undefined,
          release: () => undefined,
          execute: async (sql, params) => {
            executed.push({ sql, params })
            if (sql.includes('FROM users') && sql.includes('FOR UPDATE')) {
              currentId = params[0]
              if (currentId === 21) {
                // Restored before purge ran
                return [[{ id: 21, role: 'user', deleted_at: null, deletion_scheduled_at: null }]]
              }
              if (currentId === 22) {
                if (failUser22) {
                  throw new Error('simulated transient DB error')
                }
                return [[{ id: 22, role: 'user', deleted_at: null, deletion_scheduled_at: '2026-12-01T00:00:00.000Z', is_deletion_expired: 1 }]]
              }
              if (currentId === 23) {
                return [[{ id: 23, role: 'user', avatar_url: '/uploads/a.png', deleted_at: null, deletion_scheduled_at: '2026-12-01T00:00:00.000Z', is_deletion_expired: 1 }]]
              }
            }
            if (sql.includes('FROM stories')) {
              return [[]]
            }
            return [{ affectedRows: 1 }]
          },
        }
      },
    }

    const firstSweep = await purgeOverdueDeletedAccounts({
      pool: fakePool,
      invalidateUserSessionCache: () => undefined,
      deleteStoredMedia: async (url) => { removedMedia.push(url) },
      nowMs: Date.parse('2026-12-20T00:00:00.000Z'),
    })
    assert.equal(firstSweep.scanned, 3)
    assert.equal(firstSweep.skipped, 1)
    assert.equal(firstSweep.failed, 1)
    assert.equal(firstSweep.purged, 1)
    assert.deepEqual(firstSweep.purgedUserIds, [23])
    assert.deepEqual(removedMedia, ['/uploads/a.png'])

    // Verify retry succeeds once transient error clears
    failUser22 = false
    const retryOutcome = await purgeScheduledAccountById(22, {
      pool: fakePool,
      invalidateUserSessionCache: () => undefined,
      deleteStoredMedia: async () => undefined,
      nowMs: Date.parse('2026-12-20T00:00:00.000Z'),
    })
    assert.equal(retryOutcome.purged, true)
    assert.ok(executed.some((q) => q.sql.includes("full_name = 'Tài khoản đã xoá'")))
  })

  it('validates deactivate and delete payloads for password and OAuth-only accounts', () => {
    assert.equal(
      validateDeactivateAccountPayload({ password: '', reason: 'break' }, { requirePassword: false }).isValid,
      true,
    )
    assert.equal(
      validateDeactivateAccountPayload({ password: '', reason: 'break' }, { requirePassword: true }).isValid,
      false,
    )
    const delOauth = validateDeleteAccountPayload(
      { password: '', confirmationText: 'delete account', reason: 'privacy' },
      { requirePassword: false },
    )
    assert.equal(delOauth.isValid, true)
    assert.equal(delOauth.data.reason, 'privacy')
  })
})
