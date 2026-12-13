const fs = require('fs')
const path = require('path')
const { Readable, Transform } = require('stream')
const { pipeline } = require('stream/promises')

const MAX_TIMELINE_MEDIA_BYTES = 50 * 1024 * 1024

function createTimelineMediaDelivery({ uploadsDir, cloudinary, fetchImpl = globalThis.fetch, fsPromises = fs.promises }) {
  return async (req, res, storage) => {
    res.setHeader('Content-Type', storage.contentType)
    if (storage.storage === 'local') {
      const candidate = path.resolve(uploadsDir, 'posts', storage.filename)
      const real = await fsPromises.realpath(candidate)
      // Do not let a symlink/junction turn a validated filename into another file.
      if (path.relative(candidate, path.normalize(real)) !== '') {
        const error = new Error('Media not found')
        error.code = 'ENOENT'
        throw error
      }
      return new Promise((resolve, reject) => {
        res.sendFile(real, {
          acceptRanges: true, cacheControl: false, lastModified: false, etag: false, dotfiles: 'deny',
        }, (error) => error ? reject(error) : resolve())
      })
    }

    // Only the SDK generates this URL. Neither a client nor a DB URL selects an upstream origin.
    const signedUrl = cloudinary.utils.private_download_url(storage.publicId, storage.format, {
      resource_type: storage.contentType.startsWith('video/') ? 'video' : 'image',
      type: 'authenticated', attachment: false, secure: true,
      expires_at: Math.floor(Date.now() / 1000) + 60,
    })
    const abort = new AbortController()
    const onClose = () => abort.abort()
    res.once('close', onClose)
    const timeout = setTimeout(() => abort.abort(), 45000)
    let upstream
    try {
      // The blob adapter requests full files. Single ranges remain available for authenticated clients.
      const range = req.headers?.range
      if (range && !/^bytes=(\d+-\d*|-\d+)$/.test(range)) {
        res.status(416).end()
        return
      }
      upstream = await fetchImpl(signedUrl, {
        signal: abort.signal, redirect: 'error', cache: 'no-store',
        headers: range ? { Range: range } : {},
      })
      if (upstream.status === 416) { res.status(416).end(); return }
      if (![200, 206].includes(upstream.status) || !upstream.body) throw new Error('Media unavailable')
      const length = Number(upstream.headers.get('content-length'))
      if (length > MAX_TIMELINE_MEDIA_BYTES) throw new Error('Media too large')
      if (upstream.status === 206) {
        const contentRange = upstream.headers.get('content-range') || ''
        if (!range || !/^bytes \d+-\d+\/\d+$/.test(contentRange)) throw new Error('Invalid range response')
        res.setHeader('Content-Range', contentRange)
      }
      res.status(upstream.status)
      res.setHeader('Accept-Ranges', 'bytes')
      let bytes = 0
      const limiter = new Transform({
        transform(chunk, _encoding, callback) {
          bytes += chunk.length
          callback(bytes > MAX_TIMELINE_MEDIA_BYTES ? new Error('Media too large') : null, chunk)
        },
      })
      await pipeline(Readable.fromWeb(upstream.body), limiter, res)
    } finally {
      clearTimeout(timeout)
      res.removeListener('close', onClose)
      abort.abort()
      if (upstream?.body && !upstream.body.locked) await upstream.body.cancel().catch(() => {})
    }
  }
}

module.exports = { MAX_TIMELINE_MEDIA_BYTES, createTimelineMediaDelivery }
