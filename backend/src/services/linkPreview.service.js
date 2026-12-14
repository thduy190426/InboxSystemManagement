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
const CACHE_TTL_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 4;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_CONTENT_LENGTH_HEADER = 5 * 1024 * 1024;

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
  const timeoutHandle = setTimeout(() => controller.abort(new Error('Link preview fetch timeout')), FETCH_TIMEOUT_MS);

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
  if (Date.now() - entry.timestamp >= CACHE_TTL_MS) {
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

async function resolveLinkPreview(resolvedTarget) {
  const cacheKey = normalizeCacheKey(resolvedTarget.href);
  const cached = getCachedPreview(cacheKey);
  if (cached) {
    return cached;
  }

  let fetchPromise = inFlightFetches.get(cacheKey);
  if (!fetchPromise) {
    fetchPromise = (async () => {
      const fetched = await fetchBoundedExternalHtml(resolvedTarget);
      const parsed = await getPreviewFromContent(
        {
          url: fetched.url,
          headers: fetched.headers,
          data: fetched.data || '',
        },
        {},
      );
      const cleanData = sanitizePreviewPayload(parsed, fetched.data, fetched.url);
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
  assertSafeExternalUrl,
  isPrivateOrReservedIp,
  normalizeCacheKey,
  resolveLinkPreview,
  sanitizeExternalAssetUrl,
  sanitizePreviewPayload,
};
