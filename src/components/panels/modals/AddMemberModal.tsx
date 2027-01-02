import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { Check, Search, UserPlus, X } from 'lucide-react'
import { AvatarFallback } from '../../ui/AvatarFallback'
import { useFocusTrap } from '../../../hooks/ui/useFocusTrap'
import type { ContactUser } from '../../../types'

export type AddMemberModalProps = {
  isAddMemberModalOpen: boolean
  isAddMemberModalClosing: boolean
  t: any
  closeAddMemberModal: () => void
  setSelectedFriendId: (id: string) => void
  selectedFriendId: string
  selectedFriendIds?: string[]
  toggleSelectFriendId?: (id: string) => void
  addMemberQuery?: string
  setAddMemberQuery?: (q: string) => void
  addableFriends: ContactUser[]
  busyAction?: string
  handleAddMember: () => void
}

export function AddMemberModal({
  isAddMemberModalOpen, isAddMemberModalClosing, t, closeAddMemberModal, setSelectedFriendId, selectedFriendId, selectedFriendIds = [], toggleSelectFriendId, addMemberQuery = '', setAddMemberQuery, addableFriends, busyAction, handleAddMember
}: AddMemberModalProps) {
  const modalRef = useRef<HTMLDivElement>(null)
  useFocusTrap(modalRef, isAddMemberModalOpen, { onEscape: closeAddMemberModal })

  if (!isAddMemberModalOpen) return null

  const selectedCount = selectedFriendIds.length || (selectedFriendId ? 1 : 0)

  return createPortal(
    <div className={isAddMemberModalClosing ? 'modal-backdrop is-exiting' : 'modal-backdrop'} role="presentation" style={{ zIndex: 100 }} onClick={closeAddMemberModal}>
      <div
        ref={modalRef}
        className="group-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-member-modal-title"
        style={{ maxWidth: '420px', width: '100%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="group-modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '24px 24px 16px', borderBottom: '1px solid var(--line)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '44px', height: '44px', borderRadius: '50%', background: 'var(--primary)', color: '#fff' }}>
              <UserPlus size={22} />
            </div>
            <div>
              <h2 id="add-member-modal-title" style={{ margin: 0, fontSize: '18px' }}>{t('addMemberTitle')}</h2>
              <p style={{ margin: 0, marginTop: '4px', color: 'var(--muted)', fontSize: '14px' }}>{t('addMemberDesc')}</p>
            </div>
          </div>
          <button aria-label={t('closeModal')} className="icon-button" data-modal-close="true" onClick={closeAddMemberModal} type="button" title={t('closeModal')} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '32px', height: '32px', borderRadius: '50%', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--subtle)' }}>
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {setAddMemberQuery ? (
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 12px', borderRadius: '10px', border: '1px solid var(--line)', background: 'var(--surface-soft)' }}>
              <Search size={15} color="var(--muted)" />
              <input
                type="search"
                value={addMemberQuery}
                onChange={(e) => setAddMemberQuery(e.target.value)}
                placeholder={t('searchFriendPlaceholder', { defaultValue: 'Tìm bạn bè để thêm vào nhóm' })}
                style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', color: 'var(--text)', fontSize: '13px' }}
              />
            </label>
          ) : null}

          <div style={{ maxHeight: '280px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {addableFriends.map((friend) => {
              const isChecked = selectedFriendIds.includes(friend.id) || selectedFriendId === friend.id
              return (
                <button
                  key={friend.id}
                  type="button"
                  onClick={() => {
                    if (toggleSelectFriendId) {
                      toggleSelectFriendId(friend.id)
                    } else {
                      setSelectedFriendId(friend.id)
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '8px 10px',
                    borderRadius: '10px',
                    border: isChecked ? '1.5px solid var(--primary)' : '1px solid var(--line)',
                    background: isChecked ? 'var(--primary-soft)' : 'var(--surface-soft)',
                    color: 'var(--text)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    width: '100%',
                  }}
                >
                  <AvatarFallback name={friend.fullName} src={friend.avatarUrl} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: '14px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {friend.fullName}
                    </strong>
                    <small style={{ color: 'var(--muted)', fontSize: '12px' }}>
                      {friend.handle ? `@${friend.handle}` : friend.email}
                    </small>
                  </div>
                  <span style={{
                    width: '20px',
                    height: '20px',
                    borderRadius: '6px',
                    border: isChecked ? 'none' : '1.5px solid var(--muted)',
                    background: isChecked ? 'var(--primary)' : 'transparent',
                    color: '#fff',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}>
                    {isChecked ? <Check size={13} /> : null}
                  </span>
                </button>
              )
            })}
            {addableFriends.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '24px 8px', color: 'var(--muted)', fontSize: '13px' }}>
                {t('noAddableFriends', { defaultValue: 'Không có bạn bè phù hợp để thêm.' })}
              </div>
            ) : null}
          </div>
        </div>

        <div style={{ padding: '16px 24px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end', gap: '12px', background: 'var(--surface-soft)', borderBottomLeftRadius: '12px', borderBottomRightRadius: '12px' }}>
          <button
            onClick={closeAddMemberModal}
            type="button"
            style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '6px', border: '1px solid var(--line)', background: 'var(--surface)', cursor: 'pointer', fontWeight: 600, color: 'var(--text)' }}
          >
            <X size={16} /> {t('cancelBtn')}
          </button>
          <button
            data-modal-confirm="true"
            disabled={Boolean(busyAction) || selectedCount === 0}
            onClick={handleAddMember}
            type="button"
            style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 16px', borderRadius: '6px', border: 'none', background: 'var(--primary)', color: '#fff', cursor: 'pointer', fontWeight: 600, opacity: selectedCount === 0 ? 0.55 : 1 }}
          >
            <Check size={16} /> {selectedCount > 1 ? `${t('addNowBtn')} (${selectedCount})` : t('addNowBtn')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
