import type { TourKey } from './tutorialStore'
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
  contacts: [
    {
      element: '[data-tour="contacts-qr-actions"]',
      titleKey: 'tutorial.contacts.qrActionsTitle',
      descKey: 'tutorial.contacts.qrActionsDesc',
      side: 'bottom',
      align: 'end',
    },
    {
      element: '[data-tour="contacts-tabs"]',
      titleKey: 'tutorial.contacts.tabsTitle',
      descKey: 'tutorial.contacts.tabsDesc',
      side: 'bottom',
      align: 'start',
    },
    {
      element: '[data-tour="contacts-search-toolbar"]',
      titleKey: 'tutorial.contacts.searchToolbarTitle',
      descKey: 'tutorial.contacts.searchToolbarDesc',
      side: 'bottom',
      align: 'center',
    },
    {
      element: '[data-tour="contacts-list-pane"]',
      titleKey: 'tutorial.contacts.listPaneTitle',
      descKey: 'tutorial.contacts.listPaneDesc',
      side: 'top',
      align: 'center',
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
      element: '[data-tour="profile-actions"]',
      titleKey: 'tutorial.profile.actionsTitle',
      descKey: 'tutorial.profile.actionsDesc',
      side: 'bottom',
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
  notifications: [
    {
      element: '[data-tour="notifications-push-status"]',
      titleKey: 'tutorial.notifications.pushStatusTitle',
      descKey: 'tutorial.notifications.pushStatusDesc',
      side: 'bottom',
      align: 'end',
    },
    {
      element: '[data-tour="notifications-tabs"]',
      titleKey: 'tutorial.notifications.tabsTitle',
      descKey: 'tutorial.notifications.tabsDesc',
      side: 'bottom',
      align: 'start',
    },
    {
      element: '[data-tour="notifications-toolbar-actions"]',
      titleKey: 'tutorial.notifications.toolbarActionsTitle',
      descKey: 'tutorial.notifications.toolbarActionsDesc',
      side: 'bottom',
      align: 'end',
    },
    {
      element: '[data-tour="notifications-feed"]',
      titleKey: 'tutorial.notifications.feedTitle',
      descKey: 'tutorial.notifications.feedDesc',
      side: 'top',
      align: 'center',
    },
  ],
  settings: [
    {
      element: '[data-tour="settings-nav"]',
      titleKey: 'tutorial.settings.navTitle',
      descKey: 'tutorial.settings.navDesc',
      side: 'right',
      mobileSide: 'bottom',
      align: 'start',
    },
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
  admin: [
    {
      element: '[data-tour="admin-nav-tabs"]',
      titleKey: 'tutorial.admin.navTabsTitle',
      descKey: 'tutorial.admin.navTabsDesc',
      side: 'bottom',
      align: 'start',
    },
    {
      element: '[data-tour="admin-header-controls"]',
      titleKey: 'tutorial.admin.headerControlsTitle',
      descKey: 'tutorial.admin.headerControlsDesc',
      side: 'bottom',
      align: 'end',
    },
    {
      element: '[data-tour="admin-main-content"]',
      titleKey: 'tutorial.admin.mainContentTitle',
      descKey: 'tutorial.admin.mainContentDesc',
      side: 'top',
      align: 'center',
    },
  ],
}
