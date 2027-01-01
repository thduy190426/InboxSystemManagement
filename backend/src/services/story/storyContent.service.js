const { applyTextModeration } = require('../platformSettings.service');
const { sanitizeHttpsMediaUrl } = require('../musicSearch.service');

const VALID_PRIVACIES = new Set(['public', 'friends', 'close_friends', 'only_me']);
const MAX_TEXT_CONTENT_BYTES = 60 * 1024;
const ALLOWED_REACTION_MAX_LEN = 16;
const STORY_EXPIRATION_HOURS = 24;
const STORY_EXPIRATION_MS = STORY_EXPIRATION_HOURS * 60 * 60 * 1000;

function computeStoryExpiresAt(baseDate = new Date()) {
  const baseMs = baseDate instanceof Date ? baseDate.getTime() : new Date(baseDate).getTime();
  const safeBaseMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(safeBaseMs + STORY_EXPIRATION_MS);
}

function normalizeStoryMusicTrim(music) {
  const rawStart = Number(music?.startTime);
  const rawClipDur = Number(music?.duration);
  const startTime =
    music?.startTime !== undefined && Number.isFinite(rawStart) && rawStart >= 0
      ? Math.round(Math.min(3600, rawStart) * 100) / 100
      : undefined;
  const duration =
    music?.duration !== undefined && Number.isFinite(rawClipDur) && rawClipDur > 0
      ? Math.round(Math.max(1, Math.min(300, rawClipDur)) * 100) / 100
      : undefined;
  return { startTime, duration };
}

function isSafeAudioUrl(url) {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) {
    return false;
  }
  if (trimmed.startsWith('/uploads/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || (process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:');
  } catch {
    return false;
  }
}

async function moderateField(value, moderateTextFn = applyTextModeration) {
  if (typeof value !== 'string' || !value.trim()) {
    return { text: typeof value === 'string' ? value : '', blocked: false };
  }
  return moderateTextFn(value);
}

async function sanitizeAndModerateStoryContent(
  rawTextContent,
  uploadedMusicUrl = null,
  uploadedMusicPublicId = null,
  options = {},
) {
  const moderateTextFn = typeof options?.moderateTextFn === 'function' ? options.moderateTextFn : applyTextModeration;
  if (!rawTextContent || typeof rawTextContent !== 'string') {
    return { blocked: false, textContent: '' };
  }

  if (Buffer.byteLength(rawTextContent, 'utf8') > MAX_TEXT_CONTENT_BYTES) {
    return {
      blocked: true,
      statusCode: 422,
      errorMessage: 'Dữ liệu chỉnh sửa Story vượt quá kích thước cho phép',
    };
  }

  let parsed = null;
  if (rawTextContent.trim().startsWith('{')) {
    try {
      const candidate = JSON.parse(rawTextContent);
      if (candidate && typeof candidate === 'object' && candidate.version === 2) {
        parsed = candidate;
      }
    } catch {
      parsed = null;
    }
  }

  if (!parsed) {
    const mod = await moderateTextFn(rawTextContent);
    if (mod.blocked) {
      return { blocked: true, statusCode: 422, errorMessage: mod.errorMessage };
    }
    return { blocked: false, textContent: mod.text };
  }

  // Moderate caption
  if (typeof parsed.caption === 'string') {
    const capMod = await moderateField(parsed.caption, moderateTextFn);
    if (capMod.blocked) {
      return { blocked: true, statusCode: 422, errorMessage: capMod.errorMessage };
    }
    parsed.caption = capMod.text;
  } else {
    parsed.caption = '';
  }

  // Sanitize & moderate music
  if (parsed.music && typeof parsed.music === 'object') {
    const titleMod = await moderateField(String(parsed.music.title || '').slice(0, 120), moderateTextFn);
    if (titleMod.blocked) {
      return { blocked: true, statusCode: 422, errorMessage: titleMod.errorMessage };
    }
    const artistMod = await moderateField(String(parsed.music.artist || '').slice(0, 120), moderateTextFn);
    if (artistMod.blocked) {
      return { blocked: true, statusCode: 422, errorMessage: artistMod.errorMessage };
    }
    const resolvedUrl = uploadedMusicUrl || (isSafeAudioUrl(parsed.music.url) ? parsed.music.url : null);
    if (resolvedUrl) {
      const safeArtworkUrl = sanitizeHttpsMediaUrl(parsed.music.artworkUrl);
      const rawDurationSec = Number(parsed.music.durationSeconds);
      const safeDurationSec =
        Number.isFinite(rawDurationSec) && rawDurationSec > 0
          ? Math.max(1, Math.min(3600, Math.round(rawDurationSec)))
          : undefined;
      const rawSource = typeof parsed.music.source === 'string' ? parsed.music.source.trim().toLowerCase() : '';
      const safeSource = ['itunes', 'deezer', 'custom', 'curated'].includes(rawSource) ? rawSource : undefined;
      const { startTime: safeStartTime, duration: safeClipDuration } = normalizeStoryMusicTrim(parsed.music);
      parsed.music = {
        id: String(parsed.music.id || 'custom').slice(0, 64),
        title: titleMod.text,
        artist: artistMod.text,
        url: resolvedUrl,
        ...(safeArtworkUrl ? { artworkUrl: safeArtworkUrl } : {}),
        ...(safeDurationSec !== undefined ? { durationSeconds: safeDurationSec } : {}),
        ...(safeSource ? { source: safeSource } : {}),
        ...(uploadedMusicPublicId ? { publicId: uploadedMusicPublicId } : {}),
        ...(safeStartTime !== undefined ? { startTime: safeStartTime } : {}),
        ...(safeClipDuration !== undefined ? { duration: safeClipDuration } : {}),
      };
    } else {
      parsed.music = null;
    }
  } else {
    parsed.music = null;
  }

  // Sanitize & moderate overlays
  if (Array.isArray(parsed.overlays)) {
    const safeOverlays = [];
    for (const rawItem of parsed.overlays.slice(0, 30)) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = { ...rawItem };
      if (typeof item.text === 'string') {
        const mod = await moderateField(item.text.slice(0, 500), moderateTextFn);
        if (mod.blocked) {
          return { blocked: true, statusCode: 422, errorMessage: mod.errorMessage };
        }
        item.text = mod.text;
      }
      if (item.type === 'mention') {
        if (typeof item.mentionUserId === 'string') {
          item.mentionUserId = item.mentionUserId.trim().slice(0, 64) || undefined;
        }
        if (typeof item.mentionHandle === 'string') {
          item.mentionHandle = item.mentionHandle.trim().replace(/^@+/, '').slice(0, 64) || undefined;
        }
      }
      if (item.pollData && typeof item.pollData === 'object') {
        const qMod = await moderateField(String(item.pollData.question || '').slice(0, 140), moderateTextFn);
        const rawOpts = Array.isArray(item.pollData.options) ? item.pollData.options : ['Có', 'Không'];
        const aMod = await moderateField(String(rawOpts[0] || '').slice(0, 60), moderateTextFn);
        const bMod = await moderateField(String(rawOpts[1] || '').slice(0, 60), moderateTextFn);
        if (qMod.blocked || aMod.blocked || bMod.blocked) {
          return {
            blocked: true,
            statusCode: 422,
            errorMessage: qMod.errorMessage || aMod.errorMessage || bMod.errorMessage,
          };
        }
        item.pollData = { question: qMod.text, options: [aMod.text, bMod.text] };
      }
      if (item.sliderData && typeof item.sliderData === 'object') {
        const qMod = await moderateField(String(item.sliderData.question || '').slice(0, 140));
        if (qMod.blocked) {
          return { blocked: true, statusCode: 422, errorMessage: qMod.errorMessage };
        }
        item.sliderData = {
          question: qMod.text,
          emoji: String(item.sliderData.emoji || '😍').slice(0, 12),
        };
      }
      if (item.countdownData && typeof item.countdownData === 'object') {
        const tMod = await moderateField(String(item.countdownData.title || '').slice(0, 120));
        if (tMod.blocked) {
          return { blocked: true, statusCode: 422, errorMessage: tMod.errorMessage };
        }
        item.countdownData = {
          title: tMod.text,
          targetDate: String(item.countdownData.targetDate || ''),
        };
      }
      safeOverlays.push(item);
    }
    parsed.overlays = safeOverlays;
  } else {
    parsed.overlays = [];
  }

  return { blocked: false, textContent: JSON.stringify(parsed) };
}

function extractPlainSnippetFromStoryText(rawTextContent) {
  if (!rawTextContent || typeof rawTextContent !== 'string') return '';
  const trimmed = rawTextContent.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && parsed.version === 2) {
        if (parsed.caption && String(parsed.caption).trim()) {
          return String(parsed.caption).trim().slice(0, 140);
        }
        if (Array.isArray(parsed.overlays)) {
          const textOverlay = parsed.overlays.find((o) => o?.type === 'text' && o?.text);
          if (textOverlay) return String(textOverlay.text).trim().slice(0, 140);
          const pollOverlay = parsed.overlays.find((o) => o?.type === 'poll' && o?.pollData?.question);
          if (pollOverlay) return String(pollOverlay.pollData.question).trim().slice(0, 140);
        }
        return '';
      }
    } catch {
      return '';
    }
  }
  return trimmed.slice(0, 140);
}

function normalizeOverlayId(rawOverlayId) {
  const cleaned = String(rawOverlayId || 'default').trim().slice(0, 64);
  return cleaned || 'default';
}

function extractStoryMentions(rawTextContent) {
  if (!rawTextContent || typeof rawTextContent !== 'string') return [];
  const trimmed = rawTextContent.trim();
  if (!trimmed.startsWith('{')) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || !Array.isArray(parsed.overlays)) return [];
    const seen = new Set();
    const results = [];
    for (const item of parsed.overlays) {
      if (!item || item.type !== 'mention') continue;
      const userId = typeof item.mentionUserId === 'string' ? item.mentionUserId.trim().slice(0, 64) : '';
      const rawHandle =
        typeof item.mentionHandle === 'string' && item.mentionHandle.trim()
          ? item.mentionHandle.trim()
          : typeof item.text === 'string'
            ? item.text.trim()
            : '';
      const handle = rawHandle.replace(/^@+/, '').trim().toLowerCase().slice(0, 64);
      if (!userId && !handle) continue;
      const key = userId ? `id:${userId}` : `h:${handle}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({ userId: userId || null, handle: handle || null });
      if (results.length >= 10) break;
    }
    return results;
  } catch {
    return [];
  }
}

module.exports = {
  VALID_PRIVACIES,
  MAX_TEXT_CONTENT_BYTES,
  ALLOWED_REACTION_MAX_LEN,
  STORY_EXPIRATION_HOURS,
  STORY_EXPIRATION_MS,
  computeStoryExpiresAt,
  normalizeStoryMusicTrim,
  isSafeAudioUrl,
  moderateField,
  sanitizeAndModerateStoryContent,
  extractPlainSnippetFromStoryText,
  extractStoryMentions,
  normalizeOverlayId,
};
