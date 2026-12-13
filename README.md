# Inbox System Management (TDuyyMessage)

![React](https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite_8-646CFF?style=for-the-badge&logo=vite&logoColor=FFD62E)
![TypeScript](https://img.shields.io/badge/TypeScript_6-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-111111?style=for-the-badge&logo=express&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-005C84?style=for-the-badge&logo=mysql&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-010101?style=for-the-badge&logo=socketdotio&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white)

**Inbox System Management (TDuyyMessage)** is a full-stack real-time communication and social networking platform built with **React + TypeScript + Vite**, **Node.js + Express**, **MySQL**, **Socket.IO**, and **WebRTC**. It combines 1-to-1/group messaging, Signal-based Secret Chats (E2EE), P2P voice/video calls, 24-hour Stories & Messenger Notes, social profiles & timelines, web push notifications, offline PWA sync, and role-based moderation.

---

## Core Highlights

- **Realtime Chat, Inline Notices & Visual Polls:** Live messaging, receipts, typing indicators, semantic actor-aware system event pills (grouped before `react-virtuoso` to prevent zero-height rows), interactive polls with SVG donut/bar charts and multi-perspective voter filters, group roles (`Owner` > `Admin` > `Deputy` > `Member`), left-edge drag-to-close `DetailPanel`, and workspace-wide **Chat Theme Color** (`--chat-theme-color`) synchronization.
- **End-to-End Encryption & Local Encrypted Vault:** Signal-style Double Ratchet sessions serialized via per-session async locks (`withSessionLock`), encrypted local vault (`VaultPanel` with Secret-Chat-only hide/collapse controls), persistent secret outbox/storage (`secretOutbox.ts`, `secretPersistence.ts`), 60-digit Safety Numbers, and automated one-time prekey replenishment.
- **WebRTC Calls, 24h Stories, Real Music & Notes:** Floating P2P audio/video call overlay with screen sharing, camera/mic permission enforcement, GPU-composited Story viewer, live music catalog search (`/api/music/*`), interactive **audio segment trimmer** (`StoryMusicTrimmer`), instant author deletion, and 24h Messenger-style Notes.
- **Profiles, Protected Media & Social Timeline:** Concise `/profile/:slug` routes, multipart post creation & editing, bookmark saves (`profile_post_saves`), authenticated private timeline media delivery (`TimelineProtectedMedia`), in-app **Share Post Modal** (copy link + send to conversations), personal User QR codes, mutual-friend previews, and non-friend admin visibility controls.
- **Schema Migrations, Hardened CI & Offline PWA:** Explicit MySQL migration runner & schema readiness gate (`database/migrations/`, `backup-restore.js`), route-based SEO metadata + `robots.txt`, Workbox/Web Locks offline queue, hardened VAPID web push privacy, and 3-job GitHub Actions CI (`Frontend`, `Backend`, `Isolated MySQL Migration & Restore`).
- **Administration, Testing & i18n:** English/Vietnamese `i18next` resources, Recharts analytics, dynamic banned-word/attachment moderation, audit logs, and automated `node --test` suites for i18n parity, frontend (`tests/`), and backend (`backend/tests/`).

---

## Architecture

```text
React 19 / Vite Client (PWA + IndexedDB Offline Queue + Signal E2EE)
  ├── REST API (/api/*) ──▶ Express 4 API Server ──▶ MySQL 8 Pool + Composite Indexes
  ├── Socket.IO          ──▶ Realtime Broker     ──▶ Presence, Typing, Receipts, Stories, Notifications
  └── WebRTC Peer Mesh   ──▶ Signaling Only      ──▶ Direct Browser Audio/Video/Screen Streams
```

REST APIs handle authenticated state and mutations while Socket.IO pushes real-time events across connected sessions. Media uploads use Cloudinary when configured, falling back to `backend/uploads/` in local development or Docker volumes.

---

## Feature Modules

### Authentication, Support & Error Pages
- Email/password login with mandatory Email OTP verification, Google OAuth, Facebook login, optional reCAPTCHA, TOTP 2FA with backup codes, and local multi-account **Account Switcher**.
- Active session inspection and remote per-session revocation (with immediate Socket.IO disconnect).
- Public `/join/:token` invite preview, bilingual `/help` ticket center (`/api/support/tickets`), `/terms`, `/privacy`, and standardized error views (`/404`, `/403`, `/500`, maintenance, offline fallback).

### Realtime Chat & Group Controls
- Virtualized thread (`react-virtuoso`) with older-message pagination, pre-render system message grouping (`messageGrouping.ts`), scroll-to-first & scroll-to-latest controls, unread separator, reconnect resync banner, unified single-ring focus styling, and drag-from-left-edge-to-close `DetailPanel` (`detailPanelDrag.ts`).
- **Isolated Media, Polls & Composer:** [`AudioAttachmentPlayer`](src/components/panels/AudioAttachmentPlayer.tsx) isolates per-message playback/seek/`1x–2x` speed; composer supports drag-and-drop/`Ctrl+V` uploads, image cropping (`1:1`, `4:3`, `16:9`), SSRF-hardened `/api/link-preview`, Jumbo Emoji, `@all`/`@mention`, multi-select forward/delete, and interactive [`PollMessage`](src/components/panels/PollMessage.tsx) with SVG Donut/bar charts and voter/unvoted perspectives.
- **Group Governance & Theme Sync:** `Owner` > `Admin` > `Deputy` > `Member` hierarchy, join-approval & admin-only switches, video-only group calls, localized [`systemMessageFormatters.ts`](src/utils/systemMessageFormatters.ts) with semantic icons/tones and actor attribution in thread & inbox previews, and full `--chat-theme-color` sync across all panels.
- **Secret Chat, Vault & Offline Queue:** Serialized `E2EEEngine` Double Ratchet operations, local encrypted `VaultPanel` (collapsible floating control scoped to Secret Chat), `secretOutbox.ts` / `secretPersistence.ts` persistence, LRU plaintext cache, Web Locks offline queue synchronization, and `client_message_id` idempotent deduplication.

### Voice/Video Calls, Stories & Messenger Notes
- P2P WebRTC audio/video calling overlay with screen sharing, camera switching, live video-note recording preview, and clean unmount release for `MediaStream`, `MediaRecorder`, `RTCPeerConnection`, and `AudioContext`.
- 24-hour Stories & Messenger Notes (`NoteCreatorModal`, `NoteViewerModal`, `/api/notes`) with filters, live music catalog search (`/api/music/*`), interactive **audio segment trimmer** (`StoryMusicTrimmer` + `audioTrimmer.ts`), stickers, polls/sliders/countdowns, GPU `scaleX` progress bars, archive & highlights, Web Worker compression, and instant deletion.

### Contacts, Profiles & Social Timeline
- Directory tabs (**Friends**, **Requests**, **Sent**, **Suggestions**, **Blocked & Restricted**) with `useDeferredValue` live search, **User QR Code** modal (`qrcode` + `jsqr`), mutual friends modal (`/api/contacts/:userId/mutual-friends`), and `adminAccessPolicy.js` enforcement hiding non-friend privileged accounts.
- Public `/profile/:slug` profiles with `URL.createObjectURL` 512x512 avatar cropper, persistent cover photos, validation-gated editing, and 8 granular `show_*` privacy settings.
- Social Timeline (`profile_posts`): create, edit (with multipart media add/remove), delete, save/bookmark (`profile_post_saves` + Saved Posts tab), authenticated private media streaming (`TimelineProtectedMedia`), in-app **Share Post Modal** (`SharePostModal` — copy link with fallback + direct share to non-secret conversations), reactions, and full comment CRUD with lazy-loaded `AboutTab`, `FriendsTab`, `FollowersTab`, and `PostMediaLightbox`.

### Notifications, Settings & Administration
- Paginated Notification Center (`All`, `Unread`, `Messages & Mentions`, `Friend Requests`) with `O(1)` actor mapping, cached `Intl.DateTimeFormat`, swipe-to-delete, DND/multi-tab deduplication, and VAPID push via `src/push-service-worker.js`.
- Settings & Security: dark/light themes, EN/VI switching, device media permissions, `driver.js` onboarding tours (`Chat`, `Stories`, `Profile`, `Settings`), and deactivation/deletion controls (protected for admin/owner roles).
- Admin Portal (`AdminPage` with lazy-loaded Recharts analytics, `AdminReportsSection`, `AdminAuditLogsTab`, `AdminUserDrawer`, and `ModerationPanel`): user lifecycle management, message/user report moderation, banned words & file size limits (`1–100 MB`), maintenance toggles, and audit logs.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript 6, Vite 8, Zustand, TanStack Query, `socket.io-client`, `react-virtuoso`, `i18next`, `lucide-react`, `sonner`, Recharts, `driver.js`, `vite-plugin-pwa` (Workbox), `browser-image-compression`, `react-easy-crop`, `qrcode`, `jsqr` |
| **Backend** | Node.js, Express, MySQL (`mysql2`), Socket.IO, Helmet, CORS, `bcryptjs`, `express-rate-limit`, `multer`, Cloudinary, Resend / Nodemailer, `web-push` (VAPID) |
| **DevOps & QA** | `node --test` (i18n parity, frontend & backend suites), GitHub Actions CI, Docker, Docker Compose, Nginx 1.27 (unprivileged) |

---

## Project Structure

```text
InboxSystemManagement/
├── .github/workflows/ci.yml        # Frontend, backend & isolated MySQL migration/restore CI
├── backend/
│   ├── scripts/                    # check-syntax.js, migrations.js, migrations-lib.js, backup-restore.js
│   ├── src/
│   │   ├── config/                 # MySQL pool, uploads, Cloudinary
│   │   ├── controllers/            # communications/, core/ (incl. music), system/
│   │   ├── middleware/             # Auth, rate limits, logging, errors
│   │   ├── realtime/               # Socket.IO & WebRTC signaling
│   │   ├── routes/                 # API domain routers
│   │   ├── services/               # Mail, push, musicSearch, schemaReadiness, timelineMediaDelivery
│   │   ├── utils/                  # Validation, groupRoles, adminAccessPolicy, timelineMediaAccess
│   │   ├── app.js & server.js      # Express app & MySQL readiness bootstrap
│   └── tests/                      # Backend unit & MySQL integration test suites (node --test)
├── database/
│   ├── schema.sql                  # Base MySQL schema
│   └── migrations/                 # Versioned SQL migrations, contract.json & README.md
├── public/                         # _headers (CSP), _redirects, robots.txt, Favicon
├── src/
│   ├── components/
│   │   ├── auth/, layout/, media/, modals/, profile/, providers/, story/, ui/, vault/, views/
│   │   └── panels/                 # Inbox, Chat, PollMessage, AudioAttachmentPlayer, Detail, Contacts, Notifications
│   ├── features/                   # Guided tour steps
│   ├── hooks/                      # chat/ (incl. vault), views/, media/, tutorial/, useMusicCatalogSearch
│   ├── lib/e2ee/                   # E2EEEngine, KeyManager, SignalProtocolStore, vault*, secretOutbox/Persistence
│   ├── locales/                    # en.json & vi.json
│   ├── pages/                      # Auth, GroupJoinLandingPage, HelpSupportPage, legal, errors/
│   ├── services/                   # api/ (incl. musicApi, timelineMediaClient), core/ (SEO, IndexedDB, queue), realtime/, storage/
│   ├── stores/ & styles/           # Zustand stores, Story/Tour CSS
│   ├── utils/                      # audioTrimmer, detailPanelDrag, messageGrouping, pollAnalytics, postShare, systemMessageFormatters
│   ├── App.tsx, main.tsx, style.css, types.ts & push-service-worker.js
├── tests/                          # i18n, routes, audioTrimmer, detailPanelDrag, messageGrouping, pollAnalytics, postShare, SEO, vault & push tests
├── docker-compose.yml & Dockerfile
└── package.json
```

---

## Quick Start

### Prerequisites
- **Node.js 24+** and **npm**
- **MySQL 8.0+** (or **Docker** + **Docker Compose**)

### Local Development

```bash
cp .env.example .env
cp backend/.env.example backend/.env

# Import initial schema (PowerShell: Get-Content database/schema.sql -Raw | mysql -u root -p inbox_system_management)
mysql -u root -p inbox_system_management < database/schema.sql

# Run schema migrations explicitly before starting in strict mode
npm --prefix backend run db:plan
npm --prefix backend run db:migrate

npm install
npm --prefix backend install

# Run Vite (:5173) and Express/Socket.IO (:4000) concurrently
npm run dev:all
```

*(In local dev without Cloudinary/email keys, uploads fall back to `backend/uploads/` and OTP codes log to the backend console.)*

### Verification

```bash
npm run typecheck
npm --prefix backend run lint:syntax
npm test
npm run build
# Optional: isolated MySQL migration/restore integration gate
npm --prefix backend run test:integration
```

### Docker Compose

```bash
docker compose up --build
```

Launches MySQL, backend (`:4000`), and non-root Nginx frontend (`:8080`, proxying `/api/`, `/socket.io/`, and `/uploads/`).

---

## Configuration Surface

### Frontend (`VITE_*`)

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | Base URL for REST API requests |
| `VITE_GOOGLE_CLIENT_ID`, `VITE_FACEBOOK_APP_ID` | OAuth provider identifiers |
| `VITE_RECAPTCHA_SITE_KEY`, `VITE_RECAPTCHA_ENABLED` | reCAPTCHA site key and opt-in toggle |
| `VITE_GIPHY_API_KEY` | GIPHY API key for GIF search |
| `VITE_RTC_ICE_SERVERS` | JSON array of WebRTC ICE servers |

### Backend

| Variable | Purpose |
| --- | --- |
| `NODE_ENV`, `PORT`, `TRUST_PROXY_HOPS`, `SKIP_STARTUP_DDL` | Server runtime, proxy hops, and startup DDL control |
| `CLIENT_ORIGIN`, `CLIENT_ORIGINS` | Allowed CORS origins |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_CONNECTION_LIMIT` | MySQL connection and pool settings |
| `BCRYPT_SALT_ROUNDS`, `GLOBAL_RATE_LIMIT`, `ENFORCE_LOCAL_GLOBAL_RATE_LIMIT` | Password hashing cost and rate limiting |
| `RECAPTCHA_ENABLED`, `RECAPTCHA_SECRET_KEY`, `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` | Auth verification & OAuth secrets |
| `PUBLIC_API_ORIGIN`, `ALLOW_LOCAL_UPLOADS`, `CLOUDINARY_*` | Media storage and public `/uploads` URL configuration |
| `RESEND_API_KEY`, `RESEND_SENDER_EMAIL`, `SMTP_USER`, `SMTP_PASS`, `MAIL_SENDER_NAME` | Email delivery and SMTP fallback |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push VAPID credentials |
| `LOG_LEVEL`, `DEBUG` | Runtime logging verbosity |

---

## Database Model

- **Identity & Sessions:** `users` (avatar/cover public IDs, status emoji/expiry, `deactivation_reason`, 8 `show_*` privacy flags), sessions, password reset & verification tokens.
- **Social Graph & Timeline:** contacts, friend requests, blocks, nicknames, `user_follows`, `profile_posts`, `profile_post_media`, `profile_post_likes`, `profile_post_comments`, and `profile_post_saves`.
- **Messaging & E2EE:** `conversations` (`direct`, `group`, `support`, `secret` with `theme_color`, `require_join_approval`, `only_admins_can_send`), `conversation_participants`, `messages` (`is_e2ee`, `e2ee_type`, `client_message_id` unique deduplication, composite message indexes), `message_attachments`, `message_polls`/`options`/`votes`, Signal key tables (`e2ee_identity_keys`, `e2ee_signed_prekeys`, `e2ee_one_time_prekeys`), reactions, receipts, pinned messages, hidden entries, and group invites/join requests.
- **Stories, Notes & Notifications:** 24h `stories`, viewers, reactions, close friends, archives, highlights, `user_notes`, paginated `notifications`, and session-bound `push_subscriptions`.
- **Moderation & Audits:** `message_reports`, `user_reports`, `admin_audit_logs`, and `admin_platform_settings`.

---

## API and Realtime Layer

| Endpoint / Transport | Scope |
| --- | --- |
| `GET /api/health`, `GET /api/system/status`, `POST /api/support/tickets` | Health check, public maintenance/registration flags, public/auth support tickets |
| `/api/auth`, `/api/admin` | Login, OTP verification, OAuth, 2FA, session revocation, admin stats/users/reports/moderation/audit logs |
| `/api/contacts`, `/api/users`, `/api/search` | Friends, suggestions, mutual friends, blocks, nicknames, profiles, avatar/cover uploads, timeline posts/saves/comments, unified search |
| `/api/conversations`, `/api/e2ee`, `/api/link-preview` | Messaging, secret chats, group invites/join requests, role hierarchy, files, polls, Signal key bundles, SSRF-hardened previews |
| `/api/stories`, `/api/notes`, `/api/music`, `/api/notifications`, `/api/push` | 24h Stories, archives, highlights, Messenger Notes, music search & trimmed audio metadata, Notification Center, VAPID Web Push subscriptions |
| **Socket.IO & WebRTC** | Presence, typing indicators, receipts, reactions, Story/Note/notification broadcasts, forced session logout, and P2P call signaling |

---

## License

This project is distributed under the terms defined in [LICENSE](LICENSE).
