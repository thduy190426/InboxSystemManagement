const logger = require('../utils/logger');

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const UPSTREAM_TIMEOUT_MS = 6500;
const DEFAULT_LIMIT = 18;
const MAX_LIMIT = 30;
const MAX_QUERY_LENGTH = 100;

const CATEGORY_PRESETS = Object.freeze({
  trending: { term: 'top hits vpop pop', country: 'VN' },
  vpop: { term: 'vpop nhac tre viet nam', country: 'VN' },
  usuk: { term: 'billboard pop hits', country: 'US' },
  lofi: { term: 'lofi chill beats', country: 'US' },
  edm: { term: 'edm remix dance', country: 'US' },
  acoustic: { term: 'acoustic ballad chill', country: 'VN' },
});

const musicCache = new Map();
const inflightSearches = new Map();

function sanitizeHttpsMediaUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const hostname = parsed.hostname.toLowerCase();
    if (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname.endsWith('.local') ||
      hostname.startsWith('10.') ||
      hostname.startsWith('192.168.')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function upscaleItunesArtwork(rawUrl) {
  const safe = sanitizeHttpsMediaUrl(rawUrl);
  if (!safe) return null;
  return safe.replace(/\/\d+x\d+bb\./i, '/300x300bb.');
}

function normalizeTrackText(value, maxLen = 120) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, maxLen);
}

function normalizeItunesItem(item) {
  if (!item || typeof item !== 'object') return null;
  const previewUrl = sanitizeHttpsMediaUrl(item.previewUrl);
  const title = normalizeTrackText(item.trackName || item.collectionName, 120);
  if (!previewUrl || !title) return null;

  const artist = normalizeTrackText(item.artistName, 120) || 'Unknown Artist';
  const album = normalizeTrackText(item.collectionName, 120) || undefined;
  const artworkUrl =
    upscaleItunesArtwork(item.artworkUrl100) ||
    upscaleItunesArtwork(item.artworkUrl60) ||
    null;

  const rawDurationMs = Number(item.trackTimeMillis);
  const durationSeconds =
    Number.isFinite(rawDurationMs) && rawDurationMs > 0
      ? Math.max(1, Math.min(3600, Math.round(rawDurationMs / 1000)))
      : 30;

  return {
    id: `itunes:${String(item.trackId || `${title}-${artist}`).slice(0, 48)}`,
    title,
    artist,
    ...(album ? { album } : {}),
    previewUrl,
    url: previewUrl,
    artworkUrl,
    durationSeconds,
    previewDurationSeconds: 30,
    source: 'itunes',
  };
}

function normalizeDeezerItem(item) {
  if (!item || typeof item !== 'object') return null;
  const previewUrl = sanitizeHttpsMediaUrl(item.preview);
  const title = normalizeTrackText(item.title || item.title_short, 120);
  if (!previewUrl || !title) return null;

  const artist = normalizeTrackText(item.artist?.name, 120) || 'Unknown Artist';
  const album = normalizeTrackText(item.album?.title, 120) || undefined;
  const artworkUrl =
    sanitizeHttpsMediaUrl(item.album?.cover_medium) ||
    sanitizeHttpsMediaUrl(item.album?.cover_big) ||
    sanitizeHttpsMediaUrl(item.album?.cover) ||
    null;

  const rawDurationSec = Number(item.duration);
  const durationSeconds =
    Number.isFinite(rawDurationSec) && rawDurationSec > 0
      ? Math.max(1, Math.min(3600, Math.round(rawDurationSec)))
      : 30;

  return {
    id: `deezer:${String(item.id || `${title}-${artist}`).slice(0, 48)}`,
    title,
    artist,
    ...(album ? { album } : {}),
    previewUrl,
    url: previewUrl,
    artworkUrl,
    durationSeconds,
    previewDurationSeconds: 30,
    source: 'deezer',
  };
}

function deduplicateTracks(tracks) {
  const seen = new Set();
  const result = [];
  for (const track of tracks) {
    if (!track) continue;
    const dedupeKey = `${track.title.toLowerCase()}::${track.artist.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    result.push(track);
  }
  return result;
}

function getCachedEntry(cacheKey) {
  const entry = musicCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt >= CACHE_TTL_MS) {
    musicCache.delete(cacheKey);
    return null;
  }
  // Refresh LRU order
  musicCache.delete(cacheKey);
  musicCache.set(cacheKey, entry);
  return entry;
}

function setCachedEntry(cacheKey, value) {
  if (musicCache.has(cacheKey)) {
    musicCache.delete(cacheKey);
  }
  while (musicCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = musicCache.keys().next().value;
    if (oldestKey === undefined) break;
    musicCache.delete(oldestKey);
  }
  musicCache.set(cacheKey, {
    ...value,
    cachedAt: Date.now(),
  });
}

function clearMusicCache() {
  musicCache.clear();
  inflightSearches.clear();
}

function createTimeoutSignal(timeoutMs) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return { signal: AbortSignal.timeout(timeoutMs), cleanup: () => {} };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timer),
  };
}

async function fetchJsonWithTimeout(url, fetchImpl = fetch) {
  const { signal, cleanup } = createTimeoutSignal(UPSTREAM_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'TDuyyMessage/1.0 (+music-search)',
      },
      signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    cleanup();
  }
}

async function fetchFromItunes(term, country, limit, fetchImpl) {
  const params = new URLSearchParams({
    term,
    media: 'music',
    entity: 'song',
    limit: String(Math.min(MAX_LIMIT, limit + 6)),
    country: country || 'VN',
  });
  const payload = await fetchJsonWithTimeout(
    `https://itunes.apple.com/search?${params.toString()}`,
    fetchImpl,
  );
  const rawList = Array.isArray(payload?.results) ? payload.results : [];
  return deduplicateTracks(rawList.map(normalizeItunesItem)).slice(0, limit);
}

async function fetchFromDeezer(term, limit, fetchImpl) {
  const params = new URLSearchParams({
    q: term,
    limit: String(Math.min(MAX_LIMIT, limit + 6)),
  });
  const payload = await fetchJsonWithTimeout(
    `https://api.deezer.com/search?${params.toString()}`,
    fetchImpl,
  );
  const rawList = Array.isArray(payload?.data) ? payload.data : [];
  return deduplicateTracks(rawList.map(normalizeDeezerItem)).slice(0, limit);
}

function resolveCategoryAndTerm(rawQuery, rawCategory) {
  const cleanCategory =
    typeof rawCategory === 'string' && Object.prototype.hasOwnProperty.call(CATEGORY_PRESETS, rawCategory.trim().toLowerCase())
      ? rawCategory.trim().toLowerCase()
      : 'trending';
  const preset = CATEGORY_PRESETS[cleanCategory];
  const cleanQuery = typeof rawQuery === 'string' ? rawQuery.trim().slice(0, MAX_QUERY_LENGTH) : '';

  if (cleanQuery) {
    return {
      query: cleanQuery,
      category: cleanCategory,
      searchTerm: cleanQuery,
      country: cleanCategory === 'usuk' || cleanCategory === 'lofi' || cleanCategory === 'edm' ? 'US' : 'VN',
      isPreset: false,
    };
  }

  return {
    query: '',
    category: cleanCategory,
    searchTerm: preset.term,
    country: preset.country,
    isPreset: true,
  };
}

async function searchMusicTracks({ query = '', category = 'trending', limit = DEFAULT_LIMIT, fetchImpl = fetch } = {}) {
  const safeLimit = Math.max(1, Math.min(MAX_LIMIT, Number.parseInt(limit, 10) || DEFAULT_LIMIT));
  const resolved = resolveCategoryAndTerm(query, category);
  const cacheKey = `${resolved.searchTerm.toLowerCase()}|${resolved.country}|${safeLimit}`;

  const cached = getCachedEntry(cacheKey);
  if (cached) {
    return {
      query: resolved.query,
      category: resolved.category,
      isPreset: resolved.isPreset,
      source: cached.source,
      cached: true,
      tracks: cached.tracks,
    };
  }

  if (inflightSearches.has(cacheKey)) {
    return inflightSearches.get(cacheKey);
  }

  const runPromise = (async () => {
    let tracks = [];
    let source = 'itunes';
    let itunesFailed = false;
    let deezerFailed = false;

    try {
      tracks = await fetchFromItunes(resolved.searchTerm, resolved.country, safeLimit, fetchImpl);
    } catch (err) {
      itunesFailed = true;
      logger.warn('[musicSearch] iTunes lookup failed, falling back to Deezer:', err?.message || err);
    }

    if (tracks.length === 0) {
      try {
        const deezerTracks = await fetchFromDeezer(resolved.searchTerm, safeLimit, fetchImpl);
        if (deezerTracks.length > 0) {
          tracks = deezerTracks;
          source = 'deezer';
        }
      } catch (err) {
        deezerFailed = true;
        logger.warn('[musicSearch] Deezer fallback failed:', err?.message || err);
      }
    }

    if (tracks.length === 0 && itunesFailed && deezerFailed) {
      const error = new Error('UPSTREAM_MUSIC_UNAVAILABLE');
      error.code = 'UPSTREAM_MUSIC_UNAVAILABLE';
      throw error;
    }

    setCachedEntry(cacheKey, { source, tracks });
    return {
      query: resolved.query,
      category: resolved.category,
      isPreset: resolved.isPreset,
      source,
      cached: false,
      tracks,
    };
  })().finally(() => {
    inflightSearches.delete(cacheKey);
  });

  inflightSearches.set(cacheKey, runPromise);
  return runPromise;
}

module.exports = {
  CATEGORY_PRESETS,
  MAX_QUERY_LENGTH,
  MAX_LIMIT,
  sanitizeHttpsMediaUrl,
  upscaleItunesArtwork,
  normalizeItunesItem,
  normalizeDeezerItem,
  deduplicateTracks,
  searchMusicTracks,
  clearMusicCache,
};
