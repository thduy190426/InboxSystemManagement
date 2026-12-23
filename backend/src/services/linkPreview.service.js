const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const { getPreviewFromContent } = require('link-preview-js');
const {
  assertSafeExternalUrl,
  isDisallowedHostname,
  isPrivateOrReservedIp,
  normalizeHostname,
} = require('../utils/networkSafety');

const previewCache = new Map();
const inFlightFetches = new Map();

const MAX_CACHE_ENTRIES = 500;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 4;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_OEMBED_BYTES = 128 * 1024;
const MAX_CONTENT_LENGTH_HEADER = 5 * 1024 * 1024;

let runtimeCacheTtlMs = CACHE_TTL_MS;
let runtimeFetchTimeoutMs = FETCH_TIMEOUT_MS;

function setLinkPreviewRuntimeConfig({ timeoutMs, cacheTtlHours } = {}) {
  const parsedTimeout = Number(timeoutMs);
  if (Number.isInteger(parsedTimeout) && parsedTimeout >= 1000 && parsedTimeout <= 15000) {
    runtimeFetchTimeoutMs = parsedTimeout;
  }
  const parsedHours = Number(cacheTtlHours);
  if (Number.isInteger(parsedHours) && parsedHours >= 1 && parsedHours <= 168) {
    runtimeCacheTtlMs = parsedHours * 60 * 60 * 1000;
  }
}

function resetLinkPreviewRuntimeConfig() {
  runtimeCacheTtlMs = CACHE_TTL_MS;
  runtimeFetchTimeoutMs = FETCH_TIMEOUT_MS;
}

function getLinkPreviewRuntimeConfig() {
  return {
    timeoutMs: runtimeFetchTimeoutMs,
    cacheTtlMs: runtimeCacheTtlMs,
  };
}

function isYouTubeUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const host = normalizeHostname(parsed.hostname).replace(/^www\./, '');
    if (host === 'youtu.be') {
      return parsed.pathname.length > 1;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      return (
        parsed.pathname === '/watch' ||
        parsed.pathname.startsWith('/shorts/') ||
        parsed.pathname.startsWith('/live/') ||
        parsed.pathname.startsWith('/embed/')
      );
    }
    return false;
  } catch {
    return false;
  }
}

function isTikTokUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const host = normalizeHostname(parsed.hostname).replace(/^www\./, '');
    return (
      host === 'tiktok.com' ||
      host === 'm.tiktok.com' ||
      host === 'vt.tiktok.com' ||
      host === 'vm.tiktok.com'
    ) && parsed.pathname.length > 1;
  } catch {
    return false;
  }
}

function isTikTokShortUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const host = normalizeHostname(parsed.hostname).replace(/^www\./, '');
    return host === 'vt.tiktok.com' || host === 'vm.tiktok.com';
  } catch {
    return false;
  }
}

function isInstagramUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const host = normalizeHostname(parsed.hostname).replace(/^www\./, '');
    return host === 'instagram.com' || host === 'm.instagram.com' || host === 'instagr.am';
  } catch {
    return false;
  }
}

function isInstagramVideoUrl(rawUrl) {
  if (!isInstagramUrl(rawUrl)) return false;
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    return /^\/(reel|reels|tv)\//i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function isFacebookUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const host = normalizeHostname(parsed.hostname).replace(/^www\./, '');
    return (
      host === 'facebook.com' ||
      host === 'm.facebook.com' ||
      host === 'web.facebook.com' ||
      host === 'fb.watch' ||
      host === 'fb.com'
    );
  } catch {
    return false;
  }
}

function isFacebookVideoUrl(rawUrl) {
  if (!isFacebookUrl(rawUrl)) return false;
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const host = normalizeHostname(parsed.hostname).replace(/^www\./, '');
    if (host === 'fb.watch') return true;
    return (
      /^\/(reel|watch)(\/|$)/i.test(parsed.pathname) ||
      /\/videos\//i.test(parsed.pathname) ||
      parsed.searchParams.has('v')
    );
  } catch {
    return false;
  }
}

function isZaloUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const host = normalizeHostname(parsed.hostname).replace(/^www\./, '');
    return (
      host === 'zalo.me' ||
      host === 'chat.zalo.me' ||
      host === 'oa.zalo.me' ||
      host === 'news.zalo.me' ||
      host === 'zaloapp.com'
    );
  } catch {
    return false;
  }
}

function inferKnownSiteMeta(rawUrl) {
  if (isYouTubeUrl(rawUrl)) {
    return { siteName: 'YouTube', favicon: 'https://www.youtube.com/favicon.ico', mediaType: 'video.other' };
  }
  if (isTikTokUrl(rawUrl)) {
    return { siteName: 'TikTok', favicon: 'https://www.tiktok.com/favicon.ico', mediaType: 'video.other' };
  }
  if (isInstagramUrl(rawUrl)) {
    return {
      siteName: 'Instagram',
      favicon: 'https://www.instagram.com/favicon.ico',
      mediaType: isInstagramVideoUrl(rawUrl) ? 'video.other' : undefined,
    };
  }
  if (isFacebookUrl(rawUrl)) {
    return {
      siteName: 'Facebook',
      favicon: 'https://www.facebook.com/favicon.ico',
      mediaType: isFacebookVideoUrl(rawUrl) ? 'video.other' : undefined,
    };
  }
  if (isZaloUrl(rawUrl)) {
    return {
      siteName: 'Zalo',
      favicon: 'https://zalo.me/favicon.ico',
      mediaType: undefined,
    };
  }
  return null;
}

function normalizeCacheKey(rawUrl) {
  const parsed = new URL(rawUrl);
  parsed.hash = '';
  if ((parsed.protocol === 'http:' && parsed.port === '80') || (parsed.protocol === 'https:' && parsed.port === '443')) {
    parsed.port = '';
  }
  return parsed.href;
}

function createPinnedLookup(expectedHostname, records) {
  return (hostname, options, cb) => {
    const callback = typeof options === 'function' ? options : cb;
    const normalized = normalizeHostname(hostname);
    if (normalized !== expectedHostname || !records || records.length === 0) {
      return callback(new Error('Pinned DNS mismatch'));
    }
    if (options && options.all) {
      return callback(null, records);
    }
    return callback(null, records[0].address, records[0].family);
  };
}

function requestSingleHop(resolvedTarget, signal) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(resolvedTarget.href);
    const transport = urlObj.protocol === 'https:' ? https : http;

    const req = transport.request(
      urlObj,
      {
        method: 'GET',
        lookup: createPinnedLookup(resolvedTarget.hostname, resolvedTarget.records),
        signal,
        headers: {
          'user-agent': 'InboxSystemManagement-LinkPreview/1.0 (+https://github.com)',
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/*;q=0.8,*/*;q=0.5',
          'accept-language': 'vi,en;q=0.9',
        },
      },
      (res) => {
        const statusCode = res.statusCode || 0;
        const headers = res.headers || {};

        if (statusCode >= 300 && statusCode < 400 && headers.location) {
          res.resume();
          req.destroy();
          resolve({
            redirectLocation: headers.location,
            statusCode,
            headers,
            url: resolvedTarget.href,
            data: '',
          });
          return;
        }

        if (statusCode < 200 || statusCode >= 400) {
          res.resume();
          req.destroy();
          reject(new Error(`Upstream responded with status ${statusCode}`));
          return;
        }

        const rawContentLength = Number.parseInt(String(headers['content-length'] || ''), 10);
        if (Number.isFinite(rawContentLength) && rawContentLength > MAX_CONTENT_LENGTH_HEADER) {
          res.resume();
          req.destroy();
          reject(new Error('Response exceeds max allowed content-length'));
          return;
        }

        const rawContentType = String(headers['content-type'] || '').toLowerCase();
        const mimeType = rawContentType.split(';')[0].trim();

        if (/^(image|video|audio)\//.test(mimeType)) {
          res.resume();
          req.destroy();
          resolve({
            statusCode,
            headers,
            url: resolvedTarget.href,
            data: '',
          });
          return;
        }

        const isHtmlLike = !mimeType || mimeType === 'text/html' || mimeType === 'application/xhtml+xml';
        if (!isHtmlLike) {
          res.resume();
          req.destroy();
          resolve({
            statusCode,
            headers,
            url: resolvedTarget.href,
            data: '',
          });
          return;
        }

        const chunks = [];
        let totalBytes = 0;
        let finished = false;

        const finalize = () => {
          if (finished) return;
          if (signal?.aborted) {
            finished = true;
            reject(signal.reason || new Error('Link preview fetch aborted'));
            return;
          }
          finished = true;
          resolve({
            statusCode,
            headers,
            url: resolvedTarget.href,
            data: Buffer.concat(chunks).toString('utf8'),
          });
        };

        res.on('data', (chunk) => {
          if (finished) return;
          const remaining = MAX_HTML_BYTES - totalBytes;
          if (remaining <= 0) {
            req.destroy();
            finalize();
            return;
          }
          const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
          chunks.push(slice);
          totalBytes += slice.length;

          if (totalBytes >= MAX_HTML_BYTES) {
            req.destroy();
            finalize();
          }
        });

        res.on('end', finalize);
        res.on('close', finalize);
        res.on('error', (err) => {
          if (!finished) {
            finished = true;
            reject(err);
          }
        });
      },
    );

    req.on('error', (err) => reject(err));
    req.end();
  });
}

async function fetchBoundedExternalHtml(initialResolved) {
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(new Error('Link preview fetch timeout')), runtimeFetchTimeoutMs);

  try {
    let current = initialResolved;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await requestSingleHop(current, controller.signal);
      if (response.redirectLocation) {
        if (hop >= MAX_REDIRECTS) {
          throw new Error('Too many redirects');
        }
        const nextHref = new URL(response.redirectLocation, current.href).href;
        current = await assertSafeExternalUrl(nextHref);
        continue;
      }
      return response;
    }
    throw new Error('Redirect limit exceeded');
  } finally {
    clearTimeout(timeoutHandle);
  }
}

function decodeBasicEntities(value) {
  if (!value) return '';
  return String(value)
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&#x0*27;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMetaTagContent(html, attrName, attrValue) {
  if (!html) return '';
  const escapedVal = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patternA = new RegExp(
    `<meta[^>]*\\b${attrName}\\s*=\\s*["']${escapedVal}["'][^>]*\\bcontent\\s*=\\s*["']([^"']*)["'][^>]*>`,
    'i',
  );
  const patternB = new RegExp(
    `<meta[^>]*\\bcontent\\s*=\\s*["']([^"']*)["'][^>]*\\b${attrName}\\s*=\\s*["']${escapedVal}["'][^>]*>`,
    'i',
  );
  const match = html.match(patternA) || html.match(patternB);
  return match ? decodeBasicEntities(match[1]) : '';
}

function sanitizeExternalAssetUrl(rawUrl, baseUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const resolved = baseUrl ? new URL(rawUrl.trim(), baseUrl) : new URL(rawUrl.trim());
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    if (resolved.username || resolved.password) {
      return null;
    }
    const hostname = normalizeHostname(resolved.hostname);
    if (isDisallowedHostname(hostname)) {
      return null;
    }
    if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
      return null;
    }
    return resolved.href;
  } catch {
    return null;
  }
}

function sanitizePreviewPayload(rawPreview, rawHtml, fallbackUrl) {
  const safeBaseUrl = sanitizeExternalAssetUrl(rawPreview?.url || fallbackUrl) || fallbackUrl;

  const rawTitle =
    rawPreview?.title ||
    extractMetaTagContent(rawHtml, 'name', 'twitter:title') ||
    extractMetaTagContent(rawHtml, 'property', 'twitter:title');

  const rawDesc =
    rawPreview?.description ||
    extractMetaTagContent(rawHtml, 'name', 'twitter:description') ||
    extractMetaTagContent(rawHtml, 'property', 'twitter:description');

  const candidateImages = [
    ...(Array.isArray(rawPreview?.images) ? rawPreview.images : []),
    extractMetaTagContent(rawHtml, 'property', 'og:image:secure_url'),
    extractMetaTagContent(rawHtml, 'name', 'twitter:image'),
    extractMetaTagContent(rawHtml, 'property', 'twitter:image'),
    extractMetaTagContent(rawHtml, 'name', 'twitter:image:src'),
  ];

  const safeImages = [];
  const seenImg = new Set();
  for (const img of candidateImages) {
    const clean = sanitizeExternalAssetUrl(img, safeBaseUrl);
    if (clean && !seenImg.has(clean)) {
      seenImg.add(clean);
      safeImages.push(clean);
      if (safeImages.length >= 4) break;
    }
  }

  const safeFavicons = [];
  const seenFav = new Set();
  for (const fav of Array.isArray(rawPreview?.favicons) ? rawPreview.favicons : []) {
    const clean = sanitizeExternalAssetUrl(fav, safeBaseUrl);
    if (clean && !seenFav.has(clean)) {
      seenFav.add(clean);
      safeFavicons.push(clean);
      if (safeFavicons.length >= 2) break;
    }
  }

  const safeVideos = [];
  for (const vid of Array.isArray(rawPreview?.videos) ? rawPreview.videos : []) {
    const cleanVidUrl = sanitizeExternalAssetUrl(vid?.url, safeBaseUrl);
    const cleanSecure = sanitizeExternalAssetUrl(vid?.secureUrl, safeBaseUrl);
    if (cleanVidUrl || cleanSecure) {
      safeVideos.push({
        url: cleanVidUrl || cleanSecure,
        ...(cleanSecure ? { secureUrl: cleanSecure } : {}),
        ...(typeof vid?.type === 'string' ? { type: vid.type.slice(0, 64) } : {}),
      });
      if (safeVideos.length >= 2) break;
    }
  }

  const title = decodeBasicEntities(rawTitle).slice(0, 300) || undefined;
  const description = decodeBasicEntities(rawDesc).slice(0, 600) || undefined;
  const siteName = rawPreview?.siteName ? decodeBasicEntities(rawPreview.siteName).slice(0, 120) : undefined;

  return {
    url: safeBaseUrl,
    ...(title ? { title } : {}),
    ...(siteName ? { siteName } : {}),
    ...(description ? { description } : {}),
    ...(typeof rawPreview?.mediaType === 'string' ? { mediaType: rawPreview.mediaType.slice(0, 64) } : {}),
    ...(typeof rawPreview?.contentType === 'string' ? { contentType: rawPreview.contentType.slice(0, 128) } : {}),
    images: safeImages,
    favicons: safeFavicons,
    videos: safeVideos,
  };
}

function getCachedPreview(cacheKey) {
  if (!previewCache.has(cacheKey)) return null;
  const entry = previewCache.get(cacheKey);
  if (Date.now() - entry.timestamp >= runtimeCacheTtlMs) {
    previewCache.delete(cacheKey);
    return null;
  }
  previewCache.delete(cacheKey);
  previewCache.set(cacheKey, entry);
  return entry.data;
}

function setCachedPreview(cacheKey, data) {
  if (previewCache.has(cacheKey)) {
    previewCache.delete(cacheKey);
  }
  previewCache.set(cacheKey, { data, timestamp: Date.now() });
  while (previewCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = previewCache.keys().next().value;
    previewCache.delete(oldestKey);
  }
}

function requestBoundedJson(resolvedTarget, signal, maxBytes = MAX_OEMBED_BYTES) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(resolvedTarget.href);
    const transport = urlObj.protocol === 'https:' ? https : http;

    const req = transport.request(
      urlObj,
      {
        method: 'GET',
        lookup: createPinnedLookup(resolvedTarget.hostname, resolvedTarget.records),
        signal,
        headers: {
          'user-agent': 'InboxSystemManagement-LinkPreview/1.0 (+https://github.com)',
          accept: 'application/json',
        },
      },
      (res) => {
        const statusCode = res.statusCode || 0;
        if (statusCode < 200 || statusCode >= 300) {
          res.resume();
          req.destroy();
          reject(new Error(`oEmbed responded with status ${statusCode}`));
          return;
        }
        const chunks = [];
        let totalBytes = 0;
        let settled = false;

        const finish = (err, text) => {
          if (settled) return;
          settled = true;
          if (err) reject(err);
          else resolve(text);
        };

        res.on('data', (chunk) => {
          if (settled) return;
          totalBytes += chunk.length;
          if (totalBytes > maxBytes) {
            req.destroy();
            finish(new Error('oEmbed response exceeds max allowed bytes'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (signal?.aborted) {
            finish(signal.reason || new Error('oEmbed fetch aborted'));
            return;
          }
          finish(null, Buffer.concat(chunks).toString('utf8'));
        });
        res.on('error', (err) => finish(err));
      },
    );

    req.on('error', (err) => reject(err));
    req.end();
  });
}

async function fetchProviderOEmbed({ oembedUrl, targetUrl, siteName, defaultFavicon, mediaType }) {
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(new Error('oEmbed timeout')), runtimeFetchTimeoutMs);
  try {
    const resolvedOembed = await assertSafeExternalUrl(oembedUrl);
    const bodyText = await requestBoundedJson(resolvedOembed, controller.signal, MAX_OEMBED_BYTES);
    const json = JSON.parse(bodyText);
    if (!json || typeof json !== 'object' || (!json.title && !json.author_name && !json.thumbnail_url)) {
      return null;
    }
    return sanitizePreviewPayload(
      {
        url: targetUrl,
        title: typeof json.title === 'string' && json.title.trim() ? json.title : (typeof json.author_name === 'string' ? json.author_name : siteName),
        description: typeof json.author_name === 'string' && json.title ? json.author_name : undefined,
        siteName: typeof json.provider_name === 'string' ? json.provider_name : siteName,
        ...(mediaType ? { mediaType } : {}),
        contentType: 'text/html',
        images: typeof json.thumbnail_url === 'string' ? [json.thumbnail_url] : [],
        favicons: defaultFavicon ? [defaultFavicon] : [],
        videos: [],
      },
      '',
      targetUrl,
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutHandle);
  }
}

async function resolveSafeRedirectUrl(initialResolved) {
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(new Error('Redirect resolve timeout')), runtimeFetchTimeoutMs);
  try {
    let current = initialResolved;
    for (let hop = 0; hop < MAX_REDIRECTS; hop += 1) {
      const response = await requestSingleHop(current, controller.signal);
      if (!response.redirectLocation) {
        return current.href;
      }
      const nextHref = new URL(response.redirectLocation, current.href).href;
      current = await assertSafeExternalUrl(nextHref);
    }
    return current.href;
  } catch {
    return initialResolved.href;
  } finally {
    clearTimeout(timeoutHandle);
  }
}

async function fetchYouTubeOEmbed(targetUrl) {
  if (!isYouTubeUrl(targetUrl)) return null;
  return fetchProviderOEmbed({
    oembedUrl: `https://www.youtube.com/oembed?url=${encodeURIComponent(targetUrl)}&format=json`,
    targetUrl,
    siteName: 'YouTube',
    defaultFavicon: 'https://www.youtube.com/favicon.ico',
    mediaType: 'video.other',
  });
}

async function fetchTikTokOEmbed(resolvedTarget) {
  if (!isTikTokUrl(resolvedTarget.href)) return null;
  const canonicalUrl = isTikTokShortUrl(resolvedTarget.href)
    ? await resolveSafeRedirectUrl(resolvedTarget)
    : resolvedTarget.href;
  if (!isTikTokUrl(canonicalUrl)) return null;
  return fetchProviderOEmbed({
    oembedUrl: `https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`,
    targetUrl: canonicalUrl,
    siteName: 'TikTok',
    defaultFavicon: 'https://www.tiktok.com/favicon.ico',
    mediaType: 'video.other',
  });
}

async function fetchMetaOEmbed(targetUrl) {
  const accessToken = (process.env.META_OEMBED_ACCESS_TOKEN || '').trim();
  if (!accessToken) return null;
  if (isInstagramUrl(targetUrl)) {
    return fetchProviderOEmbed({
      oembedUrl: `https://graph.facebook.com/v21.0/instagram_oembed?url=${encodeURIComponent(targetUrl)}&access_token=${encodeURIComponent(accessToken)}`,
      targetUrl,
      siteName: 'Instagram',
      defaultFavicon: 'https://www.instagram.com/favicon.ico',
      mediaType: isInstagramVideoUrl(targetUrl) ? 'video.other' : undefined,
    });
  }
  if (isFacebookUrl(targetUrl)) {
    const isVideo = isFacebookVideoUrl(targetUrl);
    const endpoint = isVideo ? 'oembed_video' : 'oembed_post';
    return fetchProviderOEmbed({
      oembedUrl: `https://graph.facebook.com/v21.0/${endpoint}?url=${encodeURIComponent(targetUrl)}&access_token=${encodeURIComponent(accessToken)}`,
      targetUrl,
      siteName: 'Facebook',
      defaultFavicon: 'https://www.facebook.com/favicon.ico',
      mediaType: isVideo ? 'video.other' : undefined,
    });
  }
  return null;
}

function enrichKnownSiteDefaults(cleanData, targetUrl) {
  const known = inferKnownSiteMeta(targetUrl);
  if (!known) return cleanData;
  return {
    ...cleanData,
    siteName: cleanData.siteName || known.siteName,
    mediaType: cleanData.mediaType || known.mediaType,
    favicons: cleanData.favicons.length > 0 ? cleanData.favicons : [known.favicon],
  };
}

function sanitizeClientLinkPreviewMetadata(rawMetadata) {
  if (!rawMetadata || typeof rawMetadata !== 'object' || Array.isArray(rawMetadata)) {
    return null;
  }
  const result = {};
  if (rawMetadata.linkPreviewDisabled === true) {
    result.linkPreviewDisabled = true;
    return result;
  }
  if (rawMetadata.linkPreview && typeof rawMetadata.linkPreview === 'object' && !Array.isArray(rawMetadata.linkPreview)) {
    const candidateUrl = sanitizeExternalAssetUrl(rawMetadata.linkPreview.url);
    if (candidateUrl) {
      const cleanPreview = sanitizePreviewPayload(rawMetadata.linkPreview, '', candidateUrl);
      if (cleanPreview.title || cleanPreview.description || cleanPreview.images.length > 0 || cleanPreview.siteName) {
        result.linkPreview = cleanPreview;
      }
    }
  }
  return Object.keys(result).length > 0 ? result : null;
}

async function resolveLinkPreview(resolvedTarget) {
  const cacheKey = normalizeCacheKey(resolvedTarget.href);
  const cached = getCachedPreview(cacheKey);
  if (cached) {
    return cached;
  }

  let fetchPromise = inFlightFetches.get(cacheKey);
  if (!fetchPromise) {
    fetchPromise = (async () => {
      if (isYouTubeUrl(resolvedTarget.href)) {
        const oembedData = await fetchYouTubeOEmbed(resolvedTarget.href);
        if (oembedData) {
          setCachedPreview(cacheKey, oembedData);
          return oembedData;
        }
      } else if (isTikTokUrl(resolvedTarget.href)) {
        const oembedData = await fetchTikTokOEmbed(resolvedTarget);
        if (oembedData) {
          setCachedPreview(cacheKey, oembedData);
          return oembedData;
        }
      } else if (isInstagramUrl(resolvedTarget.href) || isFacebookUrl(resolvedTarget.href)) {
        const oembedData = await fetchMetaOEmbed(resolvedTarget.href);
        if (oembedData) {
          setCachedPreview(cacheKey, oembedData);
          return oembedData;
        }
      }
      const fetched = await fetchBoundedExternalHtml(resolvedTarget);
      const parsed = await getPreviewFromContent(
        {
          url: fetched.url,
          headers: fetched.headers,
          data: fetched.data || '',
        },
        {},
      );
      const cleanData = enrichKnownSiteDefaults(
        sanitizePreviewPayload(parsed, fetched.data, fetched.url),
        fetched.url,
      );
      setCachedPreview(cacheKey, cleanData);
      return cleanData;
    })().finally(() => {
      inFlightFetches.delete(cacheKey);
    });
    inFlightFetches.set(cacheKey, fetchPromise);
  }

  return fetchPromise;
}

module.exports = {
  CACHE_TTL_MS,
  FETCH_TIMEOUT_MS,
  assertSafeExternalUrl,
  getLinkPreviewRuntimeConfig,
  inferKnownSiteMeta,
  isFacebookUrl,
  isFacebookVideoUrl,
  isInstagramUrl,
  isInstagramVideoUrl,
  isPrivateOrReservedIp,
  isTikTokUrl,
  isYouTubeUrl,
  isZaloUrl,
  normalizeCacheKey,
  resetLinkPreviewRuntimeConfig,
  resolveLinkPreview,
  sanitizeClientLinkPreviewMetadata,
  sanitizeExternalAssetUrl,
  sanitizePreviewPayload,
  setLinkPreviewRuntimeConfig,
};
