type TranslateFn = (key: string, options?: Record<string, unknown>) => string

export function translateSystemMessageText(rawText: string, t: TranslateFn): string | null {
  const normalized = rawText.replace(/\s+/g, ' ').trim()
  if (!normalized) return null

  const groupCreatedMatch = normalized.match(/^Đã tạo nhóm\s+(.+?)!?$/i)
  if (groupCreatedMatch) {
    return t('sysGroupCreated', {
      title: groupCreatedMatch[1].trim(),
      defaultValue: `Đã tạo nhóm ${groupCreatedMatch[1].trim()}!`,
    })
  }

  const joinedViaLinkMatch = normalized.match(/^(.+?)\s+đã tham gia nhóm qua link mời!?$/i)
  if (joinedViaLinkMatch) {
    return t('sysGroupJoinedViaLink', {
      name: joinedViaLinkMatch[1].trim(),
      defaultValue: `${joinedViaLinkMatch[1].trim()} đã tham gia nhóm qua link mời!`,
    })
  }

  const joinedChatMatch = normalized.match(/^(.+?)\s+đã tham gia nhóm chat!?$/i)
  if (joinedChatMatch) {
    return t('sysGroupJoinedChat', {
      name: joinedChatMatch[1].trim(),
      defaultValue: `${joinedChatMatch[1].trim()} đã tham gia nhóm chat!`,
    })
  }

  const joinedMatch = normalized.match(/^(.+?)\s+đã tham gia nhóm!?$/i)
  if (joinedMatch) {
    return t('sysGroupJoined', {
      name: joinedMatch[1].trim(),
      defaultValue: `${joinedMatch[1].trim()} đã tham gia nhóm`,
    })
  }

  const promotedAdminMatch = normalized.match(/^(.+?)\s+đã được nâng lên Admin!?$/i)
  if (promotedAdminMatch) {
    return t('sysGroupPromotedAdmin', {
      name: promotedAdminMatch[1].trim(),
      defaultValue: `${promotedAdminMatch[1].trim()} đã được nâng lên Admin`,
    })
  }

  const promotedModeratorMatch = normalized.match(/^(.+?)\s+đã được bổ nhiệm làm Phó nhóm!?$/i)
  if (promotedModeratorMatch) {
    return t('sysGroupPromotedModerator', {
      name: promotedModeratorMatch[1].trim(),
      defaultValue: `${promotedModeratorMatch[1].trim()} đã được bổ nhiệm làm Phó nhóm`,
    })
  }

  const demotedModeratorMatch = normalized.match(/^(.+?)\s+đã bị thu hồi quyền Phó nhóm!?$/i)
  if (demotedModeratorMatch) {
    return t('sysGroupDemotedModerator', {
      name: demotedModeratorMatch[1].trim(),
      defaultValue: `${demotedModeratorMatch[1].trim()} đã bị thu hồi quyền Phó nhóm`,
    })
  }

  const demotedMemberMatch = normalized.match(/^(.+?)\s+đã được hạ xuống thành viên!?$/i)
  if (demotedMemberMatch) {
    return t('sysGroupDemotedMember', {
      name: demotedMemberMatch[1].trim(),
      defaultValue: `${demotedMemberMatch[1].trim()} đã được hạ xuống thành viên`,
    })
  }

  const transferredOwnerMatch = normalized.match(/^(.+?)\s+đã trở thành owner nhóm!?$/i)
  if (transferredOwnerMatch) {
    return t('sysGroupTransferredOwner', {
      name: transferredOwnerMatch[1].trim(),
      defaultValue: `${transferredOwnerMatch[1].trim()} đã trở thành owner nhóm`,
    })
  }

  const renamedMatch = normalized.match(/^Đã đổi tên nhóm thành\s+(.+?)!?$/i)
  if (renamedMatch) {
    return t('sysGroupRenamed', {
      title: renamedMatch[1].trim(),
      defaultValue: `Đã đổi tên nhóm thành ${renamedMatch[1].trim()}`,
    })
  }

  if (/^Đã cập nhật avatar nhóm!?$/i.test(normalized)) {
    return t('sysGroupAvatarUpdated', {
      defaultValue: 'Đã cập nhật avatar nhóm',
    })
  }

  const removedMatch = normalized.match(/^(.+?)\s+đã bị xóa khỏi nhóm!?$/i)
  if (removedMatch) {
    return t('sysGroupMemberRemoved', {
      name: removedMatch[1].trim(),
      defaultValue: `${removedMatch[1].trim()} đã bị xóa khỏi nhóm!`,
    })
  }

  const leftMatch = normalized.match(/^(.+?)\s+đã rời nhóm!?$/i)
  if (leftMatch) {
    return t('sysGroupMemberLeft', {
      name: leftMatch[1].trim(),
      defaultValue: `${leftMatch[1].trim()} đã rời nhóm!`,
    })
  }

  const disbandedMatch = normalized.match(/^(.+?)\s+đã bị giải tán bởi\s+(.+?)!?$/i)
  if (disbandedMatch) {
    return t('sysGroupDisbanded', {
      group: disbandedMatch[1].trim(),
      actor: disbandedMatch[2].trim(),
      defaultValue: `${disbandedMatch[1].trim()} đã bị giải tán bởi ${disbandedMatch[2].trim()}!`,
    })
  }

  return null
}
