# Inbox System Management

![React](https://img.shields.io/badge/React_19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite_8-646CFF?style=for-the-badge&logo=vite&logoColor=FFD62E)
![TypeScript](https://img.shields.io/badge/TypeScript_6-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-111111?style=for-the-badge&logo=express&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-005C84?style=for-the-badge&logo=mysql&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-010101?style=for-the-badge&logo=socketdotio&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-5A0FC8?style=for-the-badge&logo=pwa&logoColor=white)

**Inbox System Management (TDuyyMessage)** is a full-stack real-time communication and social networking platform built with **React + TypeScript + Vite**, **Node.js + Express**, **MySQL**, **Socket.IO**, and **WebRTC**. It combines 1-to-1/group messaging, Signal-based Secret Chats (E2EE), P2P voice/video calls, 24-hour Stories & Messenger Notes, social profiles & timelines, web push notifications, offline PWA sync, and role-based moderation.

**Language:** **English** (default below) · Click below to toggle **Tiếng Việt**

<details>
<summary><strong>Tiếng Việt — Nhấn để mở rộng / thu gọn tài liệu Tiếng Việt</strong></summary>

**Inbox System Management (TDuyyMessage)** là nền tảng nhắn tin thời gian thực và mạng xã hội full-stack được xây dựng với **React + TypeScript + Vite**, **Node.js + Express**, **MySQL**, **Socket.IO** và **WebRTC**. Hệ thống tích hợp nhắn tin 1-1/nhóm, Trò chuyện bí mật mã hóa đầu cuối theo chuẩn Signal (E2EE), gọi thoại/video P2P, Story 24 giờ & Ghi chú (Notes), trang cá nhân & dòng thời gian, thông báo đẩy Web Push, đồng bộ ngoại tuyến PWA và quản trị phân quyền.

---

## Điểm nổi bật

- **Kiến trúc mô-đun & Giao diện làm việc hiện đại:** Tách mô-đun rõ ràng theo từng miền nghiệp vụ ở cả Express controllers/services/realtime và React components/hooks/APIs đi kèm hệ thống stylesheet phân lớp (`src/styles/core/`, `src/styles/story/`). Trang `Đăng nhập`/`Đăng ký` chia đôi hiện đại (`AuthShowcasePanel` + icon giới tính, khoảng cách tài khoản gần đây), **xác thực OTP & khôi phục mật khẩu 6 ô** (`OtpCodeInput`, đếm ngược cooldown & số lần thử), `NavRail` thu gọn linh hoạt kèm **badge đếm & hiệu ứng rung icon mượt mà mỗi giây** khi có sự kiện chưa đọc, `InboxPanel` kính mờ (`Ctrl+K`, `StoryFeed`, `FriendStatusStrip`, bộ lọc phân đoạn), `DetailPanel` 3 vùng, khung soạn thảo `MessageInput` 3 phần, `ChatHeader` thích ứng `@container`, đồng bộ Dark/Light + `--chat-theme-color` xuyên suốt `NotificationPage`, `ContactsPanel`, `SettingsPage`, `AdminPage` và chuyển đổi/chuẩn hóa thông báo lỗi i18n toàn diện (`languageTransition.ts`, `localizeServerMessage.ts`).
- **Nhắn tin thời gian thực, Bong bóng chat nổi & Bình chọn trực quan:** Nhắn tin trực tiếp, trạng thái đã nhận/đã xem, chỉ báo đang nhập, thẻ thông báo sự kiện hệ thống có nhận diện người thực hiện, **Bong bóng chat nổi & cửa sổ chat mini** (`FloatingChatHeads`, `MiniChatPopup`, `useFloatingChatHeads`) lưu vị trí kéo thả và hỗ trợ tự bật khi có tin nhắn mới, bình chọn tương tác kèm biểu đồ donut/cột SVG, phân quyền nhóm (`Chủ nhóm` > `Quản trị viên` > `Phó nhóm` > `Thành viên`) và thao tác vuốt cạnh trái để đóng `DetailPanel`.
- **Mã hóa đầu cuối E2EE & Két sắt cục bộ:** Phiên Double Ratchet chuẩn Signal tuần tự hóa qua khóa bất đồng bộ theo phiên (`withSessionLock`), két sắt mã hóa cục bộ (`VaultPanel` kèm nút ẩn/thu gọn riêng cho Secret Chat), hàng đợi gửi bảo mật bền vững (`secretOutbox.ts`, `secretPersistence.ts`), mã an toàn 60 chữ số và tự động bổ sung one-time prekey.
- **Cuộc gọi WebRTC, Story 24h, Kho nhạc thật & Ghi chú:** Modal gọi thoại/video P2P & gọi nhóm thiết kế mới hoàn toàn (`CallOverlay`, `call-redesign.css`) tối ưu đa màn hình Dark/Light + `--chat-theme-color`, hỗ trợ chia sẻ màn hình, kiểm soát quyền camera/mic, thẻ lịch sử/tin nhắn cuộc gọi nhỡ-hủy đồng bộ biểu tượng đỏ trên cả hai nền Sáng/Tối (hiển thị gọn 3 cuộc gọi gần nhất trong `DetailPanel`), trình xem Story tối ưu GPU, tìm kiếm danh mục nhạc trực tuyến (`/api/music/*`), **công cụ cắt đoạn nhạc tương tác** (`StoryMusicTrimmer`), xóa tức thời bởi tác giả và Ghi chú 24h phong cách Messenger.
- **Trang cá nhân, Trình soạn thảo bài đăng & Dòng thời gian:** Định tuyến `/profile/:slug` gọn gàng, **trình soạn thảo bài đăng mới phong cách Facebook** (`TimelineComposerCard` + `PostComposerModal`, kéo-thả/dán `Ctrl+V` ảnh/video, cảm xúc & hoạt động, lazy `EmojiPicker`, lưới ảnh adaptive, lưu nháp tự động, phím tắt `Ctrl+Enter`), chỉnh sửa & lưu bài viết (`profile_post_saves`), phân phối media dòng thời gian qua xác thực (`TimelineProtectedMedia`), modal **Chia sẻ bài viết** trong ứng dụng, mã QR cá nhân, xem bạn chung và kiểm soát hiển thị quản trị viên với người lạ.
- **Sự kiện cột mốc xã hội & Trung tâm thông báo:** Tự động phát hiện và nhắc lịch định kỳ hàng năm cho **Sinh nhật** (`users.birth_date`, hỗ trợ 29/02) và **Kỷ niệm ngày kết bạn** (`contacts.accepted_at`, >= 1 năm) theo múi giờ và khung giờ tùy chỉnh (`MilestoneSettingsSection`), rào riêng tư hai chiều, chống trùng lặp `UNIQUE KEY` (`milestone_notification_deliveries`), gửi qua Socket.IO + Web Push, thẻ cột mốc sắp tới (`MilestoneHighlightsCard`) kèm nút gửi lời chúc 1 chạm.
- **Migration CSDL, Observability chuẩn Production & CI:** Cơ chế migration MySQL tường minh (`database/migrations/001`–`005`, `backup-restore.js`), logger có cấu trúc kèm `X-Request-Id` và ẩn PII/secrets (`logger.js`, `requestLogger.middleware.js`), metadata SEO theo route + `robots.txt`, hàng đợi ngoại tuyến Workbox/Web Locks, bảo mật VAPID Web Push và GitHub Actions CI 3 job (`Frontend`, `Backend`, `Isolated MySQL Migration & Restore`).
- **Gói đăng ký (Free / Plus / Pro), Tìm kiếm & Vòng đời tài khoản:** Phân tầng quyền lợi 3 gói (`subscriptionPlans.js/.ts`, bảng `user_subscriptions` & `subscription_transactions`, so sánh gạch ngang + dấu `X` đỏ, trang quản trị phân trang/kéo dãn cột), **tìm kiếm người dùng & bài viết thống nhất** (`/search`, hỗ trợ tiếng Việt có/không dấu `đ`/`Đ`, lọc quyền riêng tư trước phân trang) và **vô hiệu hóa tạm thời / lên lịch xóa 30 ngày** (`accountLifecycle.service.js`, `account_recovery_challenges`, không tự kích hoạt lại khi đăng nhập, scheduler + CLI `purge-deleted-accounts.js`).
- **Quản trị viên, Kiểm thử, Hướng dẫn & Đa ngôn ngữ:** Hỗ trợ song ngữ Anh/Việt `i18next` đồng bộ tới thông báo lỗi/toast máy chủ (`localizeServerMessage.ts`), thống kê Recharts, bảng quản trị **kéo dãn độ rộng cột linh hoạt** (`useResizableColumns`, `AdminResizableTableParts`), đồng bộ `NavRail` trên Admin & kiểm duyệt từ khóa/tệp động, **Trung tâm Phiếu hỗ trợ** (`adminSupport.controller.js`, `AdminSupportTab`), công cụ **Khôi phục tài khoản khẩn cấp** (`verify-email`, `reset-2fa`), RBAC phân cấp + khóa giao dịch `FOR UPDATE`, nhật ký Audit không chứa PII, hướng dẫn tương tác `driver.js` trên mọi trang chính và bộ unit/integration test `node --test` (70 frontend, 271 backend, 1 i18n parity).

---

## Tiến trình cập nhật theo từng giai đoạn (2026-12-19)

1. **Giai đoạn 1 — Hệ thống gói đăng ký (`Free` / `Plus` / `Pro`):** Migration `004_subscriptions.sql`, backend checkout/scheduler/RBAC (`subscription.controller.js`, `subscriptionPlans.js`), đồng bộ quyền lợi Admin/Owner (`Pro`), khóa/giới hạn thật theo gói cho tải tệp, bài đăng, nhóm, bong bóng chat, tin nổi bật; UI so sánh tính năng không hỗ trợ gạch ngang + dấu `X` đỏ, modal nâng cấp/xác nhận và tab `AdminSubscriptionsTab` hỗ trợ kéo dãn cột & phân trang.
2. **Giai đoạn 2 — Tìm kiếm người dùng & bài viết (`/search`):** Chuẩn hóa không dấu hỗ trợ `đ`/`Đ` và escape ký tự đại diện SQL LIKE (`searchNormalization.js`), 3 tab `Tất cả` / `Mọi người` / `Bài viết`, gợi ý debounce 300 ms + lịch sử tối đa 5 từ khóa tách biệt theo tài khoản, lọc quyền riêng tư và chặn hai chiều trước `LIMIT/OFFSET`, đồng bộ `NavRail` `GlobalSearchBar` (portal dropdown, sửa focus 2 viền & hiệu ứng ẩn/hiện mượt mà).
3. **Giai đoạn 3 — Định vị GPS thực, `LikeIcon`, Font Inter & Tối ưu UI/UX:** Thay thế fallback IP giả bằng `watchPosition` chính xác cao kèm thanh xem trước `LocationShareBar`, thiết kế `LikeIcon` đồng bộ `ChatApp`/`DetailPanel`, ép font **Inter** toàn hệ thống, ẩn thanh cuộn dọc trên các trang chính, sửa vị trí avatar "đã xem", thêm `AuthDevNotice` trên Đăng nhập/Đăng ký, nâng cấp hiệu ứng & icon cho `StoryHighlightModal`/`StoryArchiveModal`, bỏ tooltip hover trên `NavRail`, mở rộng `InboxPanel` `"Tin của bạn"` và thêm hiệu ứng **toả sóng `2.5s` GPU-composited (`onlineDotRadiate`)** cho dot xanh lá online trên **Profile**, **InboxPanel** và **NavRail**.
4. **Giai đoạn 4 — Vô hiệu hóa tạm thời & Lên lịch xóa tài khoản (30 ngày):** Migration additive `005_account_lifecycle.sql` (`deletion_scheduled_at`, `deletion_requested_at`, `deletion_reason`, bảng `account_recovery_challenges`), `accountLifecycle.service.js`, `accountLifecycleScheduler.service.js` và CLI `purge-deleted-accounts.js`; tính mốc hạn 30 ngày một lần (`COALESCE`), chặn đăng nhập tự kích hoạt lại, chặn gửi tin nhắn mới tới đối phương không khả dụng (`hasUnavailableDirectPeer`), đồng bộ luồng `DangerZoneSection` (2 lựa chọn không chọn sẵn, đồng bộ highlight Sidebar trái khi chọn thẻ) và màn hình khôi phục hiển thị hạn xóa theo múi giờ người dùng trên `LoginPage`.

---

## Kiến trúc hệ thống

```text
React 19 / Vite Client (PWA + IndexedDB Offline Queue + Signal E2EE)
  ├── REST API (/api/*) ──▶ Express 4 API Server ──▶ MySQL 8 Pool + Composite Indexes
  ├── Socket.IO          ──▶ Realtime Broker     ──▶ Presence, Typing, Receipts, Stories, Notifications
  └── WebRTC Peer Mesh   ──▶ Signaling Only      ──▶ Direct Browser Audio/Video/Screen Streams
```

REST API xử lý trạng thái xác thực và các thao tác thay đổi dữ liệu, trong khi Socket.IO đẩy sự kiện thời gian thực tới các phiên đang kết nối. Tệp tải lên sử dụng Cloudinary khi cấu hình, hoặc lưu cục bộ tại `backend/uploads/` trong môi trường phát triển / Docker volume.

---

## Các phân hệ chức năng

### Xác thực, Hỗ trợ & Trang lỗi
- Trang `LoginPage` và `RegisterPage` chia đôi (`AuthShowcasePanel`, `auth-redesign.css`, icon giới tính) cùng luồng **Xác thực OTP & Đặt lại mật khẩu** (`VerifyAccountPage`, `ForgotPasswordPage`, `OtpCodeInput`, `otp-redesign.css`) có giới hạn số lần nhập nguyên tử, đếm ngược gửi lại mã, chuẩn hóa lỗi/toast đa ngôn ngữ (`localizeServerMessage.ts`), OAuth Google/Facebook, tùy chọn reCAPTCHA, TOTP 2FA kèm mã dự phòng và **Chuyển đổi đa tài khoản** cục bộ không blur nền kèm hiệu ứng ẩn mượt mà.
- Kiểm tra và thu hồi phiên đăng nhập từ xa theo từng thiết bị (kèm ngắt kết nối Socket.IO tức thời đúng phiên).
- Trang xem trước lời mời `/join/:token`, trung tâm gửi phiếu hỗ trợ song ngữ `/help` (`/api/support/tickets` liên kết trực tiếp sang trang Quản trị), `/terms`, `/privacy` và các trang lỗi chuẩn hóa (`/404`, `/403`, `/500`, bảo trì, ngoại tuyến).

### Nhắn tin thời gian thực & Quản trị nhóm
- Không gian làm việc 4 phần đáp ứng đa màn hình (`NavRail`, `InboxPanel`, `ChatPanel` với `ChatHeader` thích ứng `@container` + cụm tìm kiếm/lọc hợp nhất, `DetailPanel` 3 vùng dạng ngăn kéo trượt trên Tablet/Mobile), cùng **Bong bóng chat nổi & Mini Chat** (`FloatingChatHeads`, `MiniChatPopup`, `floating-chat-heads.css`).
- Danh sách tin nhắn ảo hóa (`react-virtuoso`), phân trang lịch sử cũ hơn, gộp thông báo hệ thống trước khi render (`messageGrouping.ts`), vạch chia tin chưa đọc, thanh đồng bộ khi kết nối lại và vuốt cạnh trái để đóng `DetailPanel` (`detailPanelDrag.ts`).
- **Media độc lập, Bình chọn & Composer 3 phần:** [`AudioAttachmentPlayer`](src/components/panels/AudioAttachmentPlayer.tsx) phát độc lập `1x–2x`; [`MessageInput`](src/components/panels/MessageInput.tsx) gồm phần ngữ cảnh, thanh công cụ viên thuốc (focus 1 viền chuẩn mực, picker emoji/GIF/sticker, kéo-thả/`Ctrl+V`, cắt ảnh `1:1`/`4:3`/`16:9`) và phần gợi ý chân khung; `/api/link-preview` chống SSRF, Jumbo Emoji, `@all`/`@mention`, chuyển tiếp/xóa nhiều tin và [`PollMessage`](src/components/panels/PollMessage.tsx).
- **Phân quyền nhóm & Đồng bộ chủ đề:** Thứ bậc `Owner` > `Admin` > `Deputy` > `Member`, bật duyệt thành viên & chỉ quản trị viên nhắn tin, gọi video nhóm, đồng bộ `--chat-theme-color` toàn cục.
- **Trò chuyện bí mật, Vault & Hàng đợi ngoại tuyến:** Tuần tự hóa Double Ratchet, `VaultPanel`, `secretOutbox.ts` / `secretPersistence.ts`, bộ đệm LRU và chống trùng lặp theo `client_message_id`.

### Gọi thoại/Video, Story & Ghi chú
- Gọi thoại/video WebRTC P2P (`CallOverlay`, `call-redesign.css`) với bố cục hiện đại cho gọi thoại, video 1-1, video nhóm và trạng thái kết thúc; hỗ trợ chia sẻ màn hình, chuyển camera, đồng bộ Dark/Light & `--chat-theme-color`, thẻ cuộc gọi nhỡ/hủy giữ màu đỏ kèm icon điện thoại ở cả 2 chế độ và `DetailPanel` hiển thị gọn 3 cuộc gọi gần nhất.
- Story 24h & Messenger Notes (`NoteCreatorModal`, `NoteViewerModal`, `/api/notes`) hỗ trợ bộ lọc, tìm nhạc `/api/music/*`, cắt đoạn nhạc (`StoryMusicTrimmer`), sticker, poll/slider/countdown, lưu trữ/nổi bật và nén ảnh Web Worker.

### Danh bạ, Hồ sơ & Dòng thời gian
- Danh bạ 5 tab (**Bạn bè**, **Lời mời**, **Đã gửi**, **Gợi ý**, **Đã chặn & Hạn chế**) tối ưu nút thao tác nhỏ gọn (`contacts-redesign.css`), tìm kiếm `useDeferredValue`, **Mã QR cá nhân** (`qrcode` + `jsqr`), xem bạn chung và rào bảo mật `adminAccessPolicy.js`.
- Hồ sơ `/profile/:slug` với trình cắt ảnh đại diện 512x512, ảnh bìa lưu bền vững và 8 tùy chọn riêng tư `show_*`.
- Dòng thời gian (`profile_posts`): **Trình soạn thảo bài đăng mới phong cách Facebook** (`TimelineComposerCard` + `PostComposerModal` hỗ trợ bản nháp, cảm xúc/hoạt động, emoji picker, kéo-thả/dán ảnh `Ctrl+V`, lưới media thích ứng và phím tắt `Ctrl+Enter`), sửa/xóa bài viết đa phương tiện, lưu bài (`profile_post_saves`), tải media bảo mật (`TimelineProtectedMedia`), modal **Chia sẻ bài viết** (`SharePostModal`), cảm xúc và bình luận CRUD.

### Thông báo, Cột mốc xã hội, Cài đặt & Quản trị viên
- Thông báo & Badge thời gian thực trên `NavRail` (`navBadges.ts`, `NavRail.tsx`, `notifications-redesign.css`): phân loại `Tất cả`, `Chưa đọc`, `Tin nhắn & Nhắc tên`, `Lời mời kết bạn`, thẻ **Cột mốc sắp tới** (`MilestoneHighlightsCard`), chống trùng đa tab/DND, VAPID Push và **count badge + hiệu ứng rung icon mượt mà mỗi 1 giây trên GPU compositor** cho `Chat`, `Contacts`, `Profile`, `Admin` (`admin:alerts` & menu `Khác` trên Mobile), `Notifications` và `Settings`.
- Cài đặt & Bảo mật (`settings-redesign.css`): Sáng/Tối, chuyển đổi EN/VI mượt mà (`i18n-transitions.css`, `languageTransition.ts`), tùy chỉnh thông báo & riêng tư cột mốc (`MilestoneSettingsSection`), bật/tắt tự mở bong bóng chat, hướng dẫn tương tác `driver.js` trên Chat, Contacts, Profile, Settings, Admin và khóa tự xóa với tài khoản Admin/Owner.
- Cổng Quản trị (`AdminPage`, `AdminUsersTab`, `AdminReportsSection`, `AdminSupportTab`, `AdminAuditLogsTab`, `AdminUserDrawer`, `ModerationPanel`): đồng bộ `NavRail` thu gọn, bảng **kéo dãn độ rộng cột bằng chuột/cảm ứng**, quản lý người dùng theo RBAC, **Khôi phục tài khoản** (xác minh Email & gỡ 2FA khẩn cấp), **Xử lý phiếu hỗ trợ** (`open` / `in_progress` / `resolved`), duyệt báo cáo có khóa `FOR UPDATE` & che tin E2EE, cấu hình kiểm duyệt/bảo trì, tối ưu Responsive Desktop/Tablet/Mobile và nhật ký Audit không rò rỉ PII.

---

## Công nghệ sử dụng

| Tầng | Công nghệ |
| --- | --- |
| **Frontend** | React 19, TypeScript 6, Vite 8, Zustand, TanStack Query, `socket.io-client`, `react-virtuoso`, `i18next`, `lucide-react`, `sonner`, Recharts, `driver.js`, `vite-plugin-pwa` (Workbox), `browser-image-compression`, `react-easy-crop`, `qrcode`, `jsqr` |
| **Backend** | Node.js, Express, MySQL (`mysql2`), Socket.IO, Helmet, CORS, `bcryptjs`, `express-rate-limit`, `multer`, Cloudinary, Resend / Nodemailer, `web-push` (VAPID) |
| **DevOps & QA** | `node --test` (i18n parity, frontend & backend suites), GitHub Actions CI, Docker, Docker Compose, Nginx 1.27 (unprivileged) |

---

## Cấu trúc dự án

- `.agents/`: Quy tắc và workflow **Graphify** hỗ trợ tự động cập nhật knowledge graph dự án (`graphify update .`).
- `.github/workflows/ci.yml`: Pipeline CI kiểm tra Frontend, Backend và Migration/Restore MySQL độc lập.
- `backend/`: Mã nguồn Express API (`src/config/`, `controllers/`, `middleware/`, `realtime/`, `routes/`, `services/`, `utils/`), scripts (`check-syntax.js`, `migrations.js`, `backup-restore.js`, `purge-deleted-accounts.js`) và bộ unit/integration tests (`tests/`).
- `database/`: Schema gốc (`schema.sql`) và các bản migration đánh số phiên bản (`migrations/001`–`005`, `contract.json`).
- `src/`: Mã nguồn React + TypeScript (`components/`, `features/`, `hooks/`, `lib/e2ee/`, `locales/`, `pages/`, `services/`, `styles/core/`, `utils/`).
- `tests/`: Bộ kiểm thử Frontend & tính đồng bộ i18n (`node --test`).

---

## Cấu hình môi trường & CSDL

- **Frontend (`VITE_*`):** `VITE_API_URL`, `VITE_GOOGLE_CLIENT_ID`, `VITE_FACEBOOK_APP_ID`, `VITE_RECAPTCHA_SITE_KEY`, `VITE_RECAPTCHA_ENABLED`, `VITE_GIPHY_API_KEY`, `VITE_RTC_ICE_SERVERS`.
- **Backend:** Runtime (`NODE_ENV`, `PORT`, `TRUST_PROXY_HOPS`, `SKIP_STARTUP_DDL`), CORS (`CLIENT_ORIGIN`, `CLIENT_ORIGINS`), MySQL (`DB_*`), bảo mật & giới hạn tần suất (`BCRYPT_SALT_ROUNDS`, `GLOBAL_RATE_LIMIT`, `RECAPTCHA_*`, OAuth secrets), lưu trữ media (`PUBLIC_API_ORIGIN`, `ALLOW_LOCAL_UPLOADS`, `CLOUDINARY_*`), email OTP (`RESEND_*`, `SMTP_*`), Push (`VAPID_*`), tác vụ xóa tài khoản (`ACCOUNT_PURGE_ENABLED`, `ACCOUNT_PURGE_INTERVAL_MS`, `ACCOUNT_PURGE_BATCH_SIZE`) và Logging (`LOG_LEVEL`, `LOG_FORMAT`, `DEBUG`).
- **CSDL:** Bao gồm các bảng danh tính & phiên (`users`, `user_sessions`, `account_recovery_challenges`), gói đăng ký (`user_subscriptions`, `subscription_transactions`), mạng xã hội & dòng thời gian (`profile_posts*`, `user_follows`), tin nhắn & E2EE (`conversations`, `messages`, `message_polls*`, bảng khóa Signal), Story/Notes/Thông báo (`stories`, `user_notes`, `notifications`, `user_milestone_preferences`, `milestone_notification_deliveries`, `push_subscriptions`), và quản trị/kiểm duyệt (`support_tickets`, `message_reports`, `user_reports`, `admin_audit_logs`, `admin_platform_settings`).

---

## Lớp API và Thời gian thực

- **Hệ thống & Hỗ trợ:** `GET /api/health`, `GET /api/system/status`, `POST /api/support/tickets`
- **Xác thực, Gói đăng ký & Quản trị:** `/api/auth/*` (gồm `/account/recover`, `/account/recovery-cancel`), `/api/subscriptions/*`, `/api/admin/*` (stats, users, subscriptions, verify-email, reset-2fa, reports, support-tickets, moderation, audit-logs)
- **Danh bạ, Hồ sơ & Tìm kiếm:** `/api/contacts/*`, `/api/users/*`, `/api/search/*`
- **Hội thoại & Mã hóa:** `/api/conversations/*`, `/api/e2ee/*`, `/api/link-preview`
- **Story, Ghi chú, Nhạc & Thông báo:** `/api/stories/*`, `/api/notes/*`, `/api/music/*`, `/api/notifications/*`, `/api/push/*`
- **Socket.IO & WebRTC:** Trạng thái trực tuyến, đang nhập, biên nhận tin nhắn, cảm xúc, thông báo Story/Note/Thông báo, `admin:alerts-changed` thời gian thực cho Admin, thu hồi phiên tức thời và báo hiệu cuộc gọi P2P.

---

## Giấy phép

Dự án được phát hành theo các điều khoản quy định trong file [LICENSE](LICENSE).

</details>

---

## Core Highlights

- **Modular Architecture & Redesigned Workspace UI:** Domain-modularized Express controllers/services/realtime handlers and React components/hooks/APIs backed by layered stylesheets (`src/styles/core/`, `src/styles/story/`). Modernized split-panel `Login`/`Register` (`AuthShowcasePanel`, gender icons, balanced spacing), hardened 6-digit segmented **OTP Verification & Password Reset** (`OtpCodeInput`, cooldown & attempt counters), collapsible responsive `NavRail` synchronized across Admin & Chat views with **1s GPU-composited icon ring & real-time badge counts**, frosted `InboxPanel` (`Ctrl+K` quick filter, `StoryFeed`, `FriendStatusStrip`, segmented filters, opaque tablet/mobile drawers), 3-zone `DetailPanel`, 3-part `MessageInput` Composer, `@container`-adaptive `ChatHeader`, unified frosted-blur & Dark/Light + `--chat-theme-color` tokens across `NotificationPage`, `ContactsPanel`, and `SettingsPage`, plus full EN/VI server error localization & transitions (`localizeServerMessage.ts`, `languageTransition.ts`).
- **Realtime Chat, Floating Chat Heads & Visual Polls:** Live messaging, receipts, typing indicators, semantic actor-aware system event pills (grouped before `react-virtuoso`), **Floating Chat Heads & Mini Chat Popups** (`FloatingChatHeads`, `MiniChatPopup`, `useFloatingChatHeads`) with draggable dock persistence and optional auto-open on incoming messages, interactive polls with SVG donut/bar charts and multi-perspective voter filters, group roles (`Owner` > `Admin` > `Deputy` > `Member`), and left-edge drag-to-close `DetailPanel`.
- **End-to-End Encryption & Local Encrypted Vault:** Signal-style Double Ratchet sessions serialized via per-session async locks (`withSessionLock`), encrypted local vault (`VaultPanel` with Secret-Chat-only hide/collapse controls), persistent secret outbox/storage (`secretOutbox.ts`, `secretPersistence.ts`), 60-digit Safety Numbers, and automated one-time prekey replenishment.
- **WebRTC Calls, 24h Stories, Real Music & Notes:** Redesigned responsive `CallOverlay` (`call-redesign.css`) for 1-to-1 voice/video, group video, and ended states with screen sharing, camera/mic enforcement, Light/Dark & `--chat-theme-color` sync, consistent red phone styling for missed/canceled/declined calls in both themes, 3-item recent call history in `DetailPanel`, GPU-composited Story viewer, live music catalog search (`/api/music/*`), interactive **audio segment trimmer** (`StoryMusicTrimmer`), instant author deletion, and 24h Messenger-style Notes.
- **Profiles, Protected Media & Social Timeline:** Concise `/profile/:slug` routes, **Facebook-style Post Composer** (`TimelineComposerCard` + `PostComposerModal`, draft preview, Feeling/Activity picker, lazy `EmojiPicker`, drag-and-drop/`Ctrl+V` upload, adaptive media grid, `Ctrl+Enter` submit), multipart post editing, bookmark saves (`profile_post_saves`), authenticated private timeline media delivery (`TimelineProtectedMedia`), in-app **Share Post Modal**, personal User QR codes, mutual-friend previews, and non-friend admin visibility controls.
- **Social Milestones & Notification Center:** Facebook-style automated detection and annual recurring reminders for friend **Birthdays** (`users.birth_date`, Feb 29 handling) and **Friendship Anniversaries** (`contacts.accepted_at`, >= 1 year) with configurable advance/on-day schedule, recipient timezone/hour preferences (`MilestoneSettingsSection`), bidirectional privacy gates, `UNIQUE KEY` zero-duplicate ledger (`milestone_notification_deliveries`), Socket.IO + Web Push delivery, upcoming milestones feed (`MilestoneHighlightsCard`), localized EN/VI rows (`notificationFormatters.ts`), and 1-click "Send wishes" conversation routing.
- **Schema Migrations, Production Observability & Hardened CI:** Explicit MySQL migration runner & schema readiness gate (`database/migrations/001`–`005`, `backup-restore.js`, `purge-deleted-accounts.js`), structured production logger with `X-Request-Id` correlation & PII/secret redaction (`logger.js`, `requestLogger.middleware.js`), route-based SEO metadata + `robots.txt`, Workbox/Web Locks offline queue, hardened VAPID web push privacy, and 3-job GitHub Actions CI (`Frontend`, `Backend`, `Isolated MySQL Migration & Restore`).
- **Subscriptions (`Free`/`Plus`/`Pro`), Unified Search & Account Lifecycle:** 3-tier entitlements (`subscriptionPlans.js/.ts`, `user_subscriptions`, `subscription_transactions`, red-X strikethrough comparison UI, resizable paginated Admin table), Facebook-style **People & Posts Search** (`/search`, Vietnamese accent/`đ`/`Đ` folding, privacy-before-pagination filtering), and **Account Deactivation & 30-day Scheduled Deletion** (`accountLifecycle.service.js`, `account_recovery_challenges`, explicit recovery screen on Login, automated purge scheduler + CLI).
- **Administration, Testing & i18n:** English/Vietnamese `i18next` resources backed by automated server-error localization (`localizeServerMessage.ts`), Recharts analytics, **resizable Admin table columns** (`useResizableColumns`, `AdminResizableTableParts`), dynamic banned-word/attachment moderation, **Support Tickets center**, emergency account recovery (`verify-email`, `reset-2fa`), role-ranked RBAC & `FOR UPDATE` report locks, non-PII audit logs, expanded `driver.js` onboarding tours across all main views, and automated `node --test` suites (i18n parity, `70` frontend tests, and `271` backend tests).

---

## Phased Progress Log (2026-12-19)

1. **Phase 1 — Subscription Tiers (`Free` / `Plus` / `Pro`):** Added `004_subscriptions.sql`, server-side checkout/scheduler/RBAC (`subscription.controller.js`, `subscriptionPlans.js`), Admin/Owner `Pro` entitlement sync, enforced limits for uploads, posts, groups, floating chat heads, and story highlights; redesigned comparison UI with red-`X` strikethrough excluded features, upgrade/checkout modals, and resizable paginated `AdminSubscriptionsTab`.
2. **Phase 2 — Unified People & Posts Search (`/search`):** Implemented Vietnamese accent/`đ`/`Đ` folding and SQL `LIKE` wildcard escaping (`searchNormalization.js`), 3 tabs (`All` / `People` / `Posts`), 300 ms debounced suggestions + per-account recent history (cap 5), privacy/block filtering before `LIMIT/OFFSET`, and polished `GlobalSearchBar` in `NavRail` (portal dropdown, single focus ring, smooth enter/exit transitions).
3. **Phase 3 — Real GPS Location, `LikeIcon`, Inter Font & UI Polish:** Replaced IP geolocation fallback with high-accuracy `watchPosition` + `LocationShareBar` preview, added custom `LikeIcon` on `ChatApp`/`DetailPanel`, enforced **Inter** font globally, hid vertical scrollbars on main views while keeping smooth scrolling, aligned bottom-right read-receipt avatar, added `AuthDevNotice` on Login/Register, upgraded `StoryHighlightModal`/`StoryArchiveModal` icons & transitions, removed `NavRail` hover tooltips, fixed `"Tin của bạn"` width in `InboxPanel`, and added a **2.5s GPU-composited radiate pulse (`onlineDotRadiate`)** on online green dots across **Profile**, **InboxPanel**, and **NavRail**.
4. **Phase 4 — Account Deactivation & 30-Day Scheduled Deletion:** Added additive migration `005_account_lifecycle.sql` (`deletion_scheduled_at`, `deletion_requested_at`, `deletion_reason`, `account_recovery_challenges`), `accountLifecycle.service.js`, `accountLifecycleScheduler.service.js`, and CLI `purge-deleted-accounts.js`; enforced once-only `COALESCE` 30-day deadline, zero auto-reactivation on login, `hasUnavailableDirectPeer` message blocking while keeping old history, `DangerZoneSection` two-option unselected flow synced with left sidebar active highlight, and timezone-aware recovery UI on `LoginPage`.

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
- Redesigned split-panel `LoginPage` and `RegisterPage` (`AuthShowcasePanel`, `auth-redesign.css`, gender icons, recent-accounts spacing) alongside centered segmented **OTP Verification & Password Reset** (`VerifyAccountPage`, `ForgotPasswordPage`, `OtpCodeInput`, `otp-redesign.css`) with atomic attempt limits, resend cooldown countdowns, unified EN/VI error localization (`localizeServerMessage.ts`), Google/Facebook OAuth, optional reCAPTCHA, TOTP 2FA with backup codes, and smooth unblurred local **Account Switcher**.
- Active session inspection and remote per-session revocation (with targeted per-session Socket.IO disconnect).
- Public `/join/:token` invite preview, bilingual `/help` ticket center (`/api/support/tickets` linked directly to Admin Support Tickets), `/terms`, `/privacy`, and standardized error views (`/404`, `/403`, `/500`, maintenance, offline fallback).

### Realtime Chat & Group Controls
- Responsive 4-panel workspace (`NavRail`, `InboxPanel`, `ChatPanel` with `@container`-adaptive `ChatHeader` + unified search/filter capsule, and 3-zone `DetailPanel` with opaque slide-over drawers on Tablet/Mobile), plus optional persistent **Floating Chat Heads & Mini Chat Popups** (`FloatingChatHeads`, `MiniChatPopup`, `floating-chat-heads.css`) supporting auto-open on new non-active messages.
- Virtualized thread (`react-virtuoso`) with older-message pagination, pre-render system message grouping (`messageGrouping.ts`), unread separator, reconnect resync banner, unified single-ring focus styling, and drag-from-left-edge-to-close `DetailPanel` (`detailPanelDrag.ts`).
- **Isolated Media, Polls & 3-Part Composer:** [`AudioAttachmentPlayer`](src/components/panels/AudioAttachmentPlayer.tsx) isolates per-message playback/seek/`1x–2x` speed; redesigned 3-part [`MessageInput`](src/components/panels/MessageInput.tsx) separates context head, pill dock (single focus halo, bounded emoji/GIF/sticker pickers, drag-and-drop/`Ctrl+V` upload, image crop `1:1`/`4:3`/`16:9`), and footer hint/character-count tail; includes SSRF-hardened `/api/link-preview`, Jumbo Emoji, `@all`/`@mention`, multi-select forward/delete, and interactive [`PollMessage`](src/components/panels/PollMessage.tsx) with SVG Donut/bar charts and voter/unvoted perspectives.
- **Group Governance & Theme Sync:** `Owner` > `Admin` > `Deputy` > `Member` hierarchy, join-approval & admin-only switches, video-only group calls, localized [`systemMessageFormatters.ts`](src/utils/systemMessageFormatters.ts) with semantic icons/tones and actor attribution in thread & inbox previews, and full `--chat-theme-color` sync across all panels.
- **Secret Chat, Vault & Offline Queue:** Serialized `E2EEEngine` Double Ratchet operations, local encrypted `VaultPanel` (collapsible floating control scoped to Secret Chat), `secretOutbox.ts` / `secretPersistence.ts` persistence, LRU plaintext cache, Web Locks offline queue synchronization, and `client_message_id` idempotent deduplication.

### Voice/Video Calls, Stories & Messenger Notes
- Redesigned responsive P2P WebRTC voice, 1-to-1 video, group video, and ended call overlay (`CallOverlay`, `call-redesign.css`) with Dark/Light & `--chat-theme-color` sync, screen sharing, camera switching, unified red danger phone badges for missed/canceled/declined calls in both themes, `DetailPanel` recent calls capped at **3 items**, and clean unmount release for `MediaStream`, `MediaRecorder`, `RTCPeerConnection`, and `AudioContext`.
- 24-hour Stories & Messenger Notes (`NoteCreatorModal`, `NoteViewerModal`, `/api/notes`) with filters, live music catalog search (`/api/music/*`), interactive **audio segment trimmer** (`StoryMusicTrimmer` + `audioTrimmer.ts`), stickers, polls/sliders/countdowns, GPU `scaleX` progress bars, archive & highlights, Web Worker compression, and instant deletion.

### Contacts, Profiles & Social Timeline
- Directory tabs (**Friends**, **Requests**, **Sent**, **Suggestions**, **Blocked & Restricted**) with compact responsive actions (`contacts-redesign.css`), `useDeferredValue` live search, **User QR Code** modal (`qrcode` + `jsqr`, theme-synced CTAs), mutual friends modal (`/api/contacts/:userId/mutual-friends`), and `adminAccessPolicy.js` enforcement hiding non-friend privileged accounts.
- Public `/profile/:slug` profiles with `URL.createObjectURL` 512x512 avatar cropper, persistent cover photos, validation-gated editing, and 8 granular `show_*` privacy settings.
- Social Timeline (`profile_posts`): **Facebook-style Post Composer** (`TimelineComposerCard` + `PostComposerModal` with draft preview, Feeling/Activity picker, lazy `EmojiPicker`, drag-and-drop/`Ctrl+V` upload, adaptive 1/2/many media grid, `Ctrl+Enter` submit), post editing (multipart media add/remove), deletion, bookmark saves (`profile_post_saves` + Saved Posts tab), authenticated private media streaming (`TimelineProtectedMedia`), in-app **Share Post Modal**, reactions, and full comment CRUD with lazy-loaded tabs and `PostMediaLightbox`.

### Notifications, Social Milestones, Settings & Administration
- Notifications & Real-Time `NavRail` Badges (`navBadges.ts`, `NavRail.tsx`, `notifications-redesign.css`): Notification Center (`All`, `Unread`, `Messages & Mentions`, `Friend Requests`) with `O(1)` actor mapping, cached `Intl.DateTimeFormat`, full EN/VI row formatting (`notificationFormatters.ts`), **Upcoming Social Milestones** (`MilestoneHighlightsCard`), DND/multi-tab deduplication, VAPID push via `src/push-service-worker.js`, and **real-time per-item `NavRail` count badges with GPU-composited 1s gentle icon ringing** for unacknowledged items across `Chat`, `Contacts`, `Profile`, `Admin` (`admin:alerts` socket room & Mobile `More` sheet), `Notifications`, and `Settings`.
- **Social Milestones Engine (`milestoneCalculator`, `milestoneScheduler`, `milestonePreferences`):** Annual birthday & friendship anniversary scheduling per recipient timezone and reminder hour, configurable lead days (`0`, `1`, `3`, `7`), bidirectional privacy flags, and idempotent `INSERT IGNORE` + `UNIQUE KEY` delivery tracking.
- Settings & Security (`settings-redesign.css`): dark/light themes, EN/VI switching with cross-view transition (`i18n-transitions.css`, `languageTransition.ts`), milestone notification & privacy preferences (`MilestoneSettingsSection`), floating chat head auto-open toggle, device media permissions, interactive `driver.js` onboarding tours across `Chat`, `Contacts`, `Profile`, `Settings`, and `Admin`, and deactivation/deletion controls (protected for admin/owner roles).
- Admin Portal (`AdminPage` with synchronized collapsible `NavRail`, lazy-loaded Recharts analytics, `AdminUsersTab`, `AdminReportsSection`, `AdminSupportTab`, `AdminAuditLogsTab`, `AdminUserDrawer`, and `ModerationPanel`): **drag-and-drop resizable table columns** (`useResizableColumns`, `AdminResizableTableParts`), role-ranked RBAC user lifecycle management, **Account Recovery controls** (manual email verification & emergency 2FA reset with session/socket revocation), **Support Tickets workflow** (`open` / `in_progress` / `resolved` + centered mobile empty states), transactional `FOR UPDATE` report moderation with masked E2EE previews, banned words & file size limits (`1–100 MB`), maintenance toggles, and non-PII audit logs.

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
├── .agents/                        # Workspace Graphify rules and update workflow
├── .github/workflows/ci.yml        # Frontend, backend & isolated MySQL migration/restore CI
├── backend/
│   ├── scripts/                    # check-syntax.js, migrations.js, migrations-lib.js, backup-restore.js, purge-deleted-accounts.js
│   ├── src/
│   │   ├── config/                 # MySQL pool, uploads, Cloudinary
│   │   ├── controllers/            # communications/ (incl. milestone.controller), core/ (messages, groups, music, notes, polls, search, story, timeline, user), system/ (incl. adminSupport, authTwoFactor, subscription, support)
│   │   ├── middleware/             # Auth, rate limits, requestLogger, upload validation, error handling
│   │   ├── realtime/               # socket.js, socketAuth, socketEmitters (incl. admin:alerts room), callSignaling.handlers, typing.handlers
│   │   ├── routes/                 # communications/, core/, system/ API domain routers
│   │   ├── services/               # admin/, auth/, contact/, conversations/, notifications/, realtime/, story/, subscriptions/, user/ (incl. accountLifecycle*), linkPreview, mail, push, musicSearch, schemaReadiness
│   │   ├── utils/                  # Validation, logger (structured + PII redaction), callFormatters, groupRoles, networkSafety, searchNormalization, uploadMagicBytes, userDto, adminAccessPolicy, timelineMediaAccess
│   │   ├── app.js & server.js      # Express app, MySQL readiness, milestone/subscription/account-purge schedulers
│   └── tests/                      # Backend unit (accountLifecycle, adminOperations, logger, otpFlows, searchNormalization, subscriptions, logAuditP0*, milestone*), & MySQL integration suites (node --test)
├── database/
│   ├── schema.sql                  # Base MySQL schema
│   └── migrations/                 # Versioned SQL migrations (001–005), contract.json & README.md
├── public/                         # _headers (CSP), _redirects, robots.txt, Favicon
├── src/
│   ├── bg-images/                  # Bundled static auth & background imagery
│   ├── components/
│   │   ├── auth/, chat/ (incl. FloatingChatHeads, MiniChatPopup), contacts/, inbox/, layout/, media/, modals/, notifications/ (incl. MilestoneHighlightsCard)
│   │   ├── profile/, providers/, settings/ (incl. MilestoneSettingsSection), story/, ui/, vault/
│   │   ├── panels/                 # Inbox, Chat, Composer, Detail (detail/, modals/), Contacts, Notifications, PollMessage
│   │   └── views/                  # AppRouter, ChatApp, AdminPage (admin/ incl. AdminSupportTab, AdminResizableTableParts), ProfilePage, SettingsPage
│   ├── features/                   # tutorial/ (tourService, tutorialStore, tourSteps, useAutoTour)
│   ├── hooks/                      # auth/, chat/ (incl. useFloatingChatHeads), media/, story/, ui/ (useResizableColumns), views/, useMusicCatalogSearch
│   ├── lib/e2ee/                   # E2EEEngine, KeyManager, SignalProtocolStore, vault*, secretOutbox/Persistence
│   ├── locales/                    # en.json & vi.json
│   ├── pages/                      # Auth (LoginPage, RegisterPage, VerifyAccountPage, ForgotPasswordPage), GroupJoinLandingPage, HelpSupportPage, legal, errors/
│   ├── services/                   # api/ (incl. chat/ domain modules, milestone APIs), core/ (incl. languageTransition), realtime/, storage/
│   ├── styles/                     # core/ (layered tokens, call-redesign, post-composer-redesign & UI redesigns), story/ & story.css
│   ├── types/ & utils/             # chat.ts domain types, audioTrimmer, detailPanelDrag, floatingChatHeads, localizeServerMessage, messageGrouping, navBadges, notificationFormatters, otpUtils, pollAnalytics, postComposer, postShare, systemMessageFormatters
│   ├── App.tsx, main.tsx, style.css, types.ts & push-service-worker.js
├── tests/                          # i18n, routes, audioTrimmer, detailPanelDrag, floatingChatHeads, localizeServerMessage, messageGrouping, navBadges, notificationFormatters, otpUtils, pollAnalytics, postComposer, postShare, SEO, vault & push tests
├── docker-compose.yml & Dockerfile
└── package.json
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
| `ACCOUNT_PURGE_ENABLED`, `ACCOUNT_PURGE_INTERVAL_MS`, `ACCOUNT_PURGE_BATCH_SIZE` | Automated scheduled account deletion purge loop configuration |
| `LOG_LEVEL`, `LOG_FORMAT`, `DEBUG` | Runtime logging threshold (`debug`\|`info`\|`warn`\|`error`\|`silent`), format (`json`\|`pretty`), and debug flag |

---

## Database Model

- **Identity, Subscriptions & Sessions:** `users` (avatar/cover public IDs, status emoji/expiry, `plan_tier`, `deactivation_reason`, `deletion_scheduled_at`, `deletion_requested_at`, `deletion_reason`, 8 `show_*` privacy flags), `user_sessions`, `account_recovery_challenges`, `user_subscriptions`, `subscription_transactions`, password reset & verification tokens.
- **Social Graph & Timeline:** contacts, friend requests, blocks, nicknames, `user_follows`, `profile_posts`, `profile_post_media`, `profile_post_likes`, `profile_post_comments`, and `profile_post_saves`.
- **Messaging & E2EE:** `conversations` (`direct`, `group`, `support`, `secret` with `theme_color`, `require_join_approval`, `only_admins_can_send`), `conversation_participants`, `messages` (`is_e2ee`, `e2ee_type`, `client_message_id` unique deduplication, composite message indexes), `message_attachments`, `message_polls`/`options`/`votes`, Signal key tables (`e2ee_identity_keys`, `e2ee_signed_prekeys`, `e2ee_one_time_prekeys`), reactions, receipts, pinned messages, hidden entries, and group invites/join requests.
- **Stories, Notes & Notifications:** 24h `stories`, viewers, reactions, close friends, archives, highlights, `user_notes`, paginated `notifications` (with milestone metadata `event_type`, `milestone_year`, `milestone_lead_days`, `milestone_event_date`), `user_milestone_preferences`, `milestone_notification_deliveries` (`UNIQUE KEY` deduplication), and session-bound `push_subscriptions`.
- **Moderation, Support & Audits:** `support_tickets`, `message_reports`, `user_reports`, `admin_audit_logs`, and `admin_platform_settings`.

---

## API and Realtime Layer

| Endpoint / Transport | Scope |
| --- | --- |
| `GET /api/health`, `GET /api/system/status`, `POST /api/support/tickets` | Health check, public maintenance/registration flags, public/auth support tickets |
| `/api/auth`, `/api/subscriptions`, `/api/admin` | Login, OTP verification, OAuth, 2FA, explicit account recovery (`/account/recover`, `/account/recovery-cancel`), session revocation, Free/Plus/Pro subscriptions, admin stats/users/subscriptions/email verification/2FA reset/reports/support tickets/moderation/audit logs |
| `/api/contacts`, `/api/users`, `/api/search` | Friends, suggestions, mutual friends, blocks, nicknames, profiles, avatar/cover uploads, timeline posts/saves/comments, unified search |
| `/api/conversations`, `/api/e2ee`, `/api/link-preview` | Messaging, secret chats, group invites/join requests, role hierarchy, files, polls, Signal key bundles, SSRF-hardened previews |
| `/api/stories`, `/api/notes`, `/api/music`, `/api/notifications`, `/api/push` | 24h Stories, archives, highlights, Messenger Notes, music search & trimmed audio metadata, Notification Center, Social Milestones (`/api/notifications/milestones/*`), VAPID Web Push subscriptions |
| **Socket.IO & WebRTC** | Presence, typing indicators, receipts, reactions, Story/Note/notification broadcasts, `admin:alerts-changed` live admin alerts, forced session logout, and P2P call signaling |

---

## License

This project is distributed under the terms defined in [LICENSE](LICENSE).
