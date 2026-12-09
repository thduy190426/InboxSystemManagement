const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { toPublicUser } = require('../src/controllers/core/user.controller')
const { shouldUseLocalUploadFallback } = require('../src/config/upload')

describe('auth & cover persistence', () => {
  it('toPublicUser preserves coverUrl, profile fields, and normalized birthDate', () => {
    const dto = toPublicUser({
      id: 42,
      public_id: 'user-uuid-42',
      full_name: 'Nguyen Van A',
      display_name: 'Van A',
      handle: 'vana',
      email: 'vana@example.com',
      avatar_url: 'https://res.cloudinary.com/demo/image/upload/v1/avatar.jpg',
      cover_url: 'https://res.cloudinary.com/demo/image/upload/v1/cover.jpg',
      bio: 'Hello world',
      status_message: 'Working',
      status_emoji: '💻',
      birth_date: new Date('1998-05-14T00:00:00.000Z'),
      role: 'user',
      presence: 'online',
      is_email_verified: 1,
      two_factor_enabled: 0,
    })

    assert.equal(dto.id, 'user-uuid-42')
    assert.equal(dto.userId, 42)
    assert.equal(dto.coverUrl, 'https://res.cloudinary.com/demo/image/upload/v1/cover.jpg')
    assert.equal(dto.avatarUrl, 'https://res.cloudinary.com/demo/image/upload/v1/avatar.jpg')
    assert.equal(dto.bio, 'Hello world')
    assert.equal(dto.statusMessage, 'Working')
    assert.equal(dto.statusEmoji, '💻')
    assert.equal(dto.birthDate, '1998-05-14')
  })

  it('auth.controller uses shared toPublicUser and selects cover_url on login/lookup queries', () => {
    const authSrc = fs.readFileSync(
      path.resolve(__dirname, '../src/controllers/system/auth.controller.js'),
      'utf8',
    )
    assert.match(authSrc, /require\(['"]\.\.\/core\/user\.controller['"]\)/)
    const coverMatches = authSrc.match(/\bcover_url\b/g) || []
    assert.ok(coverMatches.length >= 2, 'Expected both getUserById and getUserByEmail to select cover_url')
  })

  it('shouldUseLocalUploadFallback handles dev, production, and ALLOW_LOCAL_UPLOADS correctly', () => {
    const prevEnv = {
      NODE_ENV: process.env.NODE_ENV,
      ALLOW_LOCAL_UPLOADS: process.env.ALLOW_LOCAL_UPLOADS,
      CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
      CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
      CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
    }
    try {
      delete process.env.CLOUDINARY_CLOUD_NAME
      delete process.env.CLOUDINARY_API_KEY
      delete process.env.CLOUDINARY_API_SECRET

      process.env.NODE_ENV = 'development'
      delete process.env.ALLOW_LOCAL_UPLOADS
      assert.equal(shouldUseLocalUploadFallback(), true)

      process.env.NODE_ENV = 'production'
      assert.equal(shouldUseLocalUploadFallback(), false)

      process.env.ALLOW_LOCAL_UPLOADS = 'true'
      assert.equal(shouldUseLocalUploadFallback(), true)

      process.env.CLOUDINARY_CLOUD_NAME = 'demo'
      process.env.CLOUDINARY_API_KEY = 'key'
      process.env.CLOUDINARY_API_SECRET = 'secret'
      assert.equal(shouldUseLocalUploadFallback(), false)
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  })
})
