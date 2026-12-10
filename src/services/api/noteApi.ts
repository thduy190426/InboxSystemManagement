import { requestJson } from './apiClient'
import type { NoteMusicMeta, UserNoteItem } from '../../types'

export const noteApi = {
  getActiveNotes: async (): Promise<{
    success: boolean
    data: { myNote: UserNoteItem | null; friendsNotes: UserNoteItem[] }
  }> => {
    return requestJson('/notes')
  },

  saveNote: async (payload: {
    content: string
    music?: NoteMusicMeta | null
    emoji?: string | null
    privacy?: 'friends' | 'close_friends'
  }): Promise<{ success: boolean; note: UserNoteItem }> => {
    return requestJson('/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  },

  deleteMyNote: async (): Promise<{ success: boolean; message: string }> => {
    return requestJson('/notes/mine', {
      method: 'DELETE',
    })
  },

  replyToNote: async (
    noteId: string,
    message: string,
  ): Promise<{ success: boolean; data: { conversationId: number; messageId: number } }> => {
    return requestJson(`/notes/${noteId}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    })
  },
}
