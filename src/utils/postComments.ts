import type { PostComment } from '../types/timeline'

export const POST_ROOT_COMMENTS_PAGE_SIZE = 10
export const POST_REPLY_COMMENTS_PAGE_SIZE = 5
export const POST_MAX_COMMENT_VISUAL_LEVEL = 2 // 0 (A), 1 (B), 2 (C, D...)
export const POST_MAX_COMMENT_LENGTH = 500

export type PostCommentBranchState = {
  items: PostComment[]
  hasMore: boolean
  nextCursor: string | null
  hasLoadedOnce: boolean
  isExpanded: boolean
  isLoading: boolean
  isLoadingMore: boolean
  error: string | null
}

export type PostThreadState = {
  roots: PostComment[]
  rootsHasMore: boolean
  rootsNextCursor: string | null
  totalCount: number
  isLoadingRoots: boolean
  isLoadingMoreRoots: boolean
  rootsError: string | null
  hasLoadedRootsOnce: boolean
  branches: Record<string, PostCommentBranchState>
}

export function createEmptyPostBranchState(): PostCommentBranchState {
  return {
    items: [],
    hasMore: false,
    nextCursor: null,
    hasLoadedOnce: false,
    isExpanded: false,
    isLoading: false,
    isLoadingMore: false,
    error: null,
  }
}

export function createEmptyPostThreadState(initialTotalCount = 0): PostThreadState {
  return {
    roots: [],
    rootsHasMore: false,
    rootsNextCursor: null,
    totalCount: Math.max(0, initialTotalCount),
    isLoadingRoots: false,
    isLoadingMoreRoots: false,
    rootsError: null,
    hasLoadedRootsOnce: false,
    branches: {},
  }
}

export function getPostCommentVisualLevel(depth = 0): number {
  if (!Number.isFinite(depth) || depth <= 0) return 0
  return Math.min(Math.floor(depth), POST_MAX_COMMENT_VISUAL_LEVEL)
}

export function shouldShowPostReplyMention(
  comment: Pick<PostComment, 'depth' | 'replyTo'>,
): boolean {
  return Number(comment.depth || 0) >= 2 && Boolean(comment.replyTo?.fullName)
}

export function mergePostCommentsById(
  existing: PostComment[],
  incoming: PostComment[],
  mode: 'append' | 'prepend-new' = 'append',
): PostComment[] {
  const byId = new Map<string, PostComment>()
  for (const item of existing) {
    byId.set(item.id, item)
  }

  if (mode === 'prepend-new') {
    const added: PostComment[] = []
    const seen = new Set<string>()
    for (const item of incoming) {
      if (byId.has(item.id)) {
        const prev = byId.get(item.id)!
        byId.set(item.id, {
          ...prev,
          ...item,
          likedByMe: typeof item.likedByMe === 'boolean' ? item.likedByMe : prev.likedByMe,
        })
      } else if (!seen.has(item.id)) {
        seen.add(item.id)
        added.push(item)
      }
    }
    return [...added, ...existing.map((item) => byId.get(item.id)!)]
  }

  const next = [...existing]
  const indexById = new Map<string, number>()
  next.forEach((item, idx) => indexById.set(item.id, idx))

  for (const item of incoming) {
    const idx = indexById.get(item.id)
    if (idx !== undefined) {
      const prev = next[idx]
      next[idx] = {
        ...prev,
        ...item,
        likedByMe: typeof item.likedByMe === 'boolean' ? item.likedByMe : prev.likedByMe,
      }
    } else {
      indexById.set(item.id, next.length)
      next.push(item)
    }
  }
  return next
}

export function updatePostCommentNode(
  state: PostThreadState,
  targetId: string,
  updater: (comment: PostComment) => PostComment,
): PostThreadState {
  let changed = false
  const roots = state.roots.map((item) => {
    if (item.id !== targetId) return item
    changed = true
    return updater(item)
  })
  const branches: Record<string, PostCommentBranchState> = { ...state.branches }
  for (const [parentId, branch] of Object.entries(state.branches)) {
    let branchChanged = false
    const nextItems = branch.items.map((item) => {
      if (item.id !== targetId) return item
      branchChanged = true
      return updater(item)
    })
    if (branchChanged) {
      changed = true
      branches[parentId] = { ...branch, items: nextItems }
    }
  }
  return changed ? { ...state, roots, branches } : state
}

export function applyCreatedPostComment(
  state: PostThreadState,
  comment: PostComment,
  options: {
    totalCount?: number
    parentDirectReplyCount?: number | null
    autoExpandBranch?: boolean
  } = {},
): PostThreadState {
  const isDuplicate =
    state.roots.some((c) => c.id === comment.id) ||
    Object.values(state.branches).some((b) => b.items.some((c) => c.id === comment.id))

  let next = state
  const nextTotalCount =
    typeof options.totalCount === 'number'
      ? Math.max(0, options.totalCount)
      : isDuplicate
        ? state.totalCount
        : state.totalCount + 1

  if (!comment.parentCommentId) {
    return {
      ...next,
      roots: mergePostCommentsById(state.roots, [comment], 'prepend-new'),
      totalCount: nextTotalCount,
    }
  }

  const parentId = comment.parentCommentId
  if (typeof options.parentDirectReplyCount === 'number') {
    next = updatePostCommentNode(next, parentId, (parent) => ({
      ...parent,
      directReplyCount: options.parentDirectReplyCount!,
    }))
  } else if (!isDuplicate) {
    next = updatePostCommentNode(next, parentId, (parent) => ({
      ...parent,
      directReplyCount: Number(parent.directReplyCount || 0) + 1,
    }))
  }

  const prevBranch = next.branches[parentId] ?? createEmptyPostBranchState()
  const shouldInsert = Boolean(
    options.autoExpandBranch || prevBranch.hasLoadedOnce || prevBranch.items.length > 0,
  )
  const nextItems = shouldInsert
    ? mergePostCommentsById(prevBranch.items, [comment], 'append')
    : prevBranch.items

  return {
    ...next,
    totalCount: nextTotalCount,
    branches: {
      ...next.branches,
      [parentId]: {
        ...prevBranch,
        items: nextItems,
        isExpanded: options.autoExpandBranch ? true : prevBranch.isExpanded,
      },
    },
  }
}

export function applyDeletedPostComments(
  state: PostThreadState,
  deletedIds: string[],
  options: {
    totalCount?: number
    parentCommentId?: string | null
    parentDirectReplyCount?: number | null
  } = {},
): PostThreadState {
  const deletedSet = new Set(deletedIds.map(String))
  if (deletedSet.size === 0) return state

  const nextBranches: Record<string, PostCommentBranchState> = {}
  for (const [parentId, branch] of Object.entries(state.branches)) {
    if (deletedSet.has(parentId)) continue
    nextBranches[parentId] = {
      ...branch,
      items: branch.items.filter((item) => !deletedSet.has(item.id)),
    }
  }

  let next: PostThreadState = {
    ...state,
    roots: state.roots.filter((item) => !deletedSet.has(item.id)),
    branches: nextBranches,
    totalCount:
      typeof options.totalCount === 'number'
        ? Math.max(0, options.totalCount)
        : Math.max(0, state.totalCount - deletedSet.size),
  }

  if (options.parentCommentId && typeof options.parentDirectReplyCount === 'number') {
    next = updatePostCommentNode(next, options.parentCommentId, (parent) => ({
      ...parent,
      directReplyCount: Math.max(0, options.parentDirectReplyCount!),
    }))
  }

  return next
}

export function countUnloadedPostReplies(
  comment: PostComment,
  branch?: PostCommentBranchState,
): number {
  const loaded = branch?.items.length ?? 0
  return Math.max(0, Number(comment.directReplyCount || 0) - loaded)
}
