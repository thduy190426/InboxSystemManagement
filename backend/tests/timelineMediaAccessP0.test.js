const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const vm = require('vm')
const { EventEmitter } = require('events')
const { Writable } = require('stream')
const {
  timelineMediaUrl, resolveTimelineStorage, denyTimelineStatic, createTimelineMediaHandler,
} = require('../src/utils/timelineMediaAccess')
const { createTimelineMediaDelivery } = require('../src/services/timelineMediaDelivery.service')

const postId = '10000000-0000-4000-8000-000000000001'
const local = { id: 7, post_id: postId, media_type: 'image', media_url: 'https://media.invalid/uploads/posts/fixture.jpg', media_public_id: 'local/posts/fixture.jpg' }
const params = { postId, mediaId: '7', kind: 'image' }
function response() {
  return Object.assign(new EventEmitter(), {
    statusCode: 200, headers: {}, body: null,
    setHeader(key, value) { this.headers[key] = value },
    vary(value) { this.headers.Vary = value },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
    end() { this.ended = true },
  })
}

// VM stubs are installed before evaluating the controller; no real DB, socket or service module loads.
function controllerFixture() {
  const state = { privacy: 'friends', blocked: false, friend: false, deleted: false, active: true, sessionState: 'valid', media: [{ ...local }], writes: [], delivered: 0, uploads: [], targetAllowed: true }
  const post = () => ({ id: postId, user_id: 1, privacy: state.privacy, deleted_at: state.deleted ? 'deleted' : null, content: 'fixture', author_role: 'user' })
  const pool = {
    execute: async () => [[], []],
    query: async (sql, values) => {
      if (sql.includes('FROM user_sessions viewer_session')) {
        assert.equal(values[0], 11)
        assert.ok(Number(values[1]) > 0)
        assert.match(sql, /viewer_session.id = \? AND viewer_session.user_id = \?/)
        assert.match(sql, /viewer_session.revoked_at IS NULL/)
        assert.match(sql, /viewer_session.expires_at > CURRENT_TIMESTAMP/)
        assert.match(sql, /viewer.is_active = 1.*viewer.deleted_at IS NULL.*viewer.deactivated_at IS NULL/s)
        return [state.sessionState === 'valid' ? [{}] : []]
      }
      if (sql.includes('JOIN profile_posts p ON p.id = m.post_id')) {
        assert.deepEqual(Array.from(values), ['7', postId])
        assert.match(sql, /u.is_active = 1.*u.deleted_at IS NULL.*u.deactivated_at IS NULL/s)
        return [!state.deleted && state.active && state.media.length ? [{ ...state.media[0], ...post() }] : []]
      }
      if (sql.includes("status = 'blocked'")) return [state.blocked ? [{}] : []]
      if (sql.includes("status = 'accepted'")) return [state.friend ? [{}] : []]
      if (sql.includes('FROM profile_posts WHERE id = ?')) return [[post()]]
      if (sql.includes('SELECT id, media_url, media_public_id')) return [state.media]
      if (sql.includes('SELECT p.*, u.public_id')) return [[post()]]
      if (sql.includes('SELECT id, post_id, media_type')) return [state.media]
      if (sql.startsWith('SELECT')) return [[]]
      state.writes.push({ sql, values })
      return [{ affectedRows: 1 }]
    },
  }
  const modules = {
    crypto: require('crypto'),
    '../../config/db': { pool },
    '../../config/upload': {
      deliverTimelineMedia: async () => { state.delivered++ },
      uploadBufferToCloudinary: async (_file, options) => { state.uploads.push(options); return { secure_url: 'timeline-private:cloudinary/jpg', public_id: 'test/posts/fixture' } },
      deleteStoredMedia: () => assert.fail('No fixture media should be deleted'),
      validateMediaMagicBytes: () => true,
      readUploadHeaderBytes: async (file) => (file && file.buffer ? file.buffer.subarray(0, 64) : Buffer.alloc(0)),
      cleanupTempUploadFiles: async () => {},
    },
    '../../services/admin/adminFormatters.service': require('../src/services/admin/adminFormatters.service'),
    '../../services/postPlaces.service': require('../src/services/postPlaces.service'),
    './postMeta.controller': {
      createPostTagManagementHandlers: () => ({
        listMyTaggedPosts: async () => {},
        manageMyPostTag: async () => {},
        removeMyPostTag: async () => {},
      }),
      finalizeNewMediaTagBindings: (tags) => tags,
      hydratePostTagsForPosts: async () => ({ tagsByPost: new Map(), myTagByPost: new Map() }),
      parseTaggedUsersInput: () => ({ provided: false, tags: [] }),
      resolveAndValidatePostTags: async () => ({ resolved: [] }),
      syncPostTags: async () => {},
    },
    '../../utils/timelineMediaAccess': require('../src/utils/timelineMediaAccess'),
    '../../services/platformSettings.service': { applyTextModeration: async (text) => ({ text }), validateUploadFileAgainstModeration: async () => ({ allowed: true }) },
    '../../services/subscriptions/subscriptionPlans': require('../src/services/subscriptions/subscriptionPlans'),
    '../../services/mutualFriends.service': {},
    '../../utils/userProfileColumns': { ensureUserProfileColumns: async () => {} },
    '../../utils/userDto': require('../src/utils/userDto'),
    '../../utils/adminAccessPolicy': { assertTargetUserAccess: async () => ({ allowed: state.targetAllowed }) },
    '../../realtime/socket': {}, '../../services/push.service': {},
    '../../utils/logger': { warn() {} },
  }
  const context = { exports: {}, require(name) { assert.ok(name in modules, `Unexpected module ${name}`); return modules[name] } }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/controllers/core/timeline.controller.js'), 'utf8'), context)
  return { state, controller: context.exports }
}
const next = (error) => { throw error }

async function readMedia(fixture, viewerId = 2, customParams = params) {
  const res = response()
  await fixture.controller.getPostMedia({ user: { id: viewerId, session_id: 11 }, params: customParams }, res, next)
  return res
}

describe('P0 timeline media object authorization', () => {
  it('requires authentication before any database or storage work', async () => {
    const handler = createTimelineMediaHandler({ pool: { query: () => assert.fail('DB must not run') } })
    const res = response()
    await handler({ params }, res, next)
    assert.equal(res.statusCode, 401)
    assert.match(res.headers['Cache-Control'], /no-store/)
  })

  it('rejects revoked or expired cached sessions on the next read and requires a bound session ID', async () => {
    const f = controllerFixture()
    assert.equal((await readMedia(f, 1)).statusCode, 200)
    for (const state of ['revoked', 'expired', 'inactive-viewer']) {
      f.state.sessionState = state
      assert.equal((await readMedia(f, 1)).statusCode, 401)
    }
    const missingSession = response()
    await f.controller.getPostMedia({ user: { id: 1 }, params }, missingSession, next)
    assert.equal(missingSession.statusCode, 401)
    assert.equal(f.state.delivered, 1)
  })

  it('permits owner, accepted friend, and authenticated public viewer; denies outsiders and unknown privacy', async () => {
    const f = controllerFixture()
    assert.equal((await readMedia(f, 1)).statusCode, 200)
    assert.equal((await readMedia(f)).statusCode, 404)
    f.state.friend = true
    assert.equal((await readMedia(f)).statusCode, 200)
    f.state.privacy = 'only_me'
    assert.equal((await readMedia(f)).statusCode, 404)
    assert.equal((await readMedia(f, 1)).statusCode, 200)
    f.state.privacy = 'public'
    f.state.friend = false
    assert.equal((await readMedia(f)).statusCode, 200)
    f.state.privacy = 'unknown'
    assert.equal((await readMedia(f)).statusCode, 404)
    assert.equal(f.state.delivered, 4)
  })

  it('rechecks privacy, friendship, reciprocal block, deletion and owner account on every read', async () => {
    const f = controllerFixture()
    f.state.friend = true
    assert.equal((await readMedia(f)).statusCode, 200)
    f.state.friend = false
    assert.equal((await readMedia(f)).statusCode, 404)
    f.state.privacy = 'public'
    f.state.blocked = true
    assert.equal((await readMedia(f)).statusCode, 404)
    f.state.blocked = false
    f.state.deleted = true
    assert.equal((await readMedia(f, 1)).statusCode, 404)
    f.state.deleted = false
    f.state.active = false
    assert.equal((await readMedia(f, 1)).statusCode, 404)
    f.state.active = true
    f.state.targetAllowed = false
    assert.equal((await readMedia(f)).statusCode, 404)
    assert.equal(f.state.delivered, 1)
  })

  it('rejects malformed IDs, media kind mismatches and detached media', async () => {
    const f = controllerFixture()
    assert.equal((await readMedia(f, 1, { ...params, mediaId: 'not-an-id' })).statusCode, 404)
    assert.equal((await readMedia(f, 1, { ...params, postId: 'not-an-id' })).statusCode, 404)
    assert.equal((await readMedia(f, 1, { ...params, kind: 'video' })).statusCode, 404)
    f.state.media = []
    assert.equal((await readMedia(f, 1)).statusCode, 404)
    assert.equal(f.state.delivered, 0)
  })

  it('blocks legacy cloud bytes and privacy narrowing before any write; preserves originals', async () => {
    const f = controllerFixture()
    f.state.privacy = 'public'
    f.state.media[0] = { ...local, media_url: 'https://res.cloudinary.com/fixture/image/upload/fixture.jpg', media_public_id: 'test/posts/fixture' }
    const res = await readMedia(f, 1)
    assert.equal(res.statusCode, 409)
    assert.equal(res.body.code, 'TIMELINE_MEDIA_ROLLOUT_BLOCKED')
    const updateRes = response()
    await f.controller.updatePost({ user: { id: 1 }, params: { postId }, body: { privacy: 'only_me' } }, updateRes, next)
    assert.equal(updateRes.statusCode, 409)
    assert.equal(f.state.writes.length, 0)
    assert.equal(f.state.delivered, 0)
  })

  it('hydrates only authenticated references and retains media sent back by the editor', async () => {
    const f = controllerFixture()
    const url = timelineMediaUrl(local)
    const res = response()
    await f.controller.updatePost({ user: { id: 1 }, params: { postId }, body: { content: 'edited', mediaUrls: [url] } }, res, next)
    assert.equal(res.statusCode, 200)
    assert.deepEqual(Array.from(res.body.post.mediaUrls), [url])
    assert.equal(f.state.writes.filter(({ sql }) => sql.includes('DELETE')).length, 0)
    assert.ok(!JSON.stringify(res.body).includes('media.invalid'))
  })

  it('requests protected storage for all new uploads, including public posts', async () => {
    const f = controllerFixture()
    const res = response()
    await f.controller.createPost({ user: { id: 1 }, body: { content: 'fixture', privacy: 'public' }, files: [{ mimetype: 'image/jpeg' }] }, res, next)
    assert.equal(res.statusCode, 201)
    assert.equal(f.state.uploads[0].privateTimeline, true)
    assert.equal(f.state.uploads[0].folder, 'posts')
  })
})

describe('P0 timeline paths and storage boundaries', () => {
  it('resolves only bound local paths and explicit authenticated cloud markers', () => {
    assert.equal(resolveTimelineStorage(local).filename, 'fixture.jpg')
    assert.equal(resolveTimelineStorage({ ...local, media_public_id: 'local/avatars/fixture.jpg' }), null)
    assert.equal(resolveTimelineStorage({ ...local, media_url: '/uploads/posts/nested/fixture.jpg' }), null)
    assert.equal(resolveTimelineStorage({ ...local, media_url: '/uploads/posts/fixture.svg' }), null)
    assert.equal(resolveTimelineStorage({ ...local, media_url: '/uploads/posts/fixture%2Ejpg' }), null)
    assert.equal(resolveTimelineStorage({ ...local, media_url: 'https://example.invalid/file.jpg' }), null)
    const cloud = { ...local, media_url: 'timeline-private:cloudinary/jpg', media_public_id: 'test/posts/fixture' }
    assert.equal(resolveTimelineStorage(cloud).storage, 'cloudinary')
    assert.equal(resolveTimelineStorage({ ...cloud, media_type: 'video' }), null)
    assert.equal(resolveTimelineStorage({ ...cloud, media_public_id: '' }), null)
  })

  it('denies static timeline folder variants without interfering with other uploads', () => {
    for (const value of ['/posts/fixture.jpg', '/POSTS/fixture.jpg', '/%70osts/fixture.jpg', '/posts./fixture.jpg', '/posts\\fixture.jpg']) {
      const res = response()
      denyTimelineStatic({ path: value }, res, () => assert.fail('Timeline must not reach static middleware'))
      assert.equal(res.statusCode, 404)
    }
    let passed = false
    denyTimelineStatic({ path: '/avatars/fixture.jpg' }, response(), () => { passed = true })
    assert.equal(passed, true)
  })

  it('delivers local files with ranges and without cache validators; rejects symlink escape', async () => {
    const root = path.resolve(__dirname, 'fixture-uploads')
    const candidate = path.resolve(root, 'posts', 'fixture.jpg')
    const deliver = createTimelineMediaDelivery({ uploadsDir: root, fsPromises: { realpath: async () => candidate } })
    const res = response()
    res.sendFile = (file, options, callback) => {
      assert.equal(file, candidate)
      assert.equal(options.acceptRanges, true)
      assert.equal(options.etag, false)
      assert.equal(options.lastModified, false)
      assert.equal(options.cacheControl, false)
      callback()
    }
    await deliver({}, res, resolveTimelineStorage(local))
    const escaped = createTimelineMediaDelivery({ uploadsDir: root, fsPromises: { realpath: async () => path.resolve(root, 'other.jpg') } })
    await assert.rejects(escaped({}, res, resolveTimelineStorage(local)), { code: 'ENOENT' })
  })

  it('never follows cloud redirects and signs only server-side authenticated downloads', async () => {
    const cloudinary = { utils: { private_download_url(id, format, options) {
      assert.equal(id, 'test/posts/fixture')
      assert.equal(format, 'jpg')
      assert.equal(options.type, 'authenticated')
      assert.ok(options.expires_at > Date.now() / 1000)
      return 'https://provider.invalid/signed-fixture'
    } } }
    let calls = 0
    const deliver = createTimelineMediaDelivery({ uploadsDir: '', cloudinary, fetchImpl: async (_url, options) => {
      calls++
      assert.equal(options.redirect, 'error')
      assert.deepEqual(options.headers, {})
      return new Response(null, { status: 302 })
    } })
    const res = response()
    await assert.rejects(deliver({ headers: {} }, res, { storage: 'cloudinary', publicId: 'test/posts/fixture', format: 'jpg', contentType: 'image/jpeg' }))
    assert.equal(calls, 1)
    assert.equal(res.listenerCount('close'), 0)
  })

  it('streams cloud bytes and valid ranges without exposing signed URLs or provider headers', async () => {
    for (const ranged of [false, true]) {
      const chunks = []
      const res = new Writable({ write(chunk, _encoding, callback) { chunks.push(chunk); callback() } })
      res.headers = {}
      res.setHeader = (key, value) => { res.headers[key] = value }
      res.status = (code) => { res.statusCode = code; return res }
      const storage = { storage: 'cloudinary', publicId: 'test/posts/fixture', format: 'jpg', contentType: 'image/jpeg' }
      const deliver = createTimelineMediaDelivery({
        uploadsDir: '', cloudinary: { utils: { private_download_url: () => 'https://provider.invalid/signed-fixture' } },
        fetchImpl: async (_url, options) => {
          assert.equal(options.headers.Range, ranged ? 'bytes=0-6' : undefined)
          return new Response('fixture', {
            status: ranged ? 206 : 200,
            headers: {
              'content-type': 'image/jpeg', 'content-length': '7',
              ...(ranged ? { 'content-range': 'bytes 0-6/7' } : {}),
              location: 'signed-fixture', 'set-cookie': 'provider-fixture',
            },
          })
        },
      })
      await deliver({ headers: ranged ? { range: 'bytes=0-6' } : {} }, res, storage)
      assert.equal(Buffer.concat(chunks).toString(), 'fixture')
      assert.equal(res.statusCode, ranged ? 206 : 200)
      assert.equal(res.headers['Content-Range'], ranged ? 'bytes 0-6/7' : undefined)
      assert.ok(!JSON.stringify(res.headers).includes('signed-fixture'))
      assert.equal(res.headers['set-cookie'], undefined)
      // pipeline retains its own terminal listeners; only our request-abort listener is ours to remove.
      assert.equal(res.listeners('close').some((listener) => listener.name === 'onClose'), false)
    }
  })

  it('rejects invalid cloud ranges, oversized responses, and cancels upstream work on disconnect', async () => {
    let fetched = false
    let observedSignal
    const cloudinary = { utils: { private_download_url: () => 'https://provider.invalid/signed-fixture' } }
    const storage = { storage: 'cloudinary', publicId: 'test/posts/fixture', format: 'jpg', contentType: 'image/jpeg' }
    const deliver = createTimelineMediaDelivery({ uploadsDir: '', cloudinary, fetchImpl: async (_url, options) => {
      fetched = true
      observedSignal = options.signal
      return new Response('fixture', { headers: { 'content-length': String(51 * 1024 * 1024) } })
    } })
    const res = response()
    await deliver({ headers: { range: 'invalid-range' } }, res, storage)
    assert.equal(res.statusCode, 416)
    assert.equal(fetched, false)
    await assert.rejects(deliver({ headers: {} }, res, storage), /too large/)
    assert.equal(observedSignal.aborted, true)
    const disconnected = createTimelineMediaDelivery({ uploadsDir: '', cloudinary, fetchImpl: (_url, options) => {
      const pending = new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new Error('Disconnected')), { once: true })
      })
      res.emit('close')
      return pending
    } })
    await assert.rejects(disconnected({ headers: {} }, res, storage), /Disconnected/)
    assert.equal(res.listenerCount('close'), 0)
  })

  it('sanitizes provider failures instead of leaking capabilities into API errors', async () => {
    const handler = createTimelineMediaHandler({
      pool: { query: async (sql) => [sql.includes('FROM user_sessions') ? [{}] : [{ ...local, user_id: 1, privacy: 'public' }]] },
      canViewPost: async () => true, assertTargetUserAccess: async () => ({ allowed: true }),
      deliverMedia: async () => { throw new Error('signed-fixture-secret') },
    })
    let caught
    await handler({ user: { id: 1, session_id: 11 }, params }, response(), (error) => { caught = error })
    assert.equal(caught.statusCode, 502)
    assert.ok(!caught.message.includes('signed-fixture-secret'))
  })
})
