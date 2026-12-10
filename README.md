# Inbox System Management

![React](https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite_8-646CFF?style=for-the-badge&logo=vite&logoColor=FFD62E)
![TypeScript](https://img.shields.io/badge/TypeScript_6-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-111111?style=for-the-badge&logo=express&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-005C84?style=for-the-badge&logo=mysql&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-010101?style=for-the-badge&logo=socketdotio&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white)

**Inbox System Management** is a full-stack real-time communication platform that combines instant messaging, social networking features, user administration, security controls, Progressive Web App capabilities, and a modern multi-panel chat experience.

The system is built with a **React + TypeScript + Vite** frontend, a **Node.js + Express** backend, **MySQL** persistence, **Socket.IO** realtime synchronization, **WebRTC** voice and video calling, web push notifications, 24-hour Stories, end-to-end encryption support, and an administrative dashboard for platform governance.

---

## Table of Contents

- [Overview](#overview)
- [Core Highlights](#core-highlights)
- [Architecture](#architecture)
- [Feature Modules](#feature-modules)
- [Technology Stack](#technology-stack)
- [Project Structure](#project-structure)
- [Quick Start](#quick-start)
- [Configuration Surface](#configuration-surface)
- [Database Model](#database-model)
- [API and Realtime Layer](#api-and-realtime-layer)
- [Development Notes](#development-notes)
- [Deployment Readiness](#deployment-readiness)
- [License](#license)

---

## Overview

Inbox System Management is designed as a complete communication hub for individuals, teams, and communities. It provides account management, contact relationships, private and group messaging, file sharing, voice messages, polls, video calls, user Stories, profile customization, notification delivery, and role-based administration.

The application follows a realtime-first model. REST APIs provide authenticated data access and domain operations, while Socket.IO keeps messages, presence, notifications, Story events, reactions, read states, typing indicators, and call signaling synchronized across active clients.

---

## Core Highlights

- **Realtime communication:** instant message delivery, typing indicators, presence updates, read receipts, reactions, notifications, and Story synchronization.
- **Rich messaging experience:** text, links, emojis, GIFs, stickers, images, videos, documents, audio files, voice recordings, polls, replies, forwarding, pinning, editing, revocation, and reporting.
- **WebRTC calling:** peer-to-peer audio and video calls with microphone control, camera control, screen sharing, floating call windows, and call history summaries.
- **24-hour Stories & Messenger Notes:** media Stories, text Stories, camera capture, filters, music, stickers, mentions, hashtags, locations, polls, emoji sliders, countdowns, close friends, archives, highlights, instant author deletion, and Messenger-style 24-hour status Notes on the Story strip.
- **Security-focused account layer:** email/password authentication, Google OAuth, Facebook login, TOTP-based two-factor authentication, session management, password reset, reCAPTCHA, and role-based access control.
- **End-to-end encryption support:** frontend E2EE modules based on Signal-style key management and Curve25519 cryptographic primitives.
- **Administrative governance:** user management, role management, ban/unban workflows, moderation settings, report handling, blocked words, blocked file extensions, and dashboard analytics.
- **Progressive Web App & Offline Sync:** app manifest, VitePWA InjectManifest service worker, offline SPA navigation fallback, per-user IndexedDB message queue synchronized via Web Locks and idempotent `client_message_id` deduplication, and hardened VAPID web push notifications.
- **Automated Testing & CI/CD:** built-in `node --test` suites covering localization parity, frontend routing/URL extraction, auth/rate-limit middleware, validation, E2EE payloads, upload signatures, link-preview SSRF, push endpoints, and mutual friends, orchestrated via GitHub Actions.
- **Internationalization:** English and Vietnamese language resources powered by `i18next` and `react-i18next`.
- **Modern interface:** responsive chat workspace, resizable panels, dark/light themes, redesigned `/404`, `/403`, `/500`, maintenance, and offline pages, bilingual `/terms`, `/privacy`, and `/help` support center, smooth navigation transitions, and domain-specific UI components.

---

## Architecture

```text
React / Vite Client
  |-- REST API: authentication, users, contacts, conversations, stories, notifications, admin
  |-- Socket.IO: messages, presence, typing, reactions, calls, stories, notifications
  |-- WebRTC: peer-to-peer media streams with backend-assisted signaling
  |
Express API Server
  |-- Middleware: authentication, authorization, CORS, Helmet, rate limiting, logging, errors
  |-- Controllers: auth, admin, contacts, conversations, users, timeline, stories, E2EE, notifications
  |-- Services: mail delivery, web push, upload/media integrations
  |
MySQL Database
  |-- users, sessions, contacts, conversations, participants, messages, attachments
  |-- profile_posts, profile_post_media, profile_post_likes, profile_post_comments, user_follows
  |-- stories, viewers, highlights, notifications, reports, moderation settings
```

Primary application flow:

1. The client authenticates users through the REST API.
2. Authenticated clients fetch profile, contact, conversation, notification, and Story data through domain-specific API clients.
3. The client opens a Socket.IO connection for realtime synchronization.
4. Message state, typing state, reactions, presence, Story updates, notifications, and call events are broadcast through the realtime layer.
5. WebRTC calls use Socket.IO for signaling while media streams flow directly between browser peers whenever network conditions allow.
6. Persistent application data is stored in MySQL, while media handling can be delegated to configured upload and cloud storage services.

---

## Feature Modules

### Authentication and Accounts

- Email and password authentication with mandatory Email OTP verification for newly registered accounts.
- User registration with identity, email, phone, and password fields.
- Google OAuth and Facebook login.
- TOTP-based two-factor authentication for authenticator apps with single-use backup recovery codes.
- Password recovery through email OTP verification.
- Multi-account **Account Switcher** for fast local switching between saved accounts, with an opt-out "Remember login" mode for shared devices.
- Login protection through reCAPTCHA.
- Active session inspection and remote session revocation.

### Realtime Chat

- Conversation inbox with compact single-row quick filters (All, Unread, Group + More popover for Waiting Requests, Secret, and Archived), numeric unread badges on rows and filter tabs, and per-user archive/restore/clear history.
- Full Inbox context menu: Pin/Unpin, Mute/Unmute, Mark as Unread/Read, Archive/Restore, and Delete.
- Message Requests banner with Accept/Decline actions and Restrict/Unrestrict account controls.
- Search across users, contacts, conversations, and message content (filtering out hidden, cleared, archived, and E2EE messages) with Enter-key in-chat search.
- Resizable and collapsible inbox sidebar.
- One-to-one, **Secret Chat (E2EE)**, and group conversations with per-conversation draft/reply persistence and project-wide dynamic **Chat Theme Color** synchronization (`--chat-theme-color` across Sidebar, Inbox, Chat bubbles/composer, Detail panel, Call overlay, Story cards, and modals), plus **TDuyyMessage** browser tab and alert branding.
- Signal-based End-to-End Encryption (`Secret Chat` via `POST /api/conversations/secret`): automatic key sync & one-time prekey replenishment (`GET /api/e2ee/keys/count`, `POST /api/e2ee/keys/prekeys`), serialized session ratchets, persistent per-user `localforage` plaintext cache (`e2eePlaintextCache`), 60-digit **Safety Number** verification (`SafetyNumberModal`), inline session reset on key mismatch, strict ciphertext validation without trimming, and full exclusion of secret threads from attachments, GIFs, stickers, location shares, polls, edits, forwards, link previews, admin reports, search, and Service Worker background sync.
- Group creation and governance for owners, admins, and deputies: invite links (`/chat?join=...` and `/join/:token` preview landing via `GroupJoinLandingPage`), join request approval queue, `requireJoinApproval` and `onlyAdminsCanSend` switches, video-only group calling, three-tier role hierarchy (`Owner` > `Admin` > `Deputy`/`Phó nhóm` > `Member`, where owners/admins appoint or revoke deputies), spacious searchable `MembersModal` with focus-aware auto-hiding action menus, validation-gated `EditGroupModal` with i18n image picker, multi-select Add Members, nicknames, localized system message formatters (`systemMessageFormatters.ts`), leaving, and disbanding with instant Socket.IO room eviction.
- Rich composer and media pipeline: text messages, SSRF-hardened link previews (`/api/link-preview` with pinned DNS lookups, full IPv4/IPv6 private-CIDR blocking, manual redirect validation, 5s bounded `512 KB` HTML parsing, `http:`/`https:` sanitization, smart URL extraction, and Light Mode contrast fixes), cursor-position emoji insertion, Jumbo Emoji (1–3 emoji messages), GIFs, stickers, drag-and-drop & `Ctrl+V` paste uploads, PDF/Office/ZIP/TXT/CSV documents, multi-file staging overlay with captions, aspect cropping (`1:1`, `4:3`, `16:9`), upload progress & cancellation, and protected view-once media.
- Multi-image Gallery Lightbox with Prev/Next carousel, zoom controls, and keyboard shortcuts.
- Seekable voice message player with live elapsed time, `1x / 1.5x / 2x` speed toggle, dark/light-mode `.voice-preview` contrast styling, single active audio stream, and live camera preview when recording video messages.
- Virtualized message thread (`react-virtuoso`) with stable older-message pagination, unread separator line, floating scroll-to-latest badge, and Socket.IO reconnect status banner with automatic resync.
- Message lifecycle states (`sending`, `sent`, `delivered`, `seen`, `failed` with retry/discard), idempotent `delivered`/`read` receipt broadcasts (`actorPublicId` self-echo guard), localized activity/presence status & message timestamps (`lastSeenAt`, `presenceFormatters`, and i18n-formatted dates/toasts), Messenger-style duration badges, peer-only typing indicators, per-user offline message queue (`${userId}:${messageId}` IndexedDB records), cross-tab/Service Worker Web Locks mutex (`inbox_offline_queue_sync`), idempotent server deduplication (`client_message_id`), instant UI reconciliation via `MESSAGES_SYNCED`, and per-user draft persistence (`chat_drafts_by_conversation_${userId}`).
- Reply, `@all` and clickable `@mention`, multi-select bulk forward/delete, pin, edit, revoke/delete, and report actions.
- Quick Reaction Bar (`❤️ 😆 😮 😢 😠 👍 +`), full emoji reaction picker, "Who reacted" breakdown modal, and animated reaction effects.
- Interactive polls (`CreatePollModal` with pinned header/footer and smooth scrollable body) supporting single/multiple-choice, anonymous voting, end-time auto-expiry, and creator/admin Close Poll control.
- Detail panel with fixed non-overlapping header, compact 1-row quick actions (Calls, Mute + More menu for Pin, Archive, Restrict, Restricted list, and Block), Shared Media/Files/Links tabs, and timed Mute duration picker (`15m`, `1h`, `8h`, `24h`, or until turned back on).

### Voice and Video Calls

- Peer-to-peer WebRTC audio and video calls.
- Floating call overlay for multitasking during active conversations.
- Microphone, camera, and screen-sharing controls.
- Camera switching where supported by the browser.
- Missed-call records, call duration summaries, and call event bubbles in chat.

### Stories & Messenger Notes

- Avatar-based Story strip with compact last-word display names and integrated **Messenger-style Notes** (`NoteCreatorModal`, `NoteViewerModal`, `/api/notes`) featuring floating speech-bubble previews and smooth enter/exit modal transitions.
- Story creation (`StoryCreatorModal`) with theme-adaptive dark/light cards from camera capture, uploaded media, or text backgrounds.
- Visual filters such as Normal, Warm, Cool, Vintage, Noir, Vivid, Cyberpunk, and Dreamy.
- Music selection, custom audio uploads, and animated playback indicators.
- Emoji, location, hashtag, and mention stickers.
- Poll, emoji slider, and countdown widgets.
- Full-screen Story viewer with GPU-composited 60fps `scaleX` progress bars, deterministic timer & completion fallback, cached-media detection, pause-on-hold, next/previous navigation, reactions, and instant 24-hour Story deletion (with UUID `user_id` ownership verification in both Viewer and Archive).
- Hardened Story uploads (`storyUploadFilter.js` + `StoryCreatorModal.tsx`) normalizing compressed/extensionless blobs and `.jfif`/codec MIME aliases alongside magic-byte verification.
- Viewer list and reaction breakdown for Story authors.
- Audience controls for Public, Friends, Close Friends, and Only Me.
- Story archive and profile highlights.

### Contacts and Social Graph

- Directory tabs for **Friends**, **Requests**, **Sent**, **Suggestions**, and **Blocked & Restricted** accounts, consistent `displayName || fullName` presentation aligned with profile views, compact action rows (max 2 primary buttons + square `⋯` More Actions menu, red danger Cancel Request), a wider, streamlined User Info modal displaying essential details without excessive scrolling, balanced QR action buttons (**Scan QR** & **My QR**), live query filtering, and locale-aware alphabetical sorting (`A–Z` / `Z–A`).
- Personal **User QR Code** modal (`UserQrModal` backed by `qrcode` and `jsqr`) with PNG download, link copying, live camera scanning, and QR image upload lookup.
- Strict admin visibility & access enforcement (`adminAccessPolicy.js`): non-friend `admin`/`owner` accounts are hidden from Contacts (`Suggestions`, `Requests`, `Blocked`, `Search`) and Global Search, while unauthorized access (`403`) is blocked across public profiles, timelines, followers/friends, stories/highlights, friend requests, and chat/group creation; existing accepted friends retain full access.
- Global search across users (by name, email, or handle), contacts/nicknames, groups/direct conversations, and non-E2EE message history (respecting `cleared_at`, hidden messages, archives, and bidirectional blocks).
- People You May Know suggestions (`/api/contacts/suggestions`) plus mutual friend counts and a searchable Mutual Friends modal (`/api/contacts/:userId/mutual-friends`).
- Friend request creation, cancellation, acceptance, and rejection, with direct messaging and calling shortcuts for active contacts.
- Private contact nicknames, account restricting/unrestricting, and bidirectional block/unblock controls enforced across search, contacts, profiles, and notifications.
- Real-time `Online`, `Offline`, `Busy`, and `Away` presence states.

### User Profiles and Social Timeline

- Public and personal profile views with concise `/profile/:slug` deep-linking (`profileSlug.ts`), cover photo + avatar management persisted across auth sessions and `/users/me` hydration (magic-byte validation, automatic old-media cleanup, animated GIF avatar support, and Light/Dark-themed `PostPrivacySelect` dropdowns), and unified role badges (`Owner`, `Admin`, `User`).
- Validation- and dirty-state-gated profile editing in `AboutTab` alongside graceful `403`/`404` profile state cards.
- In-browser avatar cropper with zoom slider, 90-degree rotation, 512x512 downscaling, and PNG/WebP transparency preservation.
- Display name, handle (with reserved-handle protection), phone, gender, address, birthday, bio, and custom personal status with emoji and expiration duration.
- Granular profile privacy controls (`show_phone`, `show_address`, `show_gender`, `show_birth_date`, `show_bio`, `show_status_message`) and bidirectional block enforcement across profiles, search, and timeline feeds.
- Real MySQL-backed Social Timeline: create, edit, and delete posts with up to 10 uploaded images or videos, content moderation, audience visibility (`public`, `friends`, `only_me`), pagination, likes, full comment CRUD, and keyboard-accessible media lightbox (with video playback and zoom).
- Target-user Friends list, Followers/Following social graph, Story Highlights bar, and hardened User Reporting (duplicate-pending guard and realtime admin alerts).

### Settings and Security

- Dark and light theme switching.
- English and Vietnamese language switching.
- Notification & Sound preferences (`Web Push`, notification/call sounds, lock-screen preview hiding, and Do Not Disturb mode synced across browser tabs).
- Password changes (plus initial password setup for OAuth-linked accounts).
- Two-factor authentication setup and removal.
- Active session inspection (active session pinned first) and remote revocation with immediate per-session Socket.IO disconnection (`socket.data.sessionId`) across password changes, session revocation, deactivation, and deletion.
- Granular privacy controls persisted and enforced across REST, Socket.IO, and UI: online activity (`show_activity_status` with 2-minute `last_seen_at` staleness and peer presence sync), typing indicators (`show_typing_indicator`), read receipts (`show_read_receipts`), phone number, birthday, address, gender, bio, and personal status.
- Device media permissions (`allowCamera`, `allowMicrophone` via `devicePermissions.ts`) enforced in WebRTC audio/video calls, chat audio/video recordings, and Story camera viewfinder.
- Product tour reset and replay.
- Account deactivation (preserving `deactivation_reason`) and rate-limited permanent account deletion accepting `XOA TAI KHOAN` / `DELETE ACCOUNT` alongside `422 INVALID_CURRENT_PASSWORD` field validation, automatically hidden for privileged `admin`/`owner` accounts to prevent accidental self-lockout.

### Notifications and Web Push

- Real-time paginated Notification Center (`All`, `Unread`, `Messages & Mentions`, `Friend Requests`, with dedicated tab icons) covering messages, `@mentions`, message reactions, friend requests/acceptances, group invite & join requests, polls, 24-hour Story replies/reactions, timeline post likes/comments, and missed calls.
- Deduplicated friend-request rows with inline `38x38` Accept/Decline/Mark-read/Delete controls, smooth right-to-left swipe-to-delete rows, single-item and bulk read/delete synchronization (`notifications:changed`), unread badges, mute/restrict/block filtering, and `Load more` pagination.
- Multi-tab browser notification deduplication when background Service Worker push is active, plus DND and lock-screen preview privacy guards.
- Hardened VAPID Web Push delivery via `src/push-service-worker.js`: SSRF-safe HTTPS endpoint validation, RFC 8291 payload byte capping (`<= 3600` bytes), E2EE ciphertext protection, session-bound push subscription cleanup on logout/password reset/deactivation/socket disconnect, `pushsubscriptionchange` & `applicationServerKey` rotation handling, and same-origin `notificationclick` deep-linking.

### Administration and Moderation

- Strict role-based hierarchy (`owner > admin > agent > user`) with self-action guards, real-time `sessionCache` invalidation, and Socket.IO forced eviction on account lock, deletion, or session revocation.
- Dashboard KPIs (`totalUsers`, `activeUsers`, `onlineUsers`, `alertCount` from pending message/user reports) and Recharts growth & distribution analytics (`7days`, `30days`, `90days`).
- User management directory: create/edit with `phone`, `gender`, and inline 422 validation; lock/unlock/delete; `Promise.allSettled` bulk actions; server-side filtering and allowlisted sorting; and full filtered CSV export.
- Slide-over User Detail Drawer with profile overview, report counters, 2FA & email verification status, recent audit history, and single-session / sign-out-all-devices revocation.
- Message Reports (`message_reports`) and User Reports (`user_reports`) queues with search, pagination, attachment preview, resolution notes, CSV export, and direct moderation actions (delete offending message or lock reported user).
- Dynamic Content Moderation (`ModerationPanel` & `platformSettings.service.js`): banned keywords (`mask` or `block`), blocked file extensions, and configurable max attachment size (`1–100 MB`) enforced across both frontend and backend chat, uploads, polls, and stories.
- Live System Settings (`maintenanceMode`, `allowRegistration`, `autoModeration`) enforced in auth, API middleware, and auth screens, alongside server-paginated and filterable Admin Audit Logs.
- Endpoint protection through Express rate-limiting middleware.

### Product Tour & Onboarding

- Guided onboarding flows powered by `driver.js` across **Chat**, **Stories**, **Profile**, and **Settings** views (`src/features/tutorial/tourSteps.ts`, `src/services/tutorial/tourService.ts`).
- Smart target waiting, compact-viewport drawer synchronization (`app:tour-inbox-drawer`), visible-dialog suppression so hidden modals or sheets never block auto-tours, cancellation tokens against async races, and WCAG AA contrast styling in both Light and Dark modes.
- Persisted per-user completion state (`tutorialStore`) with Settings replay/reset and automatic cleanup across logout, account switching, and account deletion.

### Legal, Help, Error States, and Production Delivery

- SPA-aware `/join/:token` group invite landing (`GroupJoinLandingPage`), public `/help` FAQ & support ticket center (`HelpSupportPage` backed by `POST /api/support/tickets`), `/terms`, and `/privacy` bilingual pages with Dark Mode contrast fixes and clipboard fallback.
- Standardized error and system pages under `src/pages/errors/` (`NotFoundPage`, `ForbiddenPage`, `MaintenancePage`, `ServerErrorPage` integrated with `ErrorBoundary`, and `OfflineFallbackPage`).
- Containerized deployment with non-root `nginxinc/nginx-unprivileged` serving gzip-compressed SPA bundles on port `8080`, `/api/`, `/socket.io/`, and `/uploads/` reverse proxying, immutable asset caching, `no-cache` rules on `index.html` and `push-service-worker.js`, and hardened `public/_headers` CSP (Google OAuth/reCAPTCHA, Facebook SDK, MediaPipe WASM, and `geolocation=(self)`).

---

## Technology Stack

### Frontend

| Area | Technology |
| --- | --- |
| Framework | React 19, React DOM |
| Language | TypeScript 6 |
| Build system | Vite 8 |
| State and data | Zustand, TanStack Query (with persisted client cache) |
| Realtime client | socket.io-client |
| Virtualized lists | react-virtuoso |
| Interface | CSS variables, vanilla CSS, lucide-react, sonner |
| Internationalization | i18next, react-i18next |
| Media & QR | WebRTC, MediaRecorder, react-easy-crop, browser-image-compression, qrcode, jsqr |
| PWA | vite-plugin-pwa, Workbox |
| Charts | Recharts |
| Guided tours | driver.js |

### Backend

| Area | Technology |
| --- | --- |
| Runtime | Node.js |
| Framework | Express.js |
| Database | MySQL, mysql2 connection pool |
| Realtime server | Socket.IO |
| Security | Helmet, CORS, bcryptjs, authentication middleware, rate limiting |
| Uploads | multer, Cloudinary integration |
| Email | Resend, Nodemailer, SMTP fallback |
| Push notifications | web-push, VAPID |
| Verification & CI | Node.js built-in test runner (`node --test`), GitHub Actions |
| Containers & Proxy | Docker, Docker Compose, Nginx 1.27 (unprivileged) |

---

## Project Structure

```text
InboxSystemManagement/
├── .github/workflows/
│   └── ci.yml                      # Frontend typecheck/build/tests and backend syntax/unit CI
├── backend/
│   ├── scripts/
│   │   └── check-syntax.js         # Recursive JS/MJS syntax verifier (backend + service worker)
│   ├── src/
│   │   ├── config/                 # Database, upload, and Cloudinary configuration
│   │   ├── controllers/
│   │   │   ├── communications/     # Notifications and web push controllers
│   │   │   ├── core/               # Users, timeline, contacts, conversations, stories, notes, E2EE
│   │   │   └── system/             # Authentication, administration, and support tickets
│   │   ├── middleware/             # Auth, optionalAuth, rate limits, logging, error handling
│   │   ├── realtime/               # Socket.IO and WebRTC signaling
│   │   ├── routes/
│   │   │   ├── communications/     # Notification and push routes
│   │   │   ├── core/               # Contact, conversation, story, note, user, search routes
│   │   │   └── system/             # Auth and admin routes
│   │   ├── services/               # Mail, web push, and cached platform settings services
│   │   ├── utils/                  # Validation, groupRoles, adminAccessPolicy, storyUploadFilter, mutual friends
│   │   ├── app.js                  # Express application composition
│   │   └── server.js               # HTTP server, database bootstrap, realtime init, clean socket shutdown
│   ├── tests/                      # Unit tests (node --test) for auth, group roles, admin policy, stories, notes & uploads
│   ├── uploads/                    # Local upload directory (dev fallback when Cloudinary is unset)
│   ├── .dockerignore
│   ├── .env.example                # Backend environment variable template
│   └── Dockerfile                  # Backend container image definition (with Node healthcheck)
├── database/
│   └── schema.sql                  # Full MySQL schema (including Messenger enhancements)
├── public/
│   ├── _headers                    # Production security headers
│   ├── _redirects                  # SPA redirect configuration
│   └── Favicon.png
├── src/
│   ├── bg-images/                  # Authentication background assets
│   ├── components/
│   │   ├── auth/                   # Account switching & auth language switcher UI
│   │   ├── chat/                   # Chat-adjacent components (e.g., StoryReplyCard)
│   │   ├── layout/                 # Navigation rail & responsive mobile bottom bar
│   │   ├── media/                  # WebRTC call overlay
│   │   ├── modals/                 # User QR code & scanner modal
│   │   ├── panels/                 # Inbox, chat, details, contacts, notifications, modals/
│   │   ├── profile/                # Profile header, cover, about, timeline, friends, followers, report modal
│   │   ├── providers/              # Theme provider
│   │   ├── story/                  # Story feed, editor, viewer, widgets, and Messenger Note modals
│   │   ├── ui/                     # Shared UI primitives, SafetyNumberModal, LinkPreview, MutualFriendsModal & ErrorBoundary
│   │   └── views/                  # Chat, profile, settings, and admin/ (Users, Drawer, Reports, Audit, Charts) views
│   ├── features/                   # Feature configuration and tour steps
│   ├── hooks/                      # Domain-specific React hooks (chat/, views/, media/, tutorial/)
│   ├── lib/e2ee/                   # E2EE engine, key manager, Signal store, persistent plaintext cache
│   ├── locales/                    # English and Vietnamese dictionaries
│   ├── pages/                      # Auth, group join landing, help/support, legal, and standardized error pages
│   ├── services/
│   │   ├── api/                    # REST API clients (including noteApi)
│   │   ├── core/                   # Routing, queryClient, notifications, IndexedDB, offline queue
│   │   ├── realtime/               # Socket.IO and RTC configuration
│   │   ├── storage/                # Auth, notification preferences, and device permissions storage
│   │   └── tutorial/               # Product tour service
│   ├── stores/                     # Zustand stores
│   ├── styles/                     # Story and tour styles
│   ├── utils/                      # URL extraction, profileSlug, userQr, systemMessageFormatters, presence formatters
│   ├── App.tsx                     # Application shell and routing
│   ├── main.tsx                    # React entry point
│   ├── push-service-worker.js      # VitePWA InjectManifest service worker (Web Push & offline sync)
│   ├── style.css                   # Global styles (Light & Dark themes)
│   └── types.ts                    # Shared frontend types
├── tests/                          # Frontend i18n parity, routing, URL extraction, and QR helper tests
├── .dockerignore
├── .env.example                    # Frontend environment variable template
├── Dockerfile                      # Multi-stage Vite builder + non-root Nginx runtime
├── docker-compose.yml              # Full-stack MySQL + Backend + Frontend orchestration
├── index.html
├── package.json                    # Frontend package metadata, build, and test scripts
├── tsconfig.json
├── vite.config.ts
└── README.md
```

---

## Quick Start

### Prerequisites

- **Node.js** 24+ (recommended for built-in TypeScript execution in `node --test`) and **npm**
- **MySQL** 8.0+ (or **Docker** + **Docker Compose**)

### Local Development

1. Copy environment templates and configure your local database credentials:

   ```bash
   cp .env.example .env
   cp backend/.env.example backend/.env
   ```

2. Import the initial MySQL schema into your database:

   ```bash
   mysql -u root -p inbox_system_management < database/schema.sql
   ```

   *(On Windows PowerShell, run `Get-Content database/schema.sql -Raw | mysql -u root -p inbox_system_management`.)*

3. Install dependencies for both frontend and backend:

   ```bash
   npm install
   npm --prefix backend install
   ```

4. Start both frontend (Vite) and backend (Express + Socket.IO) concurrently:

   ```bash
   npm run dev:all
   ```

   - Frontend dev server: `http://localhost:5173`
   - Backend API & Socket.IO: `http://127.0.0.1:4000`
   - When `NODE_ENV=development` and Cloudinary/email keys are left blank, uploaded files automatically fall back to `backend/uploads/` (served at `/uploads`) and OTP verification codes are logged to the backend console.

5. Verify TypeScript, syntax, automated tests, and production bundle:

   ```bash
   npm run typecheck
   npm test
   npm --prefix backend run lint:syntax
   npm run build
   ```

### Docker Compose

Optionally customize `backend/.env`, then launch MySQL, healthy backend (`:4000`), and non-root Nginx frontend (`:8080`, proxying `/api/`, `/socket.io/`, and `/uploads/`):

```bash
docker compose up --build
```

---

## Configuration Surface

The application is configured through frontend `VITE_*` variables and backend environment variables. These settings define API routing, OAuth providers, CAPTCHA, GIF search, WebRTC ICE servers, database connectivity, CORS origins, upload providers, mail delivery, logging, password hashing, and web push credentials.

### Frontend-facing settings

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | Base URL for REST API requests |
| `VITE_GOOGLE_CLIENT_ID` | Google OAuth client identifier |
| `VITE_FACEBOOK_APP_ID` | Facebook application identifier |
| `VITE_RECAPTCHA_SITE_KEY` | reCAPTCHA site key used by the login page |
| `VITE_RECAPTCHA_ENABLED` | Set to `true` to enable frontend reCAPTCHA widget (disabled by default for local dev) |
| `VITE_GIPHY_API_KEY` | GIPHY API key used by GIF search |
| `VITE_RTC_ICE_SERVERS` | JSON array of WebRTC ICE server definitions |

### Backend-facing settings

| Variable | Purpose |
| --- | --- |
| `NODE_ENV`, `PORT` | Runtime environment (`development`/`production`) and HTTP server port |
| `TRUST_PROXY_HOPS`, `SKIP_STARTUP_DDL` | Reverse-proxy trust hops and optional startup DDL toggle |
| `CLIENT_ORIGIN`, `CLIENT_ORIGINS` | Allowed frontend origins for CORS |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | MySQL connection settings |
| `DB_CONNECTION_LIMIT` | MySQL pool connection limit |
| `BCRYPT_SALT_ROUNDS`, `GLOBAL_RATE_LIMIT`, `ENFORCE_LOCAL_GLOBAL_RATE_LIMIT` | Password hashing cost, global API rate limit, and local dev rate-limit enforcement toggle |
| `RECAPTCHA_ENABLED`, `RECAPTCHA_SECRET_KEY` | Opt-in backend reCAPTCHA verification (`RECAPTCHA_ENABLED=true` to enforce) |
| `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` | OAuth provider credentials |
| `PUBLIC_API_ORIGIN`, `ALLOW_LOCAL_UPLOADS` | Public API origin for local `/uploads` URLs and production local-disk fallback toggle (default enabled in `docker-compose.yml` volume `/app/uploads`) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary media upload integration (optional in local dev) |
| `CLOUDINARY_ROOT_FOLDER` | Root folder for uploaded media assets |
| `RESEND_API_KEY`, `RESEND_SENDER_EMAIL` | Resend email delivery configuration |
| `SMTP_USER`, `SMTP_PASS` | SMTP fallback credentials |
| `MAIL_SENDER_NAME` | Sender display name for system email |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web push notification credentials |
| `LOG_LEVEL`, `DEBUG` | Runtime logging behavior |

---

## Database Model

The MySQL schema in `database/schema.sql` defines the foundational persistence model for the platform. Major table groups include:

- **Identity and access:** `users` (including cover/avatar public IDs, status emoji/expiry, `deactivation_reason`, and 8 `show_*` privacy flags including `show_typing_indicator` and `show_read_receipts`), sessions, password reset tokens, verification tokens, roles, and account state.
- **Social graph & timeline:** contacts, friend requests, blocked relationships, private nicknames, mutual friends, `user_follows`, `profile_posts`, `profile_post_media`, `profile_post_likes`, and `profile_post_comments`.
- **Messaging & E2EE:** conversations (`direct`, `group`, `support`, `secret` with `theme_color`, `require_join_approval`, `only_admins_can_send`), per-user participants (`archived_at`, `cleared_at`, `muted_until`, `is_marked_unread`, `is_restricted`, `message_request_status`), messages (`is_e2ee`, `e2ee_type`, `client_message_id` with `uq_messages_conv_sender_client_id` deduplication index), attachments (`view_once`, `viewed_at`), polls (`message_polls`, `message_poll_options`, `message_poll_votes`), Signal key tables (`e2ee_identity_keys`, `e2ee_signed_prekeys`, `e2ee_one_time_prekeys`), reactions, read receipts, pinned messages, hidden entries, and group invite/join-request metadata.
- **Stories & Notes:** Story entries (24h expiration), viewers, reactions, audience settings, close friends, archives, highlights, and `user_notes` (24h Messenger-style status notes).
- **Notifications:** `notifications` (including `story_reply` and `story_reaction` types plus paginated user/timestamp indexing) and `push_subscriptions` (with `session_id` foreign key, `last_used_at`, and `failure_count` tracking).
- **Moderation and administration:** `message_reports` and `user_reports` (with `reviewed_by`, `reviewed_at`, `resolution_note`, `action_taken`), `admin_audit_logs`, `admin_platform_settings` (moderation rules & system switches), banned words, blocked extensions, user lock/role state, and administrative controls.

During backend startup, `server.js` verifies database connectivity, applies selected performance indexes when needed, and invokes conversation schema guards to keep the running environment aligned with expected conversation features.

---

## API and Realtime Layer

### REST API

The backend registers its API under the `/api` prefix.

| Prefix | Responsibility |
| --- | --- |
| `GET /api/health` | API health check |
| `GET /api/system/status` | Public maintenance-mode and registration-status check |
| `POST /api/support/tickets` | Public/authenticated support ticket submission (`/help`) |
| `/api/auth` | Authentication, registration, OAuth, password reset, 2FA, sessions |
| `/api/admin` | Dashboard stats, user management, session revocation (`/users/:id/sessions/...`), message & user reports (`/message-reports`, `/user-reports`), moderation & system settings, paginated audit logs (`/audit-logs`) |
| `/api/contacts` | Friend requests (incoming/outgoing), contacts, suggestions (`/suggestions`), mutual friends (`/:userId/mutual-friends`), blocking, nicknames (hiding non-friend admins) |
| `/api/conversations` | Conversations, secret chat creation (`POST /secret`), messages, groups, invite/join preview (`/join/:token/preview`) & join (`/join/:token`), member role management (`owner`/`admin`/`moderator`/`member`), unread toggle (`/unread`), shared links (`/links`), view-once media (`/messages/:messageId/view-once`), files, polls & close poll (`/polls/:messageId/close`) |
| `/api/notifications` | Paginated notifications, read-all (`/read-all`), single read (`/:notificationId/read`), conversation read (`/conversations/:conversationId/read`), delete & clear |
| `/api/push` | Public VAPID config (`/config`) and rate-limited subscription registration/removal (`/subscriptions`) |
| `/api/search` | Unified global search across users, contacts/nicknames, conversations, and non-E2EE messages (`/`) |
| `/api/users` | Public/personal profiles (`/:userId`), avatar/cover uploads (`/me/cover`), granular privacy (`/me/privacy`), block/unblock (`/:userId/block`), user reports (`/:userId/report`), timeline posts/comments/reactions (`/:userId/posts`), follows (`/:userId/follow`, `/followers`, `/following`), and profile friends (`/:userId/friends`) |
| `/api/stories` | Story feed, 24h expiration/delete, viewers, archive, highlights |
| `/api/notes` | Messenger-style 24-hour user status notes (`user_notes`) |
| `/api/e2ee` | Identity & prekey bundles (`/keys`, `/keys/:userId`), remaining one-time prekey count (`/keys/count`), and additive prekey replenishment (`/keys/prekeys`) |
| `/api/link-preview` | Rate-limited, SSRF-hardened bounded URL metadata preview |

Most domain routes require authenticated access through the `authenticate` middleware. Administrative routes also require elevated privileges through `requireAdmin`.

### Socket.IO

The realtime layer is implemented in `backend/src/realtime/socket.js` and initialized from `backend/src/server.js`. It coordinates:

- User connection state, presence, forced session logout (`auth:force-logout`), and live moderation/system settings synchronization.
- Realtime message delivery.
- Typing indicators.
- Delivery and read receipts.
- Message reactions and message updates.
- Story events.
- Notification events.
- WebRTC call signaling.

### WebRTC

The frontend manages RTC configuration in `src/services/realtime/rtcConfig.ts` and call signaling in `src/services/realtime/callRealtime.ts`. The backend is responsible for signaling only; audio and video streams are exchanged peer-to-peer between browsers when supported by the active network path.

---

## Development Notes

- Frontend route parsing lives in `src/services/core/appRoutes.ts` and supports both modern path routes and selected legacy hash routes.
- REST API clients are grouped under `src/services/api`.
- View-level orchestration is separated into domain hooks under `src/hooks`.
- Global client state is stored in Zustand stores under `src/stores`.
- Theme behavior is coordinated by `src/components/providers/ThemeProvider.tsx` and CSS variables in `src/style.css`.
- Language resources are stored in `src/locales/en.json` and `src/locales/vi.json`.
- E2EE logic is isolated under `src/lib/e2ee`; changes in this area should be reviewed carefully because they affect key material and encrypted-session behavior.
- Backend routes are grouped by domain under `backend/src/routes`, with matching controller domains under `backend/src/controllers`.
- Cross-cutting backend concerns such as authentication, rate limiting, request logging, and error handling live in `backend/src/middleware`.
- Secrets, provider credentials, production database dumps, private keys, and environment files should remain outside version control.

---

## Deployment Readiness

- Confirm production CORS origins before public deployment.
- Ensure frontend API routing points to the production API endpoint.
- Use HTTPS for OAuth, camera access, microphone access, Web Push, and WebRTC.
- Configure a production media storage strategy.
- Configure a real email provider for OTP, verification, and password reset flows.
- Generate and secure VAPID keys for browser push notifications.
- Review upload restrictions, blocked extensions, request limits, and moderation settings.
- Validate TypeScript and production bundling before release.
- Back up the database before schema migrations or major production updates.

---

## License

This project is distributed under the terms defined in [LICENSE](LICENSE). Review the license before redistributing, modifying, or using the project for commercial purposes.

