import type { TourKey } from '../../stores/tutorialStore'
export type { TourKey }

export type TourStepDef = {
  element: string
  titleKey: string
  descKey: string
  side?: 'top' | 'right' | 'bottom' | 'left'
  mobileSide?: 'top' | 'right' | 'bottom' | 'left'
  align?: 'start' | 'center' | 'end'
  drawerState?: 'open' | 'closed'
}

export const TOUR_DEFINITIONS: Record<TourKey, TourStepDef[]> = {
  chat: [
    {
      element: '[data-tour="nav-rail"]',
      titleKey: 'tutorial.chat.navRailTitle',
      descKey: 'tutorial.chat.navRailDesc',
      side: 'right',
      mobileSide: 'top',
      align: 'start',
    },
    {
      element: '[data-tour="inbox-search-filter"]',
      titleKey: 'tutorial.chat.searchFilterTitle',
      descKey: 'tutorial.chat.searchFilterDesc',
      side: 'bottom',
      align: 'start',
      drawerState: 'open',
    },
    {
      element: '[data-tour="inbox-conversation-list"]',
      titleKey: 'tutorial.chat.conversationListTitle',
      descKey: 'tutorial.chat.conversationListDesc',
      side: 'right',
      mobileSide: 'bottom',
      align: 'center',
      drawerState: 'open',
    },
    {
      element: '[data-tour="chat-header-actions"]',
      titleKey: 'tutorial.chat.headerActionsTitle',
      descKey: 'tutorial.chat.headerActionsDesc',
      side: 'bottom',
      align: 'end',
      drawerState: 'closed',
    },
    {
      element: '[data-tour="chat-message-input"]',
      titleKey: 'tutorial.chat.messageInputTitle',
      descKey: 'tutorial.chat.messageInputDesc',
      side: 'top',
      align: 'center',
      drawerState: 'closed',
    },
  ],
  story: [
    {
      element: '[data-tour="story-feed"]',
      titleKey: 'tutorial.story.feedTitle',
      descKey: 'tutorial.story.feedDesc',
      side: 'bottom',
      align: 'center',
      drawerState: 'open',
    },
    {
      element: '[data-tour="create-story-btn"]',
      titleKey: 'tutorial.story.createBtnTitle',
      descKey: 'tutorial.story.createBtnDesc',
      side: 'right',
      mobileSide: 'bottom',
      align: 'center',
      drawerState: 'open',
    },
  ],
  profile: [
    {
      element: '[data-tour="profile-avatar-cover"]',
      titleKey: 'tutorial.profile.avatarCoverTitle',
      descKey: 'tutorial.profile.avatarCoverDesc',
      side: 'bottom',
      align: 'center',
    },
    {
      element: '[data-tour="profile-info-fields"]',
      titleKey: 'tutorial.profile.infoFieldsTitle',
      descKey: 'tutorial.profile.infoFieldsDesc',
      side: 'top',
      align: 'center',
    },
    {
      element: '[data-tour="profile-nav-tabs"]',
      titleKey: 'tutorial.profile.tabsTitle',
      descKey: 'tutorial.profile.tabsDesc',
      side: 'top',
      align: 'center',
    },
  ],
  settings: [
    {
      element: '[data-tour="settings-theme"]',
      titleKey: 'tutorial.settings.themeTitle',
      descKey: 'tutorial.settings.themeDesc',
      side: 'bottom',
      align: 'start',
    },
    {
      element: '[data-tour="settings-security-2fa"]',
      titleKey: 'tutorial.settings.securityTitle',
      descKey: 'tutorial.settings.securityDesc',
      side: 'bottom',
      align: 'start',
    },
    {
      element: '[data-tour="settings-sessions"]',
      titleKey: 'tutorial.settings.sessionsTitle',
      descKey: 'tutorial.settings.sessionsDesc',
      side: 'top',
      align: 'start',
    },
    {
      element: '[data-tour="settings-tutorial-replay"]',
      titleKey: 'tutorial.settings.replayTitle',
      descKey: 'tutorial.settings.replayDesc',
      side: 'top',
      align: 'center',
    },
  ],
}
