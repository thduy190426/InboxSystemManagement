const dns = require('node:dns').promises;
const net = require('node:net');
const { getLinkPreview: fetchLinkPreview } = require('link-preview-js');
const logger = require('../utils/logger');

const previewCache = new Map();
const MAX_URL_LENGTH = 2048;

function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  const normalized = ip.toLowerCase().trim();
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(normalized.slice(7));
  }
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) return true;
    return false;
  }
  return true;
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
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Disallowed internal hostname');
  }
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Disallowed IP address');
    }
    return parsed.href;
  }
  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Unable to resolve hostname');
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error('Resolved to disallowed private IP');
    }
  }
  return parsed.href;
}

exports.getLinkPreview = async (req, res) => {
  try {
    const { url } = req.query;

    if (!url || typeof url !== 'string') {
      return res.status(400).json({ success: false, message: 'URL is required' });
    }

    let safeUrl;
    try {
      safeUrl = await assertSafeExternalUrl(url.trim());
    } catch {
      return res.status(400).json({ success: false, message: 'URL không hợp lệ hoặc không được phép!' });
    }

    if (previewCache.has(safeUrl)) {
      const cached = previewCache.get(safeUrl);
      if (Date.now() - cached.timestamp < 3600000) {
        return res.json({ success: true, data: cached.data });
      }
      previewCache.delete(safeUrl);
    }

    const options = {
      imagesPropertyType: 'any',
      followRedirects: 'error',
      headers: {
        'user-agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'
      },
      timeout: 5000
    };

    const data = await fetchLinkPreview(safeUrl, options);
    previewCache.set(safeUrl, { data, timestamp: Date.now() });

    if (previewCache.size > 1000) {
      const firstKey = previewCache.keys().next().value;
      previewCache.delete(firstKey);
    }

    return res.json({ success: true, data });
  } catch (error) {
    logger.debug('Link preview error:', error.message);
    return res.json({ success: true, data: null });
  }
};
