import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createTimelineMediaResource, isTimelineVideo, loadTimelineMediaBlob } from '../src/services/api/timelineMediaClient.ts'

const imageUrl = '/api/users/posts/10000000-0000-4000-8000-000000000001/media/7/image'
const videoUrl = imageUrl.replace('/image', '/video')
const mediaResponse = () => new Response(new Blob(['fixture'], { type: 'image/jpeg' }))

describe('P0 authenticated timeline media client', () => {
  it('uses only the authenticated API adapter, with no storage URL or query capability', async () => {
    const blob = await loadTimelineMediaBlob(imageUrl, {
      readSessionToken: () => 'fixture-session',
      fetchMedia: async (url, options) => {
        assert.equal(url, imageUrl.slice(4))
        assert.equal(options.cache, 'no-store')
        assert.equal(options.redirect, 'error')
        assert.ok(!url.includes('fixture-session'))
        return mediaResponse()
      },
    }, new AbortController().signal)
    assert.equal(blob.type, 'image/jpeg')
    assert.equal(isTimelineVideo(videoUrl), true)
    assert.equal(isTimelineVideo(imageUrl), false)
  })

  it('blocks old public URLs, query credentials, and missing sessions before fetching', async () => {
    const dependencies = { readSessionToken: () => 'fixture', fetchMedia: async () => { assert.fail('Must not fetch') } }
    for (const url of ['https://media.invalid/fixture.jpg', '/uploads/posts/fixture.jpg', `${imageUrl}?credential=fixture`]) {
      await assert.rejects(loadTimelineMediaBlob(url, dependencies, new AbortController().signal))
    }
    await assert.rejects(loadTimelineMediaBlob(imageUrl, { ...dependencies, readSessionToken: () => null }, new AbortController().signal))
  })

  it('rejects account/session changes while the request is pending', async () => {
    let token = 'fixture-a'
    await assert.rejects(loadTimelineMediaBlob(imageUrl, {
      readSessionToken: () => token,
      fetchMedia: async () => { token = 'fixture-b'; return mediaResponse() },
    }, new AbortController().signal), /Phiên/)
  })

  it('rechecks identity after blob decoding and rejects wrong MIME types or oversized responses', async () => {
    let token = 'fixture-a'
    const response = mediaResponse()
    response.blob = async () => { token = 'fixture-b'; return new Blob(['fixture'], { type: 'image/jpeg' }) }
    await assert.rejects(loadTimelineMediaBlob(imageUrl, { readSessionToken: () => token, fetchMedia: async () => response }, new AbortController().signal), /Phiên/)
    for (const res of [new Response('fixture', { headers: { 'content-type': 'text/plain' } }), new Response('', { headers: { 'content-length': String(51 * 1024 * 1024) } })]) {
      await assert.rejects(loadTimelineMediaBlob(imageUrl, { readSessionToken: () => 'fixture', fetchMedia: async () => res }, new AbortController().signal))
    }
  })

  it('surfaces rollout and permission failures without falling back to a public URL', async () => {
    await assert.rejects(loadTimelineMediaBlob(imageUrl, {
      readSessionToken: () => 'fixture',
      fetchMedia: async () => new Response(JSON.stringify({ message: 'rollout blocked' }), { status: 409 }),
    }, new AbortController().signal), /rollout blocked/)
  })

  it('releases object URLs exactly once and suppresses late work after cleanup', async () => {
    const revoked: string[] = []
    const dependencies = {
      readSessionToken: () => 'fixture', fetchMedia: async () => mediaResponse(),
      createObjectURL: () => 'blob:fixture', revokeObjectURL: (url: string) => { revoked.push(url) },
    }
    let ready = ''
    const resource = createTimelineMediaResource(imageUrl, dependencies, (url) => { ready = url }, assert.fail)
    await resource.ready
    assert.equal(ready, 'blob:fixture')
    resource.release()
    resource.release()
    assert.deepEqual(revoked, ['blob:fixture'])
    const stopped = createTimelineMediaResource(imageUrl, dependencies, () => assert.fail('Late result'), assert.fail)
    stopped.release()
    await stopped.ready
    assert.deepEqual(revoked, ['blob:fixture'])
  })
})
