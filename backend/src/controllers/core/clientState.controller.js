const { pool } = require('../../config/db')
const { emitToUsers } = require('../../realtime/socket')
const { assertSchemaReady } = require('../../services/schemaReadiness.service')
const { foldVietnamese, normalizeSearchQuery } = require('../../utils/searchNormalization')

const MAX_RECENT_SEARCHES = 5
const MAX_CHAT_HEADS = 5

function sanitizeRecentSearches(raw) {
  if (!Array.isArray(raw)) return null
  const seen = new Set()
  const out = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const cleaned = normalizeSearchQuery(item, 100)
    if (!cleaned) continue
    const folded = foldVietnamese(cleaned)
    if (!folded || seen.has(folded)) continue
    seen.add(folded)
    out.push(cleaned)
    if (out.length >= MAX_RECENT_SEARCHES) break
  }
  return out
}

function sanitizeChatHeads(raw) {
  if (!raw || typeof raw !== 'object') return null
  const bubbleIds = []
  if (Array.isArray(raw.bubbleIds)) {
    const seen = new Set()
    for (const id of raw.bubbleIds) {
      if (typeof id !== 'string' && typeof id !== 'number') continue
      const cleaned = String(id).trim()
      if (!cleaned || cleaned.length > 64 || seen.has(cleaned)) continue
      seen.add(cleaned)
      bubbleIds.push(cleaned)
      if (bubbleIds.length >= MAX_CHAT_HEADS) break
    }
  }
  let dock = null
  if (raw.dock && typeof raw.dock === 'object') {
    const edge = raw.dock.edge === 'left' ? 'left' : 'right'
    const topNum = Number(raw.dock.top)
    const top = Number.isFinite(topNum) ? Math.min(5000, Math.max(0, Math.round(topNum))) : 120
    dock = { edge, top }
  }
  return { bubbleIds, dock }
}

function safeParseJson(value, fallback) {
  if (!value || typeof value !== 'string') return fallback
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

async function getClientState(req, res, next) {
  try {
    await assertSchemaReady()
    const [rows] = await pool.execute(
      `SELECT recent_searches_json, chat_heads_json, updated_at
       FROM user_client_state
       WHERE user_id = ?
       LIMIT 1`,
      [req.user.id],
    )
    const row = rows[0]
    if (!row) {
      return res.json({
        recentSearches: [],
        chatHeads: null,
        updatedAt: null,
      })
    }
    return res.json({
      recentSearches: sanitizeRecentSearches(safeParseJson(row.recent_searches_json, [])) || [],
      chatHeads: sanitizeChatHeads(safeParseJson(row.chat_heads_json, null)),
      updatedAt: row.updated_at || null,
    })
  } catch (error) {
    return next(error)
  }
}

async function patchClientState(req, res, next) {
  try {
    await assertSchemaReady()
    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const hasRecent = Object.prototype.hasOwnProperty.call(body, 'recentSearches')
    const hasChatHeads = Object.prototype.hasOwnProperty.call(body, 'chatHeads')
    const clientUpdateId =
      typeof body.clientUpdateId === 'string' ? body.clientUpdateId.slice(0, 64) : null

    if (!hasRecent && !hasChatHeads) {
      return res.status(400).json({ message: 'Không có dữ liệu trạng thái cần đồng bộ!' })
    }

    const [existingRows] = await pool.execute(
      `SELECT recent_searches_json, chat_heads_json FROM user_client_state WHERE user_id = ? LIMIT 1`,
      [req.user.id],
    )
    const existing = existingRows[0]

    const nextRecent = hasRecent
      ? sanitizeRecentSearches(body.recentSearches) ?? []
      : sanitizeRecentSearches(safeParseJson(existing?.recent_searches_json, [])) ?? []

    const nextChatHeads = hasChatHeads
      ? sanitizeChatHeads(body.chatHeads)
      : sanitizeChatHeads(safeParseJson(existing?.chat_heads_json, null))

    await pool.execute(
      `INSERT INTO user_client_state (user_id, recent_searches_json, chat_heads_json)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         recent_searches_json = VALUES(recent_searches_json),
         chat_heads_json = VALUES(chat_heads_json),
         updated_at = CURRENT_TIMESTAMP`,
      [
        req.user.id,
        JSON.stringify(nextRecent),
        nextChatHeads ? JSON.stringify(nextChatHeads) : null,
      ],
    )

    const payload = {
      recentSearches: nextRecent,
      chatHeads: nextChatHeads,
      updatedAt: new Date().toISOString(),
      clientUpdateId,
    }
    emitToUsers([req.user.id], 'user:client-state-updated', payload)

    return res.json(payload)
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  getClientState,
  patchClientState,
  sanitizeRecentSearches,
  sanitizeChatHeads,
}
