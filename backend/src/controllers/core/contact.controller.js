const { pool } = require('../../config/db')
const {
  attachMutualFriendsSummary,
  getMutualFriendsList,
} = require('../../services/mutualFriends.service')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const {
  PRIVILEGED_ACCOUNT_ROLES_SQL,
  assertTargetUserAccess,
} = require('../../utils/adminAccessPolicy')
const {
  buildFastSqlFoldedExpr,
  buildNgramBooleanQuery,
  foldVietnamese,
  normalizeSearchQuery,
} = require('../../utils/searchNormalization')
const {
  USER_CONTACT_COLUMNS,
  escapeLikePattern,
  parsePagination,
  toBlockedContactUser,
  toContactUser,
} = require('../../services/contact/contactRelationship.service')

async function searchUsers(request, response, next) {
  try {
    const currentUserId = request.user.id
    const keyword = normalizeSearchQuery(request.query.q)
    const foldedKeyword = foldVietnamese(keyword)

    if (foldedKeyword.length < 2) {
      return response.json({
        users: [],
      })
    }

    await ensureUserProfileColumns()
    const escaped = escapeLikePattern(foldedKeyword)
    const likeKeyword = `%${escaped}%`
    const ngramQuery = buildNgramBooleanQuery(foldedKeyword)
    const fullNameExpr = buildFastSqlFoldedExpr('users.full_name', foldedKeyword)
    const displayNameExpr = buildFastSqlFoldedExpr('users.display_name', foldedKeyword)
    const handleExpr = buildFastSqlFoldedExpr('users.handle', foldedKeyword)
    const ngramPrefilterSql = ngramQuery
      ? 'AND MATCH(users.search_folded) AGAINST (? IN BOOLEAN MODE)'
      : ''
    const queryParams = [
      currentUserId,
      currentUserId,
      currentUserId,
      currentUserId,
      currentUserId,
      ...(ngramQuery ? [ngramQuery] : []),
      likeKeyword,
      likeKeyword,
      likeKeyword,
    ]
    const [rows] = await pool.execute(
      `SELECT
        ${USER_CONTACT_COLUMNS},
        contacts.id AS contact_id,
        contacts.nickname,
        contacts.status AS friendship_status,
        contacts.created_at AS contact_created_at,
        contacts.updated_at AS contact_updated_at,
        CASE
          WHEN contacts.requested_by = ? THEN 'outgoing'
          WHEN contacts.requested_by IS NOT NULL THEN 'incoming'
          ELSE NULL
        END AS request_direction
      FROM users
      LEFT JOIN contacts
        ON contacts.owner_user_id = ?
        AND contacts.contact_user_id = users.id
      WHERE users.id <> ?
        AND users.deleted_at IS NULL
        AND users.deactivated_at IS NULL
        AND users.deletion_scheduled_at IS NULL
        AND users.is_active = 1
        AND (users.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL}) OR contacts.status = 'accepted')
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = users.id)
              OR (blk.owner_user_id = users.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
        ${ngramPrefilterSql}
        AND (
          ${fullNameExpr} LIKE ? ESCAPE '\\\\'
          OR ${displayNameExpr} LIKE ? ESCAPE '\\\\'
          OR ${handleExpr} LIKE ? ESCAPE '\\\\'
        )
      ORDER BY users.full_name ASC
      LIMIT 20`,
      queryParams,
    )

    const enrichedRows = await attachMutualFriendsSummary(currentUserId, rows)

    response.json({
      users: enrichedRows.map(toContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function listIncomingRequests(request, response, next) {
  try {
    await ensureUserProfileColumns()
    const currentUserId = request.user.id
    const { limit, offset } = parsePagination(request.query, 100, 200)
    const [rows] = await pool.execute(
      `SELECT
        contacts.id AS contact_id,
        ${USER_CONTACT_COLUMNS},
        contacts.status AS friendship_status,
        contacts.nickname,
        contacts.created_at AS contact_created_at,
        contacts.updated_at AS contact_updated_at,
        'incoming' AS request_direction
      FROM contacts
      INNER JOIN users ON users.id = contacts.owner_user_id
      WHERE contacts.contact_user_id = ?
        AND contacts.status = 'pending'
        AND contacts.requested_by <> ?
        AND users.deleted_at IS NULL
        AND users.deactivated_at IS NULL
        AND users.is_active = 1
        AND users.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL})
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = users.id)
              OR (blk.owner_user_id = users.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
      ORDER BY contacts.created_at DESC
      LIMIT ${limit} OFFSET ${offset}`,
      [currentUserId, currentUserId, currentUserId, currentUserId],
    )

    const enrichedRows = await attachMutualFriendsSummary(currentUserId, rows)

    response.json({
      requests: enrichedRows.map(toContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function listOutgoingRequests(request, response, next) {
  try {
    await ensureUserProfileColumns()
    const currentUserId = request.user.id
    const { limit, offset } = parsePagination(request.query, 100, 200)
    const [rows] = await pool.execute(
      `SELECT
        contacts.id AS contact_id,
        ${USER_CONTACT_COLUMNS},
        contacts.status AS friendship_status,
        contacts.nickname,
        contacts.created_at AS contact_created_at,
        contacts.updated_at AS contact_updated_at,
        'outgoing' AS request_direction
      FROM contacts
      INNER JOIN users ON users.id = contacts.contact_user_id
      WHERE contacts.owner_user_id = ?
        AND contacts.status = 'pending'
        AND contacts.requested_by = ?
        AND users.deleted_at IS NULL
        AND users.deactivated_at IS NULL
        AND users.is_active = 1
        AND users.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL})
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = users.id)
              OR (blk.owner_user_id = users.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
      ORDER BY contacts.created_at DESC
      LIMIT ${limit} OFFSET ${offset}`,
      [currentUserId, currentUserId, currentUserId, currentUserId],
    )

    const enrichedRows = await attachMutualFriendsSummary(currentUserId, rows)

    response.json({
      requests: enrichedRows.map(toContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function listBlockedUsers(request, response, next) {
  try {
    await ensureUserProfileColumns()
    const currentUserId = request.user.id
    const { limit, offset } = parsePagination(request.query, 100, 200)
    const [rows] = await pool.execute(
      `SELECT
        contacts.id AS contact_id,
        users.id,
        users.public_id,
        users.full_name,
        users.display_name,
        users.handle,
        users.avatar_url,
        users.created_at,
        users.updated_at,
        contacts.created_at AS contact_created_at,
        contacts.updated_at AS contact_updated_at
      FROM contacts
      INNER JOIN users ON users.id = contacts.contact_user_id
      WHERE contacts.owner_user_id = ?
        AND contacts.status = 'blocked'
        AND users.deleted_at IS NULL
        AND users.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL})
      ORDER BY contacts.updated_at DESC
      LIMIT ${limit} OFFSET ${offset}`,
      [currentUserId],
    )

    response.json({
      blocked: rows.map(toBlockedContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function listFriends(request, response, next) {
  try {
    await ensureUserProfileColumns()
    const currentUserId = request.user.id
    const { limit, offset } = parsePagination(request.query, 200, 500)
    const [rows] = await pool.execute(
      `SELECT
        contacts.id AS contact_id,
        ${USER_CONTACT_COLUMNS},
        contacts.status AS friendship_status,
        contacts.nickname,
        contacts.created_at AS contact_created_at,
        contacts.updated_at AS contact_updated_at,
        NULL AS request_direction
      FROM contacts
      INNER JOIN users ON users.id = contacts.contact_user_id
      WHERE contacts.owner_user_id = ?
        AND contacts.status = 'accepted'
        AND users.deleted_at IS NULL
        AND users.deactivated_at IS NULL
        AND users.is_active = 1
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = users.id)
              OR (blk.owner_user_id = users.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
      ORDER BY users.full_name ASC
      LIMIT ${limit} OFFSET ${offset}`,
      [currentUserId, currentUserId, currentUserId],
    )

    const enrichedRows = await attachMutualFriendsSummary(currentUserId, rows)

    response.json({
      friends: enrichedRows.map(toContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function listSuggestions(request, response, next) {
  try {
    const currentUserId = request.user.id
    await ensureUserProfileColumns()
    const [rows] = await pool.execute(
      `SELECT
        ${USER_CONTACT_COLUMNS},
        contacts.id AS contact_id,
        contacts.nickname,
        contacts.status AS friendship_status,
        contacts.created_at AS contact_created_at,
        contacts.updated_at AS contact_updated_at,
        CASE
          WHEN contacts.requested_by = ? THEN 'outgoing'
          WHEN contacts.requested_by IS NOT NULL THEN 'incoming'
          ELSE NULL
        END AS request_direction
      FROM users
      LEFT JOIN contacts
        ON contacts.owner_user_id = ?
        AND contacts.contact_user_id = users.id
      WHERE users.id <> ?
        AND users.deleted_at IS NULL
        AND users.deactivated_at IS NULL
        AND users.deletion_scheduled_at IS NULL
        AND users.is_active = 1
        AND users.is_email_verified = 1
        AND users.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL})
        AND NOT EXISTS (
          SELECT 1 FROM contacts blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = users.id)
              OR (blk.owner_user_id = users.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
        AND (
          contacts.id IS NULL
          OR (
            contacts.status = 'pending'
            AND contacts.requested_by = ?
          )
        )
      ORDER BY users.created_at DESC
      LIMIT 20`,
      [currentUserId, currentUserId, currentUserId, currentUserId, currentUserId, currentUserId],
    )

    const enrichedRows = await attachMutualFriendsSummary(currentUserId, rows)

    response.json({
      suggestions: enrichedRows.map(toContactUser),
    })
  } catch (error) {
    next(error)
  }
}

async function listMutualFriends(request, response, next) {
  try {
    const currentUserId = request.user.id
    const targetIdParam = String(request.params.userId || '').trim()
    const isNumeric = /^\d+$/.test(targetIdParam)

    const [uRows] = await pool.execute(
      `SELECT id, role FROM users
       WHERE ${isNumeric ? 'id = ?' : 'public_id = ?'}
         AND is_active = 1
         AND deleted_at IS NULL
         AND deactivated_at IS NULL
       LIMIT 1`,
      [isNumeric ? Number(targetIdParam) : targetIdParam],
    )
    if (!uRows[0]) {
      return response.status(404).json({ message: 'Không tìm thấy người dùng!' })
    }
    const targetUserId = uRows[0].id
    const access = await assertTargetUserAccess(pool, request.user, uRows[0])
    if (!access.allowed) {
      return response.status(access.statusCode).json({ message: access.message })
    }

    const [blockRows] = await pool.execute(
      `SELECT 1 FROM contacts
       WHERE ((owner_user_id = ? AND contact_user_id = ?) OR (owner_user_id = ? AND contact_user_id = ?))
         AND status = 'blocked'
       LIMIT 1`,
      [currentUserId, targetUserId, targetUserId, currentUserId],
    )
    if (blockRows[0]) {
      return response.json({ totalCount: 0, mutualFriends: [] })
    }

    const pagination = parsePagination(request.query, 100, 200)
    const { totalCount, mutualFriends } = await getMutualFriendsList(
      currentUserId,
      targetUserId,
      pagination,
    )
    response.json({
      totalCount,
      mutualFriends,
    })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  listBlockedUsers,
  listFriends,
  listIncomingRequests,
  listMutualFriends,
  listOutgoingRequests,
  listSuggestions,
  searchUsers,
}
