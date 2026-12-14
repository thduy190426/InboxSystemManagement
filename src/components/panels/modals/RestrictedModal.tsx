import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Shield, X } from 'lucide-react'
import { AvatarFallback } from '../../ui/AvatarFallback'
import type { ContactUser, Conversation } from '../../../types'

export type RestrictedModalProps = {
  isRestrictedModalOpen: boolean
  isRestrictedModalClosing: boolean
  t: any
  restrictedContacts?: ContactUser[]
  closeRestrictedModal: () => void
  activeConversation: Conversation
  onToggleRestricted?: (conversationId?: string) => void
}

export function RestrictedModal({
  isRestrictedModalOpen, isRestrictedModalClosing, t, restrictedContacts, closeRestrictedModal, activeConversation, onToggleRestricted
}: RestrictedModalProps) {
  useEffect(() => {
    if (!isRestrictedModalOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeRestrictedModal()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isRestrictedModalOpen, closeRestrictedModal])

  if (!isRestrictedModalOpen) return null

  return createPortal(
    <div
      className={isRestrictedModalClosing ? 'modal-backdrop is-exiting' : 'modal-backdrop'}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          closeRestrictedModal()
        }
      }}
      role="presentation"
      style={{ zIndex: 100 }}
    >
      <section
        aria-labelledby="restricted-modal-title"
        aria-modal="true"
        className="group-modal"
        role="dialog"
        style={{ maxWidth: '440px', width: '100%' }}
      >
        <div className="group-modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '24px 24px 16px', borderBottom: '1px solid var(--line)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '44px', height: '44px', borderRadius: '50%', background: 'var(--surface-soft)', color: 'var(--text)' }}>
              <Shield size={22} />
            </div>
            <div>
              <h2 id="restricted-modal-title" style={{ margin: 0, fontSize: '18px' }}>{t('restrictedAccTitle')}</h2>
              <p style={{ margin: 0, marginTop: '4px', color: 'var(--muted)', fontSize: '14px' }}>{t('restrictedAccCount', { count: (restrictedContacts || []).length })}</p>
            </div>
          </div>
          <button
            aria-label={t('closeModal')}
            className="icon-button"
            onClick={closeRestrictedModal}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '32px', height: '32px', borderRadius: '50%', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--subtle)' }}
            title={t('closeModal')}
            type="button"
          >
            <X size={18} />
          </button>
        </div>

        <div className="group-member-stack" style={{ padding: '16px 24px 24px', maxHeight: '65vh', overflowY: 'auto' }}>
          <p style={{ fontSize: '13px', color: 'var(--subtle)', marginBottom: '16px', lineHeight: 1.5 }}>
            {t('restrictedAccDesc')}
          </p>
          {(restrictedContacts || []).map((contact) => (
            <div className="group-detail-member" key={contact.id} style={{ position: 'relative' }}>
              <AvatarFallback name={contact.fullName} src={contact.avatarUrl} />
              <div className="group-member-body">
                <span>
                  <strong>{contact.fullName}</strong>
                </span>
              </div>
              <button
                type="button"
                className="primary-button outline"
                style={{ padding: '4px 12px', fontSize: '13px' }}
                onClick={() => {
                  if (activeConversation.contactId === contact.contactId || activeConversation.id === contact.id) {
                    onToggleRestricted?.(activeConversation.id)
                  } else {
                    onToggleRestricted?.(contact.contactId || contact.id)
                  }
                }}
              >
                {t('unrestrictBtn')}
              </button>
            </div>
          ))}
          {(restrictedContacts || []).length === 0 && (
            <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--subtle)' }}>
              {t('noRestrictedAcc')}
            </div>
          )}
        </div>
      </section>
    </div>,
    document.body
  )
}
