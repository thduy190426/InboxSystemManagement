const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeStoryMusicTrim,
  sanitizeAndModerateStoryContent,
} = require('../src/controllers/core/story.controller');

describe('Story music segment trim metadata sanitization', () => {
  it('clamps and rounds valid startTime and duration values', () => {
    assert.deepEqual(
      normalizeStoryMusicTrim({ startTime: 42.346, duration: 15.678 }),
      { startTime: 42.35, duration: 15.68 },
    );

    assert.deepEqual(
      normalizeStoryMusicTrim({ startTime: -5, duration: 0 }),
      { startTime: undefined, duration: undefined },
    );

    assert.deepEqual(
      normalizeStoryMusicTrim({ startTime: 99999, duration: 999 }),
      { startTime: 3600, duration: 300 },
    );
  });

  it('persists sanitized startTime and duration in story text_content JSON', async () => {
    const rawPayload = JSON.stringify({
      version: 2,
      caption: '',
      filter: 'normal',
      music: {
        id: 'custom-1',
        title: 'My Original Song',
        artist: 'Composer',
        url: 'https://res.cloudinary.com/demo/video/upload/song.wav',
        durationSeconds: 210,
        source: 'custom',
        startTime: 65.5,
        duration: 15,
      },
      overlays: [],
    });

    const res = await sanitizeAndModerateStoryContent(
      rawPayload,
      'https://res.cloudinary.com/demo/video/upload/trimmed.wav',
      'story-music/trimmed',
      { moderateTextFn: async (text) => ({ text, blocked: false }) },
    );

    assert.equal(res.blocked, false);
    const parsed = JSON.parse(res.textContent);
    assert.equal(parsed.music.url, 'https://res.cloudinary.com/demo/video/upload/trimmed.wav');
    assert.equal(parsed.music.startTime, 65.5);
    assert.equal(parsed.music.duration, 15);
    assert.equal(parsed.music.durationSeconds, 210);
    assert.equal(parsed.music.source, 'custom');
  });
});
