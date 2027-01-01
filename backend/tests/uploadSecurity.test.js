const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  hasDangerousHeaderBytes,
  hasDangerousZipEntries,
  magicBytesImageMiddleware,
  magicBytesMessageMiddleware,
} = require('../src/utils/uploadMagicBytes')

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
  }
}

describe('Upload security magic-byte and archive checks', () => {
  it('blocks executable headers disguised as PDF or TXT', () => {
    const mz = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00])
    assert.equal(hasDangerousHeaderBytes(mz), true)

    const elf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01])
    assert.equal(hasDangerousHeaderBytes(elf), true)

    const res = makeRes()
    let nextCalled = false
    magicBytesMessageMiddleware({ file: { mimetype: 'application/pdf', buffer: mz } }, res, () => { nextCalled = true })
    assert.equal(nextCalled, false)
    assert.equal(res.statusCode, 422)
  })

  it('blocks XSS and null-bytes inside text/plain and text/csv uploads', () => {
    const xssRes = makeRes()
    let nextCalled = false
    magicBytesMessageMiddleware(
      { file: { mimetype: 'text/plain', buffer: Buffer.from('<script>alert(1)</script>') } },
      xssRes,
      () => { nextCalled = true },
    )
    assert.equal(nextCalled, false)
    assert.equal(xssRes.statusCode, 422)

    const okRes = makeRes()
    let okNext = false
    magicBytesMessageMiddleware(
      { file: { mimetype: 'text/plain', buffer: Buffer.from('Hello safe text file') } },
      okRes,
      () => { okNext = true },
    )
    assert.equal(okNext, true)
    assert.equal(okRes.statusCode, 200)
  })

  it('blocks ZIP archives containing executable or macro-enabled Office entries', () => {
    const name = Buffer.from('payload.exe', 'utf8')
    const zip = Buffer.alloc(30 + name.length)
    zip.writeUInt32LE(0x04034b50, 0)
    zip.writeUInt16LE(name.length, 26)
    name.copy(zip, 30)

    assert.equal(hasDangerousZipEntries(zip), true)

    const res = makeRes()
    let nextCalled = false
    magicBytesMessageMiddleware({ file: { mimetype: 'application/zip', buffer: zip } }, res, () => { nextCalled = true })
    assert.equal(nextCalled, false)
    assert.equal(res.statusCode, 422)
  })

  it('accepts MediaRecorder EBML webm video/audio with codec parameters and normalizes mimetype', () => {
    const webmBuf = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])
    const req = { file: { mimetype: 'video/webm;codecs=vp9,opus', buffer: webmBuf } }
    const res = makeRes()
    let nextCalled = false
    magicBytesMessageMiddleware(req, res, () => { nextCalled = true })
    assert.equal(nextCalled, true)
    assert.equal(res.statusCode, 200)
    assert.equal(req.file.mimetype, 'video/webm')
  })

  it('validates disk-stored uploads via file.path and unlinks rejected temp files', async () => {
    const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'upload-magic-test-'))
    const validPngPath = path.join(tmpDir, 'valid.png')
    const spoofedPdfPath = path.join(tmpDir, 'spoofed.pdf')
    await fs.promises.writeFile(validPngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    await fs.promises.writeFile(spoofedPdfPath, Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]))

    try {
      const okRes = makeRes()
      await new Promise((resolve, reject) => {
        magicBytesImageMiddleware(
          { file: { mimetype: 'image/png', path: validPngPath } },
          okRes,
          (err) => (err ? reject(err) : resolve()),
        )
      })
      assert.equal(okRes.statusCode, 200)
      assert.equal(fs.existsSync(validPngPath), true)

      const badRes = makeRes()
      const origJson = badRes.json.bind(badRes)
      await new Promise((resolve) => {
        badRes.json = (payload) => {
          origJson(payload)
          resolve()
          return badRes
        }
        magicBytesMessageMiddleware(
          { file: { mimetype: 'application/pdf', path: spoofedPdfPath } },
          badRes,
          () => resolve(),
        )
      })
      assert.equal(badRes.statusCode, 422)
      assert.equal(fs.existsSync(spoofedPdfPath), false)
    } finally {
      await fs.promises.rm(tmpDir, { recursive: true, force: true })
    }
  })
})
