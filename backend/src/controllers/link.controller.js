const dns = require('node:dns').promises;
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const { getPreviewFromContent } = require('link-preview-js');
const logger = require('../utils/logger');

const previewCache = new Map();
const inFlightFetches = new Map();

const MAX_URL_LENGTH = 2048;
const MAX_CACHE_ENTRIES = 500;
const CACHE_TTL_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 4;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_CONTENT_LENGTH_HEADER = 5 * 1024 * 1024;

function isPrivateOrReservedIPv4Parts(parts) {
  if (!parts || parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return true; // multicast & reserved (224.0.0.0/4+)
  return false;
}

function parseIPv6Hextets(ip) {
  const withoutZone = String(ip || '').split('%')[0].toLowerCase().trim();
  if (!net.isIPv6(withoutZone)) return null;

  const [leftRaw, rightRaw, ...extra] = withoutZone.split('::');
  if (extra.length > 0) return null;

  const parseSegmentList = (segStr) => {
    if (!segStr) return [];
    const tokens = segStr.split(':');
    const out = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token.includes('.') && i === tokens.length - 1) {
        const ipv4Parts = token.split('.').map(Number);
        if (ipv4Parts.length !== 4 || ipv4Parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
          return null;
        }
        out.push((ipv4Parts[0] << 8) | ipv4Parts[1]);
        out.push((ipv4Parts[2] << 8) | ipv4Parts[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(token)) return null;
        out.push(Number.parseInt(token, 16));
      }
    }
    return out;
  };

  const left = parseSegmentList(leftRaw);
  const right = rightRaw !== undefined ? parseSegmentList(rightRaw) : [];
  if (!left || !right) return null;

  if (rightRaw === undefined) {
    return left.length === 8 ? left : null;
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array(missing).fill(0), ...right];
}

function hextetsPairToIPv4Parts(hi, lo) {
  return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
}

function isPrivateOrReservedIp(ip) {
  if (!ip || typeof ip !== 'string') return true;
  const normalized = ip.split('%')[0].toLowerCase().trim();

  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    return isPrivateOrReservedIPv4Parts(parts);
  }

  const hextets = parseIPv6Hextets(normalized);
  if (!hextets) return true;

  const [h0, h1, h2, h3, h4, h5, h6, h7] = hextets;
  const allZeroPrefix6 = h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0;
  const isAllZero = allZeroPrefix6 && h6 === 0 && h7 === 0;
  const isLoopbackV6 = allZeroPrefix6 && h6 === 0 && h7 === 1;

  if (isAllZero || isLoopbackV6) return true; // :: and ::1
  if (allZeroPrefix6) {
    // IPv4-compatible ::/96
    return isPrivateOrReservedIPv4Parts(hextetsPairToIPv4Parts(h6, h7));
  }
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    // IPv4-mapped ::ffff:0:0/96
    return isPrivateOrReservedIPv4Parts(hextetsPairToIPv4Parts(h6, h7));
  }
  if (h0 === 0x0064 && h1 === 0xff9b && ((h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) || h2 === 0x0001)) {
    // NAT64 64:ff9b::/96 & 64:ff9b:1::/48
    if (h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
      return isPrivateOrReservedIPv4Parts(hextetsPairToIPv4Parts(h6, h7));
    }
    return true;
  }
  if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) return true; // 100::/64 discard
  if (h0 === 0x2001 && h1 === 0) return true; // 2001::/32 Teredo
  if (h0 === 0x2001 && h1 === 0x0db8) return true; // 2001:db8::/32 docs
  if (h0 === 0x2002) {
    // 6to4 2002::/16 (embeds IPv4 in h1, h2)
    return isPrivateOrReservedIPv4Parts(hextetsPairToIPv4Parts(h1, h2));
  }
  if ((h0 & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((h0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((h0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast

  return false;
}

function normalizeHostname(rawHost) {
  return String(rawHost || '')
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '')
    .toLowerCase();
}

function isDisallowedHostname(hostname) {
  if (!hostname) return true;
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.arpa')
  ) {
    return true;
  }
  return false;
}

function normalizeCacheKey(rawUrl) {
  const parsed = new URL(rawUrl);
  parsed.hash = '';
  if ((parsed.protocol === 'http:' && parsed.port === '80') || (parsed.protocol === 'https:' && parsed.port === '443')) {
    parsed.port = '';
  }
  return parsed.href;
}

async function assertSafeExternalUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > MAX_URL_LENGTH) {
    throw new Error('Invalid URL length');
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Malformed URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Disallowed URL protocol');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URL are disallowed');
  }

  const hostname = normalizeHostname(parsed.hostname);
  if (isDisallowedHostname(hostname)) {
    throw new Error('Disallowed internal hostname');
  }

  const ipFamily = net.isIP(hostname);
  if (ipFamily) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Disallowed IP address');
    }
    return {
      href: parsed.href,
      hostname,
      records: [{ address: hostname, family: ipFamily }],
    };
  }

  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Unable to resolve hostname');
  }

  const verifiedRecords = [];
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Resolved to disallowed private IP');
    }
    verifiedRecords.push({
      address: record.address,
      family: record.family || net.isIP(record.address) || 4,
    });
  }

  return {
    href: parsed.href,
    hostname,
    records: verifiedRecords,
  };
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
  // Refresh LRU order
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

async function getLinkPreview(req, res) {
  try {
    const { url } = req.query;

    if (!url || typeof url !== 'string') {
      return res.status(400).json({ success: false, message: 'Liên kết không hợp lệ!' });
    }

    let resolvedTarget;
    try {
      resolvedTarget = await assertSafeExternalUrl(url.trim());
    } catch {
      return res.status(400).json({ success: false, message: 'URL không hợp lệ hoặc không được phép!' });
    }

    const cacheKey = normalizeCacheKey(resolvedTarget.href);
    const cached = getCachedPreview(cacheKey);
    if (cached) {
      return res.json({ success: true, data: cached });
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

    const data = await fetchPromise;
    return res.json({ success: true, data });
  } catch (error) {
    logger.debug('Link preview error:', error.message);
    return res.json({ success: true, data: null });
  }
}

module.exports = {
  getLinkPreview,
  isPrivateOrReservedIp,
  assertSafeExternalUrl,
  normalizeCacheKey,
  sanitizeExternalAssetUrl,
  sanitizePreviewPayload,
};
