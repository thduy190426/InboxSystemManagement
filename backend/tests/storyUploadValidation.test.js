const { describe, it } = require('node:test')
const assert = require('node:assert/strict')

const { storyFileFilter } = require('../src/utils/storyUploadFilter')

function runFilter(file) {
  return new Promise((resolve) => {
    storyFileFilter({}, file, (err, accepted) => {
      resolve({ err, accepted, mimetype: file.mimetype })
    })
  })
}

describe('storyFileFilter upload validation', () => {
  it('accepts standard image and video uploads including extensionless blobs and .jfif', async () => {
    const blobImg = await runFilter({ fieldname: 'media', originalname: 'blob', mimetype: 'image/jpeg' })
    assert.equal(blobImg.err, null)
    assert.equal(blobImg.accepted, true)

    const jfifImg = await runFilter({ fieldname: 'media', originalname: 'photo.jfif', mimetype: 'image/jfif' })
    assert.equal(jfifImg.err, null)
    assert.equal(jfifImg.accepted, true)
    assert.equal(jfifImg.mimetype, 'image/jpeg')

    const m4vVideo = await runFilter({ fieldname: 'media', originalname: 'clip.m4v', mimetype: 'video/x-m4v' })
    assert.equal(m4vVideo.err, null)
    assert.equal(m4vVideo.accepted, true)
    assert.equal(m4vVideo.mimetype, 'video/mp4')

    const octetPng = await runFilter({ fieldname: 'media', originalname: 'capture.png', mimetype: 'application/octet-stream' })
    assert.equal(octetPng.err, null)
    assert.equal(octetPng.accepted, true)
    assert.equal(octetPng.mimetype, 'image/png')

    const codecWebm = await runFilter({ fieldname: 'media', originalname: 'cam.webm', mimetype: 'video/webm;codecs=vp9,opus' })
    assert.equal(codecWebm.err, null)
    assert.equal(codecWebm.accepted, true)
    assert.equal(codecWebm.mimetype, 'video/webm')
  })

  it('rejects SVG, executables, and mismatched non-media files', async () => {
    const svg = await runFilter({ fieldname: 'media', originalname: 'vector.svg', mimetype: 'image/svg+xml' })
    assert.ok(svg.err)
    assert.equal(svg.err.statusCode, 422)

    const txtAsImg = await runFilter({ fieldname: 'media', originalname: 'notes.txt', mimetype: 'image/jpeg' })
    assert.ok(txtAsImg.err)
    assert.equal(txtAsImg.err.statusCode, 422)

    const exe = await runFilter({ fieldname: 'media', originalname: 'payload.exe', mimetype: 'application/x-msdownload' })
    assert.ok(exe.err)
    assert.equal(exe.err.statusCode, 422)
  })
})
