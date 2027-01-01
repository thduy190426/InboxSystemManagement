const { pool } = require('../../config/db')
const { assertSchemaReady } = require('../../services/schemaReadiness.service')
const { ensureUserProfileColumns } = require('../../utils/userProfileColumns')
const {
  PRIVILEGED_ACCOUNT_ROLES_SQL,
  isPrivilegedAccountRole,
} = require('../../utils/adminAccessPolicy')
const { ensureTimelineSchema, hydratePosts } = require('./timeline.controller')
const { resolveVerifiedBadge } = require('../../utils/userDto')
const {
  ALL_TAB_PEOPLE_LIMIT,
  ALL_TAB_POSTS_LIMIT,
  DEFAULT_PAGE_SIZE,
  SUGGESTION_LIMIT,
  buildFastSqlFoldedExpr,
  buildNgramBooleanQuery,
  escapeLikePattern,
  foldVietnamese,
  normalizeSearchQuery,
  parsePaginationParams,
  parseSearchTab,
  stripLeadingAt,
} = require('../../utils/searchNormalization')
const {
  normalizePlanTier,
  resolveEffectiveTier,
} = require('../../services/subscriptions/subscriptionPlans')

function formatRelativeTime(value) {
  if (!value) {
    return ''
  }

  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

function normalizeKeyword(value) {
  return typeof value === 'string'
    ? value.trim().replace(/\s+/g, ' ').slice(0, 100)
    : ''
}

function buildFullTextKeyword(keyword) {
  return keyword
    .split(/\s+/)
    .map((part) => part.replace(/[+\-<>()~*"@]+/g, '').trim())
    .filter((part) => part.length >= 3)
    .slice(0, 8)
    .map((part) => `+${part}*`)
    .join(' ')
}

async function globalSearch(request, response, next) {
  try {
    const currentUserId = request.user.id
    const keyword = normalizeKeyword(request.query.q)

    if (keyword.length < 2) {
      return response.json({
        conversations: [],
        messages: [],
        users: [],
      })
    }

    await assertSchemaReady()
    await ensureUserProfileColumns()

    const escaped = escapeLikePattern(keyword)
    const likeKeyword = `%${escaped}%`
    const foldedKeyword = foldVietnamese(keyword)
    const escapedFolded = `%${escapeLikePattern(foldedKeyword)}%`
    const ngramQuery = buildNgramBooleanQuery(foldedKeyword)

    const visibleLastMsgCondition = `
      last_messages.id IS NOT NULL
      AND last_messages.deleted_at IS NULL
      AND last_messages.recalled_at IS NULL
      AND COALESCE(last_messages.is_e2ee, 0) = 0
      AND last_messages.type <> 'system'
      AND last_hidden.id IS NULL
      AND (participant.cleared_at IS NULL OR last_messages.created_at > participant.cleared_at)
    `

    const otherParticipantsSubquery = `
      SELECT cp_other.conversation_id, MIN(cp_other.user_id) AS user_id
      FROM conversation_participants AS cp_other
      INNER JOIN conversation_participants AS cp_me
        ON cp_me.conversation_id = cp_other.conversation_id
        AND cp_me.user_id = ?
        AND cp_me.left_at IS NULL
        AND cp_me.hidden_at IS NULL
      WHERE cp_other.user_id <> ?
        AND cp_other.left_at IS NULL
      GROUP BY cp_other.conversation_id
    `

    const conversationPromise = pool.execute(
      `SELECT
        conversations.id,
        conversations.type,
        conversations.title,
        conversations.avatar_url,
        conversations.last_message_at,
        COALESCE(other_users.display_name, other_users.full_name) AS direct_name,
        other_users.avatar_url AS direct_avatar_url,
        direct_contacts.nickname AS direct_nickname,
        CASE
          WHEN ${visibleLastMsgCondition} THEN last_messages.body
          ELSE ''
        END AS last_message_body
      FROM conversations
      INNER JOIN conversation_participants AS participant
        ON participant.conversation_id = conversations.id
        AND participant.user_id = ?
        AND participant.left_at IS NULL
        AND participant.hidden_at IS NULL
      LEFT JOIN messages AS last_messages ON last_messages.id = conversations.last_message_id
      LEFT JOIN message_hidden_entries AS last_hidden
        ON last_hidden.message_id = last_messages.id
        AND last_hidden.user_id = ?
      LEFT JOIN (${otherParticipantsSubquery}) AS other_participants
        ON other_participants.conversation_id = conversations.id
        AND conversations.type IN ('direct', 'secret')
      LEFT JOIN users AS other_users ON other_users.id = other_participants.user_id
      LEFT JOIN contacts AS direct_contacts
        ON direct_contacts.owner_user_id = ?
        AND direct_contacts.contact_user_id = other_users.id
      WHERE conversations.deleted_at IS NULL
        AND participant.archived_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM contacts AS blk
          WHERE conversations.type IN ('direct', 'secret')
            AND other_users.id IS NOT NULL
            AND ((blk.owner_user_id = ? AND blk.contact_user_id = other_users.id)
              OR (blk.owner_user_id = other_users.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
        AND (
          conversations.title LIKE ? ESCAPE '\\\\'
          OR (
            conversations.type IN ('direct', 'secret')
            AND (
              other_users.full_name LIKE ? ESCAPE '\\\\'
              OR other_users.display_name LIKE ? ESCAPE '\\\\'
              OR direct_contacts.nickname LIKE ? ESCAPE '\\\\'
            )
          )
          OR (
            ${visibleLastMsgCondition}
            AND last_messages.body LIKE ? ESCAPE '\\\\'
          )
        )
      ORDER BY participant.is_pinned DESC, conversations.last_message_at DESC
      LIMIT 8`,
      [
        currentUserId,
        currentUserId,
        currentUserId,
        currentUserId,
        currentUserId,
        currentUserId,
        currentUserId,
        likeKeyword,
        likeKeyword,
        likeKeyword,
        likeKeyword,
        likeKeyword,
      ],
    )

    const messagePromise = ngramQuery
      ? pool.execute(
          `SELECT
            messages.id,
            messages.conversation_id,
            messages.body,
            messages.type,
            messages.created_at,
            COALESCE(users.display_name, users.full_name) AS sender_name,
            conversations.type AS conversation_type,
            conversations.title AS conversation_title,
            COALESCE(other_users.display_name, other_users.full_name) AS direct_name,
            direct_contacts.nickname AS direct_nickname,
            MATCH(messages.body_folded) AGAINST (? IN BOOLEAN MODE) AS score
          FROM messages
          INNER JOIN conversation_participants AS participant
            ON participant.conversation_id = messages.conversation_id
            AND participant.user_id = ?
            AND participant.left_at IS NULL
            AND participant.hidden_at IS NULL
          INNER JOIN conversations ON conversations.id = messages.conversation_id
          INNER JOIN users ON users.id = messages.sender_id
          LEFT JOIN message_hidden_entries
            ON message_hidden_entries.message_id = messages.id
            AND message_hidden_entries.user_id = ?
          LEFT JOIN (${otherParticipantsSubquery}) AS other_participants
            ON other_participants.conversation_id = conversations.id
            AND conversations.type IN ('direct', 'secret')
          LEFT JOIN users AS other_users ON other_users.id = other_participants.user_id
          LEFT JOIN contacts AS direct_contacts
            ON direct_contacts.owner_user_id = ?
            AND direct_contacts.contact_user_id = other_users.id
          WHERE conversations.deleted_at IS NULL
            AND participant.archived_at IS NULL
            AND (participant.cleared_at IS NULL OR messages.created_at > participant.cleared_at)
            AND messages.deleted_at IS NULL
            AND messages.recalled_at IS NULL
            AND message_hidden_entries.id IS NULL
            AND COALESCE(messages.is_e2ee, 0) = 0
            AND messages.type <> 'system'
            AND messages.body IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM contacts AS blk
              WHERE conversations.type IN ('direct', 'secret')
                AND other_users.id IS NOT NULL
                AND ((blk.owner_user_id = ? AND blk.contact_user_id = other_users.id)
                  OR (blk.owner_user_id = other_users.id AND blk.contact_user_id = ?))
                AND blk.status = 'blocked'
            )
            AND MATCH(messages.body_folded) AGAINST (? IN BOOLEAN MODE)
            AND messages.body_folded LIKE ? ESCAPE '\\\\'
          ORDER BY score DESC, messages.created_at DESC
          LIMIT 12`,
          [
            ngramQuery,
            currentUserId,
            currentUserId,
            currentUserId,
            currentUserId,
            currentUserId,
            currentUserId,
            currentUserId,
            ngramQuery,
            escapedFolded,
          ],
        )
      : pool.execute(
          `SELECT
            messages.id,
            messages.conversation_id,
            messages.body,
            messages.type,
            messages.created_at,
            COALESCE(users.display_name, users.full_name) AS sender_name,
            conversations.type AS conversation_type,
            conversations.title AS conversation_title,
            COALESCE(other_users.display_name, other_users.full_name) AS direct_name,
            direct_contacts.nickname AS direct_nickname
          FROM messages
          INNER JOIN conversation_participants AS participant
            ON participant.conversation_id = messages.conversation_id
            AND participant.user_id = ?
            AND participant.left_at IS NULL
            AND participant.hidden_at IS NULL
          INNER JOIN conversations ON conversations.id = messages.conversation_id
          INNER JOIN users ON users.id = messages.sender_id
          LEFT JOIN message_hidden_entries
            ON message_hidden_entries.message_id = messages.id
            AND message_hidden_entries.user_id = ?
          LEFT JOIN (${otherParticipantsSubquery}) AS other_participants
            ON other_participants.conversation_id = conversations.id
            AND conversations.type IN ('direct', 'secret')
          LEFT JOIN users AS other_users ON other_users.id = other_participants.user_id
          LEFT JOIN contacts AS direct_contacts
            ON direct_contacts.owner_user_id = ?
            AND direct_contacts.contact_user_id = other_users.id
          WHERE conversations.deleted_at IS NULL
            AND participant.archived_at IS NULL
            AND (participant.cleared_at IS NULL OR messages.created_at > participant.cleared_at)
            AND messages.deleted_at IS NULL
            AND messages.recalled_at IS NULL
            AND message_hidden_entries.id IS NULL
            AND COALESCE(messages.is_e2ee, 0) = 0
            AND messages.type <> 'system'
            AND NOT EXISTS (
              SELECT 1 FROM contacts AS blk
              WHERE conversations.type IN ('direct', 'secret')
                AND other_users.id IS NOT NULL
                AND ((blk.owner_user_id = ? AND blk.contact_user_id = other_users.id)
                  OR (blk.owner_user_id = other_users.id AND blk.contact_user_id = ?))
                AND blk.status = 'blocked'
            )
            AND messages.body LIKE ? ESCAPE '\\\\'
          ORDER BY messages.created_at DESC
          LIMIT 12`,
          [
            currentUserId,
            currentUserId,
            currentUserId,
            currentUserId,
            currentUserId,
            currentUserId,
            currentUserId,
            likeKeyword,
          ],
        )

    const userSearchClause = ngramQuery
      ? `(
          (MATCH(users.search_folded) AGAINST (? IN BOOLEAN MODE) AND users.search_folded LIKE ? ESCAPE '\\\\')
          OR (contacts.status = 'accepted' AND COALESCE(users.show_phone, 0) = 1 AND users.phone LIKE ? ESCAPE '\\\\')
        )`
      : `(
          users.search_folded LIKE ? ESCAPE '\\\\'
          OR (contacts.status = 'accepted' AND COALESCE(users.show_phone, 0) = 1 AND users.phone LIKE ? ESCAPE '\\\\')
        )`
    const userSearchParams = ngramQuery
      ? [ngramQuery, escapedFolded, likeKeyword]
      : [escapedFolded, likeKeyword]

    const userPromise = pool.execute(
      `SELECT
        users.public_id,
        users.full_name,
        users.display_name,
        users.handle,
        users.email,
        users.avatar_url,
        users.bio,
        users.show_bio,
        users.show_phone,
        contacts.status AS friendship_status,
        contacts.id AS contact_id,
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
          SELECT 1 FROM contacts AS blk
          WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = users.id)
              OR (blk.owner_user_id = users.id AND blk.contact_user_id = ?))
            AND blk.status = 'blocked'
        )
        AND ${userSearchClause}
      ORDER BY
        CASE WHEN contacts.status = 'accepted' THEN 0 ELSE 1 END,
        users.full_name ASC
      LIMIT 8`,
      [
        currentUserId,
        currentUserId,
        currentUserId,
        currentUserId,
        currentUserId,
        ...userSearchParams,
      ],
    )

    const [[conversationRows], [messageRows], [userRows]] = await Promise.all([
      conversationPromise,
      messagePromise,
      userPromise,
    ])

    response.json({
      conversations: conversationRows.map((row) => ({
        id: String(row.id),
        type: row.type,
        name:
          row.type === 'direct' || row.type === 'secret'
            ? row.direct_nickname || row.direct_name || 'Hội thoại'
            : row.title || 'Hội thoại',
        avatar:
          row.type === 'direct' || row.type === 'secret'
            ? row.direct_avatar_url || null
            : row.avatar_url || null,
        lastMessage: row.last_message_body || '',
        time: formatRelativeTime(row.last_message_at),
      })),
      messages: messageRows.map((row) => ({
        id: String(row.id),
        conversationId: String(row.conversation_id),
        conversationName:
          row.conversation_type === 'direct' || row.conversation_type === 'secret'
            ? row.direct_nickname || row.direct_name || 'Hội thoại'
            : row.conversation_title || 'Hội thoại',
        senderName: row.sender_name,
        text: row.body || '',
        type: row.type,
        time: formatRelativeTime(row.created_at),
      })),
      users: userRows.map((row) => {
        const showBio = row.show_bio === undefined || Boolean(row.show_bio)
        return {
          id: row.public_id,
          fullName: row.display_name || row.full_name,
          handle: row.handle,
          email: row.friendship_status === 'accepted' ? row.email : null,
          avatarUrl: row.avatar_url,
          bio: showBio ? row.bio : null,
          friendshipStatus: row.friendship_status || 'none',
          requestDirection: row.request_direction || null,
          contactId: row.contact_id ? String(row.contact_id) : null,
        }
      }),
    })
  } catch (error) {
    next(error)
  }
}

async function queryRankedPeople({
  db = pool,
  viewerId,
  viewerRole,
  keyword,
  offset = 0,
  limit = SUGGESTION_LIMIT,
  includeFriendship = true,
}) {
  const foldedKeyword = foldVietnamese(keyword)
  const rawHandleTerm = stripLeadingAt(keyword)
  const foldedHandleKeyword = foldVietnamese(rawHandleTerm)
  if (!foldedKeyword) {
    return { items: [], hasMore: false }
  }

  const viewerIsPrivileged = isPrivilegedAccountRole(viewerRole) ? 1 : 0
  const escapedQuery = escapeLikePattern(foldedKeyword)
  const prefixPattern = `${escapedQuery}%`
  const containsPattern = `%${escapedQuery}%`

  const hasHandleQuery = Boolean(foldedHandleKeyword)
  const escapedHandle = escapeLikePattern(foldedHandleKeyword)
  const handlePrefixPattern = `${escapedHandle}%`
  const handleContainsPattern = `%${escapedHandle}%`

  const fullNameExpr = buildFastSqlFoldedExpr('users.full_name', foldedKeyword)
  const displayNameExpr = buildFastSqlFoldedExpr("NULLIF(TRIM(users.display_name), '')", foldedKeyword)
  const handleExpr = buildFastSqlFoldedExpr('users.handle', foldedHandleKeyword || foldedKeyword)
  const effectiveNameExpr = buildFastSqlFoldedExpr(
    "COALESCE(NULLIF(TRIM(users.display_name), ''), users.full_name)",
    foldedKeyword,
  )

  const matchRankSql = `
    LEAST(
      CASE
        WHEN ${fullNameExpr} = ? THEN 0
        WHEN ${fullNameExpr} LIKE ? ESCAPE '\\\\' THEN 1
        WHEN ${fullNameExpr} LIKE ? ESCAPE '\\\\' THEN 2
        ELSE 9
      END,
      CASE
        WHEN users.display_name IS NOT NULL AND TRIM(users.display_name) <> '' AND ${displayNameExpr} = ? THEN 0
        WHEN users.display_name IS NOT NULL AND TRIM(users.display_name) <> '' AND ${displayNameExpr} LIKE ? ESCAPE '\\\\' THEN 1
        WHEN users.display_name IS NOT NULL AND TRIM(users.display_name) <> '' AND ${displayNameExpr} LIKE ? ESCAPE '\\\\' THEN 2
        ELSE 9
      END,
      CASE
        WHEN ? = 1 AND users.handle IS NOT NULL AND users.handle <> '' AND ${handleExpr} = ? THEN 0
        WHEN ? = 1 AND users.handle IS NOT NULL AND users.handle <> '' AND ${handleExpr} LIKE ? ESCAPE '\\\\' THEN 1
        WHEN ? = 1 AND users.handle IS NOT NULL AND users.handle <> '' AND ${handleExpr} LIKE ? ESCAPE '\\\\' THEN 2
        ELSE 9
      END
    )
  `

  const rankParams = [
    foldedKeyword,
    prefixPattern,
    containsPattern,
    foldedKeyword,
    prefixPattern,
    containsPattern,
    hasHandleQuery ? 1 : 0,
    foldedHandleKeyword,
    hasHandleQuery ? 1 : 0,
    handlePrefixPattern,
    hasHandleQuery ? 1 : 0,
    handleContainsPattern,
  ]

  const safeLimit = Math.max(1, Math.min(20, Math.floor(Number(limit) || SUGGESTION_LIMIT)))
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0))
  const fetchCount = safeLimit + 1
  const ngramQuery = buildNgramBooleanQuery(foldedHandleKeyword || foldedKeyword)
  const ngramPrefilterSql = ngramQuery
    ? 'AND MATCH(users.search_folded) AGAINST (? IN BOOLEAN MODE)'
    : ''

  const [rows] = await db.query(
    `SELECT
      users.id,
      users.public_id,
      users.full_name,
      users.display_name,
      users.handle,
      users.avatar_url,
      users.role,
      users.is_verified_badge,
      users.plan_tier,
      contacts.status AS friendship_status,
      contacts.id AS contact_id,
      CASE
        WHEN contacts.requested_by = ? THEN 'outgoing'
        WHEN contacts.requested_by IS NOT NULL THEN 'incoming'
        ELSE NULL
      END AS request_direction,
      ${matchRankSql} AS match_rank
    FROM users
    LEFT JOIN contacts
      ON contacts.owner_user_id = ?
      AND contacts.contact_user_id = users.id
    WHERE users.deleted_at IS NULL
      AND users.deactivated_at IS NULL
      AND users.deletion_scheduled_at IS NULL
      AND users.is_active = 1
      AND (
        users.id = ?
        OR ? = 1
        OR users.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL})
        OR contacts.status = 'accepted'
      )
      AND NOT EXISTS (
        SELECT 1 FROM contacts AS blk
        WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = users.id)
            OR (blk.owner_user_id = users.id AND blk.contact_user_id = ?))
          AND blk.status = 'blocked'
      )
      ${ngramPrefilterSql}
      AND (
        ${fullNameExpr} LIKE ? ESCAPE '\\\\'
        OR (users.display_name IS NOT NULL AND TRIM(users.display_name) <> '' AND ${displayNameExpr} LIKE ? ESCAPE '\\\\')
        OR (? = 1 AND users.handle IS NOT NULL AND users.handle <> '' AND ${handleExpr} LIKE ? ESCAPE '\\\\')
      )
    ORDER BY match_rank ASC, ${effectiveNameExpr} ASC, users.id ASC
    LIMIT ${fetchCount} OFFSET ${safeOffset}`,
    [
      viewerId,
      ...rankParams,
      viewerId,
      viewerId,
      viewerIsPrivileged,
      viewerId,
      viewerId,
      ...(ngramQuery ? [ngramQuery] : []),
      containsPattern,
      containsPattern,
      hasHandleQuery ? 1 : 0,
      handleContainsPattern,
    ],
  )

  const hasMore = rows.length > safeLimit
  const sliced = rows.slice(0, safeLimit)
  const items = sliced.map((row) => {
    const base = {
      id: row.public_id,
      fullName: row.display_name || row.full_name,
      displayName: row.display_name || null,
      handle: row.handle || null,
      avatarUrl: row.avatar_url || null,
      role: row.role || 'user',
      isVerifiedBadge: resolveVerifiedBadge(row.is_verified_badge, row.role),
      planTier: normalizePlanTier(row.plan_tier),
      effectivePlanTier: resolveEffectiveTier(row.plan_tier, row.role),
    }
    if (!includeFriendship) {
      return base
    }
    return {
      ...base,
      friendshipStatus: row.friendship_status || 'none',
      requestDirection: row.request_direction || null,
      contactId: row.contact_id ? String(row.contact_id) : null,
      isSelf: Number(row.id) === Number(viewerId),
    }
  })

  return { items, hasMore }
}

async function queryVisiblePosts({
  db = pool,
  viewerId,
  viewerRole,
  keyword,
  offset = 0,
  limit = DEFAULT_PAGE_SIZE,
  hydrate = hydratePosts,
}) {
  const foldedKeyword = foldVietnamese(keyword)
  if (!foldedKeyword) {
    return { items: [], hasMore: false }
  }

  const viewerIsPrivileged = isPrivilegedAccountRole(viewerRole) ? 1 : 0
  const containsPattern = `%${escapeLikePattern(foldedKeyword)}%`
  const ngramQuery = buildNgramBooleanQuery(foldedKeyword)
  const contentFilterSql = ngramQuery
    ? `AND MATCH(p.content_folded) AGAINST (? IN BOOLEAN MODE) AND p.content_folded LIKE ? ESCAPE '\\\\'`
    : `AND ${buildFastSqlFoldedExpr('p.content', foldedKeyword)} LIKE ? ESCAPE '\\\\'`
  const contentFilterParams = ngramQuery ? [ngramQuery, containsPattern] : [containsPattern]

  const safeLimit = Math.max(1, Math.min(20, Math.floor(Number(limit) || DEFAULT_PAGE_SIZE)))
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0))
  const fetchCount = safeLimit + 1

  const [rows] = await db.query(
    `SELECT
      p.*,
      u.public_id AS author_public_id,
      u.full_name AS author_full_name,
      u.display_name AS author_display_name,
      u.avatar_url AS author_avatar_url,
      u.handle AS author_handle,
      u.role AS author_role,
      u.is_verified_badge AS author_verified_badge
    FROM profile_posts p
    INNER JOIN users u ON u.id = p.user_id
    WHERE p.deleted_at IS NULL
      AND u.is_active = 1
      AND u.deleted_at IS NULL
      AND u.deactivated_at IS NULL
      AND u.deletion_scheduled_at IS NULL
      AND p.content IS NOT NULL
      ${contentFilterSql}
      AND (
        p.user_id = ?
        OR (
          NOT EXISTS (
            SELECT 1 FROM contacts AS blk
            WHERE ((blk.owner_user_id = ? AND blk.contact_user_id = p.user_id)
                OR (blk.owner_user_id = p.user_id AND blk.contact_user_id = ?))
              AND blk.status = 'blocked'
          )
          AND (
            ? = 1
            OR u.role NOT IN (${PRIVILEGED_ACCOUNT_ROLES_SQL})
            OR EXISTS (
              SELECT 1 FROM contacts AS adm_fr
              WHERE adm_fr.owner_user_id = ?
                AND adm_fr.contact_user_id = p.user_id
                AND adm_fr.status = 'accepted'
            )
          )
          AND (
            p.privacy = 'public'
            OR (
              p.privacy = 'friends'
              AND EXISTS (
                SELECT 1 FROM contacts AS fr
                WHERE ((fr.owner_user_id = ? AND fr.contact_user_id = p.user_id)
                    OR (fr.owner_user_id = p.user_id AND fr.contact_user_id = ?))
                  AND fr.status = 'accepted'
              )
            )
          )
        )
      )
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT ${fetchCount} OFFSET ${safeOffset}`,
    [
      ...contentFilterParams,
      viewerId,
      viewerId,
      viewerId,
      viewerIsPrivileged,
      viewerId,
      viewerId,
      viewerId,
    ],
  )

  const hasMore = rows.length > safeLimit
  const sliced = rows.slice(0, safeLimit)
  const items = await hydrate(sliced, viewerId)
  return { items, hasMore }
}

async function searchSuggestions(request, response, next) {
  try {
    const keyword = normalizeSearchQuery(request.query.q)
    if (keyword.length < 2) {
      return response.json({ query: keyword, users: [] })
    }

    await assertSchemaReady()
    await ensureUserProfileColumns()

    const { items } = await queryRankedPeople({
      viewerId: Number(request.user.id),
      viewerRole: request.user.role,
      keyword,
      offset: 0,
      limit: SUGGESTION_LIMIT,
      includeFriendship: false,
    })

    return response.json({
      query: keyword,
      users: items,
    })
  } catch (error) {
    next(error)
  }
}

async function searchResults(request, response, next) {
  try {
    const tab = parseSearchTab(request.query.tab)
    if (!tab) {
      return response.status(400).json({
        message: 'Tab tìm kiếm không hợp lệ',
        code: 'INVALID_SEARCH_TAB',
      })
    }

    const keyword = normalizeSearchQuery(request.query.q)
    const { offset, limit } = parsePaginationParams(
      request.query.offset,
      request.query.limit,
      DEFAULT_PAGE_SIZE,
    )

    if (!keyword) {
      return response.json({
        query: '',
        tab,
        people: { items: [], hasMore: false, nextOffset: null },
        posts: { items: [], hasMore: false, nextOffset: null },
        errors: {},
      })
    }

    await assertSchemaReady()
    await ensureUserProfileColumns()

    const viewerId = Number(request.user.id)
    const viewerRole = request.user.role

    const people = { items: [], hasMore: false, nextOffset: null }
    const posts = { items: [], hasMore: false, nextOffset: null }
    const errors = {}

    if (tab === 'all') {
      const [peopleSettled, postsSettled] = await Promise.allSettled([
        queryRankedPeople({
          viewerId,
          viewerRole,
          keyword,
          offset: 0,
          limit: ALL_TAB_PEOPLE_LIMIT,
          includeFriendship: true,
        }),
        ensureTimelineSchema().then(() =>
          queryVisiblePosts({
            viewerId,
            viewerRole,
            keyword,
            offset: 0,
            limit: ALL_TAB_POSTS_LIMIT,
          }),
        ),
      ])

      if (peopleSettled.status === 'fulfilled') {
        people.items = peopleSettled.value.items
        people.hasMore = peopleSettled.value.hasMore
        people.nextOffset = peopleSettled.value.hasMore ? peopleSettled.value.items.length : null
      } else {
        errors.people = 'Không thể tải danh sách mọi người'
      }

      if (postsSettled.status === 'fulfilled') {
        posts.items = postsSettled.value.items
        posts.hasMore = postsSettled.value.hasMore
        posts.nextOffset = postsSettled.value.hasMore ? postsSettled.value.items.length : null
      } else {
        errors.posts = 'Không thể tải danh sách bài viết'
      }

      if (errors.people && errors.posts) {
        return response.status(500).json({
          message: 'Không thể thực hiện tìm kiếm lúc này. Vui lòng thử lại.',
          code: 'SEARCH_FAILED',
          errors,
        })
      }

      return response.json({ query: keyword, tab, people, posts, errors })
    }

    if (tab === 'people') {
      const result = await queryRankedPeople({
        viewerId,
        viewerRole,
        keyword,
        offset,
        limit,
        includeFriendship: true,
      })
      people.items = result.items
      people.hasMore = result.hasMore
      people.nextOffset = result.hasMore ? offset + result.items.length : null
      return response.json({ query: keyword, tab, people, posts, errors })
    }

    await ensureTimelineSchema()
    const result = await queryVisiblePosts({
      viewerId,
      viewerRole,
      keyword,
      offset,
      limit,
    })
    posts.items = result.items
    posts.hasMore = result.hasMore
    posts.nextOffset = result.hasMore ? offset + result.items.length : null
    return response.json({ query: keyword, tab, people, posts, errors })
  } catch (error) {
    next(error)
  }
}

module.exports = {
  globalSearch,
  queryRankedPeople,
  queryVisiblePosts,
  searchResults,
  searchSuggestions,
}
