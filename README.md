<div align="center">

# TDuyyMessage — Inbox System Management

**Full-Stack Real-Time Messaging, E2EE Secret Chats, WebRTC Calls, Social Timeline & SaaS Administration Platform**

[![React](https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite_8-646CFF?style=for-the-badge&logo=vite&logoColor=FFD62E)](https://vite.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js_22-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express_4-111111?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com/)
[![MySQL](https://img.shields.io/badge/MySQL_8-005C84?style=for-the-badge&logo=mysql&logoColor=white)](https://www.mysql.com/)
[![Redis](https://img.shields.io/badge/Redis-DC382D?style=for-the-badge&logo=redis&logoColor=white)](https://redis.io/)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-010101?style=for-the-badge&logo=socketdotio&logoColor=white)](https://socket.io/)
[![PWA](https://img.shields.io/badge/PWA-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white)](https://web.dev/progressive-web-apps/)

<br />

<img src="docs/screenshots/chat-workspace.png" alt="TDuyyMessage Realtime Chat Workspace" width="100%" />

<sub><em>Realtime Chat Workspace — Collapsible NavRail, 24h Stories &amp; Notes, Virtualized Thread with 60fps Auto-Scroll, Split Image/File Composer, and Fullscreen Media Viewer</em></sub>

</div>

---

**Inbox System Management (TDuyyMessage)** is a production-hardened full-stack real-time communication and social networking platform built with **React 19 + TypeScript 6 + Vite 8**, **Node.js + Express 4**, **MySQL 8**, **Redis**, **Socket.IO**, and **WebRTC**. It unifies 1-to-1 and group messaging, Signal-based E2EE Secret Chats with cloud-encrypted vault backup, P2P voice/video calls, 24-hour Stories & Messenger Notes, Newsfeed & social profiles, automated A4 PDF billing invoices with Gmail/SMTP delivery, multi-device sync, and role-based moderation & analytics.

**Language:** **English** (default below) · Toggle **Tiếng Việt** below

<details>
<summary><strong>Tiếng Việt — Nhấn để mở rộng / thu gọn tài liệu Tiếng Việt</strong></summary>

**Inbox System Management (TDuyyMessage)** là nền tảng nhắn tin thời gian thực, mạng xã hội và quản trị hệ thống full-stack chuẩn production, được xây dựng với **React 19 + TypeScript 6 + Vite 8**, **Node.js + Express 4**, **MySQL 8**, **Redis**, **Socket.IO** và **WebRTC**.

---

### Điểm nổi bật cốt lõi

- **Bảo mật & Xác thực chuẩn Production:** Access Token ngắn hạn trong RAM kết hợp Refresh Token xoay vòng dạng `HttpOnly` cookie, 2FA TOTP kèm mã dự phòng, kiểm soát thiết bị tin cậy, reCAPTCHA v2, kiểm tra magic-byte tệp tải lên hai lớp (client/server), RBAC theo vai trò (`member`/`admin`/`owner`), và CSP/security headers nghiêm ngặt.
- **Nhắn tin Realtime 60fps & E2EE Secret Chats:** Trò chuyện 1-1 và nhóm tối đa 200 thành viên, Signal Double Ratchet E2EE kèm sao lưu Vault mã hóa đa thiết bị, hàng đợi offline (IndexedDB), thu hồi/xoá phía tôi, ghim tin, bình chọn, trích dẫn phản hồi, @mention, tìm kiếm nâng cao và xem trước trực tiếp tệp văn bản (`TXT`/`MD`/`CSV`/`JSON`/`LOG`) cùng tài liệu văn phòng (`PDF`/`DOCX`/`XLSX`/`PPTX`).
- **Gọi thoại/Video WebRTC & Chia sẻ màn hình:** Gọi P2P 1-1 và nhóm với vòng sáng người đang nói theo thời gian thực, nâng cấp thoại lên video, cửa sổ Document Picture-in-Picture responsive, lịch sử cuộc gọi (`/calls`) và lưu trữ media hội thoại (`/chat/:id/media`).
- **Mạng xã hội, Stories 24h & Media:** Bảng tin Newsfeed (`/feed`), hồ sơ cá nhân (`/profile`), trình xem album nhiều ảnh/video kèm tương tác từng media, thả cảm xúc kiểu Facebook, gắn thẻ bạn bè, check-in địa điểm, Stories 24h có nhạc nền/trim và Messenger Notes.
- **SaaS Billing, Hóa đơn PDF A4 & Thông báo:** 3 gói dịch vụ (Free/Plus/Pro), hồ sơ VAT, mã giảm giá (coupons), lịch sử giao dịch (`/billing`), dựng hóa đơn PDF A4 vector kèm mã QR xác thực tự động đính kèm qua Gmail/SMTP/Resend, lịch nhắc gia hạn tự động, và thông báo broadcast Markdown/HTML cách ly CSP.
- **Cổng Quản trị, Hỗ trợ & Quan sát hệ thống:** Dashboard `/admin` với kiểm duyệt báo cáo tin nhắn/người dùng/nội dung, quản lý phiếu hỗ trợ (`/help/tickets`), nhật ký audit, xuất CSV, tùy chỉnh cột bảng, Redis adapter tùy chọn cho Socket.IO/Rate Limit đa replica, Zod validation và telemetry hooks.
- **Đa ngôn ngữ, PWA & Responsive:** Song ngữ EN/VI tách namespace nạp lười theo route, chế độ Sáng/Tối đồng bộ màu nhấn toàn hệ thống, hỗ trợ cài đặt PWA, Web Push và phím tắt accessibility đầy đủ.

---

### Kiểm thử & Chất lượng

| Bộ kiểm thử | Lệnh chạy | Trạng thái |
| --- | --- | --- |
| **i18n Parity (EN/VI)** | `npm run test:i18n` | PASS (`1/1`) |
| **Frontend Unit Tests** | `npm run test:frontend` | PASS (`225/225`) |
| **Frontend Full Suite (CI)** | `npm run test:frontend:all` | PASS (`353/353`: `1` i18n + `225` frontend + `127` extra) |
| **Validation Helpers (Standalone)** | `node --test tests/couponValidation.test.ts tests/supportTicketValidation.test.ts tests/vatBillingValidation.test.ts` | PASS (`12/12`) |
| **Backend Unit Tests** | `npm run test:backend` | PASS (`430/430`) |
| **Backend Migration Contract** | `npm --prefix backend run test:migrations` | PASS (`12/12`) |
| **Backend Syntax Check** | `npm --prefix backend run lint:syntax` | PASS (`209/209` tệp JS/MJS) |
| **Root Dependency Audit** | `npm audit --omit=dev --audit-level=high` | PASS (`0 vulnerabilities`) |
| **Production Typecheck & Build** | `npm run build` | PASS (`tsc && vite build` + PWA SW) |

</details>

---

## Interface Showcase

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/social-feed.png" alt="Newsfeed & Social Timeline" width="100%" /><br />
      <strong>Newsfeed &amp; Post Composer</strong><br />
      <sub>Filterable social feed (All, Friends, Following, Saved) with Facebook-style post composer</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/calls-history.png" alt="Call History" width="100%" /><br />
      <strong>Voice &amp; Video Call History</strong><br />
      <sub>Grouped daily call logs with status filters, quick callback, and conversation deep-links</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/contacts-directory.png" alt="Contacts Directory" width="100%" /><br />
      <strong>Contacts Directory &amp; QR Discovery</strong><br />
      <sub>Multi-tab friend management, advanced filtering/sorting, and personal QR code scan/share</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/user-profile.png" alt="User Profile & Story Highlights" width="100%" /><br />
      <strong>User Profile, Highlights &amp; Media</strong><br />
      <sub>Custom cover/avatar, Story Highlights &amp; Archive, plan badges, timeline &amp; Photos/Videos tab</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/notifications-center.png" alt="Notifications & Login Security Alerts" width="100%" /><br />
      <strong>Notification Center &amp; Security Alerts</strong><br />
      <sub>Categorized alerts, anomalous login detection, social milestones, and real-time NavRail badges</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/settings-security.png" alt="Settings & Security" width="100%" /><br />
      <strong>Settings, Privacy &amp; Collapsible Sections</strong><br />
      <sub>Accent-folding Settings search, collapsible sub-sections, 2FA, login activity &amp; E2EE Vault</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/billing-invoices.png" alt="Billing & A4 PDF Invoices" width="100%" /><br />
      <strong>Billing &amp; A4 PDF Invoices</strong><br />
      <sub>Subscription plan lifecycle, renewal controls, and instant branded A4 PDF receipt downloads</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/auth-login.png" alt="Split-Panel Login" width="100%" /><br />
      <strong>Split-Panel Authentication</strong><br />
      <sub>Modern showcase login/register, rotating HttpOnly refresh cookies, OAuth, 2FA &amp; EN/VI switcher</sub>
    </td>
  </tr>
</table>

<details>
<summary><strong>More UI Previews — Help &amp; Support Center</strong></summary>

<p align="center">
  <img src="docs/screenshots/help-support.png" alt="Help & Support Center" width="82%" /><br />
  <sub><strong>Bilingual Help &amp; Support Center (<code>/help</code>)</strong> — Public/authenticated support ticket submission &amp; tracking</sub>
</p>

</details>

---

## Core Highlights

- **Production Security & Rotating Auth:** Short-lived in-memory access tokens paired with rotating `HttpOnly` refresh cookies, TOTP 2FA with backup codes, trusted devices, reCAPTCHA v2, dual-layer magic-byte upload validation, role-based access control (`member`/`admin`/`owner`), and strict CSP/security headers.
- **60fps Realtime Chat & E2EE Secret Chats:** 1-to-1 and group messaging (up to 200 members), Signal Double Ratchet E2EE with encrypted multi-device vault backup, IndexedDB offline queue, unsend/remove-for-you, pins, polls, reply quotes, `@mentions`, advanced search, and inline preview for text (`TXT`/`MD`/`CSV`/`JSON`/`LOG`) and office files (`PDF`/`DOCX`/`XLSX`/`PPTX`).
- **WebRTC Voice/Video Calls:** P2P 1-to-1 and group calls with real-time active speaker rings, screen sharing, voice-to-video upgrade, responsive Document Picture-in-Picture, call history (`/calls`), and conversation media gallery (`/chat/:id/media`).
- **Social Feed, 24h Stories & Rich Media:** Newsfeed (`/feed`), social profiles (`/profile`), multi-media album/fullscreen viewer with per-media interactions, Facebook-style reactions, user tagging, place check-ins, 24h Stories with trimmed music tracks, and Messenger Notes.
- **SaaS Billing, A4 PDF Invoices & Broadcasts:** 3-tier plans (`Free`/`Plus`/`Pro`), VAT billing profiles, coupons, billing history (`/billing`), vector A4 PDF invoices with QR verification auto-attached via Gmail/SMTP/Resend, 2-day renewal reminders, and CSP-sandboxed Markdown/HTML system broadcasts.
- **Admin Portal, Support & Scaling:** Role-gated `/admin` portal for message/user/content moderation, support ticket tracker (`/help/tickets`), audit logs, CSV exports, column visibility toggles, optional Redis adapter for Socket.IO/rate limiting, Zod validation, and telemetry hooks.
- **i18n, PWA & Responsive UX:** Route-split EN/VI namespaces, Light/Dark themes synced to a single global accent color, installable PWA with Web Push, and consistent keyboard/focus accessibility.

---

## Architecture

```text
React 19 / Vite 8 Client (PWA + IndexedDB Offline Queue + Signal E2EE + A4 PDF Generator)
  ├── REST API (/api/*) ──▶ Express 4 + Zod Validation ──▶ MySQL 8 Pool (Migrations 001–025)
  ├── Socket.IO          ──▶ Realtime Broker (+ Redis)  ──▶ Presence, Typing, Receipts, Admin Alerts
  ├── Mail & PDF Engine  ──▶ PDFKit + Nodemailer/Resend ──▶ Branded A4 PDF Invoices via Gmail/SMTP
  └── WebRTC Peer Mesh   ──▶ Signaling Only             ──▶ Direct Browser Audio/Video/Screen Streams
```

REST APIs handle authenticated state and mutations while Socket.IO pushes real-time events across connected sessions (optionally scaled horizontally with Redis). Media uploads use Cloudinary when configured, falling back to authenticated local storage (`backend/uploads/`) in local development or Docker volumes.

---

## Feature Modules

| Module | Key Capabilities |
| --- | --- |
| **Auth, Security & Sessions** | Split-panel Login/Register (email or phone), 6-digit OTP verification & password reset, Google/Facebook OAuth, TOTP 2FA with backup codes, rotating HttpOnly refresh cookies + RAM access tokens, anomalous login alerts & trusted devices, multi-account switcher, account deactivation & 30-day scheduled deletion. |
| **Realtime Chat & E2EE** | Virtualized thread (`react-virtuoso`) with 60fps dynamic-target auto-scroll, fullscreen Messenger-style `GalleryViewer`, split Image/File upload with magic-byte scanning, Double Ratchet Secret Chats + encrypted cloud vault backup, Floating Chat Heads & Mini Chat, interactive SVG Polls, `@mention`, message reports, rich SSRF-safe link previews, and group RBAC (`Owner > Admin > Deputy > Member`). |
| **Calls, Stories & Notes** | P2P 1-on-1 & group WebRTC calls with Document PiP, screen sharing, and dedicated Call History (`/calls`); 24h Stories with filters, live music catalog search & interactive `StoryMusicTrimmer`, archives/highlights, and Messenger Notes. |
| **Social Feed, Contacts & Profiles** | Dedicated Newsfeed (`/feed`), Post Detail (`/post/:id`), Facebook-style Post Composer (`Ctrl+V`/drag-drop, 6 reactions, `#hashtags`, 3-level comments, bookmark saves, share modal), `/profile/:slug` with Photos & Videos `MediaTab`, 5-tab Contacts directory with QR discovery, unified Vietnamese-folded `/search`, and Verified Blue Badges. |
| **Billing, Subscriptions & PDF Invoices** | Dynamic `Free`/`Plus`/`Pro` plan catalog & promotions, `/billing` transaction history, client-side & server-side branded **A4 PDF invoices with QR verification**, automated PDF email attachments via Gmail/SMTP & Resend, and 2-day renewal reminders. |
| **Notifications, Milestones & Settings** | Categorized Notification Center with real-time GPU-composited `NavRail` badges, automated Birthday & Friendship Anniversary milestones, VAPID Web Push, accent-folding Settings Search Bar with collapsible multi-item cards, Dark/Light themes, and EN/VI transitions. |
| **Administration & Moderation** | Recharts analytics, resizable User Management table with modern role pills & animated detail drawer, Subscription/Plan/Promotion editors, native `<dialog>` System Config & Broadcast modals, Message & User Reports queue (`FOR UPDATE`), Support Tickets with admin replies, Audit Log Detail Drawer, pure-TS `.xlsx`/CSV export, and non-PII audit trails. |

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript 6, Vite 8, Zustand, TanStack Query, `socket.io-client`, `react-virtuoso`, `i18next`, `lucide-react`, `sonner`, Recharts, `driver.js`, `vite-plugin-pwa` (Workbox), `browser-image-compression`, `react-easy-crop`, `qrcode`, `jsqr` |
| **Backend** | Node.js 22, Express 4, MySQL 8 (`mysql2`), Redis (`ioredis`, `@socket.io/redis-adapter`), Socket.IO, Zod, `pdfkit`, `dejavu-fonts-ttf`, `qrcode`, Helmet, CORS, `bcryptjs`, `multer`, Cloudinary, Nodemailer (Gmail/SMTP), Resend, `web-push` (VAPID) |
| **DevOps & QA** | `node --test` (i18n parity, 213 frontend tests / 339 in `test:frontend:all`, 12 standalone validation tests, 430 backend tests, 12 migration checks), GitHub Actions CI (`frontend`, `backend`, `security`, `mysql-integration`), Dependabot, Docker, Docker Compose, Nginx 1.27 (unprivileged + hardened CSP) |

---

## Project Structure

```text
InboxSystemManagement/
├── .agents/                        # Workspace Graphify rules & WMI-safe update workflow
├── .github/
│   ├── dependabot.yml              # Weekly npm (root/backend) & GitHub Actions updates
│   └── workflows/ci.yml            # Frontend, backend, security audit & isolated MySQL CI
├── deploy/nginx/                   # Hardened SPA CSP & security headers config
├── docs/screenshots/               # Live UI screenshots of core modules
├── database/
│   ├── schema.sql                  # Consolidated canonical MySQL schema
│   └── migrations/                 # Versioned SQL migrations (001–025) & contract.json
├── backend/
│   ├── scripts/                    # check-syntax.js, migrations.js, backup-restore.js, purge-deleted-accounts.js, seed-mock-*.js
│   ├── src/
│   │   ├── config/                 # MySQL pool, Redis client, uploads, Cloudinary
│   │   ├── controllers/            # communications/, core/ (incl. clientState, e2eeVaultBackup, postMeta, postMediaInteraction), system/
│   │   ├── middleware/             # Auth, rate limits, Zod validate, requestLogger, error handling
│   │   ├── realtime/               # socket.js (+ Redis adapter), socketAuth, emitters, callSignaling, typing
│   │   ├── routes/                 # communications/, core/, system/ API routers
│   │   ├── services/               # admin/, auth/ (accessToken, refreshCookie), subscriptions/ (invoicePdf, renewalReminder), postPlaces.service, subscriptionRenewalMailTemplates, telemetry, mail, push, musicSearch
│   │   └── utils/                  # logger (PII redaction), networkSafety, passwordHash, richNotificationContent, searchNormalization, uploadMagicBytes, adminAccessPolicy
│   └── tests/                      # 430 backend unit & integration tests (node --test)
├── src/
│   ├── components/                 # auth/ (incl. AuthRecaptchaField), chat/, contacts/, inbox/, layout/, media/, modals/, notifications/, panels/ (incl. GroupInviteAndBansModal), profile/ (incl. PostMediaAlbumView, PostMediaInteractionPanel), providers/, search/, settings/ (incl. AccountSecurityExtrasSection, BillingExtrasSection), story/, support/ (SupportTicketParts), ui/ (incl. ContentReportModal), vault/, views/ (incl. AdminCouponsSection)
│   ├── hooks/                      # auth/, chat/, media/, story/, ui/ (useFocusTrap, useResizableColumns), views/
│   ├── lib/e2ee/                   # E2EEEngine, KeyManager, SignalProtocolStore, vault* & encrypted backup sync
│   ├── locales/                    # en/ & vi/ split i18n namespaces (12 files each, 100% parity)
│   ├── pages/                      # public/ (Landing, Pricing, Status), auth/, legal/ (incl. BanAppeal, CookiePolicy, CommunityGuidelines, SupportTickets), errors/
│   ├── services/                   # api/ (incl. clientStateApi, e2eeVaultApi), core/ (invoicePdfGenerator, telemetry, seo*), realtime/, storage/
│   ├── styles/core/                # Layered design tokens, custom-theme-sync, public-pages, post-media-viewer, support-tickets, badges, redesigns
│   └── utils/                      # couponValidation, supportTicketValidation, vatBillingValidation, postMediaViewer, recaptchaConfig, attachmentValidation, chatAutoScroll, etc.
└── tests/                          # 213 frontend unit tests (339 in test:frontend:all) + 12 validation tests + i18n parity check
```

---

## Quick Verification Commands

```bash
# Install dependencies
npm install
npm --prefix backend install

# Run full verification suites
npm run test:i18n                  # EN/VI translation key parity
npm run test:frontend              # 213 frontend unit tests
npm run test:frontend:all          # 339 tests (i18n + frontend + E2EE/push/vault/reactions)
node --test tests/couponValidation.test.ts tests/supportTicketValidation.test.ts tests/vatBillingValidation.test.ts # 12 validation tests
npm run test:backend               # 430 backend unit tests
npm --prefix backend run test:migrations # 12 migration contract checks
npm --prefix backend run lint:syntax # 209 backend JS/MJS syntax checks
npm audit --omit=dev --audit-level=high # Root dependency security audit
npm run build                      # TypeScript check + Vite production bundle + PWA SW
```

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
| `VITE_SENTRY_DSN`, `VITE_TELEMETRY_ENABLED` | Optional client error telemetry configuration |

### Backend

| Variable | Purpose |
| --- | --- |
| `NODE_ENV`, `PORT`, `TRUST_PROXY_HOPS`, `SKIP_STARTUP_DDL` | Server runtime, proxy hops, and startup DDL control |
| `CLIENT_ORIGIN`, `CLIENT_ORIGINS` | Allowed CORS origins |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_CONNECTION_LIMIT` | MySQL connection and pool settings |
| `REDIS_URL` | Optional Redis URL for multi-replica Socket.IO adapter & rate limiting |
| `BCRYPT_SALT_ROUNDS`, `GLOBAL_RATE_LIMIT`, `ENFORCE_LOCAL_GLOBAL_RATE_LIMIT` | Password hashing cost and rate limiting |
| `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_COOKIE_SAMESITE`, `REFRESH_COOKIE_SECURE` | Short-lived access token & rotating HttpOnly refresh cookie policy |
| `RECAPTCHA_ENABLED`, `RECAPTCHA_SECRET_KEY`, `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` | Auth verification & OAuth secrets |
| `LOGIN_ALERT_*`, `GEOIP_PROVIDER_URL`, `META_OEMBED_ACCESS_TOKEN` | Anomalous login alert thresholds, GeoIP provider, and Meta oEmbed token |
| `PUBLIC_API_ORIGIN`, `ALLOW_LOCAL_UPLOADS`, `CLOUDINARY_*` | Media storage and authenticated media delivery configuration |
| `RESEND_API_KEY`, `RESEND_SENDER_EMAIL`, `SMTP_USER`, `SMTP_PASS`, `MAIL_SENDER_NAME` | Email delivery (Gmail/SMTP + Resend) including PDF invoice attachments |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web Push VAPID credentials |
| `ACCOUNT_PURGE_ENABLED`, `ACCOUNT_PURGE_INTERVAL_MS`, `ACCOUNT_PURGE_BATCH_SIZE` | Automated scheduled account deletion purge loop configuration |
| `SENTRY_DSN`, `LOG_LEVEL`, `LOG_FORMAT`, `DEBUG` | Runtime logging threshold (`debug`\|`info`\|`warn`\|`error`\|`silent`), format, and telemetry |

---

## Database Model (Migrations `001`–`025`)

- **Identity, Security, Multi-Device & Sessions:** `users` (`*_folded` search columns with `FULLTEXT` indexes, `plan_tier`, `is_verified_badge`, `allow_post_tagging`, `review_tagged_posts`, lifecycle timestamps, 8 `show_*` privacy flags), `user_sessions` (rotating refresh token hashes & device/GeoIP metadata), `user_client_state`, `user_e2ee_vault_backups`, `trusted_devices`, `user_known_locations`, `login_activity_events`, `security_alert_deliveries`, `security_reauth_challenges`, `account_recovery_challenges`.
- **Subscriptions & Billing:** `subscription_plan_configs`, `subscription_promotions`, `user_subscriptions` (with `source_provider`), `subscription_transactions`, `subscription_renewal_reminders`.
- **Social Graph & Timeline:** `contacts`, friend requests, blocks, nicknames, `user_follows`, `profile_posts*` (check-in `location_*` columns, `profile_post_media`, `profile_post_tags`, `profile_post_likes`, `profile_post_comments`, `profile_post_saves`).
- **Messaging & E2EE:** `conversations`, `conversation_participants`, `messages` (`is_e2ee`, `client_message_id` deduplication, `FULLTEXT` folded search), `message_attachments`, `message_polls*`, Signal key tables (`e2ee_*`), reactions, receipts, pinned messages, hidden entries, group invites & join requests.
- **Stories, Notes & Notifications:** 24h `stories`, viewers, reactions, close friends, archives, highlights, `user_notes`, paginated `notifications` (with `content_format` & `rich_body` for rich owner broadcasts), `user_milestone_preferences`, `milestone_notification_deliveries`, session-bound `push_subscriptions`.
- **Moderation, Support & Audits:** `support_tickets` (with admin reply history), `message_reports`, `user_reports`, `admin_audit_logs`, and `admin_platform_settings`.

---

## API and Realtime Layer

| Endpoint / Transport | Scope |
| --- | --- |
| `GET /api/health`, `GET /api/health/ready`, `GET /api/system/status` | Liveness/readiness probes and public maintenance/registration status |
| `/api/auth`, `/api/subscriptions`, `/api/admin` | Login, rotating refresh cookies, OTP, OAuth, 2FA, account recovery, Free/Plus/Pro checkout & renewal emails with PDF attachments, admin stats/users/subscriptions/reports/support/broadcast/audit logs |
| `/api/contacts`, `/api/users`, `/api/search`, `/api/support` | Friends, QR discovery, blocks, profiles, client-state sync, timeline posts/media/comments, unified Vietnamese search, support ticket submission & replies |
| `/api/conversations`, `/api/e2ee`, `/api/link-preview` | Paginated conversations & messages, secret chats, encrypted vault backup, files/media auth streaming, polls, Signal key bundles, SSRF-hardened previews |
| `/api/stories`, `/api/notes`, `/api/music`, `/api/notifications`, `/api/push` | 24h Stories, music search & trimmer metadata, Notes, Notification Center, Social Milestones, VAPID Web Push |
| **Socket.IO (+ Redis) & WebRTC** | Presence, typing, receipts, reactions, Story/Note/notification broadcasts, `admin:alerts-changed` live admin alerts, forced session logout, and P2P call signaling |

---

## License

This project is distributed under the terms defined in [LICENSE](LICENSE).
