const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const vm = require('vm')

function uploadFixture(configured = true) {
  const state = { options: [], writes: [], unlinks: [], destroyed: [], result: { type: 'authenticated', format: 'jpg', resource_type: 'image', public_id: 'test/posts/fixture', secure_url: 'https://provider.invalid/signed-fixture', url: 'https://provider.invalid/public-fixture' }, error: null }
  const cloudinary = {
    config() {},
    uploader: {
      upload_stream(options, callback) {
        state.options.push(options)
        return { end() { callback(state.error, state.result) } }
      },
      destroy: async (id, options) => { state.destroyed.push({ id, options }) },
    },
  }
  const multer = () => ({ single() {} })
  multer.memoryStorage = () => ({})
  multer.diskStorage = () => ({})
  const modules = {
    crypto: require('crypto'), os: require('os'), path,
    fs: {
      mkdir: (_dir, _opts, cb) => cb?.(null),
      promises: {
        mkdir: async () => {}, writeFile: async (file, buffer) => { state.writes.push({ file, buffer }) },
        unlink: async (file) => { state.unlinks.push(file) },
      },
    },
    multer, cloudinary: { v2: cloudinary },
    '../utils/logger': { info() {}, warn() {} },
    '../services/platformSettings.service': { validateUploadFileAgainstModeration: async () => ({ allowed: true }) },
    '../utils/timelineMediaAccess': require('../src/utils/timelineMediaAccess'),
    '../utils/uploadMagicBytes': require('../src/utils/uploadMagicBytes'),
    '../services/timelineMediaDelivery.service': require('../src/services/timelineMediaDelivery.service'),
    '../services/subscriptions/subscriptionPlans': require('../src/services/subscriptions/subscriptionPlans'),
  }
  const context = {
    module: { exports: {} }, Buffer,
    __dirname: path.resolve(__dirname, '../src/config'),
    process: { env: configured ? { NODE_ENV: 'test', CLOUDINARY_CLOUD_NAME: 'fixture', CLOUDINARY_API_KEY: 'synthetic-key', CLOUDINARY_API_SECRET: 'synthetic-secret' } : { NODE_ENV: 'test' } },
    require(name) { assert.ok(name in modules, `Unexpected module ${name}`); return modules[name] },
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/config/upload.js'), 'utf8'), context)
  return { state, upload: context.module.exports }
}
const file = { buffer: Buffer.from('synthetic-media'), originalname: 'fixture.jpeg', mimetype: 'image/jpeg' }

describe('P0 timeline storage privacy', () => {
  it('uploads new cloud timeline objects as authenticated and persists no delivery capability', async () => {
    const f = uploadFixture()
    const result = await f.upload.uploadBufferToCloudinary(file, { folder: 'posts', resourceType: 'image', privateTimeline: true })
    assert.equal(f.state.options[0].type, 'authenticated')
    assert.equal(f.state.options[0].use_filename, false)
    assert.equal(f.state.options[0].overwrite, false)
    assert.equal(result.secure_url, 'timeline-private:cloudinary/jpg')
    assert.equal(result.url, undefined)
    assert.equal(f.state.writes.length, 0)
    assert.equal(f.state.unlinks.length, 0)
    assert.equal(f.state.destroyed.length, 0)
  })

  it('rejects an unconfirmed public provider result and preserves existing objects', async () => {
    const f = uploadFixture()
    f.state.result.type = 'upload'
    await assert.rejects(f.upload.uploadBufferToCloudinary(file, { folder: 'posts', privateTimeline: true }), { statusCode: 503 })
    assert.equal(f.state.destroyed.length, 0)
    assert.equal(f.state.unlinks.length, 0)
  })

  it('sanitizes provider upload errors', async () => {
    const f = uploadFixture()
    f.state.error = new Error('signed-fixture-provider-secret')
    await assert.rejects(f.upload.uploadBufferToCloudinary(file, { folder: 'posts', privateTimeline: true }), (error) => {
      assert.equal(error.statusCode, 503)
      assert.ok(!error.message.includes('signed-fixture-provider-secret'))
      return true
    })
  })

  it('stores local timeline uploads only in posts with MIME-derived extensions', async () => {
    const f = uploadFixture(false)
    const result = await f.upload.uploadBufferToCloudinary({ ...file, originalname: 'fixture.png' }, { folder: 'posts', resourceType: 'image', privateTimeline: true })
    assert.match(result.public_id, /^local\/posts\/[a-zA-Z0-9-]+\.jpg$/)
    assert.equal(f.state.writes.length, 1)
    assert.equal(path.dirname(f.state.writes[0].file), path.resolve(__dirname, '../uploads/posts'))
    assert.equal(f.state.options.length, 0)
    assert.equal(f.state.unlinks.length, 0)
  })

  it('does not change public upload behavior for unrelated media folders', async () => {
    const f = uploadFixture()
    const result = await f.upload.uploadBufferToCloudinary(file, { folder: 'avatars', resourceType: 'image' })
    assert.equal(f.state.options[0].type, undefined)
    assert.equal(result.secure_url, 'https://provider.invalid/signed-fixture')
  })

  it('passes authenticated delivery type only when an explicit deletion targets new private cloud media', async () => {
    const f = uploadFixture()
    await f.upload.deleteStoredMedia('timeline-private:cloudinary/jpg', 'test/posts/fixture', 'image')
    assert.equal(f.state.destroyed[0].options.type, 'authenticated')
    assert.equal(f.state.destroyed[0].options.invalidate, true)
    await f.upload.deleteStoredMedia('https://provider.invalid/legacy.jpg', 'test/posts/legacy', 'image')
    assert.equal(f.state.destroyed[1].options.type, undefined)
    assert.equal(f.state.unlinks.length, 0)
  })
})
