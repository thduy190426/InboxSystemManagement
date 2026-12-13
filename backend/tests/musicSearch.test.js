const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const {
  sanitizeHttpsMediaUrl,
  upscaleItunesArtwork,
  normalizeItunesItem,
  normalizeDeezerItem,
  searchMusicTracks,
  clearMusicCache,
} = require('../src/services/musicSearch.service');
const musicController = require('../src/controllers/core/music.controller');

describe('Music search service & controller', () => {
  beforeEach(() => {
    clearMusicCache();
  });

  it('sanitizes HTTPS media URLs and rejects unsafe schemes or local hosts', () => {
    assert.equal(
      sanitizeHttpsMediaUrl('https://audio-ssl.itunes.apple.com/itunes-assets/track.m4a'),
      'https://audio-ssl.itunes.apple.com/itunes-assets/track.m4a',
    );
    assert.equal(sanitizeHttpsMediaUrl('http://example.com/track.mp3'), null);
    assert.equal(sanitizeHttpsMediaUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeHttpsMediaUrl('https://localhost/audio.mp3'), null);
    assert.equal(sanitizeHttpsMediaUrl('https://user:pass@example.com/a.mp3'), null);
    assert.equal(
      upscaleItunesArtwork('https://is1-ssl.mzstatic.com/image/thumb/Music/v4/100x100bb.jpg'),
      'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/300x300bb.jpg',
    );
  });

  it('normalizes iTunes items and skips entries missing valid preview URLs', () => {
    const normalized = normalizeItunesItem({
      trackId: 123456,
      trackName: 'Chúng Ta Của Tương Lai',
      artistName: 'Sơn Tùng M-TP',
      collectionName: 'Single',
      previewUrl: 'https://audio-ssl.itunes.apple.com/preview.m4a',
      artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
      trackTimeMillis: 245000,
    });

    assert.equal(normalized.id, 'itunes:123456');
    assert.equal(normalized.title, 'Chúng Ta Của Tương Lai');
    assert.equal(normalized.artist, 'Sơn Tùng M-TP');
    assert.equal(normalized.previewUrl, 'https://audio-ssl.itunes.apple.com/preview.m4a');
    assert.equal(normalized.artworkUrl, 'https://is1-ssl.mzstatic.com/image/thumb/300x300bb.jpg');
    assert.equal(normalized.durationSeconds, 245);
    assert.equal(normalized.source, 'itunes');

    assert.equal(
      normalizeItunesItem({ trackId: 99, trackName: 'No Preview', artistName: 'X', previewUrl: 'http://bad.com/a.mp3' }),
      null,
    );
  });

  it('uses iTunes primarily, caches results, and falls back to Deezer when iTunes fails or returns empty', async () => {
    let calls = 0;
    const mockFetch = async (url) => {
      calls += 1;
      if (url.includes('itunes.apple.com')) {
        if (url.includes('fallback-case')) {
          return { ok: false, status: 429, async json() { return {}; } };
        }
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              results: [
                {
                  trackId: 777,
                  trackName: 'Nơi Này Có Anh',
                  artistName: 'Sơn Tùng M-TP',
                  previewUrl: 'https://audio-ssl.itunes.apple.com/a.m4a',
                  artworkUrl100: 'https://is1-ssl.mzstatic.com/100x100bb.jpg',
                  trackTimeMillis: 260000,
                },
              ],
            };
          },
        };
      }

      if (url.includes('api.deezer.com')) {
        return {
          ok: true,
          status: 200,
          async json() {
            return {
              data: [
                {
                  id: 888,
                  title: 'Deezer Track',
                  artist: { name: 'Deezer Artist' },
                  album: { title: 'Album', cover_medium: 'https://e-cdns-images.dzcdn.net/cover.jpg' },
                  preview: 'https://cdnt-preview.dzcdn.net/sample.mp3',
                  duration: 210,
                },
              ],
            };
          },
        };
      }

      throw new Error(`Unexpected URL: ${url}`);
    };

    const first = await searchMusicTracks({ query: 'noi nay co anh', fetchImpl: mockFetch });
    assert.equal(first.source, 'itunes');
    assert.equal(first.cached, false);
    assert.equal(first.tracks.length, 1);

    const second = await searchMusicTracks({ query: 'noi nay co anh', fetchImpl: mockFetch });
    assert.equal(second.cached, true);
    assert.equal(calls, 1);

    const fallback = await searchMusicTracks({ query: 'fallback-case', fetchImpl: mockFetch });
    assert.equal(fallback.source, 'deezer');
    assert.equal(fallback.tracks.length, 1);
    assert.equal(fallback.tracks[0].source, 'deezer');
    assert.equal(fallback.tracks[0].artworkUrl, 'https://e-cdns-images.dzcdn.net/cover.jpg');
  });

  it('normalizes Deezer track items safely', () => {
    const item = normalizeDeezerItem({
      id: 42,
      title: 'Midnight Rain',
      artist: { name: 'Tester' },
      album: { title: 'Dream', cover_medium: 'https://e-cdns-images.dzcdn.net/mid.jpg' },
      preview: 'https://cdnt-preview.dzcdn.net/mid.mp3',
      duration: 185,
    });
    assert.equal(item.id, 'deezer:42');
    assert.equal(item.durationSeconds, 185);
    assert.equal(item.source, 'deezer');
  });

  it('returns 422 on overly long queries or unknown categories', async () => {
    const makeRes = () => ({
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; return this; },
    });

    const longRes = makeRes();
    await musicController.searchMusic(
      { query: { q: 'a'.repeat(120) } },
      longRes,
      (err) => { throw err; },
    );
    assert.equal(longRes.statusCode, 422);
    assert.equal(longRes.body.code, 'MUSIC_QUERY_TOO_LONG');

    const badCatRes = makeRes();
    await musicController.searchMusic(
      { query: { q: 'pop', category: 'invalid_genre' } },
      badCatRes,
      (err) => { throw err; },
    );
    assert.equal(badCatRes.statusCode, 422);
    assert.equal(badCatRes.body.code, 'INVALID_MUSIC_CATEGORY');
  });
});
