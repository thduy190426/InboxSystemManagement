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

### Tiến trình & Nâng cấp nổi bật gần đây

- **Bảo mật xác thực & Phiên chuẩn Production:** Chuyển sang **Refresh Token dạng HttpOnly cookie xoay vòng (rotating)** kết hợp **Access Token ngắn hạn trong RAM** (`accessToken.service.js`, `refreshCookie.service.js`, migration `014`), bảo toàn deep-link qua `/login`, sao lưu **E2EE Vault mã hóa đa thiết bị** (`e2eeVaultBackup.controller.js`, migration `013`), kiểm tra **magic-bytes & chữ ký nhị phân chống tệp độc hại** cả ở client (`attachmentValidation.ts`) và server (`uploadMagicBytes.js`), siết chặt **CSP** (`deploy/nginx/spa-security-headers.conf`, `public/_headers`), phục vụ media chat/story/timeline có xác thực và chặn SSRF Web Push.
- **Trải nghiệm Chat hiện đại & Hiệu năng 60fps:**
  - **Engine tự động cuộn mượt 60fps/120fps** theo một đường cong `requestAnimationFrame` động duy nhất (`chatAutoScroll.ts`), tự bám chiều cao thực của ảnh/media vừa tải, hủy tức thời khi người dùng cuộn thủ công, và tối ưu `React.memo(MessageItem)` loại bỏ bão re-render khi gửi tin.
  - **Trình xem ảnh toàn màn hình phong cách Messenger** (`GalleryViewer.tsx` + `gallery-viewer.css`) dùng `createPortal` + `<dialog>` native hỗ trợ phóng to/thu nhỏ, kéo pan, xoay ảnh, xem toàn màn hình, dải ảnh thu nhỏ và vuốt chuyển ảnh.
  - **Tách riêng nút tải Ảnh và Đính kèm Tệp** trên `MessageInput`, hỗ trợ nhấn `Enter` gửi nhanh trong `AttachmentPreviewOverlay`, và **modal Báo cáo tin nhắn** (`ReportMessageModal.tsx`) có lý do sẵn/tùy chỉnh + chống báo cáo trùng.
- **Hóa đơn PDF A4 hiện đại & Đính kèm qua Gmail/SMTP:**
  - Trang **Hóa đơn & Giao dịch** (`/billing`, `BillingHistoryPage.tsx`) hỗ trợ tải hóa đơn **PDF A4** chuẩn thương hiệu TDuyyMessage có mã **QR xác thực**, hỗ trợ song ngữ Anh/Việt đầy đủ dấu (`invoicePdf.ts`, `invoicePdfGenerator.ts`).
  - Backend tự động dựng hóa đơn PDF A4 vector bằng `pdfkit` + `dejavu-fonts-ttf` (`invoicePdf.service.js`) và **đính kèm trực tiếp tệp `.pdf` vào email Gmail/SMTP / Resend** mỗi khi người dùng đăng ký, gia hạn hoặc khôi phục gói thành công, kèm lịch nhắc gia hạn tự động (`renewalReminder.service.js`).
- **Mở rộng các trang & Phân hệ mới:** Bổ sung **Bảng tin Newsfeed** (`/feed`, `FeedPage.tsx`), **Lịch sử cuộc gọi** (`/calls`, `CallsHistoryPage.tsx`), **Chi tiết bài viết** (`/post/:id`, `PostDetailPage.tsx`), **Tab Ảnh & Video** trên hồ sơ (`MediaTab.tsx`), **Theo dõi Phiếu hỗ trợ & Phản hồi quản trị** (`/help/tickets`, `SupportTicketsPage.tsx`, migration `015`).
- **Cổng Quản trị viên & Cài đặt nâng cấp toàn diện:**
  - Chuyển cấu hình hệ thống (`AdminSystemConfigPanel.tsx`) và phát thông báo toàn hệ thống (`AdminBroadcastPanel.tsx`) sang thẻ mở **modal `<dialog>` native** với hiệu ứng mượt, validation đầy đủ và hỗ trợ Dark/Light.
  - Bổ sung ngăn kéo **Chi tiết Nhật ký Audit** (`AdminAuditLogDetailDrawer.tsx`), tối ưu bảng người dùng (gỡ cột thừa, badge vai trò hiện đại có icon, hiệu ứng ẩn mượt `AdminUserDrawer`), đồng bộ thời gian thực **badge đỏ cảnh báo Admin** giữa `NavRail` và các tab con (`invalidateAdminStatsCache` + `admin:alerts-synced`).
  - Trang **Cài đặt** (`/settings`) mặc định thu gọn (collapse) các nhóm nhiều mục con kèm cuộn mượt + tự mở rộng khi tìm kiếm; chuẩn hóa `useFocusTrap` dùng chung cho toàn bộ modal/drawer, mốc responsive `767px/768px`, `100dvh` và hoàn thiện i18n Anh/Việt toàn dự án.
- **Nhắn tin & Gọi thoại/Video kiểu Messenger:**
  - Hỗ trợ **Thu hồi với mọi người** (`recalledAt`, placeholder viền nét đứt, không lộ nội dung ở trích dẫn/tìm kiếm/thông báo) và **Gỡ ở phía bạn** (`MessageRemoveModal.tsx`, migration `016`).
  - Chuẩn hóa **giờ phút (`HH:MM`) hiển thị trên kế bên tên người gửi** và **dòng trạng thái (`Sent`/`Delivered`/`Seen`/`Edited`) nằm bên dưới bong bóng tin nhắn** (giống Messenger).
  - **Xem trước trực tiếp tệp văn bản** (`.txt`, `.md`, `.csv`, `.json`, `.log`) trước và sau khi gửi (`TextFilePreviewModal.tsx`), thẻ tệp sạch bấm trực tiếp để xem trước/tải về, nút **Download** tích hợp trong menu `...` (kiểm tra trạng thái lưu trên thiết bị qua `localAttachmentRegistry.ts`), và chặn kéo thả ảnh/tệp sang tab khác (`preventAssetDrag.ts`).
  - Đồng bộ thời gian thực **ghim/bỏ ghim tin nhắn**, **số thành viên & trạng thái hoạt động nhóm**, **3 tab Tệp gần đây** (`DetailPanel`) kèm trang xem tất cả (`/chat/:id/media`, `ConversationMediaPage.tsx`), portal dropdown có khóa cuộn (`ChatFloatingMenu.tsx`), và cải thiện tìm kiếm tin nhắn có điều hướng trước/sau (`messageSearchHighlight.ts`).
  - Cải tiến **gọi thoại/video WebRTC**: phát hiện người đang nói theo thời gian thực (`useActiveSpeakers.ts`), vòng sáng xanh quanh avatar (đã bỏ badge `Speaking`), sửa nhận diện gọi thoại nâng cấp lên video, và sửa responsive + giới hạn kích thước tối thiểu cho cửa sổ **Document Picture-in-Picture**.
- **Hoàn thiện nghiệp vụ cốt lõi (Đợt 1–3) & Bảo mật:** Vá toàn bộ các lỗ hổng phiên/phân quyền/dữ liệu (`phase1CriticalFixes`, `phase2HighFixes`, `phase3OpsAndBilling`, migrations `016–019`); khắc phục cảnh báo nhầm đăng nhập thiết bị mới (`loginAnomaly.service.js`); bổ sung báo cáo bài viết/bình luận/story (`contentReports.controller.js`), xuất CSV (`csvExport.js`), cổng thanh toán (`paymentGateways.service.js`), tùy chỉnh số dòng & ẩn/hiện cột bảng quản trị (`AdminColumnVisibilityMenu.tsx`), và lịch dọn dẹp nội dung tự động (`contentCleanupScheduler.service.js`).
- **Hạ tầng mở rộng & Observability:** Tích hợp **Redis** tùy chọn (`backend/src/config/redis.js`) cho Socket.IO adapter & Rate Limit đa replica, graceful shutdown + health probes, **Zod validation middleware** (`validate.middleware.js`), Telemetry/Sentry hooks (`telemetry.service.js`, `telemetry.ts`), cùng cột `*_folded` có chỉ mục `FULLTEXT` tối ưu tìm kiếm tiếng Việt.
- **Thông báo Broadcast giàu định dạng, Email gia hạn & Hoàn thiện UX Quản trị:**
  - Bổ sung **thông báo toàn hệ thống dạng Markdown hoặc HTML/CSS tùy chỉnh** dưới quyền Owner (migration `020`), làm sạch nội dung an toàn ở cả backend/frontend và hiển thị trong modal preview cách ly CSP (`richNotificationContent.js`, `AnnouncementContentRenderer.tsx`, `AnnouncementPreviewModal.tsx`).
  - Bổ sung **mẫu email kết quả gia hạn / tự động gia hạn** thành công & thất bại (`subscriptionRenewalMailTemplates.js`); nâng cấp bảng **Giao dịch gần đây** (avatar/fallback chữ cái cột Người dùng, nút `Hoàn tiền` dạng pill hổ phách đồng bộ sáng/tối + i18n, sửa độ tương phản Dark Mode cho badge trạng thái), làm mờ khóa chỉ-xem mục **Subscription Plan Catalog** cho vai trò `admin`, sửa phân trang bảng gói đăng ký (tối đa 20 dòng/bảng), đồng bộ viền bo góc pill lọc theo `--primary` và hợp nhất `database/schema.sql` theo migrations `001`–`020`.
- **Xem trước tài liệu văn phòng, Chat kiểu Messenger & Đồng bộ toàn hệ thống:**
  - Bổ sung **xem trước nhanh PDF/DOCX/XLSX/PPTX** trực tiếp trên `ChatPanel` với fallback tải xuống (`DocumentPreviewModal.tsx`, `documentPreview.ts`); tối ưu hiển thị trạng thái đã gửi/đã nhận/đã xem & stack avatar đã xem trong nhóm kiểu Messenger (`messageReceipts.ts`), gom nhóm mốc thời gian tin nhắn/cuộc gọi, ghim đỏ kiểu Messenger và hiển thị in nghiêng cho tin thu hồi/ghim (`Inter` italic).
  - Thiết kế lại toàn màn hình trang **NotFound** (`/404`) và trạng thái **trống cuộc hội thoại**; chặn bão retry `401` của `api/auth/refresh` (`authRefreshLatch.test.ts`), kiểm soát quyền vào `/admin` theo vai trò (`appRoutes.ts`), đồng bộ `document.title` cho mọi mục `NavRail` (`seoMetadata.ts`), xác thực chặt tham số `/chat/:id` (`conversationIdValidation.test.js`), sửa nút **Tải dữ liệu cá nhân (JSON)** và đồng bộ tab trong **Cài đặt → Vô hiệu hóa / Xóa tài khoản**, hoàn thiện i18n cho toàn bộ mẫu thông báo hệ thống/báo cáo/kiểm duyệt (`notificationFormatters.ts`), chuẩn hóa văn bản trạng thái (loại bỏ `!`/`...`/`…`), và **đồng bộ màu nền + bóng đổ avatar mặc định theo `--primary` trên tất cả phân hệ**.

- **Bảo mật Production, CI/CD & Hạ tầng (Đợt rà soát P0/P1):** Siết chặt bắt buộc `ACCESS_TOKEN_SECRET` (>= 32 ký tự) khi chạy production (`accessToken.service.js`, `server.js`), yêu cầu xác thực trước khi đọc body `PUT /api/e2ee/vault-backup`, chuẩn hóa đường dẫn chặn truy cập tĩnh thư mục riêng tư `messages`/`stories`/`story-music` (`app.js`), giới hạn `queueLimit` pool MySQL (`db.js`), dọn tệp tạm story trong `finally`, kiểm tra quyền RBAC xóa tin theo vai trò (`adminReports.controller.js`), khóa toàn bộ endpoint ghi gói/khuyến mãi/coupon/hoàn tiền dưới quyền `requireOwner` (`admin.routes.js`), thêm `Permissions-Policy`/CSP `frame-src blob:` (`public/_headers`, `deploy/nginx/spa-security-headers.conf`), hardening `docker-compose.yml` (bind loopback `127.0.0.1`, `no-new-privileges`, `mem_limit`/`cpus`, log rotation), bật `dependabot.yml` và thêm job **Dependency Audit (`security`)** cùng `test:frontend:all` & `test:migrations` vào GitHub Actions CI.
- **Mạng xã hội nâng cao — Biểu cảm kiểu Facebook, Gắn thẻ (Tag) & Check-in địa điểm:**
  - Thiết kế lại chân bài viết với **nút thả biểu cảm bên trái** và **modal thống kê chi tiết người thả từng loại cảm xúc bên phải** (`PostReactionButton.tsx`, `PostReactionsModal.tsx`, `postReactions.ts`, `postReactionsApi.test.js`), bỏ giữ cố định header trên `/feed` và `/calls`, bấm avatar để mở trực tiếp trang cá nhân, thêm hiệu ứng ẩn/hiện mượt cho `SharePostModal`.
  - Bổ sung **Gắn thẻ bạn bè/người dùng** vào bài viết/media kèm cài đặt quyền riêng tư xét duyệt, ẩn khỏi trang cá nhân hoặc gỡ thẻ, và **Check-in địa điểm** tìm kiếm/gợi ý gần đây có xử lý an toàn secure context & fallback geolocation (migration `022`, `postMeta.controller.js`, `postPlaces.service.js`, `PostTagPickerPanel.tsx`, `PostLocationPickerPanel.tsx`, `postTagsAndLocation.ts`), tinh gọn `PostComposerModal`/`PostEditModal` và thêm script tạo dữ liệu bài viết mẫu (`backend/scripts/seed-mock-posts.js`).
- **Đồng bộ màu hệ thống tập trung & Cải thiện Cài đặt / ChatPanel:**
  - Hợp nhất màu nhấn toàn hệ thống về **một nguồn cấu hình duy nhất** tại **Cài đặt → Cài đặt Ứng dụng** (`systemThemeColor.ts`, `PrivacySettingsSection.tsx`) thay vì đổi màu riêng từng đoạn chat, giúp đồng bộ xuyên suốt Light/Dark mode, `#hashtag`, nút `Export Excel`, icon cuộc gọi, trạng thái trống `Inbox workspace`, khung bong bóng file/video/link, tên người gửi và trạng thái `Seen` trên `ChatPanel` (`custom-theme-sync.css`).
  - Bổ sung **thu gọn / mở rộng (collapse/expand)** cho **Người dùng đã chặn** (`PrivacySettingsSection.tsx`) và **Chuyển đổi tài khoản** (`SessionsSettingsSection.tsx`), đồng bộ màu icon thẻ `Profile Display` / `Blocked Users`, và thêm migration `021` (`source_provider` cho `user_subscriptions`).
- **Tối ưu hiệu năng Production (Giai đoạn 1–3), reCAPTCHA v2 & Chia nhỏ i18n:**
  - Tách `src/locales/{en,vi}.json` thành các namespace nạp theo route (`src/locales/{en,vi}/*.json`), gỡ phụ thuộc nặng không dùng (`@mediapipe/tasks-vision`), tối ưu Docker/Nginx (`keepalive`, `gzip_static`, `open_file_cache`), cache header hợp lý trên `public/_headers`, worker băm mật khẩu (`passwordHash.js`), chỉ mục hiệu năng MySQL (migration `023`), tối ưu signaling cuộc gọi (`callSignalingPerf.test.js`), Web Vitals telemetry (`webVitalsTelemetry.test.ts`), và tích hợp đầy đủ luồng **reCAPTCHA v2** (`AuthRecaptchaField.tsx`, `recaptchaConfig.ts`, `recaptchaFlow.test.js`).
- **Trình xem album nhiều ảnh/video & Tương tác từng media:**
  - Thêm lưới xem trước `+N`, trình xem album/toàn màn hình responsive (`PostMediaAlbumView.tsx`, `PostMediaInteractionPanel.tsx`, `PostMediaReportModal.tsx`, `post-media-viewer.css`), API thả cảm xúc/bình luận/báo cáo cho từng ảnh/video (`postMediaInteraction.controller.js`, migration `024`), cùng hiệu ứng mở/đóng mượt cho `GalleryViewer`, `AttachmentPreviewOverlay` và `PostMediaLightbox`.
- **Hoàn thiện tính năng Phase 1 Quick Wins & Phase 2 Public/SaaS Billing (Migration `025`):**
  - Bổ sung UI báo cáo bài viết/bình luận/Story (`ContentReportModal.tsx`), đổi email OTP & hủy liên kết OAuth (`AccountSecurityExtrasSection.tsx`), giới hạn/thu hồi link mời & danh sách cấm nhóm (`GroupInviteAndBansModal.tsx`), quản lý **Mã giảm giá (Coupons)** với modal chuẩn hệ thống & validate live (`AdminCouponsSection.tsx`, `couponValidation.ts`), `@mention` trên Story, và sửa bộ lọc/xử phạt báo cáo nội dung (`contentReports.controller.js`).
  - Thêm **6 trang công khai & pháp lý mới** (`LandingPage`, `PricingPage`, `StatusPage`, `BanAppealPage`, `CookiePolicyPage`, `CommunityGuidelinesPage`), hồ sơ **xuất hóa đơn VAT** trên PDF A4 có validate live (`BillingExtrasSection.tsx`, `vatBillingValidation.ts`), lên lịch đổi gói/hủy gói kèm khảo sát, Stripe recurring/Billing Portal hooks, và nạp trực tiếp `search-redesign.css` trong `GlobalSearchBar`.
- **Chuẩn hóa UI/UX Quản trị, Hỗ trợ, Cài đặt, Contacts & Nhóm:**
  - Đồng bộ CSS/icon/nút sao chép/bubble hội thoại/validate cho phiếu hỗ trợ trên cả `AdminSupportTab`, `/support/tickets`, `/help` và `/appeal` (`support-tickets.css`, `SupportTicketParts.tsx`, `supportTicketValidation.ts`), bỏ lặp nội dung tin nhắn đầu tiên phía trên thread.
  - Sửa preview Story dạng JSON v2 thành nội dung/chip nhạc dễ đọc và thay dropdown thời hạn xử phạt bằng `AdminSelect` (`AdminReportsSection.tsx`); bổ sung **Đổi địa chỉ Email** & **Tài khoản liên kết** vào thanh nav trái trang Cài đặt kèm `ResizeObserver` & tự cuộn dọc; đổi lưới Contacts `.cp-cards-grid` sang `auto-fit`; chỉnh nền đặc cho modal **Tạo nhóm mới** (`CreateGroupModal.tsx`); kèm 3 script dữ liệu mẫu (`seed-mock-gallery-posts.js`, `seed-mock-support-tickets.js`, `seed-mock-reports.js`).
- **Hiệu năng mượt mà, Trình phát Video tùy chỉnh, Cuộn vô hạn Keyset & Đồng bộ i18n (Đợt mới nhất):**
  - **Loại bỏ giật/lag toàn app & Phím tắt modal thống nhất:** Gỡ toàn bộ `backdrop-filter` trên các modal/overlay/header/bong bóng chat, tối ưu `modalScrollLock.ts` / `useFocusTrap.ts`, bổ sung phím `Enter` (xác nhận) / `Esc` (đóng) thống nhất (`modalKeyboard.ts`, `modalKeyboard.test.ts`), và lazy-mount các modal trong `PostCard.tsx` (`PostCommentsModal.tsx`).
  - **Public, Help, Auth & Profile polish:** Sửa cuộn/responsive/Dark Mode cho `LandingPage`, `PricingPage`, `StatusPage`, `HelpSupportPage` và `SupportTicketsPage` (`help-redesign.css`, `public-pages.css`); giới hạn trang/link `/status` chỉ cho `admin`/`owner`; sửa vị trí cụm nút Sáng/Tối & ngôn ngữ trên trang đăng nhập/đăng ký, thêm icon `RotateCcw` cho nút đổi tài khoản nhanh; ẩn QR code & Story Highlights khi xem hồ sơ người khác (`ProfileHeader.tsx`, `ProfilePage.tsx`).
  - **ChatPanel & WebRTC Call UX:** Cho phép **"Xoá ở phía tôi & Báo cáo"** (tối đa 1 lần/người/cuộc gọi) cho tin nhắn tóm tắt cuộc gọi (`callFormatters.js`, `messageActions.controller.js`, `MessageItem.tsx`, `ReportMessageModal.tsx`); đổi nhãn ngày trong chat thường & nhóm sang `dd/mm/yyyy` (`messageDateFormatters.ts`); khắc phục lỗi mở hội thoại bị khựng giữa chừng bằng `key={activeConversation.id}` trên `<Virtuoso>`, `pendingInitialScrollConvRef`, `ResizeObserver` theo dõi toàn bộ `virtuoso-item-list` và `loading="eager"` cho ảnh chat (`ChatPanel.tsx`, `useChatPanelController.tsx`, `AttachmentRenderer.tsx`).
  - **Feed Cuộn vô hạn Keyset & Trình xem Video tùy chỉnh:** Ẩn hiển thị thanh cuộn dọc trên `/feed`, chuyển phân trang `/users/feed` sang **keyset cursor** ổn định (`encodeFeedCursor`/`decodeFeedCursor`, bỏ `COUNT(*)` trên trang cuộn sau, `mergeUniqueFeedItems`), tối ưu skeleton/retry/end-of-feed trên `Virtuoso` (`FeedPage.tsx`); sửa màu nền tối cho input bình luận & viền trên `PostMediaLightbox` (`post-media-viewer.css`), bổ sung **trình phát video tùy chỉnh** (`PostVideoPlayer.tsx`, `videoPlayer.ts`, `videoPlayer.test.ts`: phát/dừng, tua ±5s, thanh kéo scrub hỗ trợ WebM duration `Infinity`, âm lượng/mute lưu `localStorage`, toàn màn hình), đồng bộ 100% i18n VI/EN cho ảnh ↔ video & nút tương tác, và thêm script tạo dữ liệu video mẫu (`backend/scripts/seed-mock-video-posts.js`).
  - **Quản trị báo cáo 5 mục/trang & Chi tiết xử lý báo cáo đa ngôn ngữ:** Giới hạn hiển thị **5 báo cáo/trang** cho cả 3 tab (`Message`, `User`, `Content Reports`) kèm tự cuộn lên đầu khu vực và clamp `page` an toàn (`AdminReportsSection.tsx`); bổ sung `formatReporterResolutionSuffix` trên backend (`contentReports.controller.js`, `adminReports.controller.js`) và nâng cấp `AnnouncementPreviewModal.tsx` + `notificationFormatters.ts` để hiển thị **trạng thái, biện pháp xử lý cụ thể, thời hạn và ghi chú quản trị** bằng song ngữ VI/EN (hỗ trợ cả thông báo cũ).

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

## Core Highlights & Recent Progress

- **Production Security & Rotating Auth Sessions:** Short-lived in-memory access tokens paired with rotating **HttpOnly refresh cookies** (`accessToken.service.js`, `refreshCookie.service.js`, migration `014`), login deep-link preservation, multi-device **E2EE Vault encrypted backup** (`e2eeVaultBackup.controller.js`, migration `013`), strict **dual-layer magic-byte & extension upload security** (`attachmentValidation.ts`, `uploadMagicBytes.js`), hardened CSP headers (`deploy/nginx/spa-security-headers.conf`, `public/_headers`), authenticated chat/story/timeline media delivery, and SSRF-hardened Web Push & link previews.
- **60fps Smooth Auto-Scroll, Fullscreen Gallery & Rich Chat Experience:**
  - Single-curve **60fps/120fps `requestAnimationFrame` dynamic-target smooth glide** (`chatAutoScroll.ts`) that adapts seamlessly as tall images/media decode and cancels immediately on manual wheel/touch/pointer intent, paired with strict `React.memo(MessageItem)` prop stabilization to eliminate scroll-start re-render storms.
  - **Messenger-style Fullscreen Gallery Viewer** (`GalleryViewer.tsx`, `gallery-viewer.css`) rendered via `createPortal` + native `<dialog>` with zoom, pan, rotate, fullscreen toggle, filmstrip thumbnails, and swipe gestures.
  - Split **Attach Image** vs **Attach File** controls in `MessageInput`, capture-phase `Enter`-to-send inside `AttachmentPreviewOverlay`, and a validated **Message Report Modal** (`ReportMessageModal.tsx`) supporting preset or custom reasons with duplicate-report protection.
- **Branded A4 PDF Invoices & Automated Gmail/SMTP Attachments:**
  - Dedicated **Billing & Invoices** page (`/billing`, `BillingHistoryPage.tsx`) generating print-ready **A4 PDF receipts** (`invoicePdf.ts`, `invoicePdfGenerator.ts`) with full Vietnamese/English localization, plan/status badges, discount breakdown, and QR verification code.
  - Backend **PDFKit + DejaVu Unicode** vector invoice generator (`invoicePdf.service.js`) automatically attaches `TDuyyMessage-Invoice-<YYYYMMDD>-<id>.pdf` to outgoing **Gmail/SMTP (`nodemailer`) & Resend** confirmation emails on checkout, renewal, and resume, backed by automated 2-day renewal reminders (`renewalReminder.service.js`).
- **Expanded Social & Workspace Modules:** Added dedicated **Newsfeed** (`/feed`, `FeedPage.tsx`), **Call History** (`/calls`, `CallsHistoryPage.tsx`), **Post Detail** (`/post/:id`, `PostDetailPage.tsx`), profile **Photos & Videos Tab** (`MediaTab.tsx`), and **Support Tickets Tracker** with admin replies (`/help/tickets`, `SupportTicketsPage.tsx`, migration `015`).
- **Modernized Admin Portal, Settings & Accessibility:**
  - Refactored system configuration (`AdminSystemConfigPanel.tsx`) and system broadcast (`AdminBroadcastPanel.tsx`) into clean launcher cards opening animated native `<dialog>` modals with full validation and dark/light theme parity.
  - Added **Audit Log Detail Drawer** (`AdminAuditLogDetailDrawer.tsx`), streamlined Users table with modern role-icon pills and smooth drawer exit transitions (`AdminUserDrawer.tsx`), and real-time synchronized red alert counts between `NavRail` and Admin sub-tabs (`invalidateAdminStatsCache`, `admin:alerts-synced`).
  - Collapsible multi-item Settings cards with smooth scroll + auto-expand on search, shared `useFocusTrap` across all modals/drawers, standardized `767px/768px` responsive breakpoints + `100dvh`, and comprehensive EN/VI i18n coverage.
- **Messenger-Style Chat, Realtime Sync & WebRTC Call Upgrades:**
  - **Unsend for Everyone & Remove for You** (`recalledAt`, dashed placeholder, redacted across quotes/search/notifications, `MessageRemoveModal.tsx`, migration `016`).
  - **External header timestamps (`HH:MM` beside sender name)** and **external status lines below message bubbles** (`Sent`/`Delivered`/`Seen`/`Edited`), plus clean clickable file cards with **in-chat text/Markdown/CSV/JSON/LOG preview** (`TextFilePreviewModal.tsx`), dropdown `Download` backed by per-device tracking (`localAttachmentRegistry.ts`), and asset drag-out blocking (`preventAssetDrag.ts`).
  - Realtime sync for **pinned/unpinned messages**, **group member & active counts**, **DetailPanel 3-tab media/files/links** with a dedicated **View All Media page** (`/chat/:id/media`, `ConversationMediaPage.tsx`), portal floating menus with scroll lock (`ChatFloatingMenu.tsx`), and live message search with prev/next navigation (`messageSearchHighlight.ts`).
  - Upgraded **WebRTC calls**: real-time active speaker ring detection (`useActiveSpeakers.ts`, avatar glow without `Speaking` pill), accurate voice-to-video upgrade logging, and responsive **Document Picture-in-Picture** min-size enforcement & container-query layouts.
- **Core Business Hardening (Phases 1–3) & Security:** Resolved critical auth/session/RBAC gaps (`phase1CriticalFixes`, `phase2HighFixes`, `phase3OpsAndBilling`, migrations `016–019`), eliminated same-device/IP false-positive login anomaly alerts (`loginAnomaly.service.js`), added content reports (`contentReports.controller.js`) & CSV exports (`csvExport.js`), wired payment gateway flows (`paymentGateways.service.js`), added Admin table pagination & column visibility toggles (`AdminColumnVisibilityMenu.tsx`), and added automated content cleanup scheduling (`contentCleanupScheduler.service.js`).
- **Horizontal Scaling & Production Infrastructure:** Optional **Redis** integration (`backend/src/config/redis.js`) for multi-replica Socket.IO adapter and rate limiting, graceful shutdown + liveness/readiness probes, **Zod request validation** (`validate.middleware.js`), Sentry/OTel telemetry hooks (`telemetry.service.js`, `telemetry.ts`), and `*_folded` `FULLTEXT` search indexes.
- **Rich System Broadcasts, Renewal Outcome Emails & Admin Billing UX:**
  - Owner-authored **Markdown & sanitized custom HTML/CSS announcements** (migration `020`, `richNotificationContent.js`, `AnnouncementContentRenderer.tsx`, `AnnouncementPreviewModal.tsx`) rendered inside a strict CSP sandboxed iframe preview.
  - Added **subscription renewal & auto-renewal outcome email templates** (`subscriptionRenewalMailTemplates.js`); upgraded **Admin Recent Transactions** (user avatars/initials fallback, amber `Refund` pill with i18n and dark-mode contrast fixes for status pills), added **Owner-only dimming & view-only banner** on Subscription Plan Catalog, capped admin table pagination at 20 rows, fixed dynamic `--primary` border color on active filter pills, and consolidated `database/schema.sql` across migrations `001`–`020`.
- **Office Document Preview, Messenger Polish & System-Wide Consistency:**
  - Added zero-dependency **in-chat quick preview for `PDF`, `DOCX`, `XLSX`, `PPTX`** with download fallback (`DocumentPreviewModal.tsx`, `documentPreview.ts`); added **Messenger-style receipt frontier & group seen avatar stack** (`messageReceipts.ts`), cleaner message/call timestamp grouping, red pinned-message pushpin indicators, and italic styling for recalled & pin/unpin notices (`Inter` italic axis).
  - Redesigned fullscreen **`NotFoundPage`** and **empty chat state**; added refresh-token 401 cooldown latch (`authRefreshLatch.test.ts`), role-guarded `/admin` routing (`appRoutes.ts`), synchronized `document.title` for all `NavRail` routes (`seoMetadata.ts`), strict `/chat/:id` validation (`conversationIdValidation.test.js`), fixed Settings JSON personal data export & Danger Zone tab sync, localized all system/report/moderation/note-reply/closed-ticket notifications (`notificationFormatters.ts`), normalized status copy (removing `!`/`...`/`…`), and **unified fallback user avatar colors & glows with `--primary` across every module**.
- **Production Security Audit Hardening (P0/P1), Docker & CI Gates:**
  - Enforced `ACCESS_TOKEN_SECRET` (>= 32 chars) in production (`accessToken.service.js`, `server.js`), required `authenticate` before body parsing on `PUT /api/e2ee/vault-backup`, normalized static upload path blocking for private dirs (`messages`, `stories`, `story-music`) in `app.js`, bounded MySQL pool `queueLimit` (`db.js`), cleaned up temporary story upload files in `finally`, enforced role checks on moderation message deletion (`adminReports.controller.js`), locked admin subscription/promo/coupon/refund mutations to `requireOwner` (`admin.routes.js`), hardened CSP `frame-src blob:` (`public/_headers`, `deploy/nginx/spa-security-headers.conf`), hardened `docker-compose.yml` (loopback port binding, `no-new-privileges`, resource limits, log rotation), added `.github/dependabot.yml`, and expanded CI with `security` (`npm audit`), `test:frontend:all`, and `test:migrations`.
- **Social Feed Upgrades — Facebook-Style Reactions, Post Tagging & Check-Ins:**
  - Redesigned post footer with **left reaction trigger** and **right reaction breakdown modal** (`PostReactionButton.tsx`, `PostReactionsModal.tsx`, `postReactions.ts`, `postReactionsApi.test.js`), switched `/feed` and `/calls` headers to non-sticky scrolling, wired avatar clicks directly to profiles, and added smooth transitions to `SharePostModal`.
  - Added **friend/user tagging** on posts/media with tag review/hide/remove privacy controls and **place check-ins** with search & secure-context-aware nearby geolocation fallback (migration `022`, `postMeta.controller.js`, `postPlaces.service.js`, `PostTagPickerPanel.tsx`, `PostLocationPickerPanel.tsx`, `postTagsAndLocation.ts`), streamlined `PostComposerModal`/`PostEditModal`, and added `backend/scripts/seed-mock-posts.js` for local feed testing.
- **Unified Global System Theme Color & Settings/ChatPanel Polish:**
  - Consolidated system accent color to a **single source of truth** under **Settings → App Settings** (`systemThemeColor.ts`, `PrivacySettingsSection.tsx`), removing per-conversation overrides so Light/Dark mode, `#hashtag` pills, `Export Excel`, call icons, empty `Inbox workspace`, outgoing file/video/link bubbles, sender names, and `Seen` status stay consistently synced (`custom-theme-sync.css`, `ChatApp.tsx`, `ChatPanel.tsx`).
  - Added **collapsible** headers for **Blocked Users** (`PrivacySettingsSection.tsx`) and **Switch Account** (`SessionsSettingsSection.tsx`), synced `Profile Display` / `Blocked Users` card icon colors, and added migration `021` (`source_provider` on `user_subscriptions`).
- **Production Performance (Phases 1–3), reCAPTCHA v2 & Split i18n Namespaces:**
  - Split monolithic `src/locales/{en,vi}.json` into lazy-loaded route namespaces (`src/locales/{en,vi}/*.json`), dropped unused `@mediapipe/tasks-vision`, tuned Docker/Nginx (`keepalive`, `gzip_static`, `open_file_cache`), optimized `public/_headers` caching, added `passwordHash.js` helper, performance indexes (migration `023`), Web Vitals telemetry (`webVitalsTelemetry.test.ts`), call signaling perf optimizations (`callSignalingPerf.test.js`), and full **reCAPTCHA v2** auth flows (`AuthRecaptchaField.tsx`, `recaptchaConfig.ts`, `recaptchaFlow.test.js`).
- **Multi-Media Post Album Viewer & Per-Media Interactions:**
  - Added `+N` feed grids, responsive album/fullscreen viewer (`PostMediaAlbumView.tsx`, `PostMediaInteractionPanel.tsx`, `PostMediaReportModal.tsx`, `post-media-viewer.css`), per-media reactions/comments/reports API (`postMediaInteraction.controller.js`, migration `024`), and smooth open/exit animations across `GalleryViewer`, `AttachmentPreviewOverlay`, and `PostMediaLightbox`.
- **Phase 1 Quick Wins & Phase 2 Public/SaaS Billing (Migration `025`):**
  - Added Content Reporting UI (`ContentReportModal.tsx`), Settings OTP email change & OAuth unlink (`AccountSecurityExtrasSection.tsx`), Group invite limits/expiry/revoke & bans modal (`GroupInviteAndBansModal.tsx`), Admin **Coupons** CRUD modal with live validation (`AdminCouponsSection.tsx`, `couponValidation.ts`), Story `@mention` support, and content report filters/penalty controls.
  - Added **6 public/legal pages** (`LandingPage`, `PricingPage`, `StatusPage`, `BanAppealPage`, `CookiePolicyPage`, `CommunityGuidelinesPage`), **VAT billing profile** with live validation & A4 PDF rendering (`BillingExtrasSection.tsx`, `vatBillingValidation.ts`), plan downgrade/cycle-switch scheduling, cancel surveys, Stripe recurring/Billing Portal hooks, and direct `search-redesign.css` loading in `GlobalSearchBar`.
- **Support Tickets, Moderation, Settings Navigation & UI Fixes:**
  - Unified ticket code badges, copy buttons, thread bubbles, icons, and inline validation across `AdminSupportTab`, `/support/tickets`, `/help`, and `/appeal` (`support-tickets.css`, `SupportTicketParts.tsx`, `supportTicketValidation.ts`), eliminating duplicate body text above threads.
  - Decoded Story v2 JSON previews into readable text/music chips and replaced the native duration `<select>` with `AdminSelect` (`AdminReportsSection.tsx`); added **Change email** and **Linked accounts** to the Settings left rail with `ResizeObserver` & vertical auto-scroll; switched Contacts `.cp-cards-grid` to `auto-fit`; made the **Create Group** modal opaque (`CreateGroupModal.tsx`); and added deterministic mock seed scripts (`seed-mock-gallery-posts.js`, `seed-mock-support-tickets.js`, `seed-mock-reports.js`).
- **Smooth Performance, Custom Video Player, Keyset Feed Infinite Scroll & i18n Polish:**
  - **60fps Overlay/Modal Performance & Unified Keyboard UX:** Removed expensive `backdrop-filter` passes across modals/overlays/headers/chat bubbles, streamlined `modalScrollLock.ts` / `useFocusTrap.ts`, added consistent `Enter` (confirm) / `Esc` (close) support across all modals (`modalKeyboard.ts`, `modalKeyboard.test.ts`), and lazy-mounted `PostCard` modals (`PostCommentsModal.tsx`).
  - **Public, Help, Auth & Profile Polish:** Fixed scroll, responsive breakpoints, and Light/Dark themes across `LandingPage`, `PricingPage`, `StatusPage`, `HelpSupportPage`, and `SupportTicketsPage` (`help-redesign.css`, `public-pages.css`); restricted `/status` navigation and route access to `admin`/`owner`; fixed auth top-right switcher positioning, added `RotateCcw` icon on quick-switch account button; and hid QR code and Story Highlights when viewing other users' profiles (`ProfileHeader.tsx`, `ProfilePage.tsx`).
  - **ChatPanel & Call Message Upgrades:** Enabled **"Delete for me & Report"** (enforced once per user per call) on call summary cards (`callFormatters.js`, `messageActions.controller.js`, `MessageItem.tsx`, `ReportMessageModal.tsx`); unified chat date dividers to `dd/mm/yyyy` (`messageDateFormatters.ts`); and eliminated mid-scroll stalls when opening conversations via `key={activeConversation.id}` on `<Virtuoso>`, `pendingInitialScrollConvRef`, full `virtuoso-item-list` `ResizeObserver`, and eager decoding for virtualized chat images (`ChatPanel.tsx`, `useChatPanelController.tsx`, `AttachmentRenderer.tsx`).
  - **Keyset Infinite Feed Scroll & Custom Video Player:** Hid the visible vertical scrollbar on `/feed`, upgraded `/users/feed` to **keyset cursor pagination** (`encodeFeedCursor`/`decodeFeedCursor`, skipping `COUNT(*)` on cursor pages, `mergeUniqueFeedItems`), added smooth skeleton/retry/end-of-feed footers in `Virtuoso` (`FeedPage.tsx`); fixed dark-mode comment input & border tokens in `PostMediaLightbox` (`post-media-viewer.css`), added a custom **`PostVideoPlayer`** (`PostVideoPlayer.tsx`, `videoPlayer.ts`, `videoPlayer.test.ts`: play/pause, ±5s skip, pointer scrubbing with WebM `Infinity` duration probing, persistent volume/mute slider, fullscreen, auto-hide controls), localized all video/interaction labels in EN/VI, and added `backend/scripts/seed-mock-video-posts.js`.
  - **5-per-Page Admin Reports & Localized Resolution Details:** Capped all three moderation tabs (`Message`, `User`, `Content Reports`) at **5 reports/page** with smooth scroll-to-top and out-of-range page clamping (`AdminReportsSection.tsx`); added `formatReporterResolutionSuffix` (`contentReports.controller.js`, `adminReports.controller.js`) and upgraded `AnnouncementPreviewModal.tsx` + `notificationFormatters.ts` to render structured, localized **status, enforcement action, expiry, and admin notes** (including legacy notifications).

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
