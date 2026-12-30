import { useEffect, useRef, useState } from 'react'
import { Music, Plus, Star } from 'lucide-react'
import { AvatarFallback } from '../ui/AvatarFallback'
import { storyApi } from '../../services/api/storyApi'
import { noteApi } from '../../services/api/noteApi'
import { ApiRequestError } from '../../services/api/apiClient'
import type { UserNoteItem, UserStoryGroup } from '../../types'
import { getRealtimeSocket } from '../../services/realtime/realtime'
import { getStoredAuthSession } from '../../services/storage/authStorage'
import { useTranslation } from 'react-i18next'
import { CloseFriendsModal } from './CloseFriendsModal'
import { NoteCreatorModal } from './NoteCreatorModal'
import { NoteViewerModal } from './NoteViewerModal'

type StoryFeedProps = {
  onCreateClick: () => void
  onStoryClick: (group: UserStoryGroup, allGroups: UserStoryGroup[]) => void
  pushToast?: (text: string, tone?: 'info' | 'error') => void
}

function getShortStoryName(name?: string | null) {
  const trimmed = (name || '').trim()
  if (!trimmed) return ''
  const parts = trimmed.split(/\s+/)
  return parts[parts.length - 1]
}

export function StoryFeed({ onCreateClick, onStoryClick, pushToast }: StoryFeedProps) {
  const user = getStoredAuthSession()?.user
  const [storyGroups, setStoryGroups] = useState<UserStoryGroup[]>([])
  const [myNote, setMyNote] = useState<UserNoteItem | null>(null)
  const [friendsNotes, setFriendsNotes] = useState<UserNoteItem[]>([])
  const [isNoteCreatorOpen, setIsNoteCreatorOpen] = useState(false)
  const [viewingNote, setViewingNote] = useState<UserNoteItem | null>(null)
  const [showCloseFriendsModal, setShowCloseFriendsModal] = useState(false)
  const { t } = useTranslation('story')
  const isMountedRef = useRef(true)
  const notesSeqRef = useRef(0)
  const storiesSeqRef = useRef(0)

  useEffect(() => {
    isMountedRef.current = true
    loadStories()
    loadNotes()
    const handleRefresh = () => {
      loadStories()
      loadNotes()
    }
    const pruneExpiredTimer = window.setInterval(() => {
      const now = Date.now()
      setStoryGroups(prev =>
        prev
          .map(group => ({
            ...group,
            items: group.items.filter(item => !item.expires_at || new Date(item.expires_at).getTime() > now),
          }))
          .filter(group => group.items.length > 0),
      )
      setMyNote(prev => (prev && prev.expires_at && new Date(prev.expires_at).getTime() <= now ? null : prev))
      setFriendsNotes(prev => prev.filter(n => !n.expires_at || new Date(n.expires_at).getTime() > now))
    }, 60_000)
    window.addEventListener('story:refresh', handleRefresh)
    return () => {
      isMountedRef.current = false
      notesSeqRef.current += 1
      storiesSeqRef.current += 1
      window.clearInterval(pruneExpiredTimer)
      window.removeEventListener('story:refresh', handleRefresh)
    }
  }, [])

  useEffect(() => {
    const socket = getRealtimeSocket()
    if (!socket) return

    const handleStoryCreated = (newStory?: any) => {
      if (newStory && String(newStory.user_id) !== String(user?.id) && newStory.media_type === 'video') {
        const authorName = newStory.user?.display_name || newStory.user?.full_name || t('friend')
        if (pushToast) {
          pushToast(t('newVideoToast', { author: authorName }), 'info')
        }
        import('../../services/core/browserNotifications').then(({ showBrowserNotification }) => {
          showBrowserNotification(t('notificationTitle'), {
            body: t('newVideoNotification', { author: authorName })
          })
        }).catch(err => console.error(err))
      }
      loadStories()
    }

    const handleStoryDeleted = () => {
      loadStories()
    }

    const handleNoteUpdated = () => {
      loadNotes()
    }

    const handleNoteDeleted = () => {
      loadNotes()
    }

    socket.on('story:created', handleStoryCreated)
    socket.on('story:deleted', handleStoryDeleted)
    socket.on('note:updated', handleNoteUpdated)
    socket.on('note:deleted', handleNoteDeleted)

    return () => {
      socket.off('story:created', handleStoryCreated)
      socket.off('story:deleted', handleStoryDeleted)
      socket.off('note:updated', handleNoteUpdated)
      socket.off('note:deleted', handleNoteDeleted)
    }
  }, [user?.id, t, pushToast])

  async function loadNotes() {
    if (!getStoredAuthSession()) return
    const seq = ++notesSeqRef.current
    try {
      const res = await noteApi.getActiveNotes()
      if (!isMountedRef.current || seq !== notesSeqRef.current) return
      if (res?.success && res.data) {
        const now = Date.now()
        const nextMyNote = res.data.myNote && new Date(res.data.myNote.expires_at).getTime() > now
          ? res.data.myNote
          : null
        const nextFriends = (res.data.friendsNotes || []).filter(
          n => !n.expires_at || new Date(n.expires_at).getTime() > now,
        )
        setMyNote(nextMyNote)
        setFriendsNotes(nextFriends)
      }
    } catch (err) {
      if (!isMountedRef.current || seq !== notesSeqRef.current) return
      if (err instanceof ApiRequestError && err.status === 401) return
      console.error('Failed to load notes', err)
    }
  }

  async function loadStories() {
    if (!getStoredAuthSession()) return
    const seq = ++storiesSeqRef.current
    try {
      const res = await storyApi.getActiveStories()
      if (!isMountedRef.current || seq !== storiesSeqRef.current) return
      if (res?.success && Array.isArray(res.data)) {
        const now = Date.now()
        const activeGroups = res.data
          .map(group => ({
            ...group,
            items: group.items.filter(item => !item.expires_at || new Date(item.expires_at).getTime() > now),
          }))
          .filter(group => group.items.length > 0)
        setStoryGroups(activeGroups)
      }
    } catch (err) {
      if (!isMountedRef.current || seq !== storiesSeqRef.current) return
      if (err instanceof ApiRequestError && err.status === 401) return
      console.error('Failed to load stories', err)
    }
  }

  const myStoryGroup = storyGroups.find(g => String(g.user_id) === String(user?.id) && Array.isArray(g.items) && g.items.length > 0)
  const otherStoryGroups = storyGroups.filter(g => String(g.user_id) !== String(user?.id) && Array.isArray(g.items) && g.items.length > 0)
  const friendsNoteByUserId = new Map(friendsNotes.map(note => [String(note.user_id), note]))
  const storyUserIds = new Set(otherStoryGroups.map(g => String(g.user_id)))
  const noteOnlyFriends = friendsNotes.filter(note => !storyUserIds.has(String(note.user_id)))

  const myNotePreview = myNote
    ? (myNote.content || (myNote.music ? myNote.music.title : ''))
    : t('addNoteBubblePlaceholder', { defaultValue: 'Đăng ghi chú' })

  return (
    <div className="story-feed" data-tour="story-feed">
      <div className="story-feed-scroll">
        <div className="story-circle-slot story-circle-slot--with-note" style={{ position: 'relative', display: 'inline-flex' }}>
          <button
            type="button"
            className={`story-note-bubble${myNote ? ' has-note' : ' is-empty'}`}
            onClick={() => setIsNoteCreatorOpen(true)}
            title={myNote ? myNotePreview : t('newNoteTitle', { defaultValue: 'Ghi chú mới' })}
          >
            {myNote?.music && <Music size={10} className="story-note-music-icon" />}
            <span className="story-note-bubble-text">{myNotePreview}</span>
            <span className="story-note-dot story-note-dot--lg" aria-hidden="true" />
            <span className="story-note-dot story-note-dot--sm" aria-hidden="true" />
          </button>

          <button
            className={`story-circle create-story ${myStoryGroup ? 'has-story' : ''}`}
            data-tour="create-story-btn"
            onClick={() => {
              if (myStoryGroup) {
                onStoryClick(myStoryGroup, storyGroups)
              } else {
                onCreateClick()
              }
            }}
            type="button"
            title={myStoryGroup ? t('yourStory') : t('createStory')}
          >
            <div className="story-avatar-wrap">
              <AvatarFallback name={user?.fullName || t('yourStory')} src={user?.avatarUrl || ''} />
              {!myStoryGroup && (
                <span className="create-story-badge">
                  <Plus size={12} />
                </span>
              )}
            </div>
            <span className="story-name">
              {t('yourStory')}
            </span>
          </button>
          {myStoryGroup && (
            <button
              type="button"
              className="create-story-badge create-story-add-more-btn"
              onClick={(e) => {
                e.stopPropagation()
                onCreateClick()
              }}
              title={t('createStory')}
              aria-label={t('createStory')}
            >
              <Plus size={12} />
            </button>
          )}
        </div>

        {otherStoryGroups.map((group) => {
          const isCloseFriend = group.is_close_friend || group.items.some(it => it.is_close_friend || it.privacy === 'close_friends')
          const isAllViewed = group.items.length > 0 && group.items.every(it => it.has_viewed)

          let circleClass = 'story-circle has-story'
          if (isAllViewed) {
            circleClass += ' is-viewed'
          } else if (isCloseFriend) {
            circleClass += ' is-close-friend'
          }

          const fullDisplayName = group.display_name || group.full_name
          const friendNote = friendsNoteByUserId.get(String(group.user_id))
          const friendNoteText = friendNote
            ? (friendNote.content || (friendNote.music ? friendNote.music.title : ''))
            : ''

          return (
            <div key={group.user_id} className="story-circle-slot story-circle-slot--with-note">
              {friendNote && (
                <button
                  type="button"
                  className="story-note-bubble has-note"
                  onClick={() => setViewingNote(friendNote)}
                  title={friendNoteText}
                >
                  {friendNote.music && <Music size={10} className="story-note-music-icon" />}
                  <span className="story-note-bubble-text">{friendNoteText}</span>
                  <span className="story-note-dot story-note-dot--lg" aria-hidden="true" />
                  <span className="story-note-dot story-note-dot--sm" aria-hidden="true" />
                </button>
              )}
              <button
                className={circleClass}
                onClick={() => onStoryClick(group, storyGroups)}
                title={fullDisplayName}
                type="button"
              >
                <div className="story-avatar-wrap" style={{ position: 'relative' }}>
                  <AvatarFallback name={group.full_name} src={group.avatar_url} />
                  {isCloseFriend && (
                    <span className="story-close-friend-badge" title={t('closeFriends')}>
                      <Star size={10} fill="#ffffff" color="#ffffff" />
                    </span>
                  )}
                </div>
                <span className="story-name">{getShortStoryName(fullDisplayName)}</span>
              </button>
            </div>
          )
        })}

        {noteOnlyFriends.map((note) => {
          const authorName = note.display_name || note.full_name
          const noteText = note.content || (note.music ? note.music.title : '')
          return (
            <div key={`note-${note.id}`} className="story-circle-slot story-circle-slot--with-note">
              <button
                type="button"
                className="story-note-bubble has-note"
                onClick={() => setViewingNote(note)}
                title={noteText}
              >
                {note.music && <Music size={10} className="story-note-music-icon" />}
                <span className="story-note-bubble-text">{noteText}</span>
                <span className="story-note-dot story-note-dot--lg" aria-hidden="true" />
                <span className="story-note-dot story-note-dot--sm" aria-hidden="true" />
              </button>
              <button
                className="story-circle"
                onClick={() => setViewingNote(note)}
                title={authorName}
                type="button"
              >
                <div className="story-avatar-wrap" style={{ position: 'relative' }}>
                  <AvatarFallback name={authorName} src={note.avatar_url || ''} />
                </div>
                <span className="story-name">{getShortStoryName(authorName)}</span>
              </button>
            </div>
          )
        })}

        <button
          className="story-circle manage-close-friends-btn"
          onClick={() => setShowCloseFriendsModal(true)}
          type="button"
          title={t('manageCloseFriends')}
          style={{ opacity: 0.9 }}
        >
          <div className="story-avatar-wrap manage-close-friends-avatar">
            <Star size={24} fill="currentColor" />
          </div>
          <span className="story-name manage-close-friends-label">{t('closeFriends')}</span>
        </button>
      </div>

      {showCloseFriendsModal && (
        <CloseFriendsModal
          onClose={() => setShowCloseFriendsModal(false)}
          pushToast={pushToast}
        />
      )}

      <NoteCreatorModal
        isOpen={isNoteCreatorOpen}
        currentUser={user}
        existingNote={myNote}
        onClose={() => setIsNoteCreatorOpen(false)}
        onSaved={(savedNote) => setMyNote(savedNote)}
        onDeleted={() => setMyNote(null)}
        pushToast={pushToast}
      />

      <NoteViewerModal
        note={viewingNote}
        onClose={() => setViewingNote(null)}
        pushToast={pushToast}
      />
    </div>
  )
}
