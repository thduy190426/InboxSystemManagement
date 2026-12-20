import type { MessageComment } from '../types'

export const ROOT_COMMENTS_PAGE_SIZE = 10
export const REPLY_COMMENTS_PAGE_SIZE = 5
export const MAX_COMMENT_VISUAL_LEVEL = 2 // 0 (A), 1 (B), 2 (C, D...)
export const MAX_COMMENT_LENGTH = 500

export type CommentBranchState = {
  items: MessageComment[]
  hasMore: boolean
  nextCursor: string | null
  hasLoadedOnce: boolean
  isExpanded: boolean
  isLoading: boolean
  isLoadingMore: boolean
  error: string | null
}

export type MessageThreadState = {
  roots: MessageComment[]
  rootsHasMore: boolean
  rootsNextCursor: string | null
  totalCount: number
  isLoadingRoots: boolean
  isLoadingMoreRoots: boolean
  rootsError: string | null
  branches: Record<string, CommentBranchState>
}

export function createEmptyBranchState(): CommentBranchState {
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

export function createEmptyThreadState(initialTotalCount = 0): MessageThreadState {
  return {
    roots: [],
    rootsHasMore: false,
    rootsNextCursor: null,
    totalCount: Math.max(0, initialTotalCount),
    isLoadingRoots: false,
    isLoadingMoreRoots: false,
    rootsError: null,
    branches: {},
  }
}

export function getVisualCommentLevel(depth: number): number {
  if (!Number.isFinite(depth) || depth <= 0) return 0
  return Math.min(Math.floor(depth), MAX_COMMENT_VISUAL_LEVEL)
}

export function shouldShowReplyMention(comment: Pick<MessageComment, 'depth' | 'replyTo'>): boolean {
  return comment.depth >= 2 && Boolean(comment.replyTo?.fullName)
}

export function mergeCommentsById(
  existing: MessageComment[],
  incoming: MessageComment[],
  mode: 'append' | 'prepend-new' = 'append',
): MessageComment[] {
  const byId = new Map<string, MessageComment>()
  for (const item of existing) {
    byId.set(item.id, item)
  }

  if (mode === 'prepend-new') {
    const newItems: MessageComment[] = []
    const seenNew = new Set<string>()
    for (const item of incoming) {
      if (byId.has(item.id)) {
        // Keep existing local likedByMe/canDelete when merging realtime echoes
        byId.set(item.id, {
          ...byId.get(item.id)!,
          ...item,
          likedByMe: byId.get(item.id)!.likedByMe,
          canDelete: byId.get(item.id)!.canDelete || item.canDelete,
        })
      } else if (!seenNew.has(item.id)) {
        seenNew.add(item.id)
        newItems.push(item)
      }
    }
    return [...newItems, ...existing.map((item) => byId.get(item.id)!)]
  }

  const next = [...existing]
  const indexById = new Map<string, number>()
  next.forEach((item, idx) => indexById.set(item.id, idx))

  for (const item of incoming) {
    const existingIdx = indexById.get(item.id)
    if (existingIdx !== undefined) {
      const prev = next[existingIdx]
      next[existingIdx] = {
        ...prev,
        ...item,
        likedByMe: prev.likedByMe,
        canDelete: prev.canDelete || item.canDelete,
      }
    } else {
      indexById.set(item.id, next.length)
      next.push(item)
    }
  }
  return next
}

function updateCommentNode(
  state: MessageThreadState,
  targetId: string,
  updater: (comment: MessageComment) => MessageComment,
): MessageThreadState {
  let changed = false
  const roots = state.roots.map((item) => {
    if (item.id !== targetId) return item
    changed = true
    return updater(item)
  })
  const branches: Record<string, CommentBranchState> = { ...state.branches }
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

export function applyCreatedCommentToState(
  state: MessageThreadState,
  comment: MessageComment,
  options: {
    totalCount?: number
    parentDirectReplyCount?: number | null
    autoExpandBranch?: boolean
    fromCurrentUser?: boolean
  } = {},
): MessageThreadState {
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
    const roots = mergeCommentsById(state.roots, [comment], 'prepend-new')
    return {
      ...next,
      roots,
      totalCount: nextTotalCount,
    }
  }

  const parentId = comment.parentCommentId
  if (typeof options.parentDirectReplyCount === 'number') {
    next = updateCommentNode(next, parentId, (parent) => ({
      ...parent,
      directReplyCount: options.parentDirectReplyCount!,
    }))
  } else if (!isDuplicate) {
    next = updateCommentNode(next, parentId, (parent) => ({
      ...parent,
      directReplyCount: parent.directReplyCount + 1,
    }))
  }

  const prevBranch = next.branches[parentId] ?? createEmptyBranchState()
  const shouldInsertIntoBranch = Boolean(options.autoExpandBranch || prevBranch.hasLoadedOnce || prevBranch.items.length > 0)
  const nextItems = shouldInsertIntoBranch
    ? mergeCommentsById(prevBranch.items, [comment], 'append')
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

export function applyLikeUpdateToState(
  state: MessageThreadState,
  commentId: string,
  likesCount: number,
  options: { likedByMe?: boolean } = {},
): MessageThreadState {
  return updateCommentNode(state, commentId, (comment) => ({
    ...comment,
    likesCount: Math.max(0, likesCount),
    ...(typeof options.likedByMe === 'boolean' ? { likedByMe: options.likedByMe } : {}),
  }))
}

export function applyDeletedCommentsToState(
  state: MessageThreadState,
  deletedIds: string[],
  options: {
    totalCount?: number
    parentCommentId?: string | null
    parentDirectReplyCount?: number | null
  } = {},
): MessageThreadState {
  const deletedSet = new Set(deletedIds.map(String))
  if (deletedSet.size === 0) return state

  const nextBranches: Record<string, CommentBranchState> = {}
  for (const [branchParentId, branch] of Object.entries(state.branches)) {
    if (deletedSet.has(branchParentId)) continue
    nextBranches[branchParentId] = {
      ...branch,
      items: branch.items.filter((item) => !deletedSet.has(item.id)),
    }
  }

  let next: MessageThreadState = {
    ...state,
    roots: state.roots.filter((item) => !deletedSet.has(item.id)),
    branches: nextBranches,
    totalCount:
      typeof options.totalCount === 'number'
        ? Math.max(0, options.totalCount)
        : Math.max(0, state.totalCount - deletedSet.size),
  }

  if (options.parentCommentId && typeof options.parentDirectReplyCount === 'number') {
    next = updateCommentNode(next, options.parentCommentId, (parent) => ({
      ...parent,
      directReplyCount: Math.max(0, options.parentDirectReplyCount!),
    }))
  }

  return next
}

export function countUnloadedReplies(comment: MessageComment, branch?: CommentBranchState): number {
  const loaded = branch?.items.length ?? 0
  return Math.max(0, comment.directReplyCount - loaded)
}

export function formatCommentTime(iso: string, locale: string): string {
  const date = new Date(iso)
  const timestamp = date.getTime()
  if (!Number.isFinite(timestamp)) return ''
  const isEnglish = locale.toLowerCase().startsWith('en')
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (diffSec < 60) return isEnglish ? 'Just now' : 'Vừa xong'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return isEnglish ? `${diffMin}m` : `${diffMin} phút`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return isEnglish ? `${diffHour}h` : `${diffHour} giờ`
  const diffDay = Math.floor(diffHour / 24)
  if (diffDay < 7) return isEnglish ? `${diffDay}d` : `${diffDay} ngày`
  return date.toLocaleDateString(isEnglish ? 'en-US' : 'vi-VN', {
    day: '2-digit',
    month: '2-digit',
  })
}
