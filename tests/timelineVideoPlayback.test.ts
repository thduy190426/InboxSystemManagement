import assert from 'node:assert/strict'
import test from 'node:test'
import {
  acquireExternalVideoPause,
  clearAllVideoPlaybackStates,
  getVideoPlaybackState,
  markVideoPlaybackCompleted,
  notifyAutoPlayVideoCompleted,
  registerAutoPlayVideo,
  resetAutoPlayCoordinatorForTests,
  saveVideoPlaybackProgress,
  unregisterAutoPlayVideo,
  updateAutoPlayVideoRatio,
} from '../src/components/profile/timelineVideoPlaybackStore.ts'

test('saves mid-way video progress and marks completed once finished', () => {
  resetAutoPlayCoordinatorForTests()

  const initial = getVideoPlaybackState('/api/timeline/media/video/a.mp4')
  assert.deepEqual(initial, { currentTime: 0, ended: false })

  const saved = saveVideoPlaybackProgress('/api/timeline/media/video/a.mp4', 12.4, 30)
  assert.deepEqual(saved, { currentTime: 12.4, ended: false })
  assert.equal(getVideoPlaybackState('/api/timeline/media/video/a.mp4').currentTime, 12.4)

  const nearEnd = saveVideoPlaybackProgress('/api/timeline/media/video/a.mp4', 29.9, 30)
  assert.deepEqual(nearEnd, { currentTime: 0, ended: true })

  markVideoPlaybackCompleted('/api/timeline/media/video/b.mp4')
  assert.deepEqual(getVideoPlaybackState('/api/timeline/media/video/b.mp4'), {
    currentTime: 0,
    ended: true,
  })

  clearAllVideoPlaybackStates()
  assert.deepEqual(getVideoPlaybackState('/api/timeline/media/video/a.mp4'), {
    currentTime: 0,
    ended: false,
  })
})

test('coordinator auto-plays only one visible video, pauses on leave, and never replays ended video', () => {
  resetAutoPlayCoordinatorForTests()

  const events: string[] = []
  const keyA = '/api/timeline/media/video/a.mp4'
  const keyB = '/api/timeline/media/video/b.mp4'

  registerAutoPlayVideo('vid-a', {
    canAutoPlay: () => !getVideoPlaybackState(keyA).ended,
    play: () => events.push('play:a'),
    pause: () => events.push('pause:a'),
  })
  registerAutoPlayVideo('vid-b', {
    canAutoPlay: () => !getVideoPlaybackState(keyB).ended,
    play: () => events.push('play:b'),
    pause: () => events.push('pause:b'),
  })

  // Scrolling onto video A
  updateAutoPlayVideoRatio('vid-a', 0.7)
  assert.deepEqual(events, ['play:a'])

  // Scrolling away from A (mid-way) saves progress and pauses
  saveVideoPlaybackProgress(keyA, 9.5, 40)
  updateAutoPlayVideoRatio('vid-a', 0.1)
  assert.deepEqual(events, ['play:a', 'pause:a'])
  assert.equal(getVideoPlaybackState(keyA).currentTime, 9.5)

  // Scrolling back onto A resumes it
  updateAutoPlayVideoRatio('vid-a', 0.8)
  assert.deepEqual(events, ['play:a', 'pause:a', 'play:a'])

  // Video B becomes much more visible -> pauses A, plays B
  updateAutoPlayVideoRatio('vid-b', 0.96)
  assert.deepEqual(events, ['play:a', 'pause:a', 'play:a', 'pause:a', 'play:b'])

  // Lightbox opens -> pauses B; closing resumes B
  const release = acquireExternalVideoPause()
  assert.deepEqual(events, ['play:a', 'pause:a', 'play:a', 'pause:a', 'play:b', 'pause:b'])
  release()
  assert.deepEqual(events, ['play:a', 'pause:a', 'play:a', 'pause:a', 'play:b', 'pause:b', 'play:b'])

  // Video B finishes -> never auto-plays again even when scrolled away and back
  markVideoPlaybackCompleted(keyB)
  notifyAutoPlayVideoCompleted('vid-b')
  events.length = 0
  updateAutoPlayVideoRatio('vid-b', 0)
  updateAutoPlayVideoRatio('vid-b', 1)
  assert.equal(events.includes('play:b'), false)

  unregisterAutoPlayVideo('vid-a')
  unregisterAutoPlayVideo('vid-b')
})
