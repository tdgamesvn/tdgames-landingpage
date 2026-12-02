# Ứng viên tự xác nhận / từ chối offer qua link — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mail offer có link riêng → trang `/offer/<mã>` có 2 nút Xác nhận / Từ chối → `/hr` đổi kết quả offer ngay, kéo theo đúng hệ quả như HR đổi tay.

**Architecture:** Mail offer do HR soạn ở trình duyệt rồi gửi nguyên văn lên server (`POST /api/hr/applications/[id]/emails`, body `text`), nên bản nháp chứa **chỗ giữ link** cố định; server lúc gửi sinh mã, lưu hash vào bảng `offer_links`, thay chỗ giữ bằng link thật. Trang công khai + API công khai đọc/ghi qua service client; đổi kết quả dùng chung một hàm với PATCH của HR.

**Tech Stack:** Next.js 16 App Router, TypeScript, Supabase service client, `node --test` (Node 26 chạy .ts thẳng).

**Spec:** `docs/superpowers/specs/2026-12-02-hr-offer-self-confirm-design.md`

## Global Constraints

- Mở link (GET) **không bao giờ** đổi kết quả; chỉ POST từ nút trên trang (sau hộp hỏi lại) mới đổi.
- Mã: 32 byte ngẫu nhiên base64url; DB chỉ lưu SHA-256 hex; định dạng hợp lệ `^[A-Za-z0-9_-]{40,64}$`.
- Trang/API công khai không trả lương, email, SĐT của ứng viên.
- Chỗ giữ link trong bản nháp: chuỗi chính xác `https://tdgamestudio.com/offer/…` (ký tự `…` U+2026). Link thật: `https://tdgamestudio.com/offer/<mã>`.
- Kết quả chỉ đổi khi `applications.offer_status = 'pending'` và mã chưa dùng, chưa huỷ, chưa hết hạn (hết hạn = sau 23:59:59 giờ VN của `expires_on`).
- Không tự gửi mail "Xác nhận từ chối offer".
- Người làm ghi trên hồ sơ: `"Ứng viên (qua link)"`.

## Review Focus

1. **Máy quét link mở trang trước ứng viên** → không đổi gì (GET thuần đọc) → test GET không ghi DB ở Task 4.
2. **Bấm 2 lần / 2 tab cùng lúc** → đúng 1 lần đổi kết quả + 1 comment + 1 thông báo → test cập nhật có điều kiện ở Task 4.
3. **HR đã tự đổi kết quả rồi ứng viên mới bấm** → "Link không còn hiệu lực", kết quả HR giữ nguyên → test ở Task 4.
4. **HR xoá dòng chứa link trong lúc soạn mail / gửi bằng mẫu cũ** → mail vẫn gửi, response báo cảnh báo "Mail không có link xác nhận", không tạo mã → test `injectOfferLink` Task 1 + route Task 2.
5. **Ngày bắt đầu là thứ Hai / hạn mặc định** → hạn không trùng ngày đi làm (rơi vào ngày làm việc trước đó) → test `resolveConfirmBy` Task 1.

---

### Task 1: Lib thuần `offer-link.ts` + sửa hạn xác nhận mặc định

**Files:**
- Create: `src/lib/offer-link.ts`, Test: `src/lib/offer-link.test.ts`
- Modify: `src/lib/offer-letter.ts:485-495` (`resolveConfirmBy`), `:445` (kiểm hạn), Test: `src/lib/offer-letter.test.ts`

**Interfaces — Produces:**
- `OFFER_LINK_PLACEHOLDER = "https://tdgamestudio.com/offer/…"`
- `offerLinkUrl(token: string): string`
- `newOfferToken(): string` (crypto.getRandomValues 32 byte → base64url, không `=`)
- `hashOfferToken(token: string): Promise<string>` (SHA-256 hex, `crypto.subtle`)
- `isValidOfferToken(token: string): boolean`
- `injectOfferLink(text: string, token: string): { text: string; injected: boolean }` (thay MỌI lần xuất hiện của placeholder)
- `type OfferLinkRow = { expires_on: string; revoked_at: string | null; used_at: string | null; choice: "accepted" | "declined" | null }`
- `offerLinkState(link: OfferLinkRow, offerStatus: string | null, todayVn: string): "open" | "answered" | "closed"` — `answered` khi `used_at` có; `closed` khi huỷ, `todayVn > expires_on`, hoặc `offerStatus !== "pending"`; còn lại `open`.

- [ ] **Step 1: Test thất bại**: token mới khớp regex, 2 lần khác nhau; hash 64 ký tự hex, ổn định; `isValidOfferToken("abc")` false; `injectOfferLink` thay 2 chỗ → `injected:true`, không có chỗ → nguyên văn + `false`; `offerLinkState`: chưa dùng + pending + hôm nay = hạn → `open`; hôm nay > hạn → `closed`; `used_at` có → `answered` (kể cả quá hạn); `offerStatus:"accepted"` chưa dùng → `closed`; `revoked_at` → `closed`.
- [ ] **Step 2: Test thất bại cho hạn**: `resolveConfirmBy("", 2026-11-30 (T2), "2026-12-03")` → `"2026-12-02"`; start thứ Hai `2026-12-07`, hôm nay `2026-12-03` (T5) → `"2026-12-04"` (T6, ngày làm việc trước); start hôm nay hoặc mai → không nhỏ hơn hôm nay; `validateOfferLetter` với `confirmBy === startDate` → lỗi "Hạn xác nhận phải trước ngày bắt đầu làm việc".
- [ ] **Step 3:** `node --test src/lib/offer-link.test.ts src/lib/offer-letter.test.ts` → FAIL.
- [ ] **Step 4:** Cài. `resolveConfirmBy`: trần = ngày làm việc trước `startDate` (dùng `prevWorkingDay` từ `src/lib/hr-onboarding.ts` hoặc chuyển hàm đó sang `offer-letter.ts` rồi re-export — tránh import vòng); nếu trần < hôm nay → hôm nay. Câu lỗi kiểm hạn đổi thành "Hạn xác nhận phải trước ngày bắt đầu làm việc" và điều kiện `>=`.
- [ ] **Step 5:** PASS (cả bộ `src/lib/*.test.ts` còn xanh). Commit `feat(hr): lib link xác nhận offer + hạn mặc định trước ngày đi làm`.

### Task 2: Bảng `offer_links`, store, mẫu mail, gắn link khi gửi

**Files:**
- Create: `supabase/migrations/20261202100000_offer_links.sql`, `src/lib/offer-link-store.ts`
- Modify: `src/lib/hr-email-templates.ts` (`KIND_VARS.offer`, `VAR_HELP`, `DEFAULT_TEMPLATES.offer`, `templateVars`), `src/app/api/hr/applications/[id]/emails/route.ts` (nhánh `kind === "offer"`)
- Test: `src/lib/hr-email-templates.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - Bảng như spec §Thiết kế 1 (`token_hash text primary key, application_id uuid not null references applications(id) on delete cascade, expires_on date not null, created_at timestamptz default now(), revoked_at timestamptz, used_at timestamptz, choice text check (choice in ('accepted','declined')), reason text, ip text, user_agent text`), index `(application_id)`, RLS bật, không policy.
  - `createOfferLink(appId: string, expiresOn: string): Promise<string>` → trả mã thô; huỷ (`revoked_at = now()`) mọi mã chưa dùng của hồ sơ trước khi chèn.
  - `findOfferLink(token: string): Promise<(OfferLinkRow & { token_hash: string; application_id: string }) | null>`
  - `revokeOfferLink(tokenHash: string): Promise<void>` (dùng khi gửi mail lỗi)
  - Biến mẫu `link_xac_nhan` (kind `offer`), `templateVars` luôn trả `OFFER_LINK_PLACEHOLDER` cho biến này; `VAR_HELP.link_xac_nhan = "Link ứng viên bấm Xác nhận / Từ chối (hệ thống điền mã thật lúc gửi)"`.
  - Câu mặc định mới trong `DEFAULT_TEMPLATES.offer` (thay đúng đoạn "Bạn vui lòng trả lời email này…"): `"Bạn vui lòng xác nhận nhận việc hoặc từ chối trước {han_xac_nhan} tại: {link_xac_nhan}\nNếu có câu hỏi về công việc, vị trí hay chế độ, bạn liên hệ:\n{nguoi_lien_he}"`.
  - Response gửi mail offer thêm `offer_link: { created: boolean; warning: string | null }` — `warning = "Mail không có link xác nhận (đã xoá dòng link hoặc dùng mẫu cũ) — ứng viên sẽ trả lời bằng email như trước"` khi không có chỗ giữ.

- [ ] **Step 1: Test thất bại**: `validateTemplate("offer", DEFAULT…)` null; `renderTemplate(DEFAULT.offer, templateVars(SAMPLE_DRAFT_INPUT("offer")))` chứa `OFFER_LINK_PLACEHOLDER` và không chứa "trả lời email này"; mẫu cũ (không có biến) vẫn hợp lệ.
- [ ] **Step 2:** FAIL → cài template → PASS.
- [ ] **Step 3:** Migration + store. Route gửi mail offer: trước khi gửi, nếu text chứa placeholder → `expiresOn = resolveConfirmBy(data.confirmBy, now, data.startDate).date` (cùng giá trị điền vào mail) → `createOfferLink` → `injectOfferLink`; gửi lỗi → `revokeOfferLink`. Bản lưu `candidate_emails.body_text` chứa link thật (HR xem lại được). Không có placeholder → không tạo mã, kèm warning. Áp dụng cả chế độ test.
- [ ] **Step 4:** `npx tsc --noEmit`, `npm run lint` (file đụng) sạch. Migration chỉ có CREATE → áp bằng MCP `apply_migration` (không có DROP).
- [ ] **Step 5:** Commit `feat(hr): mã link xác nhận offer + gắn vào mail offer`.

### Task 3: Hàm đổi kết quả offer dùng chung + thông báo

**Files:**
- Create: `src/lib/offer-status-apply.ts`
- Modify: `src/app/api/hr/applications/[id]/route.ts` (khối `offer_status` + hoa hồng, dòng ~126-138 và ~188-203), `src/lib/hr-notify-recipients.ts` + `src/lib/hr-notify.ts` (event mới), `src/lib/hr-push-payload.ts` nếu push cần payload riêng
- Test: `src/lib/hr-notify-recipients.test.ts`

**Interfaces — Produces:**
- `applyOfferSideEffects(appId: string, oldStatus: string | null, newStatus: string | null): Promise<void>` — đúng logic hoa hồng hiện có (`offerTransition` → `syncApplicationPayouts` / huỷ khoản), lỗi chỉ log; PATCH gọi hàm này thay khối cũ (hành vi PATCH không đổi).
- Event thông báo `"offer_response"`: người nhận = Sếp + người phụ trách hồ sơ + Kế toán (người có `emails.send_offer`); nội dung Discord `"✅ {tên} đã XÁC NHẬN nhận việc — {vị trí}"` / `"❌ {tên} đã TỪ CHỐI offer — {vị trí}"` + dòng lý do nếu có (≤ 300 ký tự); push cùng nội dung, quyền `apps.view` hoặc theo pattern hiện có.
- `notifyOfferResponse(appId: string, choice: "accepted" | "declined", reason: string): Promise<void>` (không throw).

- [ ] **Step 1:** Test thất bại cho người nhận event `offer_response` (Sếp + phụ trách + kế toán, không trùng, bỏ tài khoản khoá) theo kiểu test hiện có của `candidateRecipients`.
- [ ] **Step 2:** FAIL → cài → PASS; `npx tsc --noEmit` sạch; PATCH `offer_status` hành vi y cũ (soát diff).
- [ ] **Step 3:** Commit `feat(hr): tách hệ quả đổi kết quả offer + thông báo ứng viên trả lời`.

### Task 4: API công khai `/api/offer/[token]`

**Files:**
- Create: `src/app/api/offer/[token]/route.ts`, `src/lib/offer-response.ts` (lõi thuần + I/O nhỏ, để test phần quyết định)
- Test: `src/lib/offer-response.test.ts`

**Interfaces:**
- Consumes: Task 1 (`offerLinkState`, `isValidOfferToken`, `hashOfferToken`), Task 2 (`findOfferLink`), Task 3 (`applyOfferSideEffects`, `notifyOfferResponse`), `createLimiter` (`src/lib/hr-rate-limit.ts`), comment insert như `src/app/api/hr/applications/[id]/comments/route.ts:108-115` (author_name `"Ứng viên (qua link)"`, author_user_id null).
- Produces:
  - `GET` → `{ state: "open"|"answered"|"closed", candidate_name, position, start: string /* formatStartVi */, confirm_by: string /* formatDateVi(expires_on) */, choice: "accepted"|"declined"|null, answered_at: string|null, contact: string /* tên + email công việc người liên hệ offer, từ offerContactUser */ }`; mã sai/không có → 404 `{ error: "Link không hợp lệ" }`. **Không ghi DB.**
  - `POST { choice, reason? }` → 200 `{ state: "answered", choice }`; không `open` → 409 `{ state, error: "Link không còn hiệu lực" }`; choice sai → 400; quá tốc độ → 429. Cập nhật nguyên tử: (1) `update offer_links set used_at, choice, reason, ip, user_agent where token_hash = ? and used_at is null and revoked_at is null` returning; 0 dòng → 409; (2) `update applications set offer_status = choice, offer_status_at = now() where id = ? and offer_status = 'pending'` returning; 0 dòng → hoàn tác (1) (set lại used_at/choice null) và 409; (3) `applyOfferSideEffects`, comment, `notifyOfferResponse` (lỗi bước 3 chỉ log).
  - Comment: `"Ứng viên tự xác nhận nhận việc qua link lúc HH:MM dd/mm/yyyy"` / `"Ứng viên từ chối offer qua link lúc HH:MM dd/mm/yyyy — Lý do: {reason|"(không ghi)"}"` (giờ VN).
  - Giới hạn: 10 POST / IP / 10 phút; reason cắt 1000 ký tự; ip từ `x-forwarded-for` đầu tiên.

- [ ] **Step 1:** Test thất bại cho phần thuần trong `offer-response.ts`: `buildResponseComment(choice, reason, at: Date)` đúng 2 mẫu câu (giờ VN); `parseChoiceBody(body)` → choice hợp lệ / lỗi, reason trim + cắt 1000.
- [ ] **Step 2:** FAIL → cài → PASS.
- [ ] **Step 3:** Route; `npx tsc --noEmit`, lint sạch.
- [ ] **Step 4:** Commit `feat(hr): API công khai ứng viên xác nhận/từ chối offer`.

### Task 5: Trang `/offer/[token]`

**Files:** Create `src/app/offer/[token]/page.tsx` (server: metadata `robots: { index: false, follow: false }`, tiêu đề "Thư mời nhận việc — TD Games"), `src/app/offer/[token]/_client.tsx` (theo pattern `src/app/test/[token]/`).

- [ ] **Step 1:** Giao diện theo hệ chữ site (memory: H1 Changa One, Nunito Sans, h2 Rajdhani — xem trang `/test/[token]` làm mẫu). Nội dung như sketch spec §3: chào tên, vị trí, ngày bắt đầu, hạn xác nhận, 2 nút; hộp hỏi lại (Từ chối có ô lý do ≤1000, không bắt buộc); trạng thái `answered` / `closed` / 404 đúng câu spec; nút khoá khi đang gửi.
- [ ] **Step 2:** `npm run build` sạch (ngoài sandbox). Kiểm local với mã test (Task 6) ở 390px và 1440px.
- [ ] **Step 3:** Commit `feat(hr): trang ứng viên xác nhận/từ chối offer`.

### Task 6: E2E, deploy, bàn giao

- [ ] **Step 1:** Hồ sơ test (email `tony+offerlinktest@tdgamestudio.com`, job tạm ẩn, thư mời đã duyệt, status offer / offer_status pending), boss tạm + cookie (memory `hr-admin-ops-no-shared-key`), local `HR_EMAIL_MODE` test (mail về tony@).
- [ ] **Step 2:** Gửi mail offer qua API như HR (lấy draft → POST emails): `offer_link.created true`, `candidate_emails.body_text` chứa `https://tdgamestudio.com/offer/` + mã thật, `offer_links` có 1 dòng hash; gửi lại → dòng cũ `revoked_at`.
- [ ] **Step 3:** GET API 2 lần → `open`, DB không đổi. POST accepted → 200; POST lần 2 → 409; `offer_status = accepted`, comment "Ứng viên tự xác nhận…", khối Onboard hiện (GET onboarding eligible). HR PATCH sang pending rồi gửi lại offer → mã mới; POST declined + lý do → `declined`, comment có lý do. HR đổi tay sang accepted rồi POST bằng mã cũ → 409.
- [ ] **Step 4:** Mã sai → 404; ảnh trang 390/1440 các trạng thái.
- [ ] **Step 5:** Dọn dữ liệu test (0 sót). Review toàn nhánh → `detect_changes` → merge main → push (CI) → smoke prod `GET /api/offer/<mã sai>` = 404.
- [ ] **Step 6:** LOG/TASKS; báo sếp: mẫu offer mặc định đã có link (DB chưa có mẫu offer tuỳ chỉnh — kiểm 02/12), Trung/Hà My đã gửi trước nên không có link.
