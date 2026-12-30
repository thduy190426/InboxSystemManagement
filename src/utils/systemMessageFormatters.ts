type TranslateFn = (key: string, options?: Record<string, unknown>) => string

function formatWithOptionalActor(
  t: TranslateFn,
  actor: string,
  keyWithActor: string,
  defaultWithActor: string,
  keyWithoutActor: string,
  defaultWithoutActor: string,
  params: Record<string, string>,
  requireDistinctFrom?: string,
): string {
  const isDistinctActor =
    Boolean(actor) &&
    (!requireDistinctFrom || actor.toLowerCase() !== requireDistinctFrom.toLowerCase())

  if (isDistinctActor) {
    return t(keyWithActor, {
      ...params,
      actor,
      defaultValue: defaultWithActor,
    })
  }

  return t(keyWithoutActor, {
    ...params,
    defaultValue: defaultWithoutActor,
  })
}

export function translateSystemMessageText(
  rawText: string,
  t: TranslateFn,
  actorName?: string | null,
): string | null {
  const normalized = rawText.replace(/\s+/g, ' ').trim()
  if (!normalized) return null
  const actor = (actorName || '').replace(/\s+/g, ' ').trim()

  const groupCreatedMatch = normalized.match(/^Đã tạo nhóm\s+(.+?)!?$/i)
  if (groupCreatedMatch) {
    const title = groupCreatedMatch[1].trim()
    return formatWithOptionalActor(
      t,
      actor,
      'sysGroupCreatedBy',
      `${actor} đã tạo nhóm ${title}`,
      'sysGroupCreated',
      `Đã tạo nhóm ${title}`,
      { title },
    )
  }

  const joinedViaLinkMatch = normalized.match(/^(.+?)\s+đã tham gia nhóm qua link mời!?$/i)
  if (joinedViaLinkMatch) {
    const name = joinedViaLinkMatch[1].trim()
    return t('sysGroupJoinedViaLink', {
      name,
      defaultValue: `${name} đã tham gia nhóm qua link mời`,
    })
  }

  const joinedChatMatch = normalized.match(/^(.+?)\s+đã tham gia nhóm chat!?$/i)
  if (joinedChatMatch) {
    const name = joinedChatMatch[1].trim()
    return formatWithOptionalActor(
      t,
      actor,
      'sysGroupJoinedChatBy',
      `${name} đã tham gia nhóm chat (do ${actor} duyệt)`,
      'sysGroupJoinedChat',
      `${name} đã tham gia nhóm chat`,
      { name },
      name,
    )
  }

  const joinedMatch = normalized.match(/^(.+?)\s+đã tham gia nhóm!?$/i)
  if (joinedMatch) {
    const name = joinedMatch[1].trim()
    return formatWithOptionalActor(
      t,
      actor,
      'sysGroupJoinedBy',
      `${actor} đã thêm ${name} vào nhóm`,
      'sysGroupJoined',
      `${name} đã tham gia nhóm`,
      { name },
      name,
    )
  }

  const promotedAdminMatch = normalized.match(/^(.+?)\s+đã được nâng lên Admin!?$/i)
  if (promotedAdminMatch) {
    const name = promotedAdminMatch[1].trim()
    return formatWithOptionalActor(
      t,
      actor,
      'sysGroupPromotedAdminBy',
      `${name} đã được ${actor} nâng lên Admin`,
      'sysGroupPromotedAdmin',
      `${name} đã được nâng lên Admin`,
      { name },
    )
  }

  const promotedModeratorMatch = normalized.match(/^(.+?)\s+đã được bổ nhiệm làm Phó nhóm!?$/i)
  if (promotedModeratorMatch) {
    const name = promotedModeratorMatch[1].trim()
    return formatWithOptionalActor(
      t,
      actor,
      'sysGroupPromotedModeratorBy',
      `${name} đã được ${actor} bổ nhiệm làm Phó nhóm`,
      'sysGroupPromotedModerator',
      `${name} đã được bổ nhiệm làm Phó nhóm`,
      { name },
    )
  }

  const demotedModeratorMatch = normalized.match(/^(.+?)\s+đã bị thu hồi quyền Phó nhóm!?$/i)
  if (demotedModeratorMatch) {
    const name = demotedModeratorMatch[1].trim()
    return formatWithOptionalActor(
      t,
      actor,
      'sysGroupDemotedModeratorBy',
      `${name} đã bị ${actor} thu hồi quyền Phó nhóm`,
      'sysGroupDemotedModerator',
      `${name} đã bị thu hồi quyền Phó nhóm`,
      { name },
    )
  }

  const demotedMemberMatch = normalized.match(/^(.+?)\s+đã được hạ xuống thành viên!?$/i)
  if (demotedMemberMatch) {
    const name = demotedMemberMatch[1].trim()
    return formatWithOptionalActor(
      t,
      actor,
      'sysGroupDemotedMemberBy',
      `${name} đã được ${actor} hạ xuống thành viên`,
      'sysGroupDemotedMember',
      `${name} đã được hạ xuống thành viên`,
      { name },
    )
  }

  const transferredOwnerMatch = normalized.match(/^(.+?)\s+đã trở thành owner nhóm!?$/i)
  if (transferredOwnerMatch) {
    const name = transferredOwnerMatch[1].trim()
    return formatWithOptionalActor(
      t,
      actor,
      'sysGroupTransferredOwnerBy',
      `${actor} đã chuyển quyền chủ nhóm cho ${name}`,
      'sysGroupTransferredOwner',
      `${name} đã trở thành owner nhóm`,
      { name },
      name,
    )
  }

  const renamedMatch = normalized.match(/^Đã đổi tên nhóm thành\s+(.+?)!?$/i)
  if (renamedMatch) {
    const title = renamedMatch[1].trim()
    return formatWithOptionalActor(
      t,
      actor,
      'sysGroupRenamedBy',
      `${actor} đã đổi tên nhóm thành ${title}`,
      'sysGroupRenamed',
      `Đã đổi tên nhóm thành ${title}`,
      { title },
    )
  }

  if (/^Đã cập nhật avatar nhóm!?$/i.test(normalized)) {
    return formatWithOptionalActor(
      t,
      actor,
      'sysGroupAvatarUpdatedBy',
      `${actor} đã cập nhật avatar nhóm`,
      'sysGroupAvatarUpdated',
      'Đã cập nhật avatar nhóm',
      {},
    )
  }

  const removedMatch = normalized.match(/^(.+?)\s+đã bị xóa khỏi nhóm!?$/i)
  if (removedMatch) {
    const name = removedMatch[1].trim()
    return formatWithOptionalActor(
      t,
      actor,
      'sysGroupMemberRemovedBy',
      `${name} đã bị ${actor} xóa khỏi nhóm`,
      'sysGroupMemberRemoved',
      `${name} đã bị xóa khỏi nhóm`,
      { name },
    )
  }

  const leftMatch = normalized.match(/^(.+?)\s+đã rời nhóm!?$/i)
  if (leftMatch) {
    const name = leftMatch[1].trim()
    return t('sysGroupMemberLeft', {
      name,
      defaultValue: `${name} đã rời nhóm`,
    })
  }

  const disbandedMatch = normalized.match(/^(.+?)\s+đã bị giải tán bởi\s+(.+?)!?$/i)
  if (disbandedMatch) {
    return t('sysGroupDisbanded', {
      group: disbandedMatch[1].trim(),
      actor: disbandedMatch[2].trim(),
      defaultValue: `${disbandedMatch[1].trim()} đã bị giải tán bởi ${disbandedMatch[2].trim()}`,
    })
  }

  return null
}

export type SystemMessageTone = 'neutral' | 'accent' | 'positive' | 'warning' | 'danger'

export type SystemMessageKind =
  | 'group-create'
  | 'member-add'
  | 'member-remove'
  | 'role-promote'
  | 'role-demote'
  | 'pin'
  | 'edit'
  | 'poll'
  | 'security'
  | 'declined'
  | 'info'

export type SystemMessageVisual = {
  kind: SystemMessageKind
  tone: SystemMessageTone
}

const SYSTEM_VISUAL_RULES: Array<{
  pattern: RegExp
  visual: SystemMessageVisual
}> = [
  {
    pattern: /(đã tạo nhóm|created group)/i,
    visual: { kind: 'group-create', tone: 'accent' },
  },
  {
    pattern:
      /(nâng lên admin|promoted to admin|bổ nhiệm làm phó nhóm|appointed as deputy|chuyển quyền chủ nhóm|trở thành owner|became the group owner|transferred group ownership)/i,
    visual: { kind: 'role-promote', tone: 'positive' },
  },
  {
    pattern:
      /(thu hồi quyền phó nhóm|deputy role was revoked|hạ xuống thành viên|demoted to member)/i,
    visual: { kind: 'role-demote', tone: 'warning' },
  },
  {
    pattern:
      /(xóa khỏi nhóm|removed from the group|rời nhóm|left the group|giải tán|disbanded)/i,
    visual: { kind: 'member-remove', tone: 'danger' },
  },
  {
    pattern: /(tham gia nhóm|joined the group|added .+ to the group|đã thêm .+ vào nhóm)/i,
    visual: { kind: 'member-add', tone: 'accent' },
  },
  {
    pattern: /(ghim một tin nhắn|pinned a message|unpinned a message)/i,
    visual: { kind: 'pin', tone: 'accent' },
  },
  {
    pattern:
      /(đổi tên nhóm|renamed the group|avatar nhóm|group avatar|biệt danh|nickname|chủ đề|theme color)/i,
    visual: { kind: 'edit', tone: 'neutral' },
  },
  {
    pattern: /(khảo sát|bình chọn|created a poll|\bpoll\b)/i,
    visual: { kind: 'poll', tone: 'accent' },
  },
  {
    pattern: /(mã hóa|e2ee|secret chat|cuộc trò chuyện bí mật)/i,
    visual: { kind: 'security', tone: 'accent' },
  },
  {
    pattern: /^(đã từ chối|declined)!?$/i,
    visual: { kind: 'declined', tone: 'warning' },
  },
]

const PIN_NOTICE_EXACT_PATTERN =
  /^(?:(?:.+?\s+)?đã\s+(?:bỏ\s+)?ghim một tin nhắn|(?:.+?\s+)?(?:pinned|unpinned) a message)$/i

/** Returns true when a chat message text is a pin/unpin event notice rather than ordinary prose. */
export function isPinNoticeText(rawText?: string | null): boolean {
  if (!rawText) return false
  const cleaned = rawText.trim().replace(/^[📌\s]+/, '').replace(/[!.]$/, '').trim()
  if (!cleaned) return false
  return PIN_NOTICE_EXACT_PATTERN.test(cleaned)
}

/** Classifies a chat system event string into a semantic icon kind and subtle color tone. */
export function classifySystemMessageVisual(rawText: string): SystemMessageVisual {
  const normalized = (rawText || '').replace(/^\s*(?:📌|📍)\s*/u, '').trim()
  if (!normalized) {
    return { kind: 'info', tone: 'neutral' }
  }
  for (const rule of SYSTEM_VISUAL_RULES) {
    if (rule.pattern.test(normalized)) {
      return rule.visual
    }
  }
  return { kind: 'info', tone: 'neutral' }
}
